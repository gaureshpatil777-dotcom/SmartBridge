"""AI analysis (sync + async background jobs) and investigator query REST routes."""

from datetime import datetime, timezone
import logging
import time
from flask import Blueprint, jsonify, request

from backend.config import settings
from backend.services.audio_service import AudioDecodeError, AudioDependencyError
from backend.services.evidence_pipeline import PayloadValidationError, run_evidence_analysis
from backend.services.groq_service import (
    GroqConfigurationError,
    GroqInferenceError,
    is_groq_sdk_available,
    run_investigator_query,
)
from backend.services.job_manager import get_job_status, submit_analysis_job
from backend.services.vision_service import VisionDependencyError, VisionProcessingError

ai_bp = Blueprint('ai', __name__)
logger = logging.getLogger('crimevision.routes.ai')


@ai_bp.post('/api/ai/analyze-evidence')
def analyze_evidence_route():
    """
    Analyze multimodal evidence via OpenCV, PyTorch (RT-DETR, BLIP), Whisper, and Groq LLM.
    Supports asynchronous background execution (?async=1 or JSON async=true) to avoid Render's
    ~100s synchronous HTTP proxy timeout on first-run weight downloads and CPU inference.
    """
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return jsonify({'error': 'Request body must be a valid JSON object.'}), 400

    file_name = str(payload.get('fileName') or '').strip()
    if not file_name or (not payload.get('base64Data') and not str(payload.get('textSnippet') or '').strip()):
        return jsonify({'error': 'Evidence file content or text snippet is required for analysis.'}), 400

    if not settings.groq_configured or not is_groq_sdk_available():
        return jsonify({
            'error': 'Groq LLM integration is not configured. Set GROQ_API_KEY in backend environment variables.'
        }), 503

    use_async = (
        request.args.get('async', '').lower() in {'1', 'true', 'yes'}
        or bool(payload.get('async'))
    )

    if use_async:
        job_info = submit_analysis_job(payload, run_evidence_analysis)
        logger.info('[API] Queued async analysis %s for %s', job_info['jobId'], file_name)
        return jsonify(job_info), 202

    try:
        result = run_evidence_analysis(payload)
        return jsonify(result)
    except (GroqConfigurationError, VisionDependencyError, AudioDependencyError) as exc:
        logger.warning('[API analyze-evidence 503] %s', exc)
        return jsonify({'error': str(exc)}), 503
    except PayloadValidationError as exc:
        return jsonify({'error': str(exc)}), 400
    except (VisionProcessingError, AudioDecodeError) as exc:
        logger.warning('[API analyze-evidence 422] %s', exc)
        return jsonify({'error': str(exc)}), 422
    except GroqInferenceError as exc:
        logger.warning('[API analyze-evidence 502] %s', exc)
        return jsonify({'error': str(exc)}), 502
    except Exception as exc:
        logger.exception('[API analyze-evidence 500] Unexpected failure: %s', exc)
        return jsonify({'error': f'Multimodal analysis failed: {exc}'}), 500


@ai_bp.get('/api/ai/jobs/<job_id>')
def analysis_job_status_route(job_id: str):
    """Poll status, stage progress, memory telemetry, and result for an async analysis job."""
    snapshot = get_job_status(job_id)
    if snapshot is None:
        return jsonify({'error': f'Analysis job "{job_id}" was not found or expired (worker may have restarted).'}), 404
    return jsonify(snapshot)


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

    t0 = time.perf_counter()
    try:
        parsed = run_investigator_query(
            case_id=case_id,
            case_title=case_title,
            question=question,
            context_items=context_items,
        )
        elapsed_ms = round((time.perf_counter() - t0) * 1000)
        logger.info('[API investigator-query] case=%s elapsedMs=%d', case_id, elapsed_ms)
        return jsonify({
            'model': settings.groq_model,
            'generatedAt': datetime.now(timezone.utc).isoformat(),
            'elapsedMs': elapsed_ms,
            **parsed,
        })
    except GroqConfigurationError as exc:
        return jsonify({'error': str(exc)}), 503
    except GroqInferenceError as exc:
        logger.warning('[API investigator-query 502] %s', exc)
        return jsonify({'error': str(exc)}), 502
    except Exception as exc:
        logger.exception('[API investigator-query 500] %s', exc)
        return jsonify({'error': f'Investigator query failed: {exc}'}), 500
