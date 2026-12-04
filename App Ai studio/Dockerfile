# ==============================================================================
# Stage 1: Build React + Vite + TypeScript + Three.js production bundle
# ==============================================================================
FROM node:22-bookworm-slim AS frontend-builder

WORKDIR /app

# Install frontend dependencies (including Vite, Tailwind, TypeScript, esbuild devDependencies).
COPY package.json ./
RUN npm install --include=dev --no-audit --no-fund

# Copy frontend source & build configs (build context root = App Ai studio directory).
COPY index.html tsconfig.json vite.config.ts ./
COPY src/ ./src/

RUN npm run build


# ==============================================================================
# Stage 2: Python 3.11 + Flask + Gunicorn + CPU PyTorch AI Runtime
# ==============================================================================
FROM python:3.11-slim AS runtime

WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/app/.cache/huggingface \
    XDG_CACHE_HOME=/app/.cache \
    PORT=5000

# Install minimal runtime OS libraries for OpenCV, soundfile, and FFmpeg audio/video decoding.
RUN apt-get update && apt-get install -y --no-install-recommends \
    ffmpeg \
    libsndfile1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

# Install CPU-only PyTorch wheels first and freeze them as constraints so -r requirements.txt cannot pull CUDA wheels.
COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu \
      "torch>=2.3.0" "torchvision>=0.18.0" && \
    pip freeze | grep -E '^(torch|torchvision)==' > /tmp/torch-constraints.txt && \
    pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu \
      -c /tmp/torch-constraints.txt -r backend/requirements.txt && \
    rm -f /tmp/torch-constraints.txt

# Prepare controlled cache directories for lazy-loaded RT-DETR, BLIP, and Whisper weights.
RUN mkdir -p /app/.cache/huggingface /app/.cache/whisper

# Copy Flask backend and built frontend assets from Stage 1.
COPY backend/ ./backend/
COPY --from=frontend-builder /app/dist ./dist

EXPOSE 5000

# Single Gunicorn worker with threads prevents duplicating PyTorch/Transformers/Whisper models in RAM.
CMD ["sh", "-c", "gunicorn backend.app:app --bind 0.0.0.0:${PORT:-5000} --workers 1 --threads 4 --timeout 180 --access-logfile - --error-logfile -"]
