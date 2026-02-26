"""
DeepFake Detection Flask API Server

This server provides REST API endpoints for deepfake detection on videos.
It loads a trained CNN model and processes YouTube videos or uploaded files.

Endpoints:
    GET  /health          - Health check and model status
    POST /predict/url     - Analyze a YouTube video by URL
    POST /predict/upload  - Analyze an uploaded video file
    GET  /predict/status/<job_id> - Check async job status (optional)

Author: DeepFake Detector Team
Version: 1.0
"""

import os
import sys
import json
import time
import uuid
import logging
import tempfile
from datetime import datetime
from functools import wraps

from flask import Flask, request, jsonify
from flask_cors import CORS
import tensorflow as tf
import numpy as np

# Import utility functions
from utils import (
    extract_frames_from_video,
    predict_video,
    download_youtube_video,
    cleanup_temp_files,
    validate_youtube_url,
    aggregate_predictions,
    DEFAULT_NUM_FRAMES,
    DEFAULT_THRESHOLD
)

# ============================================================================
# CONFIGURATION
# ============================================================================

# Server configuration
PORT = 5000
DEBUG = False
MAX_CONTENT_LENGTH = 500 * 1024 * 1024  # 500MB max file size
REQUEST_TIMEOUT = 30  # seconds

# Model configuration
MODEL_DIR = os.path.join(os.path.dirname(__file__), 'model')
MODEL_PATH = os.path.join(MODEL_DIR, 'deepfake_model.h5')
SAVED_MODEL_PATH = os.path.join(MODEL_DIR, 'deepfake_saved_model')
KERAS_MODEL_PATH = os.path.join(MODEL_DIR, 'deepfake_model.keras')
CONFIG_PATH = os.path.join(MODEL_DIR, 'model_config.json')
PROCESSING_LOGS_DIR = os.path.join(os.path.dirname(__file__), 'processing_logs')

# Logging configuration
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(name)s - %(levelname)s - %(message)s',
    handlers=[
        logging.StreamHandler(sys.stdout),
        logging.FileHandler('server.log')
    ]
)
logger = logging.getLogger('DeepFakeAPI')

# Create processing logs directory
os.makedirs(PROCESSING_LOGS_DIR, exist_ok=True)


def save_processing_log(prediction_data: dict, video_url: str = None):
    """
    Save detailed processing log to JSON file.
    
    Args:
        prediction_data: Dictionary containing prediction results
        video_url: Original video URL (optional)
    """
    try:
        log_id = datetime.now().strftime('%Y%m%d_%H%M%S_') + str(uuid.uuid4())[:8]
        log_path = os.path.join(PROCESSING_LOGS_DIR, f'prediction_{log_id}.json')
        
        log_data = {
            'log_id': log_id,
            'timestamp': datetime.now().isoformat(),
            'video_source': video_url,
            
            'model_info': {
                'version': model_config.get('model_version', '1.0') if model_config else '1.0',
                'architecture': model_config.get('base_model', 'EfficientNetB4') if model_config else 'EfficientNetB4',
                'model_format': 'SavedModel' if is_saved_model else 'Keras H5',
                'image_size': model_config.get('image_size', [224, 224]) if model_config else [224, 224]
            },
            
            'processing_params': {
                'num_frames': prediction_data.get('frames_analyzed', DEFAULT_NUM_FRAMES),
                'threshold': DEFAULT_THRESHOLD,
                'preprocessing': {
                    'color_conversion': 'BGR to RGB',
                    'resize': [224, 224],
                    'normalization': '[0, 1] range (pixel / 255.0)'
                }
            },
            
            'results': {
                'final_prediction': prediction_data.get('prediction'),
                'confidence': prediction_data.get('confidence'),
                'frames_analyzed': prediction_data.get('frames_analyzed'),
                'fake_frame_count': prediction_data.get('fake_frame_count'),
                'real_frame_count': prediction_data.get('real_frame_count'),
                'processing_time_seconds': prediction_data.get('processing_time_seconds')
            },
            
            'frame_analysis': {
                'individual_scores': prediction_data.get('frame_scores', []),
                'score_statistics': {
                    'min_score': min(prediction_data.get('frame_scores', [0])),
                    'max_score': max(prediction_data.get('frame_scores', [0])),
                    'mean_score': sum(prediction_data.get('frame_scores', [0])) / len(prediction_data.get('frame_scores', [1])),
                    'threshold_used': DEFAULT_THRESHOLD
                }
            },
            
            'interpretation': {
                'prediction_meaning': 'Video appears authentic' if prediction_data.get('prediction') == 'REAL' else 'Video shows signs of manipulation',
                'confidence_level': 'High' if prediction_data.get('confidence', 0) > 0.8 else ('Medium' if prediction_data.get('confidence', 0) > 0.6 else 'Low'),
                'reliability_note': 'Model accuracy is ~50.78%. Results should be considered indicative, not definitive.'
            }
        }
        
        with open(log_path, 'w') as f:
            json.dump(log_data, f, indent=2)
        
        logger.info(f"Processing log saved: {log_path}")
        return log_path
        
    except Exception as e:
        logger.error(f"Failed to save processing log: {e}")
        return None


