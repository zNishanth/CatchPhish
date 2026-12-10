// CatchPhish MV3 service worker: pre-navigation safety gate + 2-step scoring + 6h cache.
importScripts("url_scorer.js", "scoring/config.js");

const CFG = globalThis.CatchPhishConfig;
const DEFAULTS = {
  backendUrl: CFG.DEFAULT_BACKEND_URL,
  autoScan: true,
  gateEnabled: true,
  scanFileUrls: false,
  sendFullUrlDeep: true,
  userAllowlist: [],
};

let _localAssetsPromise = null;
let _modelUrlJson = null;
let _allowlistTop5k = new Set();
let _blocklistUrls = new Set();
let _blocklistDomains = new Set();
let _blocklistSyncedAt = 0;

chrome.storage.local.get(["_blocklistUrls", "_blocklistDomains", "_blocklistSyncedAt"], (st) => {
  if (Array.isArray(st._blocklistUrls)) _blocklistUrls = new Set(st._blocklistUrls);
  if (Array.isArray(st._blocklistDomains)) _blocklistDomains = new Set(st._blocklistDomains);
  if (typeof st._blocklistSyncedAt === "number") _blocklistSyncedAt = st._blocklistSyncedAt;
});

if (chrome.alarms) {
  chrome.alarms.create("catchphish-blocklist-sync", { periodInMinutes: 15 });
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm.name === "catchphish-blocklist-sync") {
      _blocklistSyncedAt = 0;
      syncBlocklistIfStale();
    }
  });
}

async function ensureLocalAssets() {
  if (!_localAssetsPromise) {
    _localAssetsPromise = (async () => {
      try {
        const [mRes, aRes] = await Promise.all([
          fetch(chrome.runtime.getURL("model_url.json")),
          fetch(chrome.runtime.getURL("allowlist_top5k.json")),
        ]);
        if (mRes.ok) _modelUrlJson = await mRes.json();
        if (aRes.ok) {
          const list = await aRes.json();
          if (Array.isArray(list)) _allowlistTop5k = new Set(list.map((d) => String(d).toLowerCase()));
        }
      } catch (_) {}
    })();
  }
  await _localAssetsPromise;
}

async function cfg() {
  return chrome.storage.local.get({ ...DEFAULTS, accessToken: null, refreshToken: null });
}

function normalizeCacheKey(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return "vcache:" + (u.origin + u.pathname).toLowerCase();
  } catch (_) {
    return "vcache:" + String(rawUrl || "").toLowerCase();
  }
}

async function getCachedVerdict(rawUrl) {
  const key = normalizeCacheKey(rawUrl);
  const res = await chrome.storage.local.get(key);
  const entry = res[key];
  if (!entry) return null;
  if (Date.now() - entry.ts > CFG.VERDICT_CACHE_TTL_MS) {
    chrome.storage.local.remove(key);
    return null;
  }
  return entry;
}

async function setCachedVerdict(rawUrl, data) {
  const key = normalizeCacheKey(rawUrl);
  await chrome.storage.local.set({ [key]: { ...data, ts: Date.now() } });
}

function isInternalOrSkipped(rawUrl, scanFileUrls = false) {
  try {
    const u = new URL(rawUrl);
    const p = u.protocol.toLowerCase();
    if (p === "chrome:" || p === "chrome-extension:" || p === "about:" || p === "edge:" || p === "moz-extension:" || p === "javascript:" || p === "data:") {
      return true;
    }
    if (p === "file:" && !scanFileUrls) return true;
    if ((u.hostname === "127.0.0.1" || u.hostname === "localhost") && u.port === "8000") return true;
    return false;
  } catch (_) {
    return true;
  }
}

async function callApi(path, { method = "GET", body, auth = false, timeoutMs = CFG.API_TIMEOUT_MS, _retried = false } = {}) {
  const startedAt = Date.now();
  const c = await cfg();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const headers = { "Content-Type": "application/json" };
    if (auth && c.accessToken) headers.Authorization = `Bearer ${c.accessToken}`;
    const res = await fetch(c.backendUrl.replace(/\/+$/, "") + "/api" + path, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 && auth && c.refreshToken && !_retried) {
      const r = await fetch(c.backendUrl.replace(/\/+$/, "") + "/api/token/refresh/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ refresh: c.refreshToken }),
        signal: ctrl.signal,
      }).catch(() => null);
      if (r && r.ok) {
        const t = await r.json();
        await chrome.storage.local.set({ accessToken: t.access });
        const rem = Math.max(100, timeoutMs - (Date.now() - startedAt));
        return callApi(path, { method, body, auth, timeoutMs: rem, _retried: true });
      }
      await chrome.storage.local.set({ accessToken: null, refreshToken: null });
    }
    return { ok: res.ok, status: res.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { error: e.name === "AbortError" ? "timeout" : "unreachable" } };
  } finally {
    clearTimeout(timer);
  }
}

