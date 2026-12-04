"""AI analysis and investigator query REST routes."""

from datetime import datetime, timezone
from flask import Blueprint, jsonify, request

from backend.config import settings
from backend.services.audio_service import AudioDecodeError, AudioDependencyError
from backend.services.evidence_pipeline import PayloadValidationError, run_evidence_analysis
from backend.services.groq_service import (
    GroqConfigurationError,
    GroqInferenceError,
    run_investigator_query,
)
from backend.services.vision_service import VisionDependencyError, VisionProcessingError

ai_bp = Blueprint('ai', __name__)


@ai_bp.post('/api/ai/analyze-evidence')
def analyze_evidence_route():
    """Analyze multimodal evidence through OpenCV, PyTorch (RT-DETR, BLIP), Whisper, and Groq LLM."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({'error': 'Request body must be a valid JSON object.'}), 400

    try:
        result = run_evidence_analysis(payload)
        return jsonify(result)
    except (GroqConfigurationError, VisionDependencyError, AudioDependencyError) as exc:
        return jsonify({'error': str(exc)}), 503
    except PayloadValidationError as exc:
        return jsonify({'error': str(exc)}), 400
    except (VisionProcessingError, AudioDecodeError) as exc:
        return jsonify({'error': str(exc)}), 422
    except GroqInferenceError as exc:
        return jsonify({'error': str(exc)}), 502
    except Exception as exc:
        return jsonify({'error': f'Multimodal analysis failed: {exc}'}), 500


@ai_bp.post('/api/ai/investigator-query')
def investigator_query_route():
    """Answer grounded natural-language forensic queries via Groq LLM."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({'error': 'Request body must be a valid JSON object.'}), 400

    question = str(payload.get('question') or '').strip()
    if not question:
        return jsonify({'error': 'A forensic query question is required.'}), 400

    case_id = str(payload.get('caseId') or '')
    case_title = str(payload.get('caseTitle') or '')
    context_items = payload.get('contextItems')
    if not isinstance(context_items, list):
        context_items = []

    try:
        parsed = run_investigator_query(
            case_id=case_id,
            case_title=case_title,
            question=question,
            context_items=context_items,
        )
        return jsonify({
            'model': settings.groq_model,
            'generatedAt': datetime.now(timezone.utc).isoformat(),
            **parsed,
        })
    except GroqConfigurationError as exc:
        return jsonify({'error': str(exc)}), 503
    except GroqInferenceError as exc:
        return jsonify({'error': str(exc)}), 502
    except Exception as exc:
        return jsonify({'error': f'Investigator query failed: {exc}'}), 500
