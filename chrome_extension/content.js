/**
 * DeepFake Detector - Content Script
 * 
 * This script runs on YouTube pages and:
 * 1. Detects when a video page is loaded
 * 2. Extracts the video URL and ID
 * 3. Injects a status badge into the video player
 * 4. Communicates with the background script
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
// STATE
// ============================================================================

let currentVideoId = null;
let currentBadge = null;
let debounceTimer = null;

// ============================================================================
// INITIALIZATION
// ============================================================================

/**
 * Initialize content script when DOM is ready.
 */
async function initialize() {
  console.log('[DeepFake Detector] Content script loaded');
  
  // Load centralized config
  await AppConfig.init();
  CONFIG = AppConfig.get();
  
  // Check initial page
  checkCurrentPage();
  
  // Setup observers for SPA navigation
  setupNavigationObserver();
  
  // Listen for messages from background script
  chrome.runtime.onMessage.addListener(handleMessage);
  
  // Listen for storage changes (results cached by popup or background)
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'session' && currentVideoId) {
      const key = `result_${currentVideoId}`;
      if (changes[key] && changes[key].newValue) {
        console.log('[DeepFake Detector] Storage updated, showing result');
        updateBadgeFromResult(changes[key].newValue);
      }
    }
  });
}

// Initialize when document is ready
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initialize);
} else {
  initialize();
}

// ============================================================================
// NAVIGATION DETECTION
// ============================================================================

/**
 * Setup observers to detect YouTube SPA navigation.
 */
function setupNavigationObserver() {
  // Watch for URL changes via History API
  let lastUrl = window.location.href;
  
  // Mutation Observer for YouTube's SPA navigation
  const observer = new MutationObserver(() => {
    if (window.location.href !== lastUrl) {
      lastUrl = window.location.href;
      debouncePageCheck();
    }
  });
  
  // Observe the document for changes
  observer.observe(document.documentElement, {
    childList: true,
    subtree: true
  });
  
  // Also listen for popstate (back/forward navigation)
  window.addEventListener('popstate', debouncePageCheck);
  
  // Watch for YouTube's navigation events via yt-navigate-finish
  window.addEventListener('yt-navigate-finish', debouncePageCheck);
}

/**
 * Debounce page check to avoid excessive processing.
 */
function debouncePageCheck() {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }
  debounceTimer = setTimeout(checkCurrentPage, CONFIG.DEBOUNCE_DELAY);
}

/**
 * Check the current page and handle video detection.
 */
function checkCurrentPage() {
  const url = window.location.href;
  
  // Check if this is a YouTube video page
  if (!isYouTubeVideoPage(url)) {
    removeBadge();
    currentVideoId = null;
    return;
  }
  
  // Extract video ID
  const videoId = extractVideoId(url);
  
  if (!videoId) {
    removeBadge();
    currentVideoId = null;
    return;
  }
  
  // Check if this is a new video
  if (videoId !== currentVideoId) {
    currentVideoId = videoId;
    
    console.log('[DeepFake Detector] Video detected:', videoId);
    
    // Notify background script
    notifyBackgroundScript(videoId, url);
    
    // Check for cached result first, then show appropriate badge
    checkCachedResultOrReady(videoId);
  }
}

// ============================================================================
// COMMUNICATION
// ============================================================================

/**
 * Notify background script about detected video.
 * @param {string} videoId - YouTube video ID
 * @param {string} videoUrl - Full video URL
 */
function notifyBackgroundScript(videoId, videoUrl) {
  chrome.runtime.sendMessage({
    action: 'VIDEO_DETECTED',
    videoId: videoId,
    videoUrl: videoUrl
  });
}

/**
 * Check for cached result or show ready badge.
 * @param {string} videoId - YouTube video ID
 */
async function checkCachedResultOrReady(videoId) {
  try {
    const key = `result_${videoId}`;
    const data = await chrome.storage.session.get(key);
    
    if (data[key]) {
      updateBadgeFromResult(data[key]);
    } else {
      // No cached result - show ready badge (user should click extension to analyze)
      showBadge('ready', 'Click to Scan');
    }
  } catch (error) {
    console.error('[DeepFake Detector] Error checking cache:', error);
    showBadge('ready', 'Click to Scan');
  }
}

/**
 * Check for cached result in storage.
 * @param {string} videoId - YouTube video ID
 */
async function checkCachedResult(videoId) {
  try {
    const key = `result_${videoId}`;
    const data = await chrome.storage.session.get(key);
    
    if (data[key]) {
      updateBadgeFromResult(data[key]);
    }
  } catch (error) {
    console.error('[DeepFake Detector] Error checking cache:', error);
  }
}

/**
 * Handle messages from background script.
 * @param {Object} message - Message object
 * @param {Object} sender - Message sender
 * @param {Function} sendResponse - Response function
 */
function handleMessage(message, sender, sendResponse) {
  console.log('[DeepFake Detector] Received message:', message.action);
  
  switch (message.action) {
    case 'ANALYSIS_STARTED':
      if (message.videoId === currentVideoId) {
        showBadge('analyzing', 'Analyzing...');
      }
      break;
      
    case 'ANALYSIS_COMPLETE':
      if (message.videoId === currentVideoId) {
        updateBadgeFromResult(message.result);
      }
      break;
      
    case 'ANALYSIS_ERROR':
      if (message.videoId === currentVideoId) {
        showBadge('error', 'Error');
      }
      break;
      
    case 'GET_VIDEO_INFO':
      sendResponse({
        videoId: currentVideoId,
        videoUrl: window.location.href
      });
      break;
  }
  
  return true;
}

