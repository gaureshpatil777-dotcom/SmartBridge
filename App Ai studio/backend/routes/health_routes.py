"""Health & diagnostic routes exposing live Flask, cgroup memory, Groq, CV, and ASR readiness."""

from datetime import datetime, timezone
import platform
import time
from flask import Blueprint, jsonify

from backend.config import settings
from backend.services.audio_service import get_audio_status
from backend.services.groq_service import is_groq_sdk_available
from backend.services.job_manager import get_active_job_count
from backend.services.memory_utils import get_process_rss_mb
from backend.services.vision_service import get_vision_status

health_bp = Blueprint('health', __name__)
_START_TIME = time.monotonic()


@health_bp.get('/api/health')
def health_check():
    """Return runtime health, cgroup constraints, Groq status, and AI pipeline readiness without loading models."""
    groq_sdk_installed = is_groq_sdk_available()
    vision_status = get_vision_status()
    audio_status = get_audio_status()

    return jsonify({
        'status': 'ok',
        'timestamp': datetime.now(timezone.utc).isoformat(),
        'uptimeSeconds': round(time.monotonic() - _START_TIME),
        'pythonVersion': platform.python_version(),
        'framework': 'Python + Flask',
        'memoryMb': get_process_rss_mb(),
        'containerResources': {
            'memoryLimitMb': settings.container_memory_limit_mb,
            'lowMemoryMode': settings.low_memory_mode,
            'sequentialModels': settings.sequential_models,
            'activeAnalysisJobs': get_active_job_count(),
        },
        'aiService': {
            'configured': settings.groq_configured and groq_sdk_installed,
            'provider': 'Groq LLM',
            'model': settings.groq_model,
        },
        'pipelines': {
            'groq': {
                'available': groq_sdk_installed,
                'configured': settings.groq_configured,
                'model': settings.groq_model,
            },
            'opencv': vision_status['opencv'],
            'pytorch': vision_status['pytorch'],
            'rtdetr': vision_status['rtdetr'],
            'blip': vision_status['blip'],
            'whisper': audio_status,
        },
    })
