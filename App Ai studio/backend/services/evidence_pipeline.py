"""Unified multimodal evidence pipeline orchestrating OpenCV, RT-DETR, BLIP, Whisper, and Groq LLM."""

from __future__ import annotations

import base64
import binascii
from datetime import datetime, timezone
import io
import mimetypes
import os
import re
from typing import Any

from backend.config import settings
from backend.services.audio_service import (
    AudioDecodeError,
    extract_video_transcript_best_effort,
    transcribe_audio_bytes,
)
from backend.services.groq_service import (
    analyze_document_forensics,
    synthesize_audio_forensics,
    synthesize_visual_forensics,
)
from backend.services.vision_service import analyze_image_bytes, analyze_video_bytes


class PayloadValidationError(ValueError):
    """Raised when request payload is incomplete or malformed."""


def decode_base64_payload(base64_data: str, declared_mime: str | None, file_name: str) -> tuple[bytes, str]:
    """Decode base64 or data-URI string into raw bytes and resolved MIME type."""
    match = re.match(r'^data:([^;]+);base64,(.+)$', base64_data.strip(), flags=re.IGNORECASE | re.DOTALL)
    header_mime = match.group(1).strip().lower() if match else None
    b64_body = match.group(2) if match else (base64_data.split(',', 1)[1] if ',' in base64_data else base64_data)

    try:
        raw_bytes = base64.b64decode(b64_body, validate=False)
    except (binascii.Error, ValueError) as exc:
        raise PayloadValidationError(f'Invalid base64 evidence payload: {exc}') from exc

    if not raw_bytes:
        raise PayloadValidationError('Decoded evidence payload is empty.')

    guessed_mime, _ = mimetypes.guess_type(file_name)
    cleaned_declared = (declared_mime or '').strip().lower()
    if cleaned_declared and cleaned_declared != 'application/octet-stream':
        resolved_mime = cleaned_declared
    elif header_mime and header_mime != 'application/octet-stream':
        resolved_mime = header_mime
    else:
        resolved_mime = guessed_mime or 'application/octet-stream'

    return raw_bytes, resolved_mime


def _extract_pdf_text(raw_bytes: bytes) -> str:
    """Extract text layer from PDF evidence using pypdf."""
    try:
        from pypdf import PdfReader
    except ImportError as exc:
        raise PayloadValidationError(
            'PDF parsing library "pypdf" is missing. Run: pip install -r backend/requirements.txt'
        ) from exc

    reader = PdfReader(io.BytesIO(raw_bytes))
    pages = [(page.extract_text() or '').strip() for page in reader.pages]
    combined = '\n\n'.join(p for p in pages if p)
    if not combined:
        raise PayloadValidationError(
            'No extractable text layer was found inside this PDF (it may contain scanned images without OCR).'
        )
    return combined


def _clamp_confidence(val: Any, default: float = 0.75) -> float:
    try:
        num = float(val)
    except (TypeError, ValueError):
        return default
    if num > 1.0:
        num /= 100.0
    return round(max(0.05, min(0.99, num)), 2)


