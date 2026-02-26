# DeepFake Video Detection System

A complete end-to-end solution for detecting deepfake videos using deep learning, consisting of a CNN model trained on image data, a Flask API server for predictions, and a Chrome extension for real-time YouTube video analysis.

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                    DEEPFAKE DETECTION ARCHITECTURE                          │
├─────────────────────────────────────────────────────────────────────────────┤
│                                                                             │
│   ┌──────────────┐     ┌──────────────┐     ┌──────────────────────────┐   │
│   │   YouTube    │────▶│    Chrome    │────▶│      Flask API Server    │   │
│   │    Video     │     │  Extension   │     │    (localhost:5000)      │   │
│   └──────────────┘     └──────────────┘     └────────────┬─────────────┘   │
│                              │                           │                  │
│                              │                           ▼                  │
│                              │              ┌──────────────────────────┐   │
│                              │              │   EfficientNetB4 Model   │   │
│                              │              │   (TensorFlow/Keras)     │   │
│                              │              └────────────┬─────────────┘   │
│                              │                           │                  │
│                              │                           ▼                  │
│                              │              ┌──────────────────────────┐   │
│                              │◀─────────────│   Prediction Result      │   │
│                              │              │   (REAL/FAKE + Score)    │   │
│                              ▼              └──────────────────────────┘   │
│                    ┌──────────────┐                                        │
│                    │  Badge UI &  │                                        │
│                    │ Popup Panel  │                                        │
│                    └──────────────┘                                        │
│                                                                             │
└─────────────────────────────────────────────────────────────────────────────┘
```

## 📋 Table of Contents

- [Features](#features)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Installation](#installation)
  - [1. Model Training](#1-model-training)
  - [2. Flask Server Setup](#2-flask-server-setup)
  - [3. Chrome Extension Setup](#3-chrome-extension-setup)
- [Usage](#usage)
- [Model Architecture](#model-architecture)
- [API Reference](#api-reference)
- [Model Metrics](#model-metrics)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [License](#license)

## Features

- **Deep Learning Model**: EfficientNetB4-based CNN trained with two-phase transfer learning
- **REST API**: Flask server with endpoints for video URL and file upload analysis
- **Browser Integration**: Chrome extension with real-time YouTube video detection
- **Visual Feedback**: Badge overlay on YouTube videos showing detection results
- **Result Caching**: Session-based caching to avoid redundant analysis
- **Dark Theme UI**: Modern popup interface with confidence visualization

## Project Structure

```
deepfake-detector/
├── notebook/
│   └── main.ipynb           # Jupyter notebook for model training
├── flask_server/
│   ├── app.py               # Flask REST API server
│   ├── utils.py             # Video processing utilities
│   ├── requirements.txt     # Python dependencies
│   └── model/               # Trained model directory
│       └── deepfake_model.h5
├── chrome_extension/
│   ├── manifest.json        # Extension manifest (MV3)
│   ├── popup.html           # Popup UI
│   ├── popup.js             # Popup logic
│   ├── content.js           # YouTube page integration
│   ├── background.js        # Service worker
│   ├── generate_icons.py    # Icon generation script
│   └── icons/               # Extension icons
│       ├── icon16.png
│       ├── icon48.png
│       └── icon128.png
└── README.md                # This file
```

## Prerequisites

### For Model Training
- Python 3.9+
- CUDA-compatible GPU (recommended)
- 16GB+ RAM
- Kaggle account (for dataset access)

### For Flask Server
- Python 3.9+
- FFmpeg (for video processing)

### For Chrome Extension
- Google Chrome browser (v88+)
- Flask server running locally

## Installation

### 1. Model Training

1. **Install dependencies**:
   ```bash
   cd notebook
   pip install tensorflow==2.13.0 kagglehub numpy pandas matplotlib seaborn scikit-learn tqdm
   ```

2. **Configure Kaggle credentials**:
   - Create `~/.kaggle/kaggle.json` with your API credentials
   - Or set environment variables: `KAGGLE_USERNAME` and `KAGGLE_KEY`

3. **Run the notebook**:
   ```bash
   jupyter notebook main.ipynb
   ```

4. **Execute all cells** to:
   - Download the dataset from Kaggle
   - Train the EfficientNetB4 model
   - Export the model to `flask_server/model/`

### 2. Flask Server Setup

1. **Navigate to server directory**:
   ```bash
   cd flask_server
   ```

2. **Create virtual environment**:
   ```bash
   python -m venv venv
   
   # Windows
   venv\Scripts\activate
   
   # Linux/macOS
   source venv/bin/activate
   ```

3. **Install dependencies**:
   ```bash
   pip install -r requirements.txt
   ```

4. **Install FFmpeg**:
   - **Windows**: Download from [ffmpeg.org](https://ffmpeg.org/download.html) and add to PATH
   - **Linux**: `sudo apt install ffmpeg`
   - **macOS**: `brew install ffmpeg`

5. **Start the server**:
   ```bash
   python app.py
   ```
   
   Server will run at `http://localhost:5000`

### 3. Chrome Extension Setup

1. **Generate icons** (optional, if not present):
   ```bash
   cd chrome_extension
   pip install Pillow
   python generate_icons.py
   ```

2. **Load extension in Chrome**:
   - Open Chrome and navigate to `chrome://extensions/`
   - Enable "Developer mode" (toggle in top right)
   - Click "Load unpacked"
   - Select the `chrome_extension` folder

3. **Pin the extension** for easy access

## Usage

