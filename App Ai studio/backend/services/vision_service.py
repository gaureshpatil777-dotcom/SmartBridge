"""Computer vision pipeline powered by OpenCV, PyTorch, RT-DETR, and BLIP."""

from __future__ import annotations

from dataclasses import dataclass
import importlib.util
import os
import sys
import tempfile
import threading
from typing import Any

from backend.config import settings


class VisionDependencyError(RuntimeError):
    """Raised when required CV libraries (OpenCV, PyTorch, Transformers, Pillow) are missing."""


class VisionProcessingError(RuntimeError):
    """Raised when image or video decoding/inference fails."""


@dataclass
class _VisionModels:
    device: str
    rtdetr_processor: Any
    rtdetr_model: Any
    blip_processor: Any
    blip_model: Any


_vision_lock = threading.Lock()
_cached_models: _VisionModels | None = None


def _module_exists(name: str) -> bool:
    return importlib.util.find_spec(name) is not None


def get_vision_status() -> dict[str, Any]:
    """
    Inspect installation and in-memory load status for OpenCV, PyTorch, RT-DETR, and BLIP
    without importing heavy ML libraries during /api/health checks.
    """
    torch_available = _module_exists('torch')
    if _cached_models is not None:
        device = _cached_models.device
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
        'pytorch': {'available': torch_available, 'device': device},
        'rtdetr': {
            'available': torch_available and transformers_available and pillow_available,
            'loaded': _cached_models is not None,
            'modelId': settings.rtdetr_model_id,
        },
        'blip': {
            'available': torch_available and transformers_available and pillow_available,
            'loaded': _cached_models is not None,
            'modelId': settings.blip_model_id,
        },
    }


def _load_vision_models() -> _VisionModels:
    """Thread-safe lazy loader for PyTorch RT-DETR and BLIP weights."""
    global _cached_models
    if _cached_models is not None:
        return _cached_models

    with _vision_lock:
        if _cached_models is not None:
            return _cached_models
        try:
            import torch
            from transformers import (
                BlipForConditionalGeneration,
                BlipProcessor,
                RTDetrForObjectDetection,
                RTDetrImageProcessor,
            )
        except ImportError as exc:
            raise VisionDependencyError(
                'Vision dependencies (torch, transformers, pillow) are not installed. '
                'Run: pip install -r backend/requirements.txt'
            ) from exc

        device = 'cuda' if torch.cuda.is_available() else 'cpu'
        rtdetr_processor = RTDetrImageProcessor.from_pretrained(settings.rtdetr_model_id)
        rtdetr_model = RTDetrForObjectDetection.from_pretrained(settings.rtdetr_model_id).to(device).eval()
        blip_processor = BlipProcessor.from_pretrained(settings.blip_model_id)
        blip_model = BlipForConditionalGeneration.from_pretrained(settings.blip_model_id).to(device).eval()

        _cached_models = _VisionModels(
            device=device,
            rtdetr_processor=rtdetr_processor,
            rtdetr_model=rtdetr_model,
            blip_processor=blip_processor,
            blip_model=blip_model,
        )
        return _cached_models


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


def analyze_bgr_frame(
    bgr_frame: Any,
    *,
    timestamp_sec: float = 0.0,
    det_start_index: int = 0,
) -> dict[str, Any]:
    """Run OpenCV telemetry + PyTorch RT-DETR object detection + BLIP captioning on a BGR frame."""
    cv2, _, Image = _import_cv2_and_pil()
    import torch

    models = _load_vision_models()
    metrics = compute_opencv_metrics(bgr_frame)

    rgb_frame = cv2.cvtColor(bgr_frame, cv2.COLOR_BGR2RGB)
    pil_image = Image.fromarray(rgb_frame)
    img_w, img_h = pil_image.size

    # RT-DETR Object Detection
    rtdetr_inputs = models.rtdetr_processor(images=pil_image, return_tensors='pt').to(models.device)
    with torch.no_grad():
        rtdetr_outputs = models.rtdetr_model(**rtdetr_inputs)

    target_sizes = torch.tensor([[img_h, img_w]], device=models.device)
    processed = models.rtdetr_processor.post_process_object_detection(
        rtdetr_outputs,
        target_sizes=target_sizes,
        threshold=settings.detection_threshold,
    )[0]

    detections: list[dict[str, Any]] = []
    scores = processed['scores'].tolist()
    labels = processed['labels'].tolist()
    boxes = processed['boxes'].tolist()

    for idx, (score, label_id, box) in enumerate(zip(scores, labels, boxes)):
        xmin, ymin, xmax, ymax = [float(v) for v in box]
        norm_ymin = max(0, min(1000, round((ymin / max(1, img_h)) * 1000)))
        norm_xmin = max(0, min(1000, round((xmin / max(1, img_w)) * 1000)))
        norm_ymax = max(0, min(1000, round((ymax / max(1, img_h)) * 1000)))
        norm_xmax = max(0, min(1000, round((xmax / max(1, img_w)) * 1000)))
        if norm_ymax <= norm_ymin or norm_xmax <= norm_xmin:
            continue

        raw_label = str(models.rtdetr_model.config.id2label.get(int(label_id), f'class_{int(label_id)}'))
        detections.append({
            'detIndex': det_start_index + len(detections),
            'rawLabel': raw_label,
            'category': _category_for_label(raw_label),
            'confidence': round(float(score), 4),
            'timestampOffsetSeconds': round(float(timestamp_sec), 2),
            'bbox': [norm_ymin, norm_xmin, norm_ymax, norm_xmax],
        })

    # BLIP Image Captioning
    blip_inputs = models.blip_processor(images=pil_image, return_tensors='pt').to(models.device)
    with torch.no_grad():
        blip_tokens = models.blip_model.generate(**blip_inputs, max_new_tokens=60)
    caption = models.blip_processor.decode(blip_tokens[0], skip_special_tokens=True).strip()

    return {
        'timestampOffsetSeconds': round(float(timestamp_sec), 2),
        'opencvMetrics': metrics,
        'blipCaption': caption,
        'detections': detections,
    }


