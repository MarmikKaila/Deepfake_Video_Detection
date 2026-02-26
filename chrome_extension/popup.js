/**
 * DeepFake Detector - Popup Script
 * 
 * Handles the extension popup UI, displays analysis results,
 * and communicates with background script and Flask server.
 * 
 * @author DeepFake Detector Team
 * @version 1.0
 */

// ============================================================================
// CONFIGURATION (Loaded from config.js via AppConfig)
// ============================================================================

// CONFIG will be populated from AppConfig on initialization
let CONFIG = null;

// ============================================================================
// STATE MANAGEMENT
// ============================================================================

const STATE = {
  IDLE: 'idle',
  LOADING: 'loading',
  REAL: 'real',
  FAKE: 'fake',
  ERROR: 'error'
};

let currentState = STATE.IDLE;
let currentVideoId = null;
let currentResult = null;
let isServerOnline = false;

// ============================================================================
// DOM ELEMENTS
// ============================================================================

const elements = {
  mainContent: null,
  resultCard: null,
  stateIcon: null,
  stateText: null,
  stateDescription: null,
  confidenceSection: null,
  confidenceValue: null,
  confidenceFill: null,
  detailsSection: null,
  framesCount: null,
  processingTime: null,
  fakeFrames: null,
  realFrames: null,
  scoreChart: null,
  videoUrl: null,
  btnReanalyze: null,
  serverStatusDot: null,
  serverStatusText: null,
  aboutLink: null
};

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener('DOMContentLoaded', initialize);

/**
 * Initialize the popup extension.
 */
async function initialize() {
  // Load config from centralized config (AppConfig from config.js)
  await AppConfig.init();
  CONFIG = AppConfig.get();
  
  // Cache DOM elements
  cacheElements();
  
  // Setup event listeners
  setupEventListeners();
  
  // Check server status
  await checkServerStatus();
  
  // Load current tab's result
  await loadCurrentTabResult();
}

/**
 * Cache DOM element references.
 */
function cacheElements() {
  elements.mainContent = document.getElementById('main-content');
  elements.resultCard = document.getElementById('result-card');
  elements.stateIcon = document.getElementById('state-icon');
  elements.stateText = document.getElementById('state-text');
  elements.stateDescription = document.getElementById('state-description');
  elements.confidenceSection = document.getElementById('confidence-section');
  elements.confidenceValue = document.getElementById('confidence-value');
  elements.confidenceFill = document.getElementById('confidence-fill');
  elements.detailsSection = document.getElementById('details-section');
  elements.framesCount = document.getElementById('frames-count');
  elements.processingTime = document.getElementById('processing-time');
  elements.fakeFrames = document.getElementById('fake-frames');
  elements.realFrames = document.getElementById('real-frames');
  elements.scoreChart = document.getElementById('score-chart');
  elements.videoUrl = document.getElementById('video-url');
  elements.btnReanalyze = document.getElementById('btn-reanalyze');
  elements.serverStatusDot = document.getElementById('server-status-dot');
  elements.serverStatusText = document.getElementById('server-status-text');
  elements.settingsLink = document.getElementById('settings-link');
  elements.aboutLink = document.getElementById('about-link');
}

/**
 * Setup event listeners.
 */
function setupEventListeners() {
  // Re-analyze button
  elements.btnReanalyze.addEventListener('click', handleReanalyze);
  
  // Settings link
  elements.settingsLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
  
  // About link
  elements.aboutLink.addEventListener('click', (e) => {
    e.preventDefault();
    showAboutInfo();
  });
  
  // Listen for messages from background script
  chrome.runtime.onMessage.addListener(handleBackgroundMessage);
}

// ============================================================================
// SERVER COMMUNICATION
// ============================================================================

/**
 * Check if the Flask server is online.
 * @returns {Promise<boolean>} True if server is online
 */
