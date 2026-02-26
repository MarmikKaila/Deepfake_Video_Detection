/**
 * DeepFake Detector - Background Service Worker
 * 
 * This service worker handles:
 * 1. API communication with Flask server
 * 2. Result caching using chrome.storage.session
 * 3. Message routing between content script and popup
 * 4. Badge icon and text management
 * 
 * @author DeepFake Detector Team
 * @version 1.0
 */

// Import centralized configuration
importScripts('config.js');

// ============================================================================
// CONFIGURATION (Loaded from config.js via AppConfig)
// ============================================================================

// CONFIG will be populated from AppConfig on initialization
let CONFIG = null;

// ============================================================================
// STATE
// ============================================================================

const state = {
  pendingAnalysis: new Set(),
  serverOnline: false,
  lastHealthCheck: 0
};

// ============================================================================
// INITIALIZATION
// ============================================================================

/**
 * Initialize service worker.
 */
async function initialize() {
  console.log('[DeepFake Detector] Service worker started');
  
  // Load centralized config
  await AppConfig.init();
  CONFIG = AppConfig.get();
  console.log('[DeepFake Detector] Config loaded, API URL:', CONFIG.API_BASE_URL);
  
  // Set default badge
  chrome.action.setBadgeText({ text: '' });
  chrome.action.setBadgeBackgroundColor({ color: '#4c4c4c' });
  
  // Initial health check
  checkServerHealth();
  
  // Setup periodic health check
  setInterval(checkServerHealth, CONFIG.HEALTH_CHECK_INTERVAL);
}

// Run initialization
initialize();

// ============================================================================
// MESSAGE HANDLING
// ============================================================================

/**
 * Listen for messages from content script and popup.
 */
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  console.log('[DeepFake Detector] Received message:', message.action);
  
  // Handle async responses properly
  handleMessage(message, sender, sendResponse);
  
  // Return true to indicate async response
  return true;
});

/**
 * Handle incoming messages.
 * @param {Object} message - Message object
 * @param {Object} sender - Message sender
 * @param {Function} sendResponse - Response function
 */
async function handleMessage(message, sender, sendResponse) {
  try {
    switch (message.action) {
      case 'VIDEO_DETECTED':
        await handleVideoDetected(message, sender.tab?.id);
        sendResponse({ success: true });
        break;
        
      case 'CHECK_SERVER_HEALTH':
        const isOnline = await checkServerHealth();
        sendResponse({ online: isOnline });
        break;
        
      case 'GET_CACHED_RESULT':
        const result = await getCachedResult(message.videoId);
        sendResponse({ result });
        break;
        
      case 'ANALYZE_VIDEO':
        const analysisResult = await analyzeVideo(message.videoId, message.videoUrl);
        sendResponse(analysisResult);
        break;
        
      case 'OPEN_POPUP':
        // Can't programmatically open popup, but can notify
        sendResponse({ success: true });
        break;
        
      case 'GET_ANALYSIS_STATUS':
        sendResponse({
          isPending: state.pendingAnalysis.has(message.videoId),
          serverOnline: state.serverOnline
        });
        break;
        
      default:
        sendResponse({ error: 'Unknown action' });
    }
  } catch (error) {
    console.error('[DeepFake Detector] Error handling message:', error);
    sendResponse({ error: error.message });
  }
}

// ============================================================================
// VIDEO ANALYSIS
// ============================================================================

/**
 * Handle video detection from content script.
 * @param {Object} message - Message with videoId and videoUrl
 * @param {number} tabId - Tab ID where video was detected
 */
async function handleVideoDetected(message, tabId) {
  const { videoId, videoUrl } = message;
  
  console.log('[DeepFake Detector] Video detected:', videoId);
  
  // Check if already analyzing
  if (state.pendingAnalysis.has(videoId)) {
    console.log('[DeepFake Detector] Already analyzing:', videoId);
    return;
  }
  
  // Check cache first
  const cached = await getCachedResult(videoId);
  if (cached) {
    console.log('[DeepFake Detector] Using cached result for:', videoId);
    notifyResult(videoId, cached, tabId);
    return;
  }
  
  // Start analysis
  await analyzeVideo(videoId, videoUrl, tabId);
}

