"""Audio decoding and Whisper speech-to-text service with low-memory sequential lifecycle."""

from __future__ import annotations

import importlib.util
import logging
import math
import os
import shutil
import subprocess
import tempfile
import threading
import time
from typing import Any, Callable
import wave

from backend.config import settings
from backend.services.memory_utils import get_process_rss_mb, release_memory

logger = logging.getLogger('crimevision.audio')


class AudioDependencyError(RuntimeError):
    """Raised when Whisper or PyTorch audio dependencies are missing."""


class AudioDecodeError(RuntimeError):
    """Raised when an audio file or track cannot be decoded."""


_whisper_lock = threading.Lock()
_cached_whisper: Any = None
_cached_whisper_device: str = 'cpu'


def _module_exists(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _resolve_ffmpeg_exe() -> str | None:
    system_ffmpeg = shutil.which('ffmpeg')
    if system_ffmpeg:
        return system_ffmpeg
    try:
        import imageio_ffmpeg
        exe = imageio_ffmpeg.get_ffmpeg_exe()
        if exe and os.path.exists(exe):
            return exe
    except Exception:
        pass
    return None


def unload_whisper_model() -> int:
    """Explicitly release cached Whisper weights and trim heap arenas."""
    global _cached_whisper
    with _whisper_lock:
        _cached_whisper = None
    return release_memory()


def get_audio_status() -> dict[str, Any]:
    """Inspect availability and memory load state of Whisper & audio decoders."""
    return {
        'available': _module_exists('whisper') and _module_exists('torch'),
        'loaded': _cached_whisper is not None,
        'modelSize': settings.whisper_model_size,
        'ffmpegAvailable': _resolve_ffmpeg_exe() is not None,
    }


def _load_whisper_model() -> tuple[Any, str, int]:
    """Thread-safe lazy loader for OpenAI Whisper model returning (model, device, load_ms)."""
    global _cached_whisper, _cached_whisper_device
    if _cached_whisper is not None:
        return _cached_whisper, _cached_whisper_device, 0

    t0 = time.perf_counter()
    with _whisper_lock:
        if _cached_whisper is not None:
            return _cached_whisper, _cached_whisper_device, 0
        try:
            import torch
            import whisper
        except ImportError as exc:
            raise AudioDependencyError(
                'Whisper audio dependencies (openai-whisper, torch) are not installed. '
                'Run: pip install -r backend/requirements.txt'
            ) from exc

        try:
            torch.set_num_threads(settings.torch_num_threads)
            torch.set_num_interop_threads(1)
        except Exception:
            pass

        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        model = whisper.load_model(settings.whisper_model_size, device=device)
        _cached_whisper = model
        _cached_whisper_device = device
        return _cached_whisper, _cached_whisper_device, round((time.perf_counter() - t0) * 1000)


def _resample_to_16khz(samples: Any, orig_sr: int, target_sr: int = 16000) -> Any:
    import numpy as np

    if orig_sr == target_sr or len(samples) == 0:
        return samples.astype(np.float32)
    duration = len(samples) / float(orig_sr)
    target_len = max(1, int(round(duration * target_sr)))
    orig_idx = np.linspace(0.0, len(samples) - 1, num=len(samples))
    new_idx = np.linspace(0.0, len(samples) - 1, num=target_len)
    return np.interp(new_idx, orig_idx, samples).astype(np.float32)


def _read_wav_as_float32_16k(wav_path: str) -> Any:
    import numpy as np

    with wave.open(wav_path, 'rb') as wf:
        channels = wf.getnchannels()
        sample_width = wf.getsampwidth()
        sample_rate = wf.getframerate()
        n_frames = wf.getnframes()
        raw_pcm = wf.readframes(n_frames)

    if sample_width == 1:
        audio = (np.frombuffer(raw_pcm, dtype=np.uint8).astype(np.float32) - 128.0) / 128.0
    elif sample_width == 2:
        audio = np.frombuffer(raw_pcm, dtype=np.int16).astype(np.float32) / 32768.0
    elif sample_width == 4:
        audio = np.frombuffer(raw_pcm, dtype=np.int32).astype(np.float32) / 2147483648.0
    else:
        raise AudioDecodeError(f'Unsupported WAV sample width: {sample_width * 8}-bit')

    if channels > 1:
        audio = audio.reshape(-1, channels).mean(axis=1)

    return _resample_to_16khz(audio, sample_rate, 16000)


def decode_audio_to_float32_mono(raw_bytes: bytes, suffix: str = '.wav') -> Any:
    """
    Decode WAV/FLAC/OGG/MP3/M4A/MP4 audio bytes into a 1D 16 kHz float32 NumPy waveform
    with bounded FFmpeg subprocess timeout.
    """
    try:
        import numpy as np
    except ImportError as exc:
        raise AudioDependencyError('NumPy is required for audio decoding.') from exc

    safe_suffix = suffix.lower() if suffix.startswith('.') else f'.{suffix.lower()}'
    in_path = None
    wav_path = None

    try:
        with tempfile.NamedTemporaryFile(suffix=safe_suffix or '.audio', delete=False) as tmp_in:
            tmp_in.write(raw_bytes)
            in_path = tmp_in.name

        if safe_suffix == '.wav':
            try:
                return _read_wav_as_float32_16k(in_path)
            except Exception:
                pass

        if safe_suffix in {'.wav', '.flac', '.ogg'} and _module_exists('soundfile'):
            try:
                import soundfile as sf
                data, sr = sf.read(in_path, dtype='float32', always_2d=True)
                mono = np.mean(data, axis=1)
                return _resample_to_16khz(mono, sr, 16000)
            except Exception:
                pass

        ffmpeg_exe = _resolve_ffmpeg_exe()
        if not ffmpeg_exe:
            raise AudioDecodeError(
                f'Cannot decode "{safe_suffix}" audio: FFmpeg binary not available.'
            )

        with tempfile.NamedTemporaryFile(suffix='.wav', delete=False) as tmp_wav:
            wav_path = tmp_wav.name

        try:
            proc = subprocess.run(
                [ffmpeg_exe, '-y', '-i', in_path, '-vn', '-ar', '16000', '-ac', '1', '-f', 'wav', wav_path],
                capture_output=True,
                text=True,
                timeout=60,
                check=False,
            )
        except subprocess.TimeoutExpired as exc:
            raise AudioDecodeError('FFmpeg audio decoding exceeded 60s timeout.') from exc

        if proc.returncode != 0:
            stderr_tail = (proc.stderr or '').strip()[-240:]
            raise AudioDecodeError(f'Audio stream could not be decoded ({stderr_tail or "ffmpeg failed"}).')

        return _read_wav_as_float32_16k(wav_path)
    finally:
        for path_to_clean in (in_path, wav_path):
            if path_to_clean and os.path.exists(path_to_clean):
                try:
                    os.remove(path_to_clean)
                except OSError:
                    pass


def transcribe_audio_bytes(
    raw_bytes: bytes,
    suffix: str = '.wav',
    *,
    progress_cb: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """Run Whisper automatic speech recognition sequentially on decoded audio bytes."""
    if progress_cb:
        progress_cb('Decoding audio waveform (16 kHz mono)...')
    t_dec0 = time.perf_counter()
    waveform = decode_audio_to_float32_mono(raw_bytes, suffix=suffix)
    decode_ms = round((time.perf_counter() - t_dec0) * 1000)

    if len(waveform) < 400:
        return {
            'transcript': '',
            'language': 'unknown',
            'segments': [],
            'timings': {'audioDecodeMs': decode_ms, 'whisperLoadMs': 0, 'whisperInferMs': 0},
            'memoryTelemetry': {'rssStartMb': get_process_rss_mb(), 'rssEndMb': get_process_rss_mb()},
        }

    rss_start = get_process_rss_mb()
    if settings.sequential_models:
        from backend.services.vision_service import unload_vision_models
        unload_vision_models()

    if progress_cb:
        progress_cb(f'Loading & transcribing audio via Whisper ({settings.whisper_model_size})...')

    model, device, whisper_load_ms = _load_whisper_model()
    t_inf0 = time.perf_counter()
    result = model.transcribe(waveform, fp16=(device == 'cuda'))
    whisper_infer_ms = round((time.perf_counter() - t_inf0) * 1000)
    rss_after = get_process_rss_mb()

    segments: list[dict[str, Any]] = []
    for seg in result.get('segments') or []:
        text = str(seg.get('text') or '').strip()
        if not text:
            continue
        avg_logprob = float(seg.get('avg_logprob', -0.5))
        confidence = round(max(0.15, min(0.99, math.exp(avg_logprob))), 2)
        segments.append({
            'start': round(float(seg.get('start', 0.0)), 2),
            'end': round(float(seg.get('end', 0.0)), 2),
            'text': text,
            'confidence': confidence,
        })

    if settings.sequential_models:
        unload_whisper_model()
    rss_end = get_process_rss_mb()

    timings = {
        'audioDecodeMs': decode_ms,
        'whisperLoadMs': whisper_load_ms,
        'whisperInferMs': whisper_infer_ms,
    }
    mem = {'rssStartMb': rss_start, 'rssAfterWhisperMb': rss_after, 'rssEndMb': rss_end}
    logger.info('[Audio] whisper=%s timings=%s rss=%s', settings.whisper_model_size, timings, mem)

    return {
        'transcript': str(result.get('text') or '').strip(),
        'language': str(result.get('language') or 'unknown'),
        'segments': segments,
        'timings': timings,
        'memoryTelemetry': mem,
    }


def extract_video_audio_track(
    raw_bytes: bytes,
    suffix: str = '.mp4',
    *,
    progress_cb: Callable[[str], None] | None = None,
) -> dict[str, Any] | None:
    """
    Attempt Whisper transcription on a video file's audio track after vision stages complete.
    Returns None cleanly if the clip has no audio stream.
    """
    try:
        res = transcribe_audio_bytes(raw_bytes, suffix=suffix, progress_cb=progress_cb)
        if not res['transcript']:
            return None
        return res
    except (AudioDecodeError, AudioDependencyError):
        return None
