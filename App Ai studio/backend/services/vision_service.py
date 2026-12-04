"""Computer vision pipeline powered by OpenCV, PyTorch, RT-DETR, and BLIP with sequential low-RAM lifecycle."""

from __future__ import annotations

from dataclasses import dataclass
import importlib.util
import logging
import os
import sys
import tempfile
import threading
import time
from typing import Any, Callable

from backend.config import settings
from backend.services.memory_utils import get_process_rss_mb, release_memory

logger = logging.getLogger('crimevision.vision')


class VisionDependencyError(RuntimeError):
    """Raised when required CV libraries (OpenCV, PyTorch, Transformers, Pillow) are missing."""


class VisionProcessingError(RuntimeError):
    """Raised when image or video decoding/inference fails."""


@dataclass
class _RtDetrBundle:
    device: str
    processor: Any
    model: Any


@dataclass
class _BlipBundle:
    device: str
    processor: Any
    model: Any


_rtdetr_lock = threading.Lock()
_blip_lock = threading.Lock()
_torch_threads_lock = threading.Lock()
_rtdetr_cache: _RtDetrBundle | None = None
_blip_cache: _BlipBundle | None = None
_torch_threads_configured = False


def _module_exists(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def _configure_torch_threads(torch_mod: Any) -> None:
    global _torch_threads_configured
    if _torch_threads_configured:
        return
    with _torch_threads_lock:
        if _torch_threads_configured:
            return
        try:
            torch_mod.set_num_threads(settings.torch_num_threads)
            torch_mod.set_num_interop_threads(1)
        except Exception:
            pass
        _torch_threads_configured = True


def unload_vision_models() -> int:
    """Explicitly release cached RT-DETR and BLIP models and trim C heap arenas."""
    global _rtdetr_cache, _blip_cache
    with _rtdetr_lock:
        _rtdetr_cache = None
    with _blip_lock:
        _blip_cache = None
    return release_memory()


def get_vision_status() -> dict[str, Any]:
    """
    Inspect installation and in-memory load status for OpenCV, PyTorch, RT-DETR, and BLIP
    without importing heavy ML libraries during /api/health checks.
    """
    torch_available = _module_exists('torch')
    if _rtdetr_cache is not None:
        device = _rtdetr_cache.device
    elif _blip_cache is not None:
        device = _blip_cache.device
    elif 'torch' in sys.modules:
        try:
            device = 'cuda' if sys.modules['torch'].cuda.is_available() else 'cpu'
        except Exception:
            device = 'cpu'
    else:
        device = 'cpu (lazy)'

    transformers_available = _module_exists('transformers')
    pillow_available = _module_exists('PIL')
    opencv_available = _module_exists('cv2')

    return {
        'opencv': {'available': opencv_available},
        'pytorch': {
            'available': torch_available,
            'device': device,
            'numThreads': settings.torch_num_threads,
        },
        'rtdetr': {
            'available': torch_available and transformers_available and pillow_available,
            'loaded': _rtdetr_cache is not None,
            'modelId': settings.rtdetr_model_id,
        },
        'blip': {
            'available': torch_available and transformers_available and pillow_available,
            'loaded': _blip_cache is not None,
            'enabled': settings.allow_blip,
            'modelId': settings.blip_model_id,
        },
    }


def _import_cv2_and_pil():
    try:
        import cv2
        import numpy as np
        from PIL import Image
        return cv2, np, Image
    except ImportError as exc:
        raise VisionDependencyError(
            'OpenCV, NumPy, or Pillow is not installed. Run: pip install -r backend/requirements.txt'
        ) from exc


def _load_rtdetr() -> tuple[_RtDetrBundle, int]:
    """Load RT-DETR processor and model lazily, returning bundle + elapsed load ms."""
    global _rtdetr_cache
    if _rtdetr_cache is not None:
        return _rtdetr_cache, 0

    t0 = time.perf_counter()
    with _rtdetr_lock:
        if _rtdetr_cache is not None:
            return _rtdetr_cache, 0
        try:
            import torch
            from transformers import RTDetrForObjectDetection, RTDetrImageProcessor
        except ImportError as exc:
            raise VisionDependencyError(
                'Vision dependencies (torch, transformers, pillow) are not installed.'
            ) from exc

        _configure_torch_threads(torch)
        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        processor = RTDetrImageProcessor.from_pretrained(settings.rtdetr_model_id)
        try:
            model = RTDetrForObjectDetection.from_pretrained(
                settings.rtdetr_model_id, low_cpu_mem_usage=True
            )
        except Exception:
            model = RTDetrForObjectDetection.from_pretrained(settings.rtdetr_model_id)
        model = model.to(device).eval()

        bundle = _RtDetrBundle(device=device, processor=processor, model=model)
        _rtdetr_cache = bundle
        return bundle, round((time.perf_counter() - t0) * 1000)


def _load_blip() -> tuple[_BlipBundle, int]:
    """Load BLIP processor and model lazily, returning bundle + elapsed load ms."""
    global _blip_cache
    if _blip_cache is not None:
        return _blip_cache, 0

    t0 = time.perf_counter()
    with _blip_lock:
        if _blip_cache is not None:
            return _blip_cache, 0
        try:
            import torch
            from transformers import BlipForConditionalGeneration, BlipProcessor
        except ImportError as exc:
            raise VisionDependencyError(
                'Vision dependencies (torch, transformers, pillow) are not installed.'
            ) from exc

        _configure_torch_threads(torch)
        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        processor = BlipProcessor.from_pretrained(settings.blip_model_id)
        try:
            model = BlipForConditionalGeneration.from_pretrained(
                settings.blip_model_id, low_cpu_mem_usage=True
            )
        except Exception:
            model = BlipForConditionalGeneration.from_pretrained(settings.blip_model_id)
        model = model.to(device).eval()

        bundle = _BlipBundle(device=device, processor=processor, model=model)
        _blip_cache = bundle
        return bundle, round((time.perf_counter() - t0) * 1000)


def _downscale_bgr(bgr_frame: Any, max_dim: int) -> Any:
    cv2, _, _ = _import_cv2_and_pil()
    h, w = bgr_frame.shape[:2]
    longest = max(h, w)
    if longest <= max_dim or longest <= 0:
        return bgr_frame
    scale = max_dim / float(longest)
    new_w = max(1, int(round(w * scale)))
    new_h = max(1, int(round(h * scale)))
    return cv2.resize(bgr_frame, (new_w, new_h), interpolation=cv2.INTER_AREA)


def compute_opencv_metrics(bgr_frame: Any) -> dict[str, Any]:
    """Compute objective OpenCV forensic frame quality and exposure metrics."""
    cv2, np, _ = _import_cv2_and_pil()
    height, width = bgr_frame.shape[:2]
    gray = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2GRAY)
    mean_luminance = float(np.mean(gray))
    laplacian_var = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    edges = cv2.Canny(gray, 80, 160)
    edge_density = float(np.count_nonzero(edges)) / float(max(1, width * height))

    return {
        'width': int(width),
        'height': int(height),
        'meanLuminance': round(mean_luminance, 1),
        'sharpnessLaplacianVar': round(laplacian_var, 1),
        'edgeDensityRatio': round(edge_density, 4),
        'lowLightWarning': mean_luminance < 55.0,
        'motionBlurWarning': laplacian_var < 60.0,
    }


