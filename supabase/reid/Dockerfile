FROM python:3.11-slim

WORKDIR /app

ENV HF_HOME=/tmp/hf \
    TORCH_HOME=/tmp/torch \
    PYTHONUNBUFFERED=1

RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu torch torchvision

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY app.py .

EXPOSE 7860

CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860"]