async function checkServerStatus() {
  try {
    const apiUrl = AppConfig.getApiUrl(CONFIG.ENDPOINTS.HEALTH);
    const response = await fetch(apiUrl, {
      method: 'GET',
      headers: { 'Content-Type': 'application/json' }
    });
    
    if (response.ok) {
      const data = await response.json();
      isServerOnline = data.status === 'ok' && data.model_loaded;
      updateServerStatus(true, data.model_loaded);
      return true;
    }
  } catch (error) {
    console.log('Server health check failed:', error.message);
  }
  
  isServerOnline = false;
  updateServerStatus(false, false);
  return false;
}

/**
 * Update server status indicator in the UI.
 * @param {boolean} online - Whether server is reachable
 * @param {boolean} modelLoaded - Whether model is loaded
 */
function updateServerStatus(online, modelLoaded) {
  if (online && modelLoaded) {
    elements.serverStatusDot.className = 'status-dot online';
    elements.serverStatusText.textContent = 'Server Online';
    elements.btnReanalyze.disabled = currentState === STATE.LOADING;
  } else if (online && !modelLoaded) {
    elements.serverStatusDot.className = 'status-dot offline';
    elements.serverStatusText.textContent = 'Model Not Loaded';
    elements.btnReanalyze.disabled = true;
  } else {
    elements.serverStatusDot.className = 'status-dot offline';
    elements.serverStatusText.textContent = 'Server Offline';
    elements.btnReanalyze.disabled = true;
  }
}

// ============================================================================
// RESULT LOADING & DISPLAY
// ============================================================================

/**
 * Load the analysis result for the current tab.
 */
async function loadCurrentTabResult() {
  try {
    // Get current tab
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    
    if (!tab || !isYouTubeVideoPage(tab.url)) {
      updateUI(STATE.IDLE);
      return;
    }
    
    // Extract video ID
    currentVideoId = extractVideoId(tab.url);
    
    if (!currentVideoId) {
      updateUI(STATE.IDLE);
      return;
    }
    
    // Check cache for existing result
    const cachedResult = await getCachedResult(currentVideoId);
    
    if (cachedResult) {
      currentResult = cachedResult;
      displayResult(cachedResult);
    } else {
      // Check if analysis is in progress
      const inProgress = await chrome.storage.session.get(`analyzing_${currentVideoId}`);
      
      if (inProgress[`analyzing_${currentVideoId}`]) {
        updateUI(STATE.LOADING);
        pollForResult();
      } else {
        updateUI(STATE.IDLE, 'Video detected - Click Re-analyze to start');
        elements.btnReanalyze.disabled = !isServerOnline;
      }
    }
    
    // Update video URL display
    elements.videoUrl.textContent = truncateUrl(tab.url);
    
  } catch (error) {
    console.error('Error loading current tab result:', error);
    updateUI(STATE.ERROR, 'Failed to load result');
  }
}

/**
 * Get cached result from session storage.
 * @param {string} videoId - YouTube video ID
 * @returns {Promise<Object|null>} Cached result or null
 */
async function getCachedResult(videoId) {
  try {
    const key = `result_${videoId}`;
    const data = await chrome.storage.session.get(key);
    return data[key] || null;
  } catch (error) {
    console.error('Error getting cached result:', error);
    return null;
  }
}

/**
 * Display the analysis result in the UI.
 * @param {Object} result - Analysis result object
 */
function displayResult(result) {
  if (result.prediction === 'REAL') {
    updateUI(STATE.REAL);
  } else if (result.prediction === 'FAKE') {
    updateUI(STATE.FAKE);
  } else {
    updateUI(STATE.ERROR, result.message || 'Analysis failed');
    return;
  }
  
  // Update confidence
  const confidence = Math.round(result.confidence * 100);
  elements.confidenceValue.textContent = `${confidence}%`;
  elements.confidenceFill.style.width = `${confidence}%`;
  elements.confidenceFill.className = `confidence-fill ${result.prediction.toLowerCase()}`;
  elements.confidenceSection.classList.remove('hidden');
  
  // Update details
  elements.framesCount.textContent = result.frames_analyzed || '-';
  elements.processingTime.textContent = result.processing_time_seconds 
    ? `${result.processing_time_seconds.toFixed(1)}s` : '-';
  elements.fakeFrames.textContent = result.fake_frame_count || '0';
  elements.realFrames.textContent = result.real_frame_count || '0';
  
  // Draw frame score chart
  if (result.frame_scores && result.frame_scores.length > 0) {
    drawScoreChart(result.frame_scores);
  }
  
  // Show details section
  elements.detailsSection.classList.add('visible');
  
  // Enable re-analyze button
  elements.btnReanalyze.disabled = !isServerOnline;
}

