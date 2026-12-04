"""Groq LLM client service for forensic synthesis and grounded investigator queries."""

from __future__ import annotations

import importlib.util
import json
import re
from typing import Any

from backend.config import settings


class GroqConfigurationError(RuntimeError):
    """Raised when Groq SDK is missing or GROQ_API_KEY is not configured."""


class GroqInferenceError(RuntimeError):
    """Raised when Groq API returns an invalid or failed response."""


_VISUAL_SYNTHESIS_SCHEMA: dict[str, Any] = {
    'name': 'visual_forensic_synthesis',
    'strict': True,
    'schema': {
        'type': 'object',
        'properties': {
            'summary': {'type': 'string'},
            'detectionNotes': {
                'type': 'array',
                'items': {
                    'type': 'object',
                    'properties': {
                        'detIndex': {'type': 'integer'},
                        'forensicLabel': {'type': 'string'},
                        'category': {'type': 'string'},
                        'description': {'type': 'string'},
                    },
                    'required': ['detIndex', 'forensicLabel', 'category', 'description'],
                    'additionalProperties': False,
                },
            },
            'sceneObservation': {
                'anyOf': [
                    {
                        'type': 'object',
                        'properties': {
                            'label': {'type': 'string'},
                            'category': {'type': 'string'},
                            'confidence': {'type': 'number'},
                            'description': {'type': 'string'},
                            'timestampOffsetSeconds': {'type': 'number'},
                        },
                        'required': [
                            'label',
                            'category',
                            'confidence',
                            'description',
                            'timestampOffsetSeconds',
                        ],
                        'additionalProperties': False,
                    },
                    {'type': 'null'},
                ]
            },
            'audioObservation': {
                'anyOf': [
                    {
                        'type': 'object',
                        'properties': {
                            'label': {'type': 'string'},
                            'category': {'type': 'string'},
                            'confidence': {'type': 'number'},
                            'description': {'type': 'string'},
                            'timestampOffsetSeconds': {'type': 'number'},
                        },
                        'required': [
                            'label',
                            'category',
                            'confidence',
                            'description',
                            'timestampOffsetSeconds',
                        ],
                        'additionalProperties': False,
                    },
                    {'type': 'null'},
                ]
            },
        },
        'required': ['summary', 'detectionNotes', 'sceneObservation', 'audioObservation'],
        'additionalProperties': False,
    },
}

_OBS_LIST_SCHEMA_PROPS: dict[str, Any] = {
    'summary': {'type': 'string'},
    'observations': {
        'type': 'array',
        'items': {
            'type': 'object',
            'properties': {
                'label': {'type': 'string'},
                'category': {'type': 'string'},
                'confidence': {'type': 'number'},
                'description': {'type': 'string'},
                'timestampOffsetSeconds': {'type': 'number'},
            },
            'required': ['label', 'category', 'confidence', 'description', 'timestampOffsetSeconds'],
            'additionalProperties': False,
        },
    },
}

_AUDIO_SYNTHESIS_SCHEMA: dict[str, Any] = {
    'name': 'audio_forensic_synthesis',
    'strict': True,
    'schema': {
        'type': 'object',
        'properties': _OBS_LIST_SCHEMA_PROPS,
        'required': ['summary', 'observations'],
        'additionalProperties': False,
    },
}

_DOCUMENT_SYNTHESIS_SCHEMA: dict[str, Any] = {
    'name': 'document_forensic_synthesis',
    'strict': True,
    'schema': {
        'type': 'object',
        'properties': _OBS_LIST_SCHEMA_PROPS,
        'required': ['summary', 'observations'],
        'additionalProperties': False,
    },
}

_INVESTIGATOR_QUERY_SCHEMA: dict[str, Any] = {
    'name': 'investigator_query_response',
    'strict': True,
    'schema': {
        'type': 'object',
        'properties': {
            'answer': {'type': 'string'},
            'citedIds': {'type': 'array', 'items': {'type': 'string'}},
            'caveats': {'type': 'array', 'items': {'type': 'string'}},
        },
        'required': ['answer', 'citedIds', 'caveats'],
        'additionalProperties': False,
    },
}


