"""Health & diagnostic routes exposing live Flask, Groq, OpenCV, PyTorch, RT-DETR, BLIP, and Whisper readiness."""

from datetime import datetime, timezone
import os
import platform
import time
from flask import Blueprint, jsonify

from backend.config import settings
from backend.services.audio_service import get_audio_status
from backend.services.groq_service import is_groq_sdk_available
from backend.services.vision_service import get_vision_status

health_bp = Blueprint('health', __name__)
_START_TIME = time.monotonic()


def _get_memory_mb() -> int:
    """Return approximate process RSS memory in MB using Python stdlib only."""
    try:
        if os.name == 'nt':
            import ctypes
            from ctypes import wintypes

            class _ProcessMemoryCounters(ctypes.Structure):
                _fields_ = [
                    ('cb', wintypes.DWORD),
                    ('PageFaultCount', wintypes.DWORD),
                    ('PeakWorkingSetSize', ctypes.c_size_t),
                    ('WorkingSetSize', ctypes.c_size_t),
                    ('QuotaPeakPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t),
                    ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                    ('PagefileUsage', ctypes.c_size_t),
                    ('PeakPagefileUsage', ctypes.c_size_t),
                ]

            counters = _ProcessMemoryCounters()
            counters.cb = ctypes.sizeof(counters)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counters), counters.cb):
                return round(counters.WorkingSetSize / (1024 * 1024))
        else:
            import resource
            rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
            if os.uname().sysname == 'Darwin':
                return round(rss / (1024 * 1024))
            return round(rss / 1024)
    except Exception:
        pass
    return 0


@health_bp.get('/api/health')
def health_check():
    """Return runtime health, Groq API configuration state, and AI service readiness."""
    groq_sdk_installed = is_groq_sdk_available()
    vision_status = get_vision_status()
    audio_status = get_audio_status()

    return jsonify({
        'status': 'ok',
        'timestamp': datetime.now(timezone.utc).isoformat(),
        'uptimeSeconds': round(time.monotonic() - _START_TIME),
        'pythonVersion': platform.python_version(),
        'framework': 'Python + Flask',
        'memoryMb': _get_memory_mb(),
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