// ============================================================================
// UI STATE MANAGEMENT
// ============================================================================

/**
 * Update the UI to reflect the current state.
 * @param {string} state - Current state
 * @param {string} [customMessage] - Optional custom message
 */
function updateUI(state, customMessage = null) {
  currentState = state;
  
  // Remove all state classes
  elements.mainContent.classList.remove('state-idle', 'state-loading', 'state-real', 'state-fake', 'state-error');
  
  // Add current state class
  elements.mainContent.classList.add(`state-${state}`);
  
  switch (state) {
    case STATE.IDLE:
      elements.stateIcon.textContent = '🎬';
      elements.stateText.textContent = 'Ready to Analyze';
      elements.stateDescription.textContent = customMessage || 'Navigate to a YouTube video to analyze';
      elements.confidenceSection.classList.add('hidden');
      elements.detailsSection.classList.remove('visible');
      elements.btnReanalyze.disabled = !isServerOnline || !currentVideoId;
      break;
      
    case STATE.LOADING:
      elements.stateIcon.textContent = '⏳';
      elements.stateText.textContent = 'Analyzing Video...';
      elements.stateDescription.textContent = customMessage || 'This may take a moment';
      elements.confidenceSection.classList.add('hidden');
      elements.detailsSection.classList.remove('visible');
      elements.btnReanalyze.disabled = true;
      break;
      
    case STATE.REAL:
      elements.stateIcon.textContent = '✅';
      elements.stateText.textContent = 'REAL VIDEO';
      elements.stateDescription.textContent = customMessage || 'This video appears to be authentic';
      break;
      
    case STATE.FAKE:
      elements.stateIcon.textContent = '⚠️';
      elements.stateText.textContent = 'DEEPFAKE DETECTED';
      elements.stateDescription.textContent = customMessage || 'This video shows signs of manipulation';
      break;
      
    case STATE.ERROR:
      elements.stateIcon.textContent = '❌';
      elements.stateText.textContent = 'Analysis Failed';
      elements.stateDescription.textContent = customMessage || 'Is the Flask server running?';
      elements.confidenceSection.classList.add('hidden');
      elements.detailsSection.classList.remove('visible');
      elements.btnReanalyze.disabled = !isServerOnline;
      break;
  }
}

// ============================================================================
// CHART RENDERING
// ============================================================================

/**
 * Draw the frame score distribution chart.
 * @param {number[]} scores - Array of frame scores
 */
function drawScoreChart(scores) {
  const canvas = elements.scoreChart;
  const ctx = canvas.getContext('2d');
  
  // Set canvas size
  const rect = canvas.getBoundingClientRect();
  canvas.width = rect.width * 2;  // 2x for retina
  canvas.height = rect.height * 2;
  ctx.scale(2, 2);
  
  const width = rect.width;
  const height = rect.height;
  const barWidth = (width - 20) / scores.length;
  const maxBarHeight = height - 10;
  
  // Clear canvas
  ctx.clearRect(0, 0, width, height);
  
  // Draw threshold line
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.3)';
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(10, maxBarHeight * 0.5);
  ctx.lineTo(width - 10, maxBarHeight * 0.5);
  ctx.stroke();
  ctx.setLineDash([]);
  
  // Draw bars
  scores.forEach((score, index) => {
    const barHeight = score * maxBarHeight;
    const x = 10 + index * barWidth;
    const y = maxBarHeight - barHeight;
    
    // Color based on score
    const isAboveThreshold = score > 0.5;
    const gradient = ctx.createLinearGradient(x, y, x, maxBarHeight);
    
    if (isAboveThreshold) {
      gradient.addColorStop(0, '#e74c3c');
      gradient.addColorStop(1, '#c0392b');
    } else {
      gradient.addColorStop(0, '#2ecc71');
      gradient.addColorStop(1, '#27ae60');
    }
    
    ctx.fillStyle = gradient;
    ctx.fillRect(x + 1, y + 5, barWidth - 2, barHeight);
  });
}