# ============================================================================
# FLASK APP INITIALIZATION
# ============================================================================

app = Flask(__name__)
app.config['MAX_CONTENT_LENGTH'] = MAX_CONTENT_LENGTH

# Enable CORS for Chrome extension
CORS(app, resources={
    r"/*": {
        "origins": [
            "chrome-extension://*",
            "http://localhost:*",
            "https://www.youtube.com"
        ],
        "methods": ["GET", "POST", "OPTIONS"],
        "allow_headers": ["Content-Type", "Authorization"]
    }
})

# ============================================================================
# GLOBAL MODEL LOADING
# ============================================================================

# Global model variable
model = None
model_config = None
is_saved_model = False  # Track if using SavedModel format


def load_model_on_startup():
    """
    Load the trained model at server startup.
    This prevents loading the model on every request.
    Tries multiple formats for compatibility: SavedModel, .keras, .h5
    """
    global model, model_config, is_saved_model
    
    logger.info("=" * 60)
    logger.info("LOADING DEEPFAKE DETECTION MODEL")
    logger.info("=" * 60)
    
    start_time = time.time()
    
    try:
        # Try loading in order of compatibility
        model_loaded = False
        
        # Try TF SavedModel format using tf.saved_model.load (for model.export() output)
        if os.path.exists(SAVED_MODEL_PATH):
            try:
                logger.info(f"Trying TF SavedModel format: {SAVED_MODEL_PATH}")
                model = tf.saved_model.load(SAVED_MODEL_PATH)
                is_saved_model = True
                model_loaded = True
                logger.info("Successfully loaded TF SavedModel format")
            except Exception as e:
                logger.warning(f"TF SavedModel load failed: {e}")
        
        # Try .keras format with Keras load_model
        if not model_loaded and os.path.exists(KERAS_MODEL_PATH):
            try:
                logger.info(f"Trying .keras format: {KERAS_MODEL_PATH}")
                model = tf.keras.models.load_model(KERAS_MODEL_PATH)
                is_saved_model = False
                model_loaded = True
                logger.info("Successfully loaded .keras format")
            except Exception as e:
                logger.warning(f".keras load failed: {e}")
        
        # Try .h5 format with compile=False to avoid config issues
        if not model_loaded and os.path.exists(MODEL_PATH):
            try:
                logger.info(f"Trying .h5 format: {MODEL_PATH}")
                model = tf.keras.models.load_model(MODEL_PATH, compile=False)
                is_saved_model = False
                model_loaded = True
                logger.info("Successfully loaded .h5 format")
            except Exception as e:
                logger.warning(f".h5 load failed: {e}")
        
        if not model_loaded:
            logger.error("No compatible model format found")
            logger.error("Please run the training notebook first to generate the model.")
            return False
        
        load_time = time.time() - start_time
        logger.info(f"Model loaded successfully in {load_time:.2f} seconds")
        
        # Load model configuration
        if os.path.exists(CONFIG_PATH):
            with open(CONFIG_PATH, 'r') as f:
                model_config = json.load(f)
            logger.info(f"Model config loaded: {model_config.get('model_version', 'unknown')}")
        else:
            model_config = {
                "model_version": "1.0",
                "image_size": [224, 224],
                "class_names": ["REAL", "FAKE"]
            }
            logger.warning(f"Config file not found, using defaults")
        
        # Warm up the model with a dummy prediction
        logger.info("Warming up model...")
        dummy_input = np.zeros((1, 224, 224, 3), dtype=np.float32)
        if is_saved_model:
            # SavedModel uses .serve() method from model.export()
            _ = model.serve(tf.constant(dummy_input))
        else:
            # Keras model uses .predict()
            _ = model.predict(dummy_input, verbose=0)
        logger.info("Model warmup complete")
        
        logger.info("=" * 60)
        return True
        
    except Exception as e:
        logger.error(f"Failed to load model: {str(e)}")
        return False