async function syncBlocklistIfStale() {
  if (Date.now() - _blocklistSyncedAt < 15 * 60 * 1000) return;
  _blocklistSyncedAt = Date.now();
  const res = await callApi("/blocklist/", { timeoutMs: 2500 });
  if (res.ok && res.data && Array.isArray(res.data.urls)) {
    _blocklistUrls = new Set(res.data.urls);
    _blocklistDomains = new Set(Array.isArray(res.data.domains) ? res.data.domains : []);
    chrome.storage.local.set({
      _blocklistUrls: res.data.urls,
      _blocklistDomains: Array.from(_blocklistDomains),
      _blocklistSyncedAt,
    });
  }
}

async function localScoreUrl(rawUrl, userAllowlist = []) {
  await ensureLocalAssets();
  const scorer = globalThis.CatchPhishUrlScorer;
  const normalized = /^https?:/i.test(rawUrl) ? rawUrl : "https://" + rawUrl;
  let host = "";
  try { host = new URL(normalized).hostname.toLowerCase(); } catch (_) {}
  const reg = scorer ? scorer.registrableDomain(host) : host;
  const userSet = new Set((userAllowlist || []).map((d) => String(d).toLowerCase()));
  const allowlisted = _allowlistTop5k.has(host) || _allowlistTop5k.has(reg) || userSet.has(host) || userSet.has(reg);
  const blocklisted =
    _blocklistUrls.has(rawUrl) ||
    _blocklistUrls.has(normalized) ||
    (host && _blocklistDomains.has(host)) ||
    (reg && _blocklistDomains.has(reg));

  if (blocklisted) {
    return {
      risk_score: 100,
      verdict: "dangerous",
      reasons: [{ code: "COMMUNITY_REPORTED", severity: "high", points: 100, params: {} }],
      allowlisted: false,
      blocklisted: true,
    };
  }
  if (allowlisted) {
    return { risk_score: 0, verdict: "safe", reasons: [], allowlisted: true, blocklisted: false };
  }

  let prob = 0;
  if (scorer && _modelUrlJson) {
    prob = scorer.scoreUrlWithModel(normalized, _modelUrlJson).prob || 0;
  }
  const score = Math.round(prob * 100);
  const reasons = [];
  if (normalized.startsWith("http://")) reasons.push({ code: "NO_HTTPS", severity: "low", points: 10, params: {} });
  if (normalized.includes("@")) reasons.push({ code: "AT_SYMBOL_IN_URL", severity: "med", points: 15, params: {} });
  if (host.includes("xn--")) reasons.push({ code: "PUNYCODE_HOMOGRAPH", severity: "high", points: 30, params: {} });
  if (score >= 40 && reasons.length === 0) {
    reasons.push({ code: "ML_PHISHING_SIGNAL", severity: score > 80 ? "high" : "med", points: score, params: {} });
  }
  return { risk_score: score, verdict: CFG.scoreToVerdict(score), reasons, allowlisted: false, blocklisted: false };
}

function updateBadge(tabId, score, verdict) {
  if (!tabId || tabId < 0 || !chrome.action) return;
  const color = verdict === "dangerous" ? "#d93025" : verdict === "suspicious" ? "#f9ab00" : "#188038";
  chrome.action.setBadgeBackgroundColor({ tabId, color });
  chrome.action.setBadgeText({ tabId, text: String(Math.min(100, Math.max(0, Math.round(score)))) });
}

async function saveTabState(tabId, state) {
  if (!tabId || tabId < 0) return;
  await chrome.storage.local.set({ ["tabState:" + tabId]: { ...state, ts: Date.now() } });
  updateBadge(tabId, state.risk_score, state.verdict);
}