// ============================================================================
// EVENT HANDLERS
// ============================================================================

/**
 * Handle re-analyze button click.
 */
async function handleReanalyze() {
  if (!currentVideoId || !isServerOnline) return;
  
  // Clear cached result
  await chrome.storage.session.remove(`result_${currentVideoId}`);
  
  // Update UI to loading state
  updateUI(STATE.LOADING);
  
  try {
    // Call Flask API directly from popup (more reliable than going through background)
    const cleanUrl = `https://www.youtube.com/watch?v=${currentVideoId}`;
    
    console.log('[Popup] Starting analysis for:', currentVideoId);
    
    const apiUrl = AppConfig.getApiUrl(CONFIG.ENDPOINTS.PREDICT_URL);
    const response = await fetch(apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ youtube_url: cleanUrl })
    });
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || `Server error: ${response.status}`);
    }
    
    const result = await response.json();
    
    console.log('[Popup] Analysis result:', result);
    
    // Cache the result
    await chrome.storage.session.set({ [`result_${currentVideoId}`]: result });
    
    // Display result
    if (result && result.prediction) {
      currentResult = result;
      displayResult(result);
    } else {
      updateUI(STATE.ERROR, 'Invalid response from server');
    }
  } catch (error) {
    console.error('[Popup] Analysis error:', error);
    updateUI(STATE.ERROR, error.message || 'Analysis failed');
  }
}

/**
 * Handle messages from background script.
 * @param {Object} message - Message object
 */
function handleBackgroundMessage(message) {
  if (message.action === 'ANALYSIS_COMPLETE' && message.videoId === currentVideoId) {
    currentResult = message.result;
    displayResult(message.result);
  } else if (message.action === 'ANALYSIS_ERROR' && message.videoId === currentVideoId) {
    updateUI(STATE.ERROR, message.error);
  }
}

/**
 * Poll for analysis result.
 */
function pollForResult() {
  const pollInterval = setInterval(async () => {
    const result = await getCachedResult(currentVideoId);
    
    if (result) {
      clearInterval(pollInterval);
      currentResult = result;
      displayResult(result);
    }
    
    // Check if still analyzing
    const inProgress = await chrome.storage.session.get(`analyzing_${currentVideoId}`);
    if (!inProgress[`analyzing_${currentVideoId}`] && !result) {
      clearInterval(pollInterval);
      updateUI(STATE.ERROR, 'Analysis timed out');
    }
  }, CONFIG.POLL_INTERVAL);
  
  // Stop polling after 60 seconds
  setTimeout(() => clearInterval(pollInterval), 60000);
}

/**
 * Show about information.
 */
function showAboutInfo() {
  alert(
    'DeepFake Detector v1.0\n\n' +
    'This extension uses a CNN model (EfficientNetB4) to detect deepfake videos.\n\n' +
    'How it works:\n' +
    '1. Extracts frames from the video\n' +
    '2. Analyzes each frame using the trained model\n' +
    '3. Aggregates results using majority vote\n\n' +
    'Note: Requires the Flask server to be running locally.'
  );
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Check if URL is a YouTube video page.
 * @param {string} url - URL to check
 * @returns {boolean} True if YouTube video page
 */
function isYouTubeVideoPage(url) {
  if (!url) return false;
  return url.includes('youtube.com/watch') && url.includes('v=');
}

/**
 * Extract video ID from YouTube URL.
 * @param {string} url - YouTube URL
 * @returns {string|null} Video ID or null
 */
function extractVideoId(url) {
  const match = url.match(/[?&]v=([^&]+)/);
  return match ? match[1] : null;
}

/**
 * Truncate URL for display.
 * @param {string} url - URL to truncate
 * @returns {string} Truncated URL
 */
function truncateUrl(url) {
  if (url.length <= CONFIG.MAX_URL_LENGTH) return url;
  return url.substring(0, CONFIG.MAX_URL_LENGTH) + '...';
}
