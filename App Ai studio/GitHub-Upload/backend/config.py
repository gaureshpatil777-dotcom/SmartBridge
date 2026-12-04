"""Backend configuration loader with adaptive low-memory defaults for constrained hosts."""

from dataclasses import dataclass
from pathlib import Path
import os
from dotenv import load_dotenv

from backend.services.memory_utils import detect_container_memory_limit_mb

BASE_DIR = Path(__file__).resolve().parent.parent

# Load .env then .env.local (if present) without overwriting explicit OS env vars.
load_dotenv(BASE_DIR / '.env', override=False)
load_dotenv(BASE_DIR / '.env.local', override=False)

_PLACEHOLDER_KEYS = {'', 'MY_GROQ_API_KEY', 'YOUR_GROQ_API_KEY'}

# Ensure HuggingFace Hub operations use bounded network timeouts instead of hanging.
os.environ.setdefault('HF_HUB_ETAG_TIMEOUT', '15')
os.environ.setdefault('HF_HUB_DOWNLOAD_TIMEOUT', '90')
os.environ.setdefault('TOKENIZERS_PARALLELISM', 'false')


def _parse_optional_bool(name: str) -> bool | None:
    val = os.getenv(name)
    if val is None or not val.strip():
        return None
    return val.strip().lower() in {'1', 'true', 'yes', 'on'}


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings loaded from backend environment variables."""

    port: int
    debug: bool
    groq_api_key: str
    groq_model: str
    groq_timeout_sec: float
    rtdetr_model_id: str
    blip_model_id: str
    whisper_model_size: str
    detection_threshold: float
    max_image_dim: int
    max_video_frames: int
    max_upload_mb: int
    max_content_length: int
    container_memory_limit_mb: int | None
    low_memory_mode: bool
    sequential_models: bool
    allow_blip: bool
    torch_num_threads: int
    dist_dir: Path

    @property
    def groq_configured(self) -> bool:
        return bool(self.groq_api_key and self.groq_api_key not in _PLACEHOLDER_KEYS)


def load_settings() -> Settings:
    """Create Settings from process environment and detected container cgroup limits."""
    raw_key = os.getenv('GROQ_API_KEY', '').strip()
    groq_api_key = '' if raw_key in _PLACEHOLDER_KEYS else raw_key
    max_upload_mb = max(5, int(os.getenv('MAX_UPLOAD_MB', '50')))

    cgroup_mb = detect_container_memory_limit_mb()
    explicit_low_mem = _parse_optional_bool('LOW_MEMORY_MODE')
    low_memory_mode = explicit_low_mem if explicit_low_mem is not None else (
        cgroup_mb is not None and cgroup_mb <= 768
    )

    explicit_seq = _parse_optional_bool('SEQUENTIAL_MODELS')
    sequential_models = explicit_seq if explicit_seq is not None else (
        low_memory_mode or (cgroup_mb is not None and cgroup_mb <= 2048)
    )

    # Salesforce/blip-image-captioning-base (~944 MB weights) physically exceeds a 512 MB cgroup.
    # Auto-guard BLIP on <= 768 MB containers unless explicitly forced via ENABLE_BLIP_IN_LOW_MEM=true.
    explicit_blip = _parse_optional_bool('ENABLE_BLIP_IN_LOW_MEM')
    allow_blip = explicit_blip if explicit_blip is not None else not low_memory_mode

    default_rtdetr = 'PekingU/rtdetr_r18vd' if low_memory_mode else 'PekingU/rtdetr_r50vd'
    default_whisper = 'tiny' if low_memory_mode else 'base'
    default_frames = '3' if low_memory_mode else '6'
    default_img_dim = '960' if low_memory_mode else '1280'
    default_threads = '1' if low_memory_mode else str(min(2, max(1, os.cpu_count() or 1)))

    return Settings(
        port=int(os.getenv('PORT') or os.getenv('FLASK_PORT') or '5000'),
        debug=os.getenv('FLASK_DEBUG', 'false').lower() == 'true',
        groq_api_key=groq_api_key,
        groq_model=os.getenv('GROQ_MODEL', 'openai/gpt-oss-120b').strip(),
        groq_timeout_sec=max(5.0, float(os.getenv('GROQ_TIMEOUT_SEC', '40'))),
        rtdetr_model_id=(os.getenv('RTDETR_MODEL_ID') or default_rtdetr).strip(),
        blip_model_id=(os.getenv('BLIP_MODEL_ID') or 'Salesforce/blip-image-captioning-base').strip(),
        whisper_model_size=(os.getenv('WHISPER_MODEL_SIZE') or default_whisper).strip(),
        detection_threshold=float(os.getenv('RTDETR_SCORE_THRESHOLD', '0.42')),
        max_image_dim=max(480, int(os.getenv('MAX_IMAGE_DIM') or default_img_dim)),
        max_video_frames=max(1, min(12, int(os.getenv('MAX_VIDEO_FRAMES') or default_frames))),
        max_upload_mb=max_upload_mb,
        max_content_length=max_upload_mb * 1024 * 1024,
        container_memory_limit_mb=cgroup_mb,
        low_memory_mode=low_memory_mode,
        sequential_models=sequential_models,
        allow_blip=allow_blip,
        torch_num_threads=max(1, int(os.getenv('TORCH_NUM_THREADS') or default_threads)),
        dist_dir=BASE_DIR / 'dist',
    )


settings = load_settings()
