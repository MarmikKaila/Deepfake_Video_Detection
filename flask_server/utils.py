"""
Utility functions for DeepFake Video Detection Flask Server.

This module provides functions for:
- Frame extraction from videos
- Frame preprocessing
- Video prediction
- YouTube video downloading
- Prediction aggregation

Author: DeepFake Detector Team
Version: 1.0
"""

import os
import cv2
import numpy as np
import shutil
import tempfile
from typing import List, Dict, Tuple, Optional
from datetime import datetime


# Constants
DEFAULT_IMAGE_SIZE = (224, 224)
DEFAULT_NUM_FRAMES = 15
DEFAULT_THRESHOLD = 0.5


def extract_frames_from_video(video_path: str, 
                              num_frames: int = DEFAULT_NUM_FRAMES, 
                              image_size: tuple = DEFAULT_IMAGE_SIZE) -> List[np.ndarray]:
    """
    Extract evenly spaced frames from a video file.

    Args:
        video_path: Path to the video file
        num_frames: Number of frames to extract (default: 15)
        image_size: Target size for frames (default: (224, 224))

    Returns:
        List[np.ndarray]: List of preprocessed numpy arrays ready for model inference

    Raises:
        ValueError: If video file cannot be opened

    Example:
        >>> frames = extract_frames_from_video('video.mp4', num_frames=10)
        >>> print(len(frames), frames[0].shape)
        10 (1, 224, 224, 3)
    """
    frames = []

    try:
        # Open video file
        cap = cv2.VideoCapture(video_path)

        if not cap.isOpened():
            raise ValueError(f"Could not open video file: {video_path}")

        # Get video properties
        total_frames = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))

        if total_frames == 0:
            raise ValueError(f"Video has no frames: {video_path}")

        # Calculate frame indices to extract (evenly spaced)
        if total_frames <= num_frames:
            frame_indices = list(range(total_frames))
        else:
            frame_indices = np.linspace(0, total_frames - 1, num_frames, dtype=int)

        # Extract frames
        for frame_idx in frame_indices:
            cap.set(cv2.CAP_PROP_POS_FRAMES, frame_idx)
            ret, frame = cap.read()

            if ret:
                # Preprocess frame
                frame_processed = preprocess_frame(frame, image_size)
                frames.append(frame_processed)

        cap.release()

    except Exception as e:
        if 'cap' in locals():
            cap.release()
        raise e

    return frames


def preprocess_frame(frame: np.ndarray, 
                     image_size: tuple = DEFAULT_IMAGE_SIZE) -> np.ndarray:
    """
    Preprocess a single frame for model inference.

    Args:
        frame: Input frame as numpy array (BGR format from OpenCV)
        image_size: Target size for the frame (default: (224, 224))

    Returns:
        np.ndarray: Preprocessed frame with shape (1, height, width, 3)

    Example:
        >>> frame = cv2.imread('image.jpg')
        >>> processed = preprocess_frame(frame)
        >>> print(processed.shape)
        (1, 224, 224, 3)
    """
    # Convert BGR to RGB
    frame_rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)

    # Resize
    frame_resized = cv2.resize(frame_rgb, image_size)

    # Normalize to [0, 1]
    frame_normalized = frame_resized / 255.0

    # Add batch dimension
    frame_batch = np.expand_dims(frame_normalized, axis=0)

    return frame_batch


def predict_video(model, 
                  video_path: str, 
                  num_frames: int = DEFAULT_NUM_FRAMES, 
                  threshold: float = DEFAULT_THRESHOLD) -> Dict:
    """
    Run deepfake detection on a video file.

    Args:
        model: Trained Keras model
        video_path: Path to the video file
        num_frames: Number of frames to analyze (default: 15)
        threshold: Classification threshold (default: 0.5)

    Returns:
        dict: {
            'prediction': 'REAL' or 'FAKE',
            'confidence': float (0-1),
            'frame_predictions': list of per-frame scores,
            'frames_analyzed': int
        }

    Example:
        >>> result = predict_video(model, 'video.mp4', num_frames=15)
        >>> print(result['prediction'], result['confidence'])
        FAKE 0.89
    """
    # Extract frames
    frames = extract_frames_from_video(video_path, num_frames=num_frames)

    if not frames:
        return {
            'prediction': 'ERROR',
            'confidence': 0.0,
            'frame_predictions': [],
            'frames_analyzed': 0
        }

    # Get predictions for each frame
    frame_predictions = []

    for frame in frames:
        pred = model.predict(frame, verbose=0)[0][0]
        frame_predictions.append(float(pred))

    # Aggregate predictions using majority vote and average confidence
    result = aggregate_predictions(frame_predictions, threshold)
    result['frame_predictions'] = frame_predictions
    result['frames_analyzed'] = len(frames)

    return result