def analyze_image_bytes(raw_bytes: bytes) -> dict[str, Any]:
    """Decode encoded image bytes via OpenCV and run RT-DETR + BLIP analysis."""
    cv2, np, _ = _import_cv2_and_pil()
    arr = np.frombuffer(raw_bytes, dtype=np.uint8)
    bgr_frame = cv2.imdecode(arr, cv2.IMREAD_COLOR)
    if bgr_frame is None:
        raise VisionProcessingError('OpenCV could not decode the provided image file.')

    frame_report = analyze_bgr_frame(bgr_frame, timestamp_sec=0.0, det_start_index=0)
    return {
        'frames': [frame_report],
        'durationSeconds': 0.0,
        'device': _load_vision_models().device,
    }


def analyze_video_bytes(raw_bytes: bytes, suffix: str = '.mp4') -> dict[str, Any]:
    """
    Extract keyframes from video bytes using OpenCV (motion-aware + evenly distributed)
    and analyze each sampled keyframe with PyTorch RT-DETR and BLIP.
    """
    cv2, np, _ = _import_cv2_and_pil()
    safe_suffix = suffix if suffix.startswith('.') else f'.{suffix}'
    tmp_path = None
    cap = None

    try:
        with tempfile.NamedTemporaryFile(suffix=safe_suffix or '.mp4', delete=False) as tmp:
            tmp.write(raw_bytes)
            tmp_path = tmp.name

        cap = cv2.VideoCapture(tmp_path)
        if not cap.isOpened():
            raise VisionProcessingError('OpenCV VideoCapture failed to open the video stream.')

        fps = float(cap.get(cv2.CAP_PROP_FPS) or 0.0)
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        sampled_frames: list[tuple[float, Any]] = []

        if total_frames > 0 and fps > 0:
            duration_sec = total_frames / fps
            target_count = min(settings.max_video_frames, max(1, total_frames))
            # Inspect slightly denser candidates with OpenCV motion diff, keeping top keyframes across slots.
            candidate_count = min(total_frames, max(target_count, target_count * 2))
            step = max(1, total_frames // candidate_count)
            candidates: list[tuple[float, float, Any]] = []
            prev_gray = None

            for f_idx in range(0, total_frames, step):
                cap.set(cv2.CAP_PROP_POS_FRAMES, f_idx)
                ok, frame = cap.read()
                if not ok or frame is None:
                    continue
                gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
                motion_score = float(np.mean(cv2.absdiff(prev_gray, gray))) if prev_gray is not None else 0.0
                prev_gray = gray
                ts_sec = f_idx / fps
                candidates.append((ts_sec, motion_score, frame))

            if len(candidates) <= target_count:
                sampled_frames = [(ts, frm) for ts, _, frm in candidates]
            else:
                # Divide timeline into buckets and pick the highest-motion frame per bucket.
                bucket_size = len(candidates) / float(target_count)
                for b in range(target_count):
                    start = int(b * bucket_size)
                    end = max(start + 1, int((b + 1) * bucket_size))
                    best = max(candidates[start:end], key=lambda item: item[1])
                    sampled_frames.append((best[0], best[2]))
        else:
            # Sequential read fallback for containers lacking header frame counts.
            idx = 0
            all_seq: list[tuple[float, Any]] = []
            while True:
                ok, frame = cap.read()
                if not ok or frame is None:
                    break
                ts_msec = float(cap.get(cv2.CAP_PROP_POS_MSEC) or 0.0)
                ts_sec = ts_msec / 1000.0 if ts_msec > 0 else (idx / (fps if fps > 0 else 25.0))
                if idx % 15 == 0:
                    all_seq.append((ts_sec, frame))
                idx += 1
            duration_sec = all_seq[-1][0] if all_seq else 0.0
            if len(all_seq) <= settings.max_video_frames:
                sampled_frames = all_seq
            else:
                step = len(all_seq) / float(settings.max_video_frames)
                sampled_frames = [all_seq[int(i * step)] for i in range(settings.max_video_frames)]

        if not sampled_frames:
            raise VisionProcessingError('No decodable video frames were found in the uploaded file.')

        frame_reports: list[dict[str, Any]] = []
        det_counter = 0
        for ts_sec, bgr in sampled_frames:
            report = analyze_bgr_frame(bgr, timestamp_sec=ts_sec, det_start_index=det_counter)
            det_counter += len(report['detections'])
            frame_reports.append(report)

        return {
            'frames': frame_reports,
            'durationSeconds': round(float(duration_sec), 2),
            'device': _load_vision_models().device,
        }
    finally:
        if cap is not None:
            cap.release()
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