/**
 * Analyze a video for deepfakes.
 * @param {string} videoId - YouTube video ID
 * @param {string} videoUrl - Full video URL
 * @param {number} tabId - Tab ID for notifications
 * @returns {Object} Analysis result
 */
async function analyzeVideo(videoId, videoUrl, tabId = null) {
  // Check server health first
  if (!state.serverOnline) {
    await checkServerHealth();
    if (!state.serverOnline) {
      const error = { error: 'Server offline' };
      await chrome.storage.session.remove(`analyzing_${videoId}`);
      notifyError(videoId, error, tabId);
      return error;
    }
  }
  
  // Mark as pending
  state.pendingAnalysis.add(videoId);
  
  // Set analyzing flag in storage (for popup polling)
  await chrome.storage.session.set({ [`analyzing_${videoId}`]: true });
  
  // Update badge to show analyzing
  updateBadge('analyzing', videoId);
  
  // Notify content script
  notifyAnalysisStarted(videoId, tabId);
  
  try {
    console.log('[DeepFake Detector] Starting analysis for:', videoId);
    
    // Clean URL (ensure it's the proper YouTube format)
    const cleanUrl = `https://www.youtube.com/watch?v=${videoId}`;
    
    // Setup timeout for the API call
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), CONFIG.TIMEOUT);
    
    // Call Flask API
    const response = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.PREDICT_URL}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ youtube_url: cleanUrl }),
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    if (!response.ok) {
      const errorData = await response.json().catch(() => ({}));
      throw new Error(errorData.message || `API error: ${response.status}`);
    }
    
    const result = await response.json();
    
    console.log('[DeepFake Detector] Analysis complete:', result);
    
    // Cache the result
    await cacheResult(videoId, result);
    
    // Clear analyzing flag
    await chrome.storage.session.remove(`analyzing_${videoId}`);
    
    // Update badge
    updateBadge(result.prediction.toLowerCase(), videoId);
    
    // Notify content script and popup
    notifyResult(videoId, result, tabId);
    
    return result;
    
  } catch (error) {
    console.error('[DeepFake Detector] Analysis error:', error);
    
    const errorResult = {
      error: error.message,
      prediction: 'ERROR'
    };
    
    // Clear analyzing flag
    await chrome.storage.session.remove(`analyzing_${videoId}`);
    
    updateBadge('error', videoId);
    notifyError(videoId, errorResult, tabId);
    
    return errorResult;
    
  } finally {
    state.pendingAnalysis.delete(videoId);
  }
}

// ============================================================================
// CACHE MANAGEMENT
// ============================================================================

/**
 * Get cached result for a video.
 * @param {string} videoId - YouTube video ID
 * @returns {Object|null} Cached result or null
 */
async function getCachedResult(videoId) {
  try {
    const key = `${CONFIG.CACHE_PREFIX}${videoId}`;
    const data = await chrome.storage.session.get(key);
    return data[key] || null;
  } catch (error) {
    console.error('[DeepFake Detector] Cache read error:', error);
    return null;
  }
}

/**
 * Cache analysis result.
 * @param {string} videoId - YouTube video ID
 * @param {Object} result - Analysis result
 */
async function cacheResult(videoId, result) {
  try {
    const key = `${CONFIG.CACHE_PREFIX}${videoId}`;
    await chrome.storage.session.set({ [key]: result });
    console.log('[DeepFake Detector] Result cached for:', videoId);
  } catch (error) {
    console.error('[DeepFake Detector] Cache write error:', error);
  }
}

// ============================================================================
// NOTIFICATIONS
// ============================================================================

/**
 * Notify that analysis has started.
 * @param {string} videoId - Video ID
 * @param {number} tabId - Tab ID
 */
function notifyAnalysisStarted(videoId, tabId) {
  const message = {
    action: 'ANALYSIS_STARTED',
    videoId
  };
  
  // Notify specific tab if provided
  if (tabId) {
    chrome.tabs.sendMessage(tabId, message).catch(() => {});
  }
  
  // Broadcast to all YouTube tabs
  broadcastToYouTubeTabs(message);
}