def parse_model_json(raw_text: str) -> dict[str, Any]:
    """Strip optional markdown code fences and parse JSON response from Groq."""
    cleaned = raw_text.strip()
    cleaned = re.sub(r'^```(?:json)?\s*', '', cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r'\s*```$', '', cleaned).strip()
    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError as exc:
        raise GroqInferenceError(f'Groq returned non-JSON output: {exc}') from exc
    if not isinstance(parsed, dict):
        raise GroqInferenceError('Groq JSON response must be an object.')
    return parsed


def is_groq_sdk_available() -> bool:
    """Check whether the groq Python SDK is importable without triggering eager client imports."""
    return importlib.util.find_spec('groq') is not None


def _supports_strict_json_schema(model_id: str) -> bool:
    """Return True for Groq models documented to support strict Structured Outputs (json_schema)."""
    normalized = model_id.lower().strip()
    return (
        normalized.startswith('openai/gpt-oss-')
        or normalized.startswith('moonshotai/kimi-k2')
        or normalized.startswith('meta-llama/llama-4-')
    )


def _get_groq_client():
    """Instantiate a backend-only Groq client using GROQ_API_KEY."""
    if not settings.groq_configured:
        raise GroqConfigurationError(
            'Groq LLM integration is not configured. Set GROQ_API_KEY in the backend .env file or host environment.'
        )
    try:
        from groq import Groq
    except ImportError as exc:
        raise GroqConfigurationError(
            'Python package "groq" is not installed. Run: pip install -r backend/requirements.txt'
        ) from exc
    return Groq(
        api_key=settings.groq_api_key,
        timeout=settings.groq_timeout_sec,
        max_retries=1,
    )