1. **Start the Flask server** (must be running for detection to work):
   ```bash
   cd flask_server
   python app.py
   ```

2. **Navigate to any YouTube video** in Chrome

3. **View the detection badge**:
   - A badge will appear in the top-right of the video player
   - 🔍 **Analyzing...** - Processing in progress
   - ✅ **REAL (XX%)** - Video appears authentic
   - ⚠️ **FAKE (XX%)** - Deepfake detected
   - ❌ **Error** - Analysis failed

4. **Click the extension icon** to view detailed results:
   - Overall prediction and confidence
   - Per-frame score distribution chart
   - Frame-by-frame analysis data

## Model Architecture

The detection model uses **EfficientNetB4** as the base architecture with custom classification layers:

```
Input (224x224x3)
       │
       ▼
┌─────────────────────┐
│   EfficientNetB4    │  (ImageNet pretrained)
│    Feature Base     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│ GlobalAveragePool2D │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│  BatchNormalization │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│    Dense(512)       │  + ReLU
│    Dropout(0.4)     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│    Dense(256)       │  + ReLU
│    Dropout(0.4)     │
└──────────┬──────────┘
           │
           ▼
┌─────────────────────┐
│     Dense(1)        │  + Sigmoid
└──────────┬──────────┘
           │
           ▼
    Output (0-1)
    0 = FAKE, 1 = REAL
```

### Training Configuration

| Parameter | Value |
|-----------|-------|
| Image Size | 224 × 224 |
| Batch Size | 32 |
| Phase 1 Epochs | 15 |
| Phase 1 Learning Rate | 1e-4 |
| Phase 2 Epochs | 10 |
| Phase 2 Learning Rate | 1e-5 |
| Unfrozen Layers (Phase 2) | Top 30 |
| Dropout Rate | 0.4 |
| Optimizer | Adam |
| Loss | Binary Crossentropy |

## API Reference

### Health Check

```http
GET /health
```

**Response**:
```json
{
  "status": "healthy",
  "model_loaded": true,
  "timestamp": "2024-01-01T12:00:00.000000"
}
```

### Analyze YouTube Video

```http
POST /predict/url
Content-Type: application/json

{
  "url": "https://www.youtube.com/watch?v=VIDEO_ID"
}
```

**Response**:
```json
{
  "prediction": "REAL",
  "confidence": 0.95,
  "frame_scores": [0.94, 0.96, 0.95, ...],
  "frames_analyzed": 30,
  "processing_time": 12.5,
  "video_id": "VIDEO_ID"
}
```

### Analyze Uploaded Video

```http
POST /predict/upload
Content-Type: multipart/form-data

file: <video_file>
```

**Response**:
```json
{
  "prediction": "FAKE",
  "confidence": 0.87,
  "frame_scores": [0.12, 0.15, 0.10, ...],
  "frames_analyzed": 30,
  "processing_time": 8.3
}
```

## Model Metrics

*Replace with actual metrics after training*

| Metric | Value |
|--------|-------|
| Accuracy | XX.XX% |
| Precision | XX.XX% |
| Recall | XX.XX% |
| F1-Score | XX.XX% |
| AUC-ROC | X.XXX |

### Confusion Matrix

```
              Predicted
              FAKE    REAL
Actual FAKE   XXXX    XXX
       REAL   XXX     XXXX
```

## Troubleshooting

### Common Issues

#### 1. "Server offline" in Chrome extension
- **Cause**: Flask server is not running
- **Solution**: Start the server with `python app.py` in the `flask_server` directory
- Ensure the server is running on port 5000

#### 2. "Model not found" error
- **Cause**: Model file missing from `flask_server/model/`
- **Solution**: Run the training notebook to export the model, or download a pre-trained model

#### 3. Video download fails
- **Cause**: yt-dlp issues or video restrictions
- **Solution**: 
  - Update yt-dlp: `pip install -U yt-dlp`
  - Some videos may be restricted and unable to be downloaded

#### 4. Extension not detecting videos
- **Cause**: Content script not loaded
- **Solution**: 
  - Refresh the YouTube page
  - Reload the extension from `chrome://extensions/`
  - Check that the extension has permissions for YouTube

#### 5. CUDA/GPU errors during training
- **Cause**: GPU memory issues or driver problems
- **Solution**:
  - Reduce batch size in the notebook
  - Update NVIDIA drivers
  - Set `CUDA_VISIBLE_DEVICES=""` to use CPU

#### 6. FFmpeg not found
- **Cause**: FFmpeg not installed or not in PATH
- **Solution**: Install FFmpeg and ensure it's accessible from command line
  ```bash
  ffmpeg -version  # Should show version info
  ```

### Logs Location

- **Flask Server**: Console output and `flask_server/logs/` (if configured)
- **Chrome Extension**: Browser DevTools console (F12 → Console)
  - Background script: `chrome://extensions/` → Extension → "Inspect views: service worker"
  - Content script: YouTube page console
  - Popup: Right-click extension icon → "Inspect popup"

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit changes: `git commit -m 'Add amazing feature'`
4. Push to branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

## License

This project is for educational purposes. Please respect the licenses of the datasets and libraries used.

---

## Acknowledgments

- **Dataset**: [Deepfake and Real Images](https://www.kaggle.com/datasets/manjilkarki/deepfake-and-real-images) by Manjil Karki on Kaggle
- **Model Architecture**: EfficientNet by Google Research
- **Libraries**: TensorFlow, Flask, yt-dlp, Chrome Extension APIs

---

<p align="center">
  Made with ❤️ for fighting misinformation
</p>