def aggregate_predictions(frame_scores: List[float], 
                         threshold: float = DEFAULT_THRESHOLD) -> Dict:
    """
    Aggregate frame-level predictions into a video-level prediction.
    Uses majority vote and average confidence.

    Args:
        frame_scores: List of prediction scores (0-1) for each frame
        threshold: Classification threshold (default: 0.5)

    Returns:
        dict: {
            'prediction': 'REAL' or 'FAKE',
            'confidence': float (0-1),
            'fake_frame_count': int,
            'real_frame_count': int
        }

    Example:
        >>> result = aggregate_predictions([0.1, 0.9, 0.8, 0.85, 0.2])
        >>> print(result['prediction'])
        FAKE
    """
    if not frame_scores:
        return {
            'prediction': 'ERROR',
            'confidence': 0.0,
            'fake_frame_count': 0,
            'real_frame_count': 0
        }

    # Count predictions above/below threshold
    fake_count = sum(1 for p in frame_scores if p > threshold)
    real_count = len(frame_scores) - fake_count

    # Majority vote
    if fake_count > real_count:
        prediction = 'FAKE'
        # Average confidence of FAKE predictions
        fake_scores = [p for p in frame_scores if p > threshold]
        confidence = np.mean(fake_scores) if fake_scores else 0.5
    else:
        prediction = 'REAL'
        # Average confidence of REAL predictions (1 - score)
        real_scores = [1 - p for p in frame_scores if p <= threshold]
        confidence = np.mean(real_scores) if real_scores else 0.5

    return {
        'prediction': prediction,
        'confidence': float(confidence),
        'fake_frame_count': fake_count,
        'real_frame_count': real_count
    }


def download_youtube_video(url: str, output_dir: str) -> str:
    """
    Download a YouTube video using yt-dlp.

    Args:
        url: YouTube video URL
        output_dir: Directory to save the downloaded video

    Returns:
        str: Path to the downloaded video file

    Raises:
        ValueError: If URL is invalid or video cannot be downloaded

    Example:
        >>> path = download_youtube_video('https://youtube.com/watch?v=abc123', '/tmp')
        >>> print(path)
        /tmp/video_abc123.mp4
    """
    import yt_dlp

    # Ensure output directory exists
    os.makedirs(output_dir, exist_ok=True)

    # Generate unique filename
    timestamp = datetime.now().strftime('%Y%m%d_%H%M%S')
    output_template = os.path.join(output_dir, f'video_{timestamp}.%(ext)s')

    # yt-dlp options
    ydl_opts = {
        'format': 'best[height<=720][ext=mp4]/best[height<=720]/best',  # Limit to 720p
        'outtmpl': output_template,
        'quiet': True,
        'no_warnings': True,
        'socket_timeout': 30,
    }

    try:
        with yt_dlp.YoutubeDL(ydl_opts) as ydl:
            info = ydl.extract_info(url, download=True)

            # Get the actual output filename
            if info:
                video_path = ydl.prepare_filename(info)

                if os.path.exists(video_path):
                    return video_path

                # Try with .mp4 extension
                video_path = output_template.replace('.%(ext)s', '.mp4')
                if os.path.exists(video_path):
                    return video_path

            raise ValueError(f"Failed to download video from: {url}")

    except Exception as e:
        raise ValueError(f"Error downloading video: {str(e)}")


def cleanup_temp_files(directory: str) -> None:
    """
    Safely clean up temporary files and directories.

    Args:
        directory: Path to the directory to clean up

    Returns:
        None

    Example:
        >>> cleanup_temp_files('/tmp/video_temp')
    """
    try:
        if os.path.exists(directory):
            if os.path.isdir(directory):
                shutil.rmtree(directory)
            else:
                os.remove(directory)
    except Exception as e:
        print(f"Warning: Could not clean up {directory}: {e}")


def validate_youtube_url(url: str) -> bool:
    """
    Validate if a URL is a valid YouTube video URL.

    Args:
        url: URL to validate

    Returns:
        bool: True if valid YouTube URL, False otherwise

    Example:
        >>> validate_youtube_url('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
        True
    """
    import re

    youtube_patterns = [
        r'(https?://)?(www\.)?youtube\.com/watch\?v=[\w-]+',
        r'(https?://)?(www\.)?youtu\.be/[\w-]+',
        r'(https?://)?(www\.)?youtube\.com/embed/[\w-]+',
    ]

    for pattern in youtube_patterns:
        if re.match(pattern, url):
            return True

    return False


def extract_video_id(url: str) -> Optional[str]:
    """
    Extract the video ID from a YouTube URL.

    Args:
        url: YouTube URL

    Returns:
        str or None: Video ID if found, None otherwise

    Example:
        >>> extract_video_id('https://www.youtube.com/watch?v=dQw4w9WgXcQ')
        'dQw4w9WgXcQ'
    """
    import re

    patterns = [
        r'(?:v=|/)([\w-]{11})(?:\?|&|$)',
        r'youtu\.be/([\w-]{11})',
        r'embed/([\w-]{11})',
    ]

    for pattern in patterns:
        match = re.search(pattern, url)
        if match:
            return match.group(1)

    return None
