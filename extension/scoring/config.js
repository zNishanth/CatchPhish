// Single-file configurable decision thresholds and timing constants for CatchPhish.
(function (root) {
  "use strict";

  const CONFIG = {
    SAFE_MAX: 39,
    SUSPICIOUS_MAX: 80,
    DEEP_SCAN_MIN: 30,
    DEEP_SCAN_MAX: 80,
    VERDICT_CACHE_TTL_MS: 6 * 60 * 60 * 1000, // 6 hours
    API_TIMEOUT_MS: 4000,
    SUSPICIOUS_DELAY_SEC: 3,
    DEFAULT_BACKEND_URL: "http://127.0.0.1:8000",
    SUPPORTED_LANGS: ["en", "hi", "kn", "ta", "te", "ml", "bn", "mr", "es", "fr", "ru", "ur"],
    RTL_LANGS: ["ur"],
  };

  function scoreToVerdict(score) {
    const s = Math.max(0, Math.min(100, Math.round(Number(score) || 0)));
    if (s <= CONFIG.SAFE_MAX) return "safe";
    if (s <= CONFIG.SUSPICIOUS_MAX) return "suspicious";
    return "dangerous";
  }

  root.CatchPhishConfig = { ...CONFIG, scoreToVerdict };
  if (typeof module !== "undefined" && module.exports) {
    module.exports = root.CatchPhishConfig;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
