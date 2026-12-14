"""
Dhafra Watch — Individual Animal Re-ID Microservice (Hugging Face Space Docker bundle).
Computes L2-normalised 1536-dim embeddings using BVRA/MegaDescriptor-L-384 so researchers
can match returning sea turtles, dugongs, or birds across sightings via Supabase pgvector.
Note: MegaDescriptor is trained specifically for individual wildlife Re-ID (not trash classification).
"""
import io
import os
import timm
import torch
import torchvision.transforms as T
from fastapi import FastAPI, File, HTTPException, UploadFile
from PIL import Image

torch.set_num_threads(2)

MODEL_ID = os.getenv("REID_MODEL", "hf-hub:BVRA/MegaDescriptor-L-384")
app = FastAPI(title="Dhafra Watch Animal Re-ID")

model = timm.create_model(MODEL_ID, pretrained=True, num_classes=0)
model.eval()

transform = T.Compose([
    T.Resize((384, 384)),
    T.ToTensor(),
    T.Normalize([0.5, 0.5, 0.5], [0.5, 0.5, 0.5]),
])


@app.get("/")
def root():
    return {"service": "Dhafra Watch Individual Animal Re-ID", "model": MODEL_ID, "dim": 1536}


@app.get("/health")
def health():
    return {"ok": True, "model": MODEL_ID}


@app.post("/embed")
async def embed(file: UploadFile = File(...)):
    try:
        raw = await file.read()
        img = Image.open(io.BytesIO(raw)).convert("RGB")
    except Exception as exc:
        raise HTTPException(status_code=400, detail="Invalid image file") from exc

    tensor = transform(img).unsqueeze(0)
    with torch.no_grad():
        vec = model(tensor)
        vec = torch.nn.functional.normalize(vec, dim=-1)[0].tolist()
    return {"model": MODEL_ID, "dim": len(vec), "embedding": vec}
