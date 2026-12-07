// catchPhish background service worker.
// ALL network calls to the backend happen here (not in the content script), because:
//  * Gmail is https and the backend is http://127.0.0.1 -> a content-script fetch would be
//    blocked as mixed content / Gmail's CSP. The service worker is not subject to either
//    once the origin is listed in host_permissions.
//  * the auth token never touches the Gmail page.

importScripts("url_scorer.js");

const DEFAULTS = { backendUrl: "http://127.0.0.1:8000", enabled: true };
const CACHE_TTL_MS = 5 * 60 * 1000;
const cache = new Map(); // "url\ntext" -> { t, r }
const senderCache = new Map(); // "name\nemail" -> { t, r }  (r may be null = nothing wrong)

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
          if (Array.isArray(list)) _allowlistTop5k = new Set(list);
        }
      } catch (_) {}
    })();
  }
  await _localAssetsPromise;
}

async function syncBlocklistIfStale() {
  if (Date.now() - _blocklistSyncedAt < CACHE_TTL_MS) return;
  _blocklistSyncedAt = Date.now();
  const res = await call("/blocklist/", { timeoutMs: 2500 });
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

async function localScoreUrl(rawUrl) {
  await ensureLocalAssets();
  const scorer = globalThis.CatchPhishUrlScorer;
  if (!scorer || !_modelUrlJson) return { verdict: "unknown", prob: 0, allowlisted: false, blocklisted: false };
  const normalized = /^https?:/i.test(rawUrl) ? rawUrl : "https://" + rawUrl;
  let host = "";
  try { host = new URL(normalized).hostname.toLowerCase(); } catch (_) {}
  const reg = scorer.registrableDomain(host);
  const allowlisted = _allowlistTop5k.has(host) || _allowlistTop5k.has(reg);
  const blocklisted =
    _blocklistUrls.has(rawUrl) ||
    _blocklistUrls.has(normalized) ||
    (host && _blocklistDomains.has(host)) ||
    (reg && _blocklistDomains.has(reg));
  const { prob } = scorer.scoreUrlWithModel(normalized, _modelUrlJson);
  let verdict = "low";
  if (blocklisted) verdict = "dangerous";
  else if (allowlisted) verdict = "safe";
  else if (prob >= 0.70) verdict = "dangerous";
  else if (prob >= 0.50) verdict = "suspicious";
  return { verdict, prob: Number(prob.toFixed(4)), allowlisted, blocklisted, domain: reg };
}

async function cfg() {
  return chrome.storage.local.get({ ...DEFAULTS, accessToken: null, refreshToken: null });
}

async function call(path, { method = "GET", body, auth = false, timeoutMs = 4000, _retried = false } = {}) {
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

    // Access token expired -> refresh once, then retry within remaining timeout budget.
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
        const remainingMs = Math.max(100, timeoutMs - (Date.now() - startedAt));
        return call(path, { method, body, auth, timeoutMs: remainingMs, _retried: true });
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

async function scan(links, sender) {
  const now = Date.now();
  const keyOf = (l) => l.url + "\n" + l.text;
  const results = new Array(links.length);
  const need = [];
  links.forEach((l, i) => {
    const hit = cache.get(keyOf(l));
    if (hit && now - hit.t < CACHE_TTL_MS) results[i] = hit.r;
    else need.push(i);
  });

  // Sender verdicts are cached too, so re-opening an email sends NO request at all.
  const sKey = sender ? sender.name + "\n" + sender.email : null;
  const sHit = sKey ? senderCache.get(sKey) : null;
  const senderFresh = !!sHit && now - sHit.t < CACHE_TTL_MS;
  let senderResult = senderFresh ? sHit.r : null;

  if (need.length || (sender && !senderFresh)) {
    const res = await call("/scan/", {
      method: "POST",
      body: { links: need.map((i) => links[i]), sender: sender && !senderFresh ? sender : null },
    });
    if (!res.ok) return res;
    const got = res.data.results || [];
    need.forEach((origIdx, k) => {
      if (got[k]) {
        results[origIdx] = got[k];
        cache.set(keyOf(links[origIdx]), { t: now, r: got[k] });
      }
    });
    if (sender && !senderFresh) {
      senderResult = res.data.sender || null;
      senderCache.set(sKey, { t: now, r: senderResult });
    }
  }
  if (cache.size > 2000) cache.clear();
  if (senderCache.size > 500) senderCache.clear(); // crude bound; the worker restarts often anyway
  return { ok: true, status: 200, data: { results, sender: senderResult } };
}

async function handle(msg) {
  switch (msg.type) {
    case "SCAN":
      return scan(msg.links || [], msg.sender || null);
    case "REPORT":
      return call("/report/", { method: "POST", body: { url: msg.url }, auth: true });
    case "CHAIN":
      return call("/chain-report/", { method: "POST", body: { url: msg.url }, auth: true, timeoutMs: 20000 });
    case "DEEP":
      return call("/detect/", { method: "POST", body: { url: msg.url }, timeoutMs: 25000 });
    case "PING":
      return call("/health/", { timeoutMs: 3000 });
    case "LOCAL_SCAN": {
      await syncBlocklistIfStale();
      const local = await localScoreUrl(msg.url || "");
      return { ok: true, status: 200, data: local };
    }
    case "LOGIN": {
      const res = await call("/token/", { method: "POST", body: { email: msg.email, password: msg.password } });
      if (res.ok) await chrome.storage.local.set({ accessToken: res.data.access, refreshToken: res.data.refresh });
      return { ok: res.ok, status: res.status, data: res.ok ? {} : res.data };
    }
    case "LOGOUT":
      await chrome.storage.local.set({ accessToken: null, refreshToken: null });
      return { ok: true, status: 200, data: {} };
    default:
      return { ok: false, status: 400, data: { error: "unknown message" } };
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  // Only our own extension pages / our Gmail content script may talk to us.
  if (sender.id !== chrome.runtime.id) return false;
  handle(msg).then(sendResponse).catch((e) => sendResponse({ ok: false, status: 0, data: { error: String(e) } }));
  return true; // async response
});

chrome.runtime.onInstalled.addListener(async () => {
  const c = await chrome.storage.local.get(DEFAULTS);
  await chrome.storage.local.set(c);
});

// All-websites link guard (suspicious links + APK files -> warning page first). See link_guard.js.
importScripts("link_guard.js");
