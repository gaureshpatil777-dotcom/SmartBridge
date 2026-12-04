"""Backend configuration loader for CrimeVision Flask server."""

from dataclasses import dataclass
from pathlib import Path
import os
from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent

# Load .env then .env.local (if present) without overwriting explicit OS env vars.
load_dotenv(BASE_DIR / '.env', override=False)
load_dotenv(BASE_DIR / '.env.local', override=False)

_PLACEHOLDER_KEYS = {'', 'MY_GROQ_API_KEY', 'YOUR_GROQ_API_KEY'}


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings loaded from backend environment variables."""

    port: int
    debug: bool
    groq_api_key: str
    groq_model: str
    rtdetr_model_id: str
    blip_model_id: str
    whisper_model_size: str
    detection_threshold: float
    max_video_frames: int
    max_upload_mb: int
    max_content_length: int
    dist_dir: Path

    @property
    def groq_configured(self) -> bool:
        return bool(self.groq_api_key and self.groq_api_key not in _PLACEHOLDER_KEYS)


def load_settings() -> Settings:
    """Create Settings from current process environment."""
    raw_key = os.getenv('GROQ_API_KEY', '').strip()
    groq_api_key = '' if raw_key in _PLACEHOLDER_KEYS else raw_key
    max_upload_mb = max(5, int(os.getenv('MAX_UPLOAD_MB', '50')))
    return Settings(
        port=int(os.getenv('PORT') or os.getenv('FLASK_PORT') or '5000'),
        debug=os.getenv('FLASK_DEBUG', 'false').lower() == 'true',
        groq_api_key=groq_api_key,
        groq_model=os.getenv('GROQ_MODEL', 'openai/gpt-oss-120b').strip(),
        rtdetr_model_id=os.getenv('RTDETR_MODEL_ID', 'PekingU/rtdetr_r50vd').strip(),
        blip_model_id=os.getenv('BLIP_MODEL_ID', 'Salesforce/blip-image-captioning-base').strip(),
        whisper_model_size=os.getenv('WHISPER_MODEL_SIZE', 'base').strip(),
        detection_threshold=float(os.getenv('RTDETR_SCORE_THRESHOLD', '0.45')),
        max_video_frames=max(1, min(12, int(os.getenv('MAX_VIDEO_FRAMES', '6')))),
        max_upload_mb=max_upload_mb,
        max_content_length=max_upload_mb * 1024 * 1024,
        dist_dir=BASE_DIR / 'dist',
    )


settings = load_settings()