def _merge_visual_detections_with_groq(
    *,
    frame_reports: list[dict[str, Any]],
    groq_result: dict[str, Any],
    default_engine: str,
    has_video_audio: bool = False,
) -> list[dict[str, Any]]:
    """
    Combine real RT-DETR detections (exact bboxes & confidences) with Groq forensic descriptions.
    Never invents localized bounding boxes that were not produced by RT-DETR.
    """
    notes_by_idx: dict[int, dict[str, Any]] = {}
    for note in groq_result.get('detectionNotes') or []:
        if isinstance(note, dict) and 'detIndex' in note:
            try:
                notes_by_idx[int(note['detIndex'])] = note
            except (TypeError, ValueError):
                continue

    observations: list[dict[str, Any]] = []
    for frame in frame_reports:
        caption = frame.get('blipCaption') or ''
        ts_sec = float(frame.get('timestampOffsetSeconds') or 0.0)

        for det in frame.get('detections') or []:
            det_idx = int(det['detIndex'])
            note = notes_by_idx.get(det_idx, {})
            label = str(note.get('forensicLabel') or f"Detected {det['rawLabel'].title()}")
            category = str(note.get('category') or det.get('category') or 'Object Detection')
            description = str(
                note.get('description')
                or (
                    f"RT-DETR detected \"{det['rawLabel']}\" ({round(det['confidence'] * 100)}% confidence)"
                    + (f' within scene described by BLIP as: "{caption}".' if caption else '.')
                )
            )
            observations.append({
                'label': label,
                'category': category,
                'confidence': _clamp_confidence(det.get('confidence'), 0.65),
                'description': description,
                'timestampOffsetSeconds': ts_sec,
                'bbox': det['bbox'],
                'modelEngine': f'RT-DETR + BLIP + Groq ({settings.groq_model})',
            })

    scene_obs = groq_result.get('sceneObservation')
    if isinstance(scene_obs, dict) and (scene_obs.get('label') or len(observations) == 0):
        # Include scene-level BLIP + OpenCV context finding (unlocalized: no fake bbox).
        fallback_caption = ' '.join(f.get('blipCaption', '') for f in frame_reports if f.get('blipCaption')).strip()
        observations.append({
            'label': str(scene_obs.get('label') or 'Scene Context & Quality Assessment'),
            'category': str(scene_obs.get('category') or 'Scene Context'),
            'confidence': _clamp_confidence(scene_obs.get('confidence'), 0.72),
            'description': str(
                scene_obs.get('description')
                or fallback_caption
                or f'OpenCV inspected frame metrics ({frame_reports[0]["opencvMetrics"]["width"]}x{frame_reports[0]["opencvMetrics"]["height"]}).'
            ),
            'timestampOffsetSeconds': float(scene_obs.get('timestampOffsetSeconds') or 0.0),
            'modelEngine': f'OpenCV + BLIP + Groq ({settings.groq_model})',
        })
    elif len(observations) == 0 and frame_reports:
        first_caption = frame_reports[0].get('blipCaption') or 'Scene inspected without above-threshold RT-DETR objects.'
        observations.append({
            'label': 'BLIP Visual Scene Observation',
            'category': 'Scene Context',
            'confidence': 0.7,
            'description': f'BLIP scene caption: "{first_caption}". No RT-DETR objects exceeded confidence threshold {settings.detection_threshold}.',
            'timestampOffsetSeconds': float(frame_reports[0].get('timestampOffsetSeconds') or 0.0),
            'modelEngine': default_engine,
        })

    audio_obs = groq_result.get('audioObservation')
    if has_video_audio and isinstance(audio_obs, dict) and audio_obs.get('label'):
        observations.append({
            'label': str(audio_obs.get('label')),
            'category': str(audio_obs.get('category') or 'Audio Transcript Event'),
            'confidence': _clamp_confidence(audio_obs.get('confidence'), 0.8),
            'description': str(audio_obs.get('description') or ''),
            'timestampOffsetSeconds': max(0.0, float(audio_obs.get('timestampOffsetSeconds') or 0.0)),
            'modelEngine': f'Whisper ({settings.whisper_model_size}) + Groq ({settings.groq_model})',
        })

    return observations