def _category_for_label(raw_label: str) -> str:
    lower = raw_label.lower()
    if lower == 'person':
        return 'Person Detection'
    if lower in {'car', 'truck', 'bus', 'motorcycle', 'bicycle', 'train', 'boat'}:
        return 'Vehicle Detection'
    if lower in {'knife', 'scissors', 'baseball bat', 'backpack', 'handbag', 'suitcase', 'cell phone', 'laptop'}:
        return 'Object & Gear Detection'
    return 'Object Detection'


def _run_visual_stages(
    sampled_frames: list[tuple[float, Any]],
    *,
    duration_sec: float,
    progress_cb: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """
    Execute OpenCV metrics, RT-DETR detection, and optional BLIP captioning sequentially
    across sampled frames so peak container RSS stays tightly bounded.
    """
    cv2, _, Image = _import_cv2_and_pil()
    import torch

    timings: dict[str, int] = {
        'rtdetrLoadMs': 0,
        'rtdetrInferMs': 0,
        'blipLoadMs': 0,
        'blipInferMs': 0,
    }
    mem_telemetry: dict[str, int] = {
        'rssStartMb': get_process_rss_mb(),
        'rssAfterRtdetrMb': 0,
        'rssAfterRtdetrCleanupMb': 0,
        'rssAfterBlipMb': 0,
        'rssEndMb': 0,
    }

    # Ensure Whisper isn't occupying RAM concurrently on constrained hosts.
    if settings.sequential_models:
        from backend.services.audio_service import unload_whisper_model
        unload_whisper_model()

    # Convert BGR frames to compact RGB PIL Images once and compute OpenCV metrics immediately.
    prepared: list[tuple[float, dict[str, Any], Any]] = []
    for ts_sec, bgr in sampled_frames:
        metrics = compute_opencv_metrics(bgr)
        rgb = cv2.cvtColor(bgr, cv2.COLOR_BGR2RGB)
        prepared.append((ts_sec, metrics, Image.fromarray(rgb)))
    sampled_frames.clear()

    # --- Stage 1: RT-DETR Object Detection ---
    if progress_cb:
        progress_cb(f'Loading & running RT-DETR ({settings.rtdetr_model_id})...')

    rtdetr_bundle, rtdetr_load_ms = _load_rtdetr()
    timings['rtdetrLoadMs'] = rtdetr_load_ms
    device = rtdetr_bundle.device

    frame_reports: list[dict[str, Any]] = []
    det_counter = 0
    t_det0 = time.perf_counter()

    with torch.inference_mode():
        for ts_sec, metrics, pil_image in prepared:
            img_w, img_h = pil_image.size
            inputs = rtdetr_bundle.processor(images=pil_image, return_tensors='pt').to(device)
            outputs = rtdetr_bundle.model(**inputs)
            target_sizes = torch.tensor([[img_h, img_w]], device=device)
            processed = rtdetr_bundle.processor.post_process_object_detection(
                outputs,
                target_sizes=target_sizes,
                threshold=settings.detection_threshold,
            )[0]

            detections: list[dict[str, Any]] = []
            for score, label_id, box in zip(
                processed['scores'].tolist(),
                processed['labels'].tolist(),
                processed['boxes'].tolist(),
            ):
                xmin, ymin, xmax, ymax = [float(v) for v in box]
                norm_ymin = max(0, min(1000, round((ymin / max(1, img_h)) * 1000)))
                norm_xmin = max(0, min(1000, round((xmin / max(1, img_w)) * 1000)))
                norm_ymax = max(0, min(1000, round((ymax / max(1, img_h)) * 1000)))
                norm_xmax = max(0, min(1000, round((xmax / max(1, img_w)) * 1000)))
                if norm_ymax <= norm_ymin or norm_xmax <= norm_xmin:
                    continue

                raw_label = str(
                    rtdetr_bundle.model.config.id2label.get(int(label_id), f'class_{int(label_id)}')
                )
                detections.append({
                    'detIndex': det_counter + len(detections),
                    'rawLabel': raw_label,
                    'category': _category_for_label(raw_label),
                    'confidence': round(float(score), 4),
                    'timestampOffsetSeconds': round(float(ts_sec), 2),
                    'bbox': [norm_ymin, norm_xmin, norm_ymax, norm_xmax],
                })

            det_counter += len(detections)
            frame_reports.append({
                'timestampOffsetSeconds': round(float(ts_sec), 2),
                'opencvMetrics': metrics,
                'blipCaption': None,
                'detections': detections,
            })

    timings['rtdetrInferMs'] = round((time.perf_counter() - t_det0) * 1000)
    mem_telemetry['rssAfterRtdetrMb'] = get_process_rss_mb()

    if settings.sequential_models:
        global _rtdetr_cache
        with _rtdetr_lock:
            _rtdetr_cache = None
        del rtdetr_bundle
        mem_telemetry['rssAfterRtdetrCleanupMb'] = release_memory()

    # --- Stage 2: BLIP Image Captioning (memory-guarded on 512 MB cgroups) ---
    blip_status = 'completed'
    if not settings.allow_blip:
        limit_str = f'{settings.container_memory_limit_mb} MB' if settings.container_memory_limit_mb else 'low-memory mode'
        blip_status = (
            f'skipped_insufficient_ram ({settings.blip_model_id} requires ~944 MB weights, '
            f'exceeding container limit {limit_str})'
        )
        logger.warning('[Vision] %s', blip_status)
    else:
        if progress_cb:
            progress_cb(f'Loading & running BLIP ({settings.blip_model_id})...')
        blip_bundle, blip_load_ms = _load_blip()
        timings['blipLoadMs'] = blip_load_ms
        t_blip0 = time.perf_counter()

        with torch.inference_mode():
            for idx, (_, _, pil_image) in enumerate(prepared):
                inputs = blip_bundle.processor(images=pil_image, return_tensors='pt').to(blip_bundle.device)
                tokens = blip_bundle.model.generate(**inputs, max_new_tokens=48)
                caption = blip_bundle.processor.decode(tokens[0], skip_special_tokens=True).strip()
                frame_reports[idx]['blipCaption'] = caption

        timings['blipInferMs'] = round((time.perf_counter() - t_blip0) * 1000)
        mem_telemetry['rssAfterBlipMb'] = get_process_rss_mb()

        if settings.sequential_models:
            global _blip_cache
            with _blip_lock:
                _blip_cache = None
            del blip_bundle
            release_memory()

    prepared.clear()
    mem_telemetry['rssEndMb'] = release_memory()

    logger.info(
        '[Vision] frames=%d dets=%d blip=%s timings=%s rss=%s',
        len(frame_reports),
        det_counter,
        blip_status,
        timings,
        mem_telemetry,
    )

    return {
        'frames': frame_reports,
        'durationSeconds': round(float(duration_sec), 2),
        'device': device,
        'blipStatus': blip_status,
        'timings': timings,
        'memoryTelemetry': mem_telemetry,
    }


def analyze_image_bytes(
    raw_bytes: bytes,
    *,
    progress_cb: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """Decode encoded image bytes via OpenCV, downscale safely, and run RT-DETR + BLIP."""
    cv2, np, _ = _import_cv2_and_pil()
    t0 = time.perf_counter()
    if progress_cb:
        progress_cb('Decoding & scaling image with OpenCV...')

    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    bgr_frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr_frame is None:
        raise VisionProcessingError('OpenCV could not decode the provided image file.')

    bgr_scaled = _downscale_bgr(bgr_frame, settings.max_image_dim)
    preprocess_ms = round((time.perf_counter() - t0) * 1000)

    res = _run_visual_stages([(0.0, bgr_scaled)], duration_sec=0.0, progress_cb=progress_cb)
    res['timings']['preprocessMs'] = preprocess_ms
    return res


def analyze_video_bytes(
    raw_bytes: bytes,
    suffix: str = '.mp4',
    *,
    progress_cb: Callable[[str], None] | None = None,
) -> dict[str, Any]:
    """
    Scan video stream using low-resolution grayscale motion differencing (streaming zero-buffer),
    decode only selected keyframes at bounded resolution, release capture immediately, then run ML.
    """
    cv2, np, _ = _import_cv2_and_pil()
    t0 = time.perf_counter()
    if progress_cb:
        progress_cb('Extracting motion keyframes with OpenCV...')

    safe_suffix = suffix if suffix.startswith('.') else f'.{suffix}'
    tmp_path = None
    cap = None
    sampled_frames: list[tuple[float, Any]] = []

    try:
        with tempfile.NamedTemporaryFile(suffix=safe_suffix or '.mp4', delete=False) as tmp:
            tmp.write(raw_bytes)
            tmp_path = tmp.name

        cap = cv2.VideoCapture(tmp_path)
        if not cap.isOpened():
            raise VisionProcessingError('OpenCV VideoCapture failed to open the video stream.')

        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)

        if total_frames > 0 and fps > 0:
            duration_sec = total_frames / fps
            target_count = min(settings.max_video_frames, max(1, total_frames))
            candidate_count = min(total_frames, max(target_count, target_count * 2))
            step = max(1, total_frames // candidate_count)

            # First pass: score motion on 320px grayscale thumbnails without retaining full frames.
            scored_indices: list[tuple[int, float, float]] = []
            prev_small = None
            for f_idx in range(0, total_frames, step):
                cap.set(cv2.CAP_PROP_POS_FRAMES, f_idx)
                ok, frame = cap.read()
                if not ok or frame is None:
                    continue
                small = cv2.resize(frame, (320, 180), interpolation=cv2.INTER_AREA)
                gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
                motion = float(np.mean(cv2.absdiff(prev_small, gray))) if prev_small is not None else 0.0
                prev_small = gray
                scored_indices.append((f_idx, f_idx / fps, motion))

            if len(scored_indices) <= target_count:
                chosen = scored_indices
            else:
                chosen = []
                bucket_size = len(scored_indices) / float(target_count)
                for b in range(target_count):
                    start = int(b * bucket_size)
                    end = max(start + 1, int((b + 1) * bucket_size))
                    chosen.append(max(scored_indices[start:end], key=lambda x: x[2]))

            for f_idx, ts_sec, _ in chosen:
                cap.set(cv2.CAP_PROP_POS_FRAMES, f_idx)
                ok, frame = cap.read()
                if ok and frame is not None:
                    sampled_frames.append((ts_sec, _downscale_bgr(frame, settings.max_image_dim)))
        else:
            # Sequential container fallback without holding all frames in RAM.
            idx = 0
            reservoir: list[tuple[float, Any]] = []
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                if idx % 15 == 0:
                    ts_msec = float(cap.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
                    ts_sec = ts_msec / 1000.0 if ts_msec > 0 else (idx / (fps if fps > 0 else 25.0))
                    scaled = _downscale_bgr(frame, settings.max_image_dim)
                    if len(reservoir) < settings.max_video_frames:
                        reservoir.append((ts_sec, scaled))
                    else:
                        # Replace uniform stride slot
                        slot = (idx // 15) % settings.max_video_frames
                        reservoir[slot] = (ts_sec, scaled)
                idx += 1
            duration_sec = reservoir[-1][0] if reservoir else 0.0
            sampled_frames = sorted(reservoir, key=lambda x: x[0])

        if not sampled_frames:
            raise VisionProcessingError('No decodable video frames were found in the uploaded file.')
    finally:
        if cap is not None:
            cap.release()
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass

    preprocess_ms = round((time.perf_counter() - t0) * 1000)
    res = _run_visual_stages(sampled_frames, duration_sec=duration_sec, progress_cb=progress_cb)
    res['timings']['preprocessMs'] = preprocess_ms
    return res
