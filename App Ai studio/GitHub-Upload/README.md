# CrimeVision AI — Multimodal Forensic Analysis Platform

SmartBridge Problem Statement implementation combining a preserved **React + Vite + TypeScript + Three.js** frontend with a modular **Python + Flask** backend running **OpenCV, PyTorch, RT-DETR, BLIP, Whisper, and Groq LLM**.

---

## Architecture & Stack

### Frontend (Retained)
- **Framework**: React 19, TypeScript, Vite, Tailwind CSS
- **3D Crime Reconstruction**: Three.js (`src/components/Incident3DView.tsx`)
- **Client Persistence**: Browser IndexedDB (`src/db/forensicDb.ts`) with SHA-256 WORM verification (`src/utils/crypto.ts`)
- **UI**: 10 forensic operational screens (Dashboard, Cases, Case Workspace, Evidence Library, Evidence Analysis, Timeline + 3D Scene, Tasks, Reports, User Management & RBAC, System Settings)

### Backend & AI Services (`backend/`)
- **Web Framework**: Python + Flask (`backend/app.py`, `backend/routes/`)
- **Vision Pipeline (`backend/services/vision_service.py`)**:
  - **OpenCV (`cv2`)**: Image decoding, exposure/sharpness/edge diagnostics, and motion-aware keyframe extraction (`VideoCapture` + frame differencing) for video exhibits
  - **PyTorch + RT-DETR (`PekingU/rtdetr_r50vd`)**: Real object detection producing normalized `0..1000` bounding boxes and confidence scores
  - **PyTorch + BLIP (`Salesforce/blip-image-captioning-base`)**: Natural-language visual scene captioning
- **Audio Pipeline (`backend/services/audio_service.py`)**:
  - **OpenAI Whisper (`openai-whisper`) + PyTorch**: Speech-to-text transcription and timestamped segments from WAV/FLAC/OGG/MP3/M4A/MP4 tracks
- **Reasoning & Synthesis (`backend/services/groq_service.py`)**:
  - **Groq LLM (`groq` Python SDK, `openai/gpt-oss-120b` configurable via `GROQ_MODEL`)**: Fuses vision/audio/document extractions into structured forensic summaries, `Pending Review` observations, and grounded Investigator Query citations using backend-only `GROQ_API_KEY`

---

## Local Setup & Testing

