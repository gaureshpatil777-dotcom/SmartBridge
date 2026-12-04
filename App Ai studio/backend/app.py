"""CrimeVision Flask application factory and entrypoint."""

import logging
from pathlib import Path
import sys

_ROOT_DIR = str(Path(__file__).resolve().parent.parent)
if _ROOT_DIR not in sys.path:
    sys.path.insert(0, _ROOT_DIR)

from flask import Flask, jsonify, send_from_directory
from flask_cors import CORS
from werkzeug.exceptions import RequestEntityTooLarge

from backend.config import settings
from backend.routes.ai_routes import ai_bp
from backend.routes.health_routes import health_bp

logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s %(levelname)s [%(name)s] %(message)s',
)
logger = logging.getLogger('crimevision.app')


def create_app() -> Flask:
    """Create and configure the CrimeVision Flask application."""
    app = Flask(__name__, static_folder=None)
    app.config['MAX_CONTENT_LENGTH'] = settings.max_content_length

    # Allow cross-origin calls on /api/* when Vite runs separately in dev mode.
    CORS(app, resources={r'/api/*': {'origins': '*'}})

    app.register_blueprint(health_bp)
    app.register_blueprint(ai_bp)

    logger.info(
        'Initialized CrimeVision Flask (cgroupLimitMb=%s lowMemoryMode=%s sequentialModels=%s allowBlip=%s rtdetr=%s whisper=%s groq=%s)',
        settings.container_memory_limit_mb,
        settings.low_memory_mode,
        settings.sequential_models,
        settings.allow_blip,
        settings.rtdetr_model_id,
        settings.whisper_model_size,
        settings.groq_model,
    )

    @app.errorhandler(RequestEntityTooLarge)
    def handle_payload_too_large(_err):
        return jsonify({
            'error': f'Uploaded payload exceeds server limit ({settings.max_upload_mb} MB).'
        }), 413

    @app.errorhandler(404)
    def handle_not_found(_err):
        return jsonify({'error': 'Endpoint not found.'}), 404

    @app.route('/', defaults={'rel_path': ''})
    @app.route('/<path:rel_path>')
    def serve_frontend(rel_path: str):
        if rel_path.startswith('api/'):
            return jsonify({'error': 'API endpoint not found.'}), 404

        dist_dir: Path = settings.dist_dir
        index_file = dist_dir / 'index.html'
        if index_file.exists():
            if rel_path:
                candidate = (dist_dir / rel_path).resolve()
                try:
                    candidate.relative_to(dist_dir.resolve())
                except ValueError:
                    return jsonify({'error': 'Invalid path.'}), 400
                if candidate.is_file():
                    return send_from_directory(dist_dir, rel_path)
            return send_from_directory(dist_dir, 'index.html')

        return jsonify({
            'status': 'ok',
            'message': 'CrimeVision Flask backend is running. Run "npm run dev" for Vite UI or "npm run build" to serve production dist/.',
        })

    return app


app = create_app()


if __name__ == '__main__':
    print(f'CrimeVision Flask server listening on http://0.0.0.0:{settings.port}')
    app.run(host='0.0.0.0', port=settings.port, debug=settings.debug)
