"""
Dhafra Watch individual animal re-ID on Modal (same API as app.py: POST /embed -> 1536-dim vector).

Deploy:   modal deploy supabase/reid/modal_app.py
Secret:   modal secret create dhafra-reid REID_TOKEN=<long random string>
Supabase: set Edge Function secrets REID_SPACE_URL=<the https URL modal prints> and HF_TOKEN=<same REID_TOKEN>.

The endpoint refuses calls without the token, so nobody else can spend the Modal credits.
Model: BVRA/MegaDescriptor-L-384 (CC BY-NC 4.0, research use). CPU only, scales to zero when idle.
"""
import modal

MODEL_ID = "hf-hub:BVRA/MegaDescriptor-L-384"

image = (
    modal.Image.debian_slim(python_version="3.11")
    .pip_install(
        "torch==2.5.1", "torchvision==0.20.1",
        extra_index_url="https://download.pytorch.org/whl/cpu",
    )
    .pip_install("timm==1.0.12", "huggingface_hub==0.26.5", "pillow==11.0.0",
                 "fastapi[standard]==0.115.6", "python-multipart==0.0.19")
    # Bake the weights into the image so cold starts do not download 800 MB each time.
    .run_commands(f'python -c "import timm; timm.create_model(\'{MODEL_ID}\', pretrained=True, num_classes=0)"')
)

app = modal.App("dhafra-reid", image=image)


@app.cls(cpu=2.0, memory=4096, timeout=120, scaledown_window=120,
         secrets=[modal.Secret.from_name("dhafra-reid")])
class ReID:
    @modal.enter()
    def load(self):
        import timm
        import torch
        import torchvision.transforms as T
        torch.set_num_threads(2)
        self.torch = torch
        self.model = timm.create_model(MODEL_ID, pretrained=True, num_classes=0).eval()
        self.transform = T.Compose([
            T.Resize((384, 384)),
            T.ToTensor(),
            T.Normalize([0.5, 0.5, 0.5], [0.5, 0.5, 0.5]),
        ])

    @modal.asgi_app()
    def web(self):
        import hmac
        import io
        import os
        from fastapi import FastAPI, File, Header, HTTPException, UploadFile
        from PIL import Image

        api = FastAPI(title="Dhafra Watch Animal Re-ID")
        token = os.environ["REID_TOKEN"]

        @api.get("/health")
        def health():
            return {"ok": True, "model": MODEL_ID, "dim": 1536}

        @api.post("/embed")
        async def embed(file: UploadFile = File(...), authorization: str = Header(default="")):
            if not hmac.compare_digest(authorization, f"Bearer {token}"):
                raise HTTPException(status_code=401, detail="Unauthorized")
            raw = await file.read()
            if len(raw) > 8_000_000:
                raise HTTPException(status_code=413, detail="Image too large")
            try:
                img = Image.open(io.BytesIO(raw)).convert("RGB")
            except Exception as exc:
                raise HTTPException(status_code=400, detail="Invalid image file") from exc
            tensor = self.transform(img).unsqueeze(0)
            with self.torch.no_grad():
                vec = self.model(tensor)
                vec = self.torch.nn.functional.normalize(vec, dim=-1)[0].tolist()
            return {"model": MODEL_ID, "dim": len(vec), "embedding": vec}

        return api