### Prerequisites
- **Python 3.10+** (with `pip` and `venv`)
- **Node.js 18+** (with `npm`)
- **Groq API Key** (`GROQ_API_KEY`) from [https://console.groq.com](https://console.groq.com)

### 1. Configure Backend Environment
```powershell
Copy-Item .env.example .env
# Edit .env and set: GROQ_API_KEY="gsk_..."
```
*(API keys remain exclusively in `.env` / backend environment variables and are never exposed to Vite client code.)*

### 2. Install & Start Python Flask Backend
```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend\requirements.txt
python -m backend.app
```
Flask listens on `http://127.0.0.1:5000` (configurable via `FLASK_PORT` or `PORT`).

### 3. Install & Start Vite Frontend (Development Mode)
In a second terminal:
```powershell
npm install
npm run lint
npm run dev
```
Vite proxies `/api/*` requests directly to Flask (`http://127.0.0.1:5000`).

### 4. Single-Server Production Mode
```powershell
npm run build
$env:FLASK_PORT=5000
python -m backend.app
```
When `dist/index.html` exists, Flask serves both the compiled Vite React bundle and `/api/*` endpoints on the same origin.

---

## Combined Docker Deployment on Render

The project includes a multi-stage [Dockerfile](Dockerfile) and [.dockerignore](.dockerignore) that build the Vite/React frontend with Node.js 22 and run the Flask/Gunicorn backend (`backend.app:app`) on Python 3.11+ with CPU-only PyTorch (`download.pytorch.org/whl/cpu`) and lazy model caching.

### Render Web Service Settings
* **Service Type:** `Web Service`
* **Runtime / Language:** `Docker`
* **Root Directory:** *(leave blank if `App Ai studio` is the Git repo root; otherwise set to `App Ai studio`)*
* **Dockerfile Path:** `./Dockerfile`
* **Health Check Path:** `/api/health`
* **Container Port / Start Command:** Leave Docker Command empty so Render uses the `Dockerfile` `CMD` (`gunicorn backend.app:app --bind 0.0.0.0:${PORT:-5000} --workers 1 --threads 4 --timeout 180`).

### Render Environment Variables
* `GROQ_API_KEY` *(required)* — Your secret Groq API key (backend only).
* `GROQ_MODEL` *(recommended)* — `openai/gpt-oss-120b`
* Optional overrides:
  * `LOW_MEMORY_MODE` (auto-enabled when container cgroup RAM `<= 768 MB`)
  * `SEQUENTIAL_MODELS` (auto-enabled `<= 2048 MB` — unloads each ML model + calls `malloc_trim(0)` before loading the next)
  * `ENABLE_BLIP_IN_LOW_MEM` (`false` by default on `<= 768 MB` containers because `Salesforce/blip-image-captioning-base` is `944 MB`)
  * `RTDETR_MODEL_ID` (`PekingU/rtdetr_r18vd` in low-memory mode / `PekingU/rtdetr_r50vd` standard)
  * `BLIP_MODEL_ID` (`Salesforce/blip-image-captioning-base`)
  * `WHISPER_MODEL_SIZE` (`tiny` in low-memory mode / `base` standard)
  * `MAX_IMAGE_DIM` (`960` low-memory / `1280` standard), `MAX_VIDEO_FRAMES` (`3` low-memory / `6` standard), `TORCH_NUM_THREADS` (`1` low-memory / `2` standard), `MAX_UPLOAD_MB` (`50`)
  * `HF_HOME` (`/app/.cache/huggingface`), `XDG_CACHE_HOME` (`/app/.cache`)

---

## Known Dependencies & Technical Limitations

1. **512 MB Render Free Container Constraints (Hard Hosting Limit)**:
   - Even with sequential unloading (`gc.collect()` + `malloc_trim(0)`), **`Salesforce/blip-image-captioning-base` (`944 MB` `pytorch_model.bin`) physically exceeds Render Free's 512 MB cgroup RAM limit** and would trigger an OS kernel `SIGKILL` (`502 Bad Gateway`). On `<= 768 MB` containers, the backend automatically switches to `PekingU/rtdetr_r18vd` (`77.2 MB`) + `whisper tiny` (`72.1 MB`) sequentially and guards/skips BLIP unless `ENABLE_BLIP_IN_LOW_MEM=true` or you upgrade to **Render Standard (2 GB+ RAM)** / **OCI Ampere A1 (12 GB)**.
2. **Async Background Job Processing (`?async=1` + `/api/ai/jobs/<job_id>`)**:
   - Render Free allocates `0.1 vCPU` and imposes a `~100s` proxy timeout on synchronous HTTP calls. The frontend submits `POST /api/ai/analyze-evidence?async=1` (`202 Accepted`) and polls `GET /api/ai/jobs/<job_id>` while a single-worker `ThreadPoolExecutor` processes one ML job at a time.
3. **First-Run Model Weight Downloads & Ephemeral Storage**:
   - Weights are **not** baked into the Docker image (`Dockerfile` keeps them lazy-loaded into `/app/.cache`). On Render Free, `/app/.cache` resets whenever the container spins down or restarts (Render Persistent Disks require paid plans).
4. **CPU Inference Latency**:
   - CPU-only PyTorch avoids multi-GB CUDA wheels, so `0.1 vCPU` execution on Render Free takes longer than dedicated instances; external HuggingFace (`90s`) and Groq (`40s`) timeouts prevent indefinite stalls.
4. **Lockfile Status (`bun.lock` vs `package-lock.json`)**:
   - `package-lock.json` is not present locally, and `bun.lock` in the folder dates from the pre-migration Express/Gemini scaffold. The `Dockerfile` installs directly from `package.json` using `npm install --include=dev`. Once Node.js is available locally, run `npm install` to generate `package-lock.json` if deterministic lockfile builds are desired later.
5. **Audio/Video Codecs**:
   - Standard PCM `.wav` files decode natively via Python's `wave` module. Compressed formats (`.mp3`, `.m4a`, `.webm`, `.mp4` audio tracks) use `ffmpeg` installed in the container (or `imageio-ffmpeg`).
6. **Document / PDF Extraction**:
   - Text-based PDFs are extracted via `pypdf`. Scanned image-only PDFs without an embedded text layer return a descriptive error because OCR is not part of the specified stack.
7. **Client Persistence Scope**:
   - Cases, evidence metadata, timelines, tasks, reports, and audit logs persist in each user's browser IndexedDB (consistent with the existing CrimeVision frontend design), with JSON snapshot export/import in System Settings.
8. **External LLM Dependency**:
   - Groq LLM features (`/api/ai/analyze-evidence` synthesis and `/api/ai/investigator-query`) require network access to Groq's API and a valid backend `GROQ_API_KEY`. Requests fail transparently with HTTP `503` if unconfigured (no mock/fake AI outputs are returned).