async function evaluateUrlFull(rawUrl, tabId) {
  const c = await cfg();
  const cached = await getCachedVerdict(rawUrl);
  if (cached) {
    await saveTabState(tabId, cached);
    return { ...cached, cached: true };
  }

  await syncBlocklistIfStale();
  const local = await localScoreUrl(rawUrl, c.userAllowlist);
  if (local.blocklisted || local.allowlisted) {
    const out = { ...local, offlineLimited: false, url: rawUrl };
    await setCachedVerdict(rawUrl, out);
    await saveTabState(tabId, out);
    return out;
  }

  // Step 1b: On-chain PhishRegistry check (graceful skip if offline)
  const chainRes = await callApi(`/chain-check/?url=${encodeURIComponent(rawUrl)}`, { timeoutMs: 1500 });
  if (chainRes.ok && chainRes.data && chainRes.data.registered) {
    const out = {
      risk_score: 100,
      verdict: "dangerous",
      reasons: [{ code: "ON_CHAIN_REGISTRY", severity: "high", points: 100, params: {} }],
      onChainVerified: true,
      offlineLimited: false,
      url: rawUrl,
    };
    await setCachedVerdict(rawUrl, out);
    await saveTabState(tabId, out);
    return out;
  }

  // Step 2: Online /api/scan/
  const scanRes = await callApi("/scan/", {
    method: "POST",
    body: { page_url: rawUrl, context: "navigation" },
    timeoutMs: CFG.API_TIMEOUT_MS,
  });

  if (!scanRes.ok) {
    const out = { ...local, offlineLimited: true, url: rawUrl };
    await saveTabState(tabId, out);
    return out;
  }

  let risk_score = Number(scanRes.data.risk_score ?? local.risk_score);
  let reasons = Array.isArray(scanRes.data.reasons) ? scanRes.data.reasons : local.reasons;

  // Step 2b: Deep inspection if uncertain (30-80)
  if (risk_score >= CFG.DEEP_SCAN_MIN && risk_score <= CFG.DEEP_SCAN_MAX) {
    const targetForDeep = c.sendFullUrlDeep ? rawUrl : new URL(rawUrl).origin;
    const deepRes = await callApi("/detect/", {
      method: "POST",
      body: { url: targetForDeep },
      timeoutMs: CFG.API_TIMEOUT_MS,
    });
    if (deepRes.ok && typeof deepRes.data.risk_score === "number") {
      risk_score = Math.max(risk_score, deepRes.data.risk_score);
      if (Array.isArray(deepRes.data.reasons) && deepRes.data.reasons.length > 0) {
        reasons = deepRes.data.reasons;
      }
    }
  }

  const verdict = CFG.scoreToVerdict(risk_score);
  const out = { risk_score, verdict, reasons, offlineLimited: false, url: rawUrl };
  await setCachedVerdict(rawUrl, out);
  await saveTabState(tabId, out);
  return out;
}

// Pre-navigation gate for all top-level frames
if (chrome.webNavigation && chrome.webNavigation.onBeforeNavigate) {
  chrome.webNavigation.onBeforeNavigate.addListener(async (details) => {
    if (details.frameId !== 0 || !details.url) return;
    const c = await cfg();
    if (!c.gateEnabled || isInternalOrSkipped(details.url, c.scanFileUrls)) return;

    // Check one-time proceed token (only for non-dangerous URLs)
    const tokenKey = `proceed:${details.tabId}:${details.url}`;
    const tok = await chrome.storage.local.get(tokenKey);
    if (tok[tokenKey] && Date.now() - tok[tokenKey] < 10 * 60 * 1000) {
      await chrome.storage.local.remove(tokenKey);
      return;
    }

    // Fast path: cached SAFE or allowlisted (<50ms)
    const cached = await getCachedVerdict(details.url);
    if (cached && cached.verdict === "safe") {
      await saveTabState(details.tabId, cached);
      return;
    }
    const local = await localScoreUrl(details.url, c.userAllowlist);
    if (local.allowlisted) {
      await setCachedVerdict(details.url, { ...local, offlineLimited: false, url: details.url });
      await saveTabState(details.tabId, local);
      return;
    }

    // Hold user on interstitial while scan runs
    const gateUrl = chrome.runtime.getURL("interstitial.html?u=" + encodeURIComponent(details.url));
    chrome.tabs.update(details.tabId, { url: gateUrl });
  });
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    if (msg.type === "GATE_EVALUATE_URL") {
      const tabId = sender.tab ? sender.tab.id : msg.tabId;
      const res = await evaluateUrlFull(msg.url, tabId);
      sendResponse(res);
      return;
    }
    if (msg.type === "GATE_PROCEED_ONCE") {
      const tabId = sender.tab ? sender.tab.id : msg.tabId;
      const cached = await getCachedVerdict(msg.url);
      if (cached && cached.verdict === "dangerous") {
        sendResponse({ ok: false, reason: "hard_blocked" });
        return;
      }
      await chrome.storage.local.set({ [`proceed:${tabId}:${msg.url}`]: Date.now() });
      sendResponse({ ok: true });
      return;
    }
    if (msg.type === "GET_TAB_STATE") {
      const key = "tabState:" + msg.tabId;
      const st = await chrome.storage.local.get(key);
      sendResponse(st[key] || null);
      return;
    }
    if (msg.type === "SCAN_EMAIL") {
      const res = await callApi("/scan/", { method: "POST", body: msg.payload, timeoutMs: 3500 });
      sendResponse(res);
      return;
    }
    if (msg.type === "REPORT_URL") {
      const res = await callApi("/report/", { method: "POST", body: { url: msg.url }, auth: true });
      sendResponse(res);
      return;
    }
    sendResponse({ ok: false, status: 400, data: { error: "unknown_message" } });
  })();
  return true;
});
