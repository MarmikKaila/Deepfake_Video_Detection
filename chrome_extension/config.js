/**
 * DeepFake Detector - Centralized Configuration
 * 
 * This module provides centralized configuration management for the extension.
 * All configurable values are stored in chrome.storage.sync for persistence
 * and can be modified via the options page.
 * 
 * @author DeepFake Detector Team
 * @version 1.0
 */

// ============================================================================
// DEFAULT CONFIGURATION
// ============================================================================

const DEFAULT_CONFIG = {
  // API Settings
  API_BASE_URL: 'http://localhost:5000',
  
  // Endpoints (relative to API_BASE_URL)
  ENDPOINTS: {
    HEALTH: '/health',
    PREDICT_URL: '/predict/url',
    PREDICT_UPLOAD: '/predict/upload'
  },
  
  // Timeouts (in milliseconds)
  API_TIMEOUT: 300000,          // 5 minutes for video processing
  HEALTH_CHECK_INTERVAL: 30000,  // 30 seconds between health checks
  POLL_INTERVAL: 1000,           // 1 second for UI polling
  
  // Cache settings
  CACHE_PREFIX: 'result_',
  CACHE_DURATION: 3600000,       // 1 hour cache expiry
  
  // UI settings
  MAX_URL_LENGTH: 50,
  BADGE_POSITION: {
    top: '12px',
    right: '12px'
  },
  BADGE_ID: 'deepfake-detector-badge',
  DEBOUNCE_DELAY: 500
};

// ============================================================================
// CONFIG MANAGER
// ============================================================================

const ConfigManager = {
  /**
   * Cached configuration
   */
  _cache: null,
  
  /**
   * Get the current configuration.
   * @returns {Promise<Object>} Configuration object
   */
  async get() {
    if (this._cache) {
      return this._cache;
    }
    
    try {
      const stored = await chrome.storage.sync.get('config');
      const config = { ...DEFAULT_CONFIG, ...(stored.config || {}) };
      this._cache = config;
      return config;
    } catch (error) {
      console.error('[ConfigManager] Error loading config:', error);
      return { ...DEFAULT_CONFIG };
    }
  },
  
  /**
   * Get a specific configuration value.
   * @param {string} key - Configuration key
   * @returns {Promise<any>} Configuration value
   */
  async getValue(key) {
    const config = await this.get();
    return config[key];
  },
  
  /**
   * Update configuration values.
   * @param {Object} updates - Object with updated values
   * @returns {Promise<void>}
   */
  async set(updates) {
    try {
      const current = await this.get();
      const newConfig = { ...current, ...updates };
      await chrome.storage.sync.set({ config: newConfig });
      this._cache = newConfig;
      console.log('[ConfigManager] Configuration updated:', updates);
    } catch (error) {
      console.error('[ConfigManager] Error saving config:', error);
      throw error;
    }
  },
  
  /**
   * Reset configuration to defaults.
   * @returns {Promise<void>}
   */
  async reset() {
    try {
      await chrome.storage.sync.remove('config');
      this._cache = null;
      console.log('[ConfigManager] Configuration reset to defaults');
    } catch (error) {
      console.error('[ConfigManager] Error resetting config:', error);
      throw error;
    }
  },
  
  /**
   * Get the full API URL for an endpoint.
   * @param {string} endpoint - Endpoint path (e.g., '/health')
   * @returns {Promise<string>} Full API URL
   */
  async getApiUrl(endpoint) {
    const config = await this.get();
    return `${config.API_BASE_URL}${endpoint}`;
  },
  
  /**
   * Invalidate the cache (force reload from storage).
   */
  invalidateCache() {
    this._cache = null;
  }
};

// ============================================================================
// SYNC CONFIG CLASS (for synchronous access after initialization)
// ============================================================================

class SyncConfig {
  constructor() {
    this.config = { ...DEFAULT_CONFIG };
    this.initialized = false;
  }
  
  /**
   * Initialize by loading config from storage.
   * @returns {Promise<void>}
   */
  async init() {
    try {
      const stored = await chrome.storage.sync.get('config');
      this.config = { ...DEFAULT_CONFIG, ...(stored.config || {}) };
      this.initialized = true;
    } catch (error) {
      console.error('[SyncConfig] Init error:', error);
      this.config = { ...DEFAULT_CONFIG };
      this.initialized = true;
    }
    return this.config;
  }
  
  /**
   * Get the current config synchronously.
   * Must call init() first.
   * @returns {Object} Configuration object
   */
  get() {
    if (!this.initialized) {
      console.warn('[SyncConfig] Not initialized, using defaults');
    }
    return this.config;
  }
  
  /**
   * Get a specific value synchronously.
   * @param {string} key - Configuration key
   * @returns {any} Configuration value
   */
  getValue(key) {
    return this.config[key];
  }
  
  /**
   * Get full API URL for endpoint.
   * @param {string} endpoint - API endpoint
   * @returns {string} Full URL
   */
  getApiUrl(endpoint) {
    return `${this.config.API_BASE_URL}${endpoint}`;
  }
}

// Export for use - creates a singleton instance
const AppConfig = new SyncConfig();

// For environments that support ES modules
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DEFAULT_CONFIG, ConfigManager, SyncConfig, AppConfig };
}
