"""Lightweight single-worker background job queue preventing HTTP proxy timeouts."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import logging
import threading
import time
from typing import Any, Callable
import uuid

from backend.services.audio_service import AudioDecodeError, AudioDependencyError
from backend.services.groq_service import GroqConfigurationError, GroqInferenceError
from backend.services.memory_utils import get_process_rss_mb
from backend.services.vision_service import VisionDependencyError, VisionProcessingError

logger = logging.getLogger('crimevision.jobs')

# Single background worker serializes heavy PyTorch/OpenCV/Whisper jobs inside one container
# so concurrent analysis clicks never allocate overlapping model weights or thrash 0.1 vCPU.
_executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix='cv-analysis')
_jobs_lock = threading.Lock()
_jobs: dict[str, dict[str, Any]] = {}
_MAX_JOBS_RETAINED = 24
_JOB_TTL_SECONDS = 900.0


def _prune_old_jobs() -> None:
    now = time.monotonic()
    to_delete = [
        jid
        for jid, j in _jobs.items()
        if j['status'] in {'completed', 'failed'} and (now - j['updatedMono']) > _JOB_TTL_SECONDS
    ]
    for jid in to_delete:
        _jobs.pop(jid, None)

    if len(_jobs) > _MAX_JOBS_RETAINED:
        finished = sorted(
            ((j['updatedMono'], jid) for jid, j in _jobs.items() if j['status'] in {'completed', 'failed'}),
            key=lambda x: x[0],
        )
        for _, jid in finished[: len(_jobs) - _MAX_JOBS_RETAINED]:
            _jobs.pop(jid, None)


def get_active_job_count() -> int:
    with _jobs_lock:
        return sum(1 for j in _jobs.values() if j['status'] in {'queued', 'running'})


def _status_code_for_exception(exc: Exception) -> int:
    if isinstance(exc, (GroqConfigurationError, VisionDependencyError, AudioDependencyError)):
        return 503
    if isinstance(exc, (VisionProcessingError, AudioDecodeError)):
        return 422
    if isinstance(exc, GroqInferenceError):
        return 502
    if isinstance(exc, ValueError):
        return 400
    return 500


def submit_analysis_job(
    payload: dict[str, Any],
    runner: Callable[[dict[str, Any], Callable[[str], None]], dict[str, Any]],
) -> dict[str, Any]:
    """Queue an analysis job on the single background worker and return its initial state."""
    job_id = f'JOB-{uuid.uuid4().hex[:10].upper()}'
    now_iso = datetime.now(timezone.utc).isoformat()
    now_mono = time.monotonic()

    record: dict[str, Any] = {
        'jobId': job_id,
        'status': 'queued',
        'stage': 'Queued for multimodal worker...',
        'createdAt': now_iso,
        'startedAt': None,
        'finishedAt': None,
        'createdMono': now_mono,
        'updatedMono': now_mono,
        'result': None,
        'error': None,
        'httpStatus': 202,
    }

    with _jobs_lock:
        _prune_old_jobs()
        _jobs[job_id] = record

    def _update_stage(stage_text: str) -> None:
        with _jobs_lock:
            job = _jobs.get(job_id)
            if job and job['status'] in {'queued', 'running'}:
                job['stage'] = stage_text
                job['updatedMono'] = time.monotonic()

    def _execute() -> None:
        with _jobs_lock:
            job = _jobs.get(job_id)
            if not job:
                return
            job['status'] = 'running'
            job['startedAt'] = datetime.now(timezone.utc).isoformat()
            job['stage'] = 'Decoding and preprocessing exhibit...'
            job['updatedMono'] = time.monotonic()

        try:
            result = runner(payload, _update_stage)
            # Clear input base64 buffers so completed job references hold no raw media blobs.
            payload.clear()
            with _jobs_lock:
                job = _jobs.get(job_id)
                if job:
                    job['status'] = 'completed'
                    job['stage'] = 'Completed'
                    job['finishedAt'] = datetime.now(timezone.utc).isoformat()
                    job['updatedMono'] = time.monotonic()
                    job['result'] = result
                    job['httpStatus'] = 200
        except Exception as exc:
            payload.clear()
            logger.exception('[Job %s] Analysis failed: %s', job_id, exc)
            code = _status_code_for_exception(exc)
            with _jobs_lock:
                job = _jobs.get(job_id)
                if job:
                    job['status'] = 'failed'
                    job['stage'] = 'Failed'
                    job['finishedAt'] = datetime.now(timezone.utc).isoformat()
                    job['updatedMono'] = time.monotonic()
                    job['error'] = str(exc) or 'Multimodal analysis failed.'
                    job['httpStatus'] = code

    _executor.submit(_execute)
    return {
        'jobId': job_id,
        'status': 'queued',
        'stage': record['stage'],
        'createdAt': now_iso,
    }


def get_job_status(job_id: str) -> dict[str, Any] | None:
    """Return a JSON-serializable snapshot of a submitted background job."""
    with _jobs_lock:
        job = _jobs.get(job_id)
        if not job:
            return None
        elapsed_ms = round((time.monotonic() - job['createdMono']) * 1000)
        return {
            'jobId': job['jobId'],
            'status': job['status'],
            'stage': job['stage'],
            'elapsedMs': elapsed_ms,
            'memoryMb': get_process_rss_mb(),
            'createdAt': job['createdAt'],
            'startedAt': job['startedAt'],
            'finishedAt': job['finishedAt'],
            'result': job['result'],
            'error': job['error'],
            'httpStatus': job['httpStatus'],
        }
