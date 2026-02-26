/**
 * DeepFake Detector - Options Page Script
 * 
 * Handles settings configuration for the extension.
 * 
 * @author DeepFake Detector Team
 * @version 1.0
 */

// ============================================================================
// DOM ELEMENTS
// ============================================================================

const elements = {
  apiUrl: null,
  apiTimeout: null,
  healthInterval: null,
  btnTest: null,
  btnSave: null,
  btnReset: null,
  serverStatus: null,
  serverStatusText: null,
  statusMessage: null,
  currentValues: null
};

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener('DOMContentLoaded', initialize);

/**
 * Initialize the options page.
 */
async function initialize() {
  // Cache DOM elements
  cacheElements();
  
  // Setup event listeners
  setupEventListeners();
  
  // Load current configuration
  await loadCurrentConfig();
  
  // Display current values
  updateCurrentValuesDisplay();
}

/**
 * Cache DOM element references.
 */
function cacheElements() {
  elements.apiUrl = document.getElementById('api-url');
  elements.apiTimeout = document.getElementById('api-timeout');
  elements.healthInterval = document.getElementById('health-interval');
  elements.btnTest = document.getElementById('btn-test');
  elements.btnSave = document.getElementById('btn-save');
  elements.btnReset = document.getElementById('btn-reset');
  elements.serverStatus = document.getElementById('server-status');
  elements.serverStatusText = document.getElementById('server-status-text');
  elements.statusMessage = document.getElementById('status-message');
  elements.currentValues = document.getElementById('current-values');
}

/**
 * Setup event listeners.
 */
function setupEventListeners() {
  elements.btnTest.addEventListener('click', testConnection);
  elements.btnSave.addEventListener('click', saveSettings);
  elements.btnReset.addEventListener('click', resetSettings);
}

// ============================================================================
// CONFIGURATION MANAGEMENT
// ============================================================================

/**
 * Load and display current configuration.
 */
async function loadCurrentConfig() {
  await AppConfig.init();
  const config = AppConfig.get();
  
  // Populate form fields
  elements.apiUrl.value = config.API_BASE_URL || DEFAULT_CONFIG.API_BASE_URL;
  elements.apiTimeout.value = (config.API_TIMEOUT || DEFAULT_CONFIG.API_TIMEOUT) / 1000;
  elements.healthInterval.value = (config.HEALTH_CHECK_INTERVAL || DEFAULT_CONFIG.HEALTH_CHECK_INTERVAL) / 1000;
}

/**
 * Update the current values display.
 */
async function updateCurrentValuesDisplay() {
  await AppConfig.init();
  const config = AppConfig.get();
  
  elements.currentValues.innerHTML = `
<code>API_BASE_URL:</code> ${config.API_BASE_URL}
<code>API_TIMEOUT:</code> ${config.API_TIMEOUT / 1000}s
<code>HEALTH_CHECK_INTERVAL:</code> ${config.HEALTH_CHECK_INTERVAL / 1000}s
<code>CACHE_PREFIX:</code> ${config.CACHE_PREFIX}
<code>BADGE_ID:</code> ${config.BADGE_ID}
  `.trim();
}

/**
 * Save settings to storage.
 */
async function saveSettings() {
  try {
    const apiUrl = elements.apiUrl.value.trim() || DEFAULT_CONFIG.API_BASE_URL;
    const apiTimeout = (parseInt(elements.apiTimeout.value) || 300) * 1000;
    const healthInterval = (parseInt(elements.healthInterval.value) || 30) * 1000;
    
    // Validate URL
    if (!isValidUrl(apiUrl)) {
      showStatus('Invalid API URL format', 'error');
      return;
    }
    
    // Save to storage
    await ConfigManager.set({
      API_BASE_URL: apiUrl,
      API_TIMEOUT: apiTimeout,
      HEALTH_CHECK_INTERVAL: healthInterval
    });
    
    // Reload config
    AppConfig.invalidateCache();
    await AppConfig.init();
    
    // Update display
    updateCurrentValuesDisplay();
    
    showStatus('Settings saved successfully! Reload the extension to apply changes.', 'success');
    
  } catch (error) {
    console.error('Error saving settings:', error);
    showStatus('Failed to save settings: ' + error.message, 'error');
  }
}

/**
 * Reset settings to defaults.
 */
async function resetSettings() {
  if (!confirm('Are you sure you want to reset all settings to defaults?')) {
    return;
  }
  
  try {
    await ConfigManager.reset();
    
    // Reload config
    AppConfig.invalidateCache();
    await loadCurrentConfig();
    
    // Update display
    updateCurrentValuesDisplay();
    
    showStatus('Settings reset to defaults', 'success');
    
  } catch (error) {
    console.error('Error resetting settings:', error);
    showStatus('Failed to reset settings: ' + error.message, 'error');
  }
}

// ============================================================================
// SERVER CONNECTION TEST
// ============================================================================

/**
 * Test connection to the Flask server.
 */
async function testConnection() {
  const apiUrl = elements.apiUrl.value.trim() || DEFAULT_CONFIG.API_BASE_URL;
  
  if (!isValidUrl(apiUrl)) {
    showServerStatus('offline', 'Invalid URL format');
    return;
  }
  
  showServerStatus('testing', 'Testing connection...');
  
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);
    
    const response = await fetch(`${apiUrl}/health`, {
      method: 'GET',
      signal: controller.signal
    });
    
    clearTimeout(timeoutId);
    
    if (response.ok) {
      const data = await response.json();
      
      if (data.status === 'ok' && data.model_loaded) {
        showServerStatus('online', `Server online - Model loaded (TF ${data.tensorflow_version || 'unknown'})`);
      } else if (data.status === 'ok') {
        showServerStatus('offline', 'Server online but model not loaded');
      } else {
        showServerStatus('offline', 'Server returned unexpected status');
      }
    } else {
      showServerStatus('offline', `Server returned status ${response.status}`);
    }
    
  } catch (error) {
    if (error.name === 'AbortError') {
      showServerStatus('offline', 'Connection timed out');
    } else {
      showServerStatus('offline', `Connection failed: ${error.message}`);
    }
  }
}

/**
 * Update server status display.
 * @param {string} status - 'online', 'offline', or 'testing'
 * @param {string} message - Status message
 */
function showServerStatus(status, message) {
  elements.serverStatus.className = 'server-test-status';
  
  if (status === 'online') {
    elements.serverStatus.classList.add('online');
  } else if (status === 'offline') {
    elements.serverStatus.classList.add('offline');
  }
  
  elements.serverStatusText.textContent = message;
}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

/**
 * Validate URL format.
 * @param {string} url - URL to validate
 * @returns {boolean} True if valid URL
 */
function isValidUrl(url) {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
}

/**
 * Show status message.
 * @param {string} message - Message to display
 * @param {string} type - 'success' or 'error'
 */
function showStatus(message, type) {
  elements.statusMessage.textContent = message;
  elements.statusMessage.className = `status-message ${type}`;
  
  // Auto-hide after 5 seconds
  setTimeout(() => {
    elements.statusMessage.className = 'status-message';
  }, 5000);
}