/**
 * Update badge based on analysis result.
 * @param {Object} result - Analysis result
 */
function updateBadgeFromResult(result) {
  if (!result) return;
  
  const confidence = Math.round(result.confidence * 100);
  
  if (result.prediction === 'REAL') {
    showBadge('real', `REAL (${confidence}%)`);
  } else if (result.prediction === 'FAKE') {
    showBadge('fake', `FAKE (${confidence}%)`);
  } else {
    showBadge('error', 'Error');
  }
}

// ============================================================================
// BADGE INJECTION
// ============================================================================

/**
 * Show the status badge on the video player.
 * @param {string} type - Badge type: 'analyzing', 'real', 'fake', 'error'
 * @param {string} text - Text to display
 */
function showBadge(type, text) {
  // Remove existing badge
  removeBadge();
  
  // Find video player container
  const playerContainer = findPlayerContainer();
  
  if (!playerContainer) {
    console.log('[DeepFake Detector] Video player not found, retrying...');
    setTimeout(() => showBadge(type, text), 1000);
    return;
  }
  
  // Create badge element
  const badge = createBadgeElement(type, text);
  
  // Ensure player container has relative positioning
  const computedStyle = window.getComputedStyle(playerContainer);
  if (computedStyle.position === 'static') {
    playerContainer.style.position = 'relative';
  }
  
  // Append badge to player
  playerContainer.appendChild(badge);
  currentBadge = badge;
  
  console.log('[DeepFake Detector] Badge displayed:', type, text);
}

/**
 * Find the YouTube video player container.
 * @returns {Element|null} Player container element
 */
function findPlayerContainer() {
  // Try different selectors for YouTube player
  const selectors = [
    '#movie_player',
    '.html5-video-player',
    '#player-container-inner',
    '#ytd-player',
    '.ytd-player'
  ];
  
  for (const selector of selectors) {
    const element = document.querySelector(selector);
    if (element) return element;
  }
  
  return null;
}

/**
 * Create the badge DOM element.
 * @param {string} type - Badge type
 * @param {string} text - Badge text
 * @returns {HTMLElement} Badge element
 */
function createBadgeElement(type, text) {
  const badge = document.createElement('div');
  badge.id = CONFIG.BADGE_ID;
  
  // Base styles
  Object.assign(badge.style, {
    position: 'absolute',
    top: CONFIG.BADGE_POSITION.top,
    right: CONFIG.BADGE_POSITION.right,
    zIndex: '9999',
    display: 'flex',
    alignItems: 'center',
    gap: '6px',
    padding: '8px 14px',
    borderRadius: '20px',
    fontSize: '13px',
    fontWeight: '600',
    fontFamily: 'system-ui, -apple-system, sans-serif',
    boxShadow: '0 2px 10px rgba(0,0,0,0.3)',
    transition: 'all 0.3s ease',
    cursor: 'pointer',
    userSelect: 'none',
    backdropFilter: 'blur(8px)',
    WebkitBackdropFilter: 'blur(8px)'
  });
  
  // Type-specific styles
  const typeStyles = {
    analyzing: {
      background: 'rgba(52, 152, 219, 0.9)',
      color: '#ffffff',
      icon: '🔍'
    },
    ready: {
      background: 'rgba(155, 89, 182, 0.9)',
      color: '#ffffff',
      icon: '🎬'
    },
    real: {
      background: 'rgba(46, 204, 113, 0.9)',
      color: '#ffffff',
      icon: '✅'
    },
    fake: {
      background: 'rgba(231, 76, 60, 0.9)',
      color: '#ffffff',
      icon: '⚠️'
    },
    error: {
      background: 'rgba(241, 196, 15, 0.9)',
      color: '#000000',
      icon: '❌'
    }
  };
  
  const style = typeStyles[type] || typeStyles.analyzing;
  
  badge.style.background = style.background;
  badge.style.color = style.color;
  
  // Create icon
  const icon = document.createElement('span');
  icon.textContent = style.icon;
  icon.style.fontSize = '14px';
  
  // Add spinning animation for analyzing state
  if (type === 'analyzing') {
    icon.style.animation = 'df-spin 1s linear infinite';
    
    // Add keyframes if not exists
    if (!document.getElementById('df-keyframes')) {
      const styleSheet = document.createElement('style');
      styleSheet.id = 'df-keyframes';
      styleSheet.textContent = `
        @keyframes df-spin {
          0% { transform: rotate(0deg); }
          100% { transform: rotate(360deg); }
        }
      `;
      document.head.appendChild(styleSheet);
    }
  }
  
  // Create text
  const textSpan = document.createElement('span');
  textSpan.textContent = text;
  
  badge.appendChild(icon);
  badge.appendChild(textSpan);
  
  // Add hover effect
  badge.addEventListener('mouseenter', () => {
    badge.style.transform = 'scale(1.05)';
    badge.style.boxShadow = '0 4px 15px rgba(0,0,0,0.4)';
  });
  
  badge.addEventListener('mouseleave', () => {
    badge.style.transform = 'scale(1)';
    badge.style.boxShadow = '0 2px 10px rgba(0,0,0,0.3)';
  });
  
  // Click to show details
  badge.addEventListener('click', () => {
    // Open extension popup or show tooltip
    chrome.runtime.sendMessage({ action: 'OPEN_POPUP' });
  });
  
  return badge;
}

/**
 * Remove the status badge from the page.
 */
function removeBadge() {
  const existingBadge = document.getElementById(CONFIG.BADGE_ID);
  if (existingBadge) {
    existingBadge.remove();
  }
  currentBadge = null;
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
