# CrimeVision AI — SmartBridge Migration Plan & Architecture

## 1. Repository Audit: Retain vs. Replace

### Retained Components (Frontend & Forensic Core)
| Component | Path | Migration Status |
| :--- | :--- | :--- |
| React 19 UI Framework & Routing | `src/App.tsx`, `src/main.tsx`, `src/index.css` | **Retained unchanged** |
| Design System, Dark/Light Theme & Print Layout | `index.html`, `src/index.css`, `src/components/Layout.tsx`, `src/components/ForensicBadges.tsx` | **Retained unchanged** |
| All 10 Operational Screens | `src/screens/DashboardScreen.tsx`, `CaseManagementScreen.tsx`, `CaseWorkspaceScreen.tsx`, `EvidenceLibraryScreen.tsx`, `EvidenceAnalysisScreen.tsx`, `TimelineScreen.tsx`, `TasksScreen.tsx`, `ReportsScreen.tsx`, `UserManagementScreen.tsx`, `SystemSettingsScreen.tsx` | **Retained** (minimal API label/diagnostics alignment only; zero UI regressions) |
| Three.js 3D Crime Reconstruction Viewport | `src/components/Incident3DView.tsx` | **Retained unchanged** |
| Client WORM Vault Persistence & Crypto | `src/db/forensicDb.ts`, `src/utils/crypto.ts`, `src/utils/audioGen.ts`, `src/data/seedData.ts`, `src/types/forensic.ts` | **Retained** |
| Multimodal Evidence Upload Modal | `src/components/UploadEvidenceModal.tsx` | **Retained** |
| Vite Build & Asset Pipeline | `vite.config.ts` | **Retained** + add `/api` dev proxy to Flask (`127.0.0.1:5000`) |

### Replaced / Removed Components
| Replaced Component | Action | Replacement |
| :--- | :--- | :--- |
| `server.ts` (Node.js + Express + Gemini SDK) | **Removed** | `backend/` Python + Flask modular application |
| `@google/genai`, `express`, `@types/express`, `tsx` in `package.json` | **Removed** | `backend/requirements.txt` (`Flask`, `groq`, `opencv-python-headless`, `torch`, `transformers`, `openai-whisper`, `pypdf`, etc.) |
| `GEMINI_API_KEY` / Gemini references | **Removed** | `GROQ_API_KEY` exclusively on Python/Flask backend |

---

## 2. Target Modular Architecture

### Directory Layout
```text
backend/
├── __init__.py
├── app.py                      # Flask app factory, CORS, static SPA fallback (dist/), JSON error handlers
├── config.py                   # Typed environment settings (GROQ_API_KEY, model IDs, sampling & upload limits)
├── requirements.txt            # Mandatory Python PS stack dependencies
├── routes/
│   ├── __init__.py
│   ├── health_routes.py        # GET /api/health — checks Groq key, OpenCV, PyTorch, RT-DETR, BLIP, Whisper
│   └── ai_routes.py            # POST /api/ai/analyze-evidence & POST /api/ai/investigator-query
└── services/
    ├── __init__.py
    ├── groq_service.py         # Groq LLM chat completions (JSON-structured synthesis & grounded QA)
    ├── vision_service.py       # OpenCV image/video decoding + motion keyframes, PyTorch + RT-DETR + BLIP
    ├── audio_service.py        # WAV / FFmpeg-wheel audio decoding + PyTorch + OpenAI Whisper ASR
    └── evidence_pipeline.py    # Modality router fusing OpenCV, RT-DETR, BLIP, Whisper, PDF text & Groq LLM
```

---

## 3. End-to-End Pipeline Mapping

1. **Image Exhibits (`image/*`)**:
   - **OpenCV (`cv2`)**: Decodes bytes, inspects dimensions, mean brightness, Laplacian sharpness score, and edge density.
   - **PyTorch + RT-DETR (`PekingU/rtdetr_r50vd`)**: Extracts localized bounding boxes (`[ymin, xmin, ymax, xmax]` normalized to `0..1000`), object class labels, and calibrated detection confidence scores.
   - **PyTorch + BLIP (`Salesforce/blip-image-captioning-base`)**: Generates a dense natural-language visual scene caption.
   - **Groq LLM (`openai/gpt-oss-120b`)**: Synthesizes OpenCV metrics, RT-DETR bounding boxes, BLIP captions, and analyst focus prompt into forensic `summary` and refined descriptions **without fabricating coordinates**.

2. **Video Exhibits (`video/*` via `CCTV Video`)**:
   - **OpenCV (`cv2.VideoCapture`)**: Measures FPS, frame count, and duration; uses frame-to-frame motion delta (`cv2.absdiff`) plus uniform coverage to sample up to `MAX_VIDEO_FRAMES` timestamped keyframes (`timestampOffsetSeconds`).
   - **RT-DETR + BLIP**: Runs detection + captioning per sampled keyframe, attaching exact frame `timestampOffsetSeconds` and `bbox`.
   - **Whisper (optional audio track)**: Attempts audio track extraction & speech transcription if the video contains audio.
   - **Groq LLM**: Fuses frame detections, captions, and optional transcript into a chronological forensic summary and pending observations.

3. **Audio Exhibits (`audio/*`)**:
   - **Audio Decoder (`wave` / `soundfile` / `imageio-ffmpeg`)**: Decodes WAV/FLAC/OGG/MP3/M4A into 16 kHz mono float32 waveforms in Python without requiring system `ffmpeg` on PATH.
   - **Whisper (`openai-whisper`)**: Produces verbatim `transcript` + segment timestamps (`start`, `end`, `avg_logprob` confidence heuristic).
   - **Groq LLM**: Identifies forensically salient speech/acoustic events anchored strictly to Whisper segment timestamps.

4. **Document & Device Logs (`text/*`, `.csv`, `.log`, `application/pdf`)**:
   - **Text / PDF Extraction (`pypdf` for PDFs)**: Extracts raw text cleanly.
   - **Groq LLM**: Produces forensic summary and timestamped/structured `Pending Review` observations.

5. **Grounded Investigator Query (`POST /api/ai/investigator-query`)**:
   - Receives case records (`evidence`, `observations`, `timeline`, `tasks`, `reports`) from React and calls **Groq LLM** with strict grounding instructions, returning `{ answer, citedIds, caveats, model }`.

---

## 4. Security & Privacy Controls
- `GROQ_API_KEY` is read exclusively by `backend/config.py` using `python-dotenv` and is never exposed in `VITE_*` variables or client bundles.
- Upload payload limit is enforced at `MAX_CONTENT_LENGTH` (50 MB) in Flask.
- Invalid JSON payloads, missing API keys (`503`), and missing models/dependencies return explicit structured JSON errors rather than mock/placeholder outputs.