# ============================================================================
# DECORATORS
# ============================================================================

def require_model(f):
    """Decorator to ensure model is loaded before processing request."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        if model is None:
            return jsonify({
                'error': 'Model not loaded',
                'message': 'The deepfake detection model is not available. Please check server logs.'
            }), 503
        return f(*args, **kwargs)
    return decorated_function


def log_request(f):
    """Decorator to log incoming requests."""
    @wraps(f)
    def decorated_function(*args, **kwargs):
        logger.info(f"[{request.method}] {request.path} - {request.remote_addr}")
        return f(*args, **kwargs)
    return decorated_function


def predict_frame(frame):
    """
    Run prediction on a single frame.
    Handles both Keras models and TF SavedModel formats.
    """
    if is_saved_model:
        # SavedModel uses .serve() method from model.export()
        pred = model.serve(tf.constant(frame.astype('float32')))[0][0].numpy()
    else:
        # Keras model uses .predict()
        pred = model.predict(frame, verbose=0)[0][0]
    return float(pred)


# ============================================================================
# API ENDPOINTS
# ============================================================================

@app.route('/health', methods=['GET'])
@log_request
def health_check():
    """
    Health check endpoint.
    
    Returns:
        JSON: {
            "status": "ok",
            "model_loaded": true/false,
            "model_version": "1.0",
            "timestamp": "2024-..."
        }
    """
    return jsonify({
        'status': 'ok',
        'model_loaded': model is not None,
        'model_version': model_config.get('model_version', 'unknown') if model_config else 'unknown',
        'timestamp': datetime.now().isoformat(),
        'endpoints': {
            'health': 'GET /health',
            'predict_url': 'POST /predict/url',
            'predict_upload': 'POST /predict/upload'
        }
    })


@app.route('/predict/url', methods=['POST'])
@log_request
@require_model
def predict_from_url():
    """
    Analyze a YouTube video by URL.
    
    Request Body:
        {
            "youtube_url": "https://youtube.com/watch?v=...",
            "num_frames": 15 (optional)
        }
        
    Returns:
        JSON: {
            "prediction": "REAL" or "FAKE",
            "confidence": 0.94,
            "frames_analyzed": 15,
            "frame_scores": [...],
            "processing_time_seconds": 3.2,
            "youtube_url": "..."
        }
    """
    start_time = time.time()
    temp_dir = None
    
    try:
        # Parse request
        data = request.get_json()
        
        if not data:
            return jsonify({
                'error': 'Invalid request',
                'message': 'Request body must be JSON with youtube_url field'
            }), 400
        
        youtube_url = data.get('youtube_url')
        num_frames = data.get('num_frames', DEFAULT_NUM_FRAMES)
        
        if not youtube_url:
            return jsonify({
                'error': 'Missing youtube_url',
                'message': 'Please provide a youtube_url in the request body'
            }), 400
        
        # Validate YouTube URL
        if not validate_youtube_url(youtube_url):
            return jsonify({
                'error': 'Invalid YouTube URL',
                'message': 'Please provide a valid YouTube video URL'
            }), 400
        
        logger.info(f"Processing YouTube URL: {youtube_url}")
        
        # Create temp directory for downloaded video
        temp_dir = tempfile.mkdtemp(prefix='deepfake_')
        
        # Download video
        logger.info("Downloading video...")
        try:
            video_path = download_youtube_video(youtube_url, temp_dir)
        except Exception as e:
            return jsonify({
                'error': 'Download failed',
                'message': f'Could not download video: {str(e)}. The video may be private, unavailable, or restricted.'
            }), 400
        
        logger.info(f"Video downloaded to: {video_path}")
        
        # Extract frames and predict
        logger.info(f"Extracting {num_frames} frames...")
        frames = extract_frames_from_video(video_path, num_frames=num_frames)
        
        if not frames:
            return jsonify({
                'error': 'Frame extraction failed',
                'message': 'Could not extract frames from the video'
            }), 400
        
        # Run predictions on each frame
        logger.info("Running predictions...")
        frame_scores = []
        for frame in frames:
            pred = predict_frame(frame)
            frame_scores.append(pred)
        
        # Aggregate predictions
        result = aggregate_predictions(frame_scores, DEFAULT_THRESHOLD)
        
        processing_time = time.time() - start_time
        
        response = {
            'prediction': result['prediction'],
            'confidence': round(result['confidence'], 4),
            'frames_analyzed': len(frames),
            'frame_scores': [round(s, 4) for s in frame_scores],
            'fake_frame_count': result['fake_frame_count'],
            'real_frame_count': result['real_frame_count'],
            'processing_time_seconds': round(processing_time, 2),
            'youtube_url': youtube_url
        }
        
        # Save processing log for documentation/debugging
        save_processing_log(response, youtube_url)
        
        logger.info(f"Prediction complete: {result['prediction']} ({result['confidence']:.2%})")
        
        return jsonify(response)
        
    except Exception as e:
        logger.error(f"Error processing request: {str(e)}")
        return jsonify({
            'error': 'Processing failed',
            'message': str(e)
        }), 500
        
    finally:
        # Cleanup temp files
        if temp_dir:
            cleanup_temp_files(temp_dir)


@app.route('/predict/upload', methods=['POST'])
@log_request
@require_model
def predict_from_upload():
    """
    Analyze an uploaded video file.
    
    Request:
        multipart/form-data with 'video' file field
        Optional: 'num_frames' form field
        
    Returns:
        JSON: Same format as /predict/url
    """
    start_time = time.time()
    temp_dir = None
    
    try:
        # Check if file was uploaded
        if 'video' not in request.files:
            return jsonify({
                'error': 'No file uploaded',
                'message': 'Please upload a video file with field name "video"'
            }), 400
        
        video_file = request.files['video']
        
        if video_file.filename == '':
            return jsonify({
                'error': 'Empty filename',
                'message': 'Please select a video file to upload'
            }), 400
        
        # Get optional parameters
        num_frames = int(request.form.get('num_frames', DEFAULT_NUM_FRAMES))
        
        logger.info(f"Processing uploaded file: {video_file.filename}")
        
        # Save uploaded file to temp directory
        temp_dir = tempfile.mkdtemp(prefix='deepfake_')
        video_path = os.path.join(temp_dir, video_file.filename)
        video_file.save(video_path)
        
        logger.info(f"File saved to: {video_path}")
        
        # Check file size
        file_size = os.path.getsize(video_path)
        if file_size > MAX_CONTENT_LENGTH:
            return jsonify({
                'error': 'File too large',
                'message': f'Maximum file size is {MAX_CONTENT_LENGTH // (1024*1024)}MB'
            }), 400
        
        # Extract frames and predict
        logger.info(f"Extracting {num_frames} frames...")
        frames = extract_frames_from_video(video_path, num_frames=num_frames)
        
        if not frames:
            return jsonify({
                'error': 'Frame extraction failed',
                'message': 'Could not extract frames from the video. Please check the file format.'
            }), 400
        
        # Run predictions on each frame
        logger.info("Running predictions...")
        frame_scores = []
        for frame in frames:
            pred = predict_frame(frame)
            frame_scores.append(pred)
        
        # Aggregate predictions
        result = aggregate_predictions(frame_scores, DEFAULT_THRESHOLD)
        
        processing_time = time.time() - start_time
        
        response = {
            'prediction': result['prediction'],
            'confidence': round(result['confidence'], 4),
            'frames_analyzed': len(frames),
            'frame_scores': [round(s, 4) for s in frame_scores],
            'fake_frame_count': result['fake_frame_count'],
            'real_frame_count': result['real_frame_count'],
            'processing_time_seconds': round(processing_time, 2),
            'filename': video_file.filename
        }
        
        # Save processing log for documentation/debugging
        save_processing_log(response, f"upload://{video_file.filename}")
        
        logger.info(f"Prediction complete: {result['prediction']} ({result['confidence']:.2%})")
        
        return jsonify(response)
        
    except Exception as e:
        logger.error(f"Error processing upload: {str(e)}")
        return jsonify({
            'error': 'Processing failed',
            'message': str(e)
        }), 500
        
    finally:
        # Cleanup temp files
        if temp_dir:
            cleanup_temp_files(temp_dir)


@app.route('/predict/status/<job_id>', methods=['GET'])
@log_request
def get_job_status(job_id):
    """
    Get status of an async prediction job (placeholder for future async implementation).
    
    Args:
        job_id: Unique job identifier
        
    Returns:
        JSON: Job status
    """
    # Placeholder for async job status
    # In a production system, this would check a job queue (Redis, Celery, etc.)
    return jsonify({
        'job_id': job_id,
        'status': 'not_implemented',
        'message': 'Async processing not yet implemented. Use synchronous endpoints.'
    }), 501


# ============================================================================
# ERROR HANDLERS
# ============================================================================

@app.errorhandler(400)
def bad_request(error):
    return jsonify({
        'error': 'Bad Request',
        'message': str(error)
    }), 400


@app.errorhandler(404)
def not_found(error):
    return jsonify({
        'error': 'Not Found',
        'message': 'The requested endpoint does not exist'
    }), 404


@app.errorhandler(413)
def file_too_large(error):
    return jsonify({
        'error': 'File Too Large',
        'message': f'Maximum file size is {MAX_CONTENT_LENGTH // (1024*1024)}MB'
    }), 413


@app.errorhandler(500)
def internal_error(error):
    logger.error(f"Internal server error: {str(error)}")
    return jsonify({
        'error': 'Internal Server Error',
        'message': 'An unexpected error occurred. Please check server logs.'
    }), 500


# ============================================================================
# MAIN ENTRY POINT
# ============================================================================

if __name__ == '__main__':
    print("=" * 60)
    print("  DeepFake Detection API Server")
    print("=" * 60)
    
    # Load model at startup
    if load_model_on_startup():
        print(f"\n  Server starting on http://localhost:{PORT}")
        print(f"  Health check: http://localhost:{PORT}/health")
        print("\n  Available endpoints:")
        print("    GET  /health         - Health check")
        print("    POST /predict/url    - Analyze YouTube video")
        print("    POST /predict/upload - Analyze uploaded video")
        print("\n" + "=" * 60)
        
        # Run the server
        app.run(
            host='0.0.0.0',
            port=PORT,
            debug=DEBUG,
            threaded=True
        )
    else:
        print("\n  ❌ Failed to load model. Server not started.")
        print("  Please run the training notebook first to generate the model.")
        print("=" * 60)
        sys.exit(1)