def run_evidence_analysis(payload: dict[str, Any]) -> dict[str, Any]:
    """Dispatch exhibit payload to the mandatory PS AI stack based on resolved MIME and modality."""
    file_name = str(payload.get('fileName') or '').strip()
    modality = str(payload.get('modality') or '').strip()
    declared_mime = str(payload.get('mimeType') or '').strip().lower()
    base64_data = payload.get('base64Data')
    text_snippet = str(payload.get('textSnippet') or '').strip()
    prompt_focus = str(payload.get('promptFocus') or '').strip()

    if not file_name or (not base64_data and not text_snippet):
        raise PayloadValidationError('Evidence file content or text snippet is required for analysis.')

    raw_bytes: bytes | None = None
    resolved_mime = declared_mime or (mimetypes.guess_type(file_name)[0] or 'text/plain')
    if isinstance(base64_data, str) and base64_data.strip():
        raw_bytes, resolved_mime = decode_base64_payload(base64_data, declared_mime, file_name)

    _, ext = os.path.splitext(file_name)
    suffix = ext or '.bin'
    analyzed_at = datetime.now(timezone.utc).isoformat()

    # 1. Image bytes (including keyframe images like EV-9041)
    if raw_bytes is not None and resolved_mime.startswith('image/'):
        vision_res = analyze_image_bytes(raw_bytes)
        groq_res = synthesize_visual_forensics(
            file_name=file_name,
            modality=modality or 'Image',
            prompt_focus=prompt_focus,
            frame_reports=vision_res['frames'],
        )
        engine_tag = f'OpenCV + PyTorch (RT-DETR, BLIP) + Groq ({settings.groq_model})'
        observations = _merge_visual_detections_with_groq(
            frame_reports=vision_res['frames'],
            groq_result=groq_res,
            default_engine=engine_tag,
            has_video_audio=bool(video_transcript),
        )
        return {
            'model': engine_tag,
            'analyzedAt': analyzed_at,
            'summary': str(groq_res.get('summary') or vision_res['frames'][0].get('blipCaption') or ''),
            'observations': observations,
            'pipelineDetails': {
                'device': vision_res['device'],
                'rtdetrModel': settings.rtdetr_model_id,
                'blipModel': settings.blip_model_id,
                'groqModel': settings.groq_model,
                'opencvMetrics': vision_res['frames'][0].get('opencvMetrics'),
            },
        }

    # 2. Video bytes (OpenCV keyframe extraction + RT-DETR + BLIP + optional Whisper audio)
    if raw_bytes is not None and resolved_mime.startswith('video/'):
        vision_res = analyze_video_bytes(raw_bytes, suffix=suffix if ext else '.mp4')
        video_transcript = extract_video_transcript_best_effort(raw_bytes, suffix=suffix if ext else '.mp4')
        groq_res = synthesize_visual_forensics(
            file_name=file_name,
            modality=modality or 'CCTV Video',
            prompt_focus=prompt_focus,
            frame_reports=vision_res['frames'],
            video_transcript=video_transcript,
        )
        engine_tag = f'OpenCV + PyTorch (RT-DETR, BLIP' + (', Whisper' if video_transcript else '') + f') + Groq ({settings.groq_model})'
        observations = _merge_visual_detections_with_groq(
            frame_reports=vision_res['frames'],
            groq_result=groq_res,
            default_engine=engine_tag,
            has_video_audio=bool(video_transcript),
        )
        return {
            'model': engine_tag,
            'analyzedAt': analyzed_at,
            'summary': str(groq_res.get('summary') or ''),
            'transcript': video_transcript or None,
            'observations': observations,
            'pipelineDetails': {
                'device': vision_res['device'],
                'framesSampled': len(vision_res['frames']),
                'durationSeconds': vision_res['durationSeconds'],
                'rtdetrModel': settings.rtdetr_model_id,
                'blipModel': settings.blip_model_id,
                'whisperModel': settings.whisper_model_size if video_transcript else None,
                'groqModel': settings.groq_model,
            },
        }

    # 3. Audio exhibit (Whisper ASR -> Groq LLM, or pre-existing transcript -> Groq LLM)
    if resolved_mime.startswith('audio/') or modality == 'Audio':
        transcript = text_snippet
        segments: list[dict[str, Any]] = []
        used_whisper = False

        if raw_bytes is not None:
            try:
                whisper_res = transcribe_audio_bytes(raw_bytes, suffix=suffix if ext else '.wav')
                transcript = whisper_res['transcript']
                segments = whisper_res['segments']
                used_whisper = True
            except AudioDecodeError:
                if not text_snippet:
                    raise

        if not transcript:
            return {
                'model': f'Whisper ({settings.whisper_model_size}) + Groq ({settings.groq_model})',
                'analyzedAt': analyzed_at,
                'summary': 'Whisper detected no audible speech segments in this audio recording.',
                'transcript': '',
                'observations': [],
            }

        groq_res = synthesize_audio_forensics(
            file_name=file_name,
            prompt_focus=prompt_focus,
            transcript=transcript,
            segments=segments,
        )
        engine_tag = (
            f'Whisper ({settings.whisper_model_size}) + Groq ({settings.groq_model})'
            if used_whisper
            else f'Groq ({settings.groq_model})'
        )
        raw_obs = groq_res.get('observations') or []
        observations = [
            {
                'label': str(o.get('label') or 'Audio Transcript Observation'),
                'category': str(o.get('category') or 'Audio Transcript Event'),
                'confidence': _clamp_confidence(o.get('confidence'), 0.85),
                'description': str(o.get('description') or ''),
                'timestampOffsetSeconds': max(0.0, float(o.get('timestampOffsetSeconds') or 0.0)),
                'modelEngine': engine_tag,
            }
            for o in raw_obs
            if isinstance(o, dict)
        ]
        return {
            'model': engine_tag,
            'analyzedAt': analyzed_at,
            'summary': str(groq_res.get('summary') or ''),
            'transcript': transcript,
            'observations': observations,
        }

    # 4. PDF, Text Documents, CSV, Device Logs -> Groq LLM
    document_text = text_snippet
    if raw_bytes is not None:
        if resolved_mime == 'application/pdf' or suffix.lower() == '.pdf':
            document_text = _extract_pdf_text(raw_bytes)
        elif not document_text:
            document_text = raw_bytes.decode('utf-8', errors='replace')

    if not document_text.strip():
        raise PayloadValidationError('No readable text content was available for document/log analysis.')

    groq_res = analyze_document_forensics(
        file_name=file_name,
        modality=modality or 'Document',
        text_content=document_text,
        prompt_focus=prompt_focus,
    )
    engine_tag = f'Groq ({settings.groq_model})'
    observations = [
        {
            'label': str(o.get('label') or 'Document Observation'),
            'category': str(o.get('category') or 'Document Finding'),
            'confidence': _clamp_confidence(o.get('confidence'), 0.85),
            'description': str(o.get('description') or ''),
            'timestampOffsetSeconds': max(0.0, float(o.get('timestampOffsetSeconds') or 0.0)),
            'modelEngine': engine_tag,
        }
        for o in (groq_res.get('observations') or [])
        if isinstance(o, dict)
    ]
    return {
        'model': engine_tag,
        'analyzedAt': analyzed_at,
        'summary': str(groq_res.get('summary') or ''),
        'observations': observations,
    }