def _chat_json(
    system_prompt: str,
    user_prompt: str,
    *,
    json_schema: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """
    Execute a structured JSON Groq chat completion call.
    Uses Structured Outputs (json_schema) on supported models such as openai/gpt-oss-120b,
    with automatic fallback to JSON Object Mode (json_object) for custom GROQ_MODEL overrides.
    """
    client = _get_groq_client()
    messages = [
        {'role': 'system', 'content': system_prompt},
        {'role': 'user', 'content': user_prompt},
    ]

    use_schema = json_schema is not None and _supports_strict_json_schema(settings.groq_model)
    response_format: dict[str, Any] = (
        {'type': 'json_schema', 'json_schema': json_schema}
        if use_schema
        else {'type': 'json_object'}
    )

    try:
        completion = client.chat.completions.create(
            model=settings.groq_model,
            messages=messages,
            temperature=0.1,
            response_format=response_format,  # type: ignore[arg-type]
        )
    except Exception as exc:
        err_text = str(exc)
        if use_schema and ('response_format' in err_text or 'json_schema' in err_text or '400' in err_text):
            try:
                completion = client.chat.completions.create(
                    model=settings.groq_model,
                    messages=messages,
                    temperature=0.1,
                    response_format={'type': 'json_object'},
                )
            except Exception as fallback_exc:
                raise GroqInferenceError(f'Groq API request failed: {fallback_exc}') from fallback_exc
        else:
            raise GroqInferenceError(f'Groq API request failed: {exc}') from exc

    content = completion.choices[0].message.content if completion.choices else ''
    if not content:
        raise GroqInferenceError('Empty response received from Groq LLM.')
    return parse_model_json(content)


def synthesize_visual_forensics(
    *,
    file_name: str,
    modality: str,
    prompt_focus: str,
    frame_reports: list[dict[str, Any]],
    video_transcript: str | None = None,
) -> dict[str, Any]:
    """
    Use Groq LLM to synthesize real OpenCV metrics, RT-DETR detections, and BLIP captions
    into concise forensic narrative while keeping real model coordinates and confidences intact.
    """
    system_prompt = (
        'You are the CrimeVision forensic synthesis engine. Output strict JSON only.\n'
        'You are given objective outputs produced by OpenCV, RT-DETR object detection, and BLIP image captioning'
        ' (plus optional Whisper audio transcript for video). Never invent objects, bounding boxes, timestamps, or causation.\n'
        'If videoAudioTranscript is null or empty, set audioObservation to null.\n'
        'Return a JSON object with keys: "summary" (string), "detectionNotes" (array of {detIndex, forensicLabel, category, description}), '
        '"sceneObservation" ({label, category, confidence, description, timestampOffsetSeconds} or null), '
        'and "audioObservation" ({label, category, confidence, description, timestampOffsetSeconds} or null).'
    )

    user_payload = {
        'fileName': file_name,
        'modality': modality,
        'analystFocus': prompt_focus or None,
        'frames': frame_reports,
        'videoAudioTranscript': video_transcript or None,
    }
    return _chat_json(
        system_prompt,
        json.dumps(user_payload, ensure_ascii=False),
        json_schema=_VISUAL_SYNTHESIS_SCHEMA,
    )


def synthesize_audio_forensics(
    *,
    file_name: str,
    prompt_focus: str,
    transcript: str,
    segments: list[dict[str, Any]],
) -> dict[str, Any]:
    """Analyze a verbatim Whisper transcript (or pre-extracted audio transcript) via Groq LLM."""
    system_prompt = (
        'You are the CrimeVision forensic audio analyst. Output strict JSON only.\n'
        'Analyze ONLY what appears in the provided transcript and timestamped segments. '
        'Do not fabricate spoken words or acoustic events.\n'
        'Return a JSON object with keys: "summary" (string) and "observations" '
        '(array of {label, category, confidence, description, timestampOffsetSeconds}).'
    )

    user_payload = {
        'fileName': file_name,
        'analystFocus': prompt_focus or None,
        'transcript': transcript[:24000],
        'segments': segments[:120],
    }
    return _chat_json(
        system_prompt,
        json.dumps(user_payload, ensure_ascii=False),
        json_schema=_AUDIO_SYNTHESIS_SCHEMA,
    )


def analyze_document_forensics(
    *,
    file_name: str,
    modality: str,
    text_content: str,
    prompt_focus: str,
) -> dict[str, Any]:
    """Analyze extracted PDF, CSV, or device log text via Groq LLM."""
    system_prompt = (
        'You are the CrimeVision forensic document & device log analyst. Output strict JSON only.\n'
        'Analyze ONLY facts present in the text/log records. Cite exact timestamps, codes, or fields.\n'
        'Return a JSON object with keys: "summary" (string) and "observations" '
        '(array of {label, category, confidence, description, timestampOffsetSeconds}).'
    )

    user_payload = {
        'fileName': file_name,
        'modality': modality,
        'analystFocus': prompt_focus or None,
        'content': text_content[:24000],
    }
    return _chat_json(
        system_prompt,
        json.dumps(user_payload, ensure_ascii=False),
        json_schema=_DOCUMENT_SYNTHESIS_SCHEMA,
    )


def run_investigator_query(
    *,
    case_id: str,
    case_title: str,
    question: str,
    context_items: list[dict[str, Any]],
) -> dict[str, Any]:
    """Answer an investigator natural-language query strictly grounded in provided case records."""
    formatted_lines = []
    for item in context_items:
        item_id = item.get('id', 'UNKNOWN')
        item_type = item.get('type', 'Record')
        status = item.get('status')
        ts = item.get('timestamp')
        meta_parts = [str(item_type)]
        if status:
            meta_parts.append(str(status))
        if ts:
            meta_parts.append(str(ts))
        meta = ' | '.join(meta_parts)
        title = item.get('title', '')
        content = item.get('content', '')
        formatted_lines.append(f'[{item_id}] ({meta}) {title}: {content}')

    formatted_context = '\n'.join(formatted_lines) if formatted_lines else '(No case records provided)'

    system_prompt = (
        'You are the CrimeVision Grounded Forensic Query Assistant. Output strict JSON only.\n'
        'STRICT RULES:\n'
        '1. Answer ONLY using the verified findings, evidence records, observations, tasks, reports, and timeline events listed.\n'
        '2. Distinguish clearly between human-verified findings and unverified AI observations.\n'
        '3. Cite exact record IDs (e.g. EV-9041, OBS-101, TL-03) in citedIds.\n'
        '4. Never speculate about causation or guilt; chronological proximity does not imply causation.\n'
        '5. If the records lack sufficient information, state that explicitly.\n'
        'Return a JSON object with keys: "answer" (string), "citedIds" (array of strings), and "caveats" (array of strings).'
    )

    user_prompt = (
        f'Case: {case_id} — {case_title}\n\n'
        f'CASE RECORD CONTEXT:\n{formatted_context[:28000]}\n\n'
        f'INVESTIGATOR QUESTION: {question}'
    )
    return _chat_json(
        system_prompt,
        user_prompt,
        json_schema=_INVESTIGATOR_QUERY_SCHEMA,
    )