/**
 * Notify about analysis result.
 * @param {string} videoId - Video ID
 * @param {Object} result - Analysis result
 * @param {number} tabId - Tab ID
 */
function notifyResult(videoId, result, tabId) {
  const message = {
    action: 'ANALYSIS_COMPLETE',
    videoId,
    result
  };
  
  if (tabId) {
    chrome.tabs.sendMessage(tabId, message).catch(() => {});
  }
  
  broadcastToYouTubeTabs(message);
}

/**
 * Notify about analysis error.
 * @param {string} videoId - Video ID
 * @param {Object} error - Error details
 * @param {number} tabId - Tab ID
 */
function notifyError(videoId, error, tabId) {
  const message = {
    action: 'ANALYSIS_ERROR',
    videoId,
    error
  };
  
  if (tabId) {
    chrome.tabs.sendMessage(tabId, message).catch(() => {});
  }
  
  broadcastToYouTubeTabs(message);
}

/**
 * Broadcast message to all YouTube tabs.
 * @param {Object} message - Message to broadcast
 */
async function broadcastToYouTubeTabs(message) {
  try {
    const tabs = await chrome.tabs.query({ url: '*://www.youtube.com/*' });
    for (const tab of tabs) {
      chrome.tabs.sendMessage(tab.id, message).catch(() => {});
    }
  } catch (error) {
    console.error('[DeepFake Detector] Broadcast error:', error);
  }
}

// ============================================================================
// BADGE MANAGEMENT
// ============================================================================

/**
 * Update extension badge.
 * @param {string} status - Status: 'analyzing', 'real', 'fake', 'error', 'offline'
 * @param {string} videoId - Current video ID
 */
function updateBadge(status, videoId) {
  const badgeConfig = {
    analyzing: {
      text: '...',
      color: '#3498db'
    },
    real: {
      text: '✓',
      color: '#2ecc71'
    },
    fake: {
      text: '!',
      color: '#e74c3c'
    },
    error: {
      text: '?',
      color: '#f1c40f'
    },
    offline: {
      text: 'X',
      color: '#95a5a6'
    }
  };
  
  const config = badgeConfig[status] || badgeConfig.error;
  
  chrome.action.setBadgeText({ text: config.text });
  chrome.action.setBadgeBackgroundColor({ color: config.color });
}

// ============================================================================
// SERVER HEALTH
// ============================================================================

/**
 * Check Flask server health.
 * @returns {boolean} True if server is online
 */
async function checkServerHealth() {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch(`${CONFIG.API_BASE_URL}${CONFIG.ENDPOINTS.HEALTH}`, {
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    if (response.ok) {
      state.serverOnline = true;
      state.lastHealthCheck = Date.now();
      console.log('[DeepFake Detector] Server online');
      return true;
    }
    
    throw new Error('Server returned non-OK status');
    
  } catch (error) {
    state.serverOnline = false;
    console.log('[DeepFake Detector] Server offline:', error.message);
    return false;
  }
}

// ============================================================================
// EXTENSION LIFECYCLE
// ============================================================================

/**
 * Handle extension installation.
 */
chrome.runtime.onInstalled.addListener((details) => {
  console.log('[DeepFake Detector] Extension installed:', details.reason);
  
  if (details.reason === 'install') {
    // First install - could show onboarding page
    console.log('[DeepFake Detector] Welcome to DeepFake Detector!');
  } else if (details.reason === 'update') {
    console.log('[DeepFake Detector] Updated from', details.previousVersion);
  }
});

/**
 * Handle extension startup.
 */
chrome.runtime.onStartup.addListener(() => {
  console.log('[DeepFake Detector] Extension started');
  initialize();
});

/**
 * Handle tab updates to detect YouTube navigation.
 */
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url?.includes('youtube.com/watch')) {
    // Tab navigation complete on YouTube video page
    // Content script should handle this, but we can trigger health check
    checkServerHealth();
  }
});
