// catchPhish link guard — loaded by background.js (importScripts at the bottom of that file).
// Shares background.js's globals: cfg, ensureLocalAssets, _modelUrlJson, _allowlistTop5k,
// _blocklistUrls, syncBlocklistIfStale, call.
//
// What it does (all websites, automatic):
//   * every top-level navigation (link click, new tab, link opened from another app, redirect)
//   * every download
// is checked BEFORE the user sees the page. A suspicious / dangerous URL or an .apk file is
// redirected to warning.html, which shows the risk score and lets the user go back or open anyway.
//
// Privacy: allowlisted (top-5k) sites never leave the browser. Only other http(s) URLs are sent,
// to YOUR backend (/api/scan/, URL only, no cookies, no page content). If the backend is down the
// local ML model alone decides.
(() => {
  "use strict";

  const APK_EXT = /\.(apk|xapk|apks|apkm)$/i;
  const APK_MIME = /android\.package-archive/i;
  const ALLOW_HOST_MS = 30 * 60 * 1000;   // after "Open anyway": do not warn again for this site
  const ALLOW_FILE_MS = 5 * 60 * 1000;    // ... for this exact file
  const SCAN_TIMEOUT_MS = 1500;
  const WARN_AT = 50;                     // risk score >= 50 -> warn  (== "suspicious")
  const resultCache = new Map();          // url -> { t, r }
  const recentWarn = new Map();           // url -> time (dedupe navigation + download for same URL)
  const handledDownloads = new Set();

  const warningBase = () => chrome.runtime.getURL("warning.html");

  function isPrivateHost(h) {
    if (!h) return true;
    if (h === "localhost" || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".internal")) return true;
    if (/^\[?::1\]?$/.test(h)) return true;
    const m = h.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (!m) return false;
    const [a, b] = [Number(m[1]), Number(m[2])];
    return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || (a === 169 && b === 254);
  }

  function parse(u) {
    try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x : null; } catch (_) { return null; }
  }

  function looksLikeApk(url) {
    const x = parse(url);
    if (!x) return false;
    let p = x.pathname;
    try { p = decodeURIComponent(p); } catch (_) {}
    if (APK_EXT.test(p)) return true;
    // ?file=app.apk / ?filename=app.apk style download links
    for (const v of x.searchParams.values()) if (APK_EXT.test(v)) return true;
    return false;
  }

  // ── "Open anyway" allow-list (set by warning.js, kept in session storage) ──
  // APK files are allowed per exact URL; everything else per host (so a site the user chose to
  // open does not warn again on every page). Allowing a host never allows an APK from it.
  async function isAllowed(url, apk) {
    const x = parse(url);
    if (!x) return false;
    const { cpAllow = {} } = await chrome.storage.session.get("cpAllow");
    const exp = apk ? cpAllow["f:" + x.href] : cpAllow["h:" + x.hostname];
    return !!exp && exp > Date.now();
  }

  // ── scoring ──
  function localReasons(f, prob) {
    const r = [];
    if (!f) return r;
    if (f.IpAddress) r.push("Address is a raw IP, not a real domain name");
    if (f.AtSymbol) r.push("URL contains '@', which can hide the real destination");
    if (f.NoHttps) r.push("Connection is not encrypted (no HTTPS)");
    if (f.EmbeddedBrandName) r.push("A well-known brand name appears in the URL but the site does not belong to that brand");
    if (f.DomainInSubdomains) r.push("A domain name (.com/.net…) is placed inside the subdomain to look legitimate");
    if (f.NumSensitiveWords >= 2) r.push("Several credential words in the URL (login / verify / account / kyc…)");
    if (f.RandomString) r.push("URL contains random-looking text");
    if (f.NumDashInHostname >= 3) r.push("Many dashes in the domain name");
    if (f.SubdomainLevel >= 3) r.push("Unusually many subdomain levels");
    if (f.UrlLength > 120) r.push("Very long URL");
    if (!r.length && prob >= 0.5) r.push("The local ML model rates this URL pattern as likely phishing");
    return r;
  }

  async function backendScan(url) {
    try {
      const res = await call("/scan/", { method: "POST", body: { links: [{ url, text: "" }], sender: null }, timeoutMs: SCAN_TIMEOUT_MS });
      if (res.ok && res.data && res.data.results && res.data.results[0]) return res.data.results[0];
    } catch (_) {}
    return null;
  }

  // -> { url, apk, score(0-100), verdict, reasons[], allowlisted, source }
  async function assess(url) {
    const hit = resultCache.get(url);
    if (hit && Date.now() - hit.t < 5 * 60 * 1000) return hit.r;

    await ensureLocalAssets();
    syncBlocklistIfStale().catch(() => {});          // refresh in background, never wait for it
    const scorer = globalThis.CatchPhishUrlScorer;
    const x = parse(url);
    const apk = looksLikeApk(url);
    const out = { url, apk, score: 0, verdict: "low", reasons: [], allowlisted: false, source: "local" };

    const host = x.hostname.toLowerCase();
    const reg = scorer ? scorer.registrableDomain(host) : host;
    out.allowlisted = _allowlistTop5k.has(host) || _allowlistTop5k.has(reg);
    const blocklisted = _blocklistUrls.has(url);

    let prob = 0, feats = null;
    if (scorer && _modelUrlJson) {
      const s = scorer.scoreUrlWithModel(url, _modelUrlJson);
      prob = s.prob; feats = s.features;
    }

    if (blocklisted) {
      out.score = 100; out.verdict = "dangerous"; out.reasons.push("Reported as phishing by the catchPhish community");
    } else if (out.allowlisted) {
      out.score = Math.min(Math.round(prob * 100), 10); out.verdict = "safe";   // trusted: no backend call
    } else {
      out.score = Math.round(prob * 100);
      out.reasons.push(...localReasons(feats, prob));
      const b = await backendScan(url);              // rule-based scanner (brand/TLD/lookalike rules)
      if (b) {
        out.source = "local+backend";
        out.score = Math.max(out.score, Number(b.score) || 0);
        for (const t of b.reasons || []) if (!out.reasons.includes(t)) out.reasons.push(t);
        if (b.verdict === "safe") out.score = Math.min(out.score, 10);
      }
      out.verdict = out.score >= 70 ? "dangerous" : out.score >= WARN_AT ? "suspicious" : "low";
    }
    if (resultCache.size > 1500) resultCache.clear();
    resultCache.set(url, { t: Date.now(), r: out });
    return out;
  }

  function warningUrl(a, kind) {
    const q = new URLSearchParams({ u: a.url, s: String(a.score), v: a.verdict, k: kind, a: a.apk ? "1" : "0", r: a.reasons.slice(0, 6).join("|") });
    return warningBase() + "?" + q.toString();
  }

  async function guardEnabled() {
    const v = await chrome.storage.local.get({ guardEnabled: true });
    return v.guardEnabled !== false;
  }

  async function needsWarning(url) {
    const x = parse(url);
    if (!x || isPrivateHost(x.hostname.toLowerCase())) return null;
    const c = await cfg();
    try { if (new URL(c.backendUrl).host === x.host) return null; } catch (_) {}   // never warn on our own API
    const apk = looksLikeApk(url);
    if (await isAllowed(url, apk)) return null;
    const a = await assess(url);
    if (a.apk) return a;                                   // every APK link is warned about first
    if (a.verdict === "suspicious" || a.verdict === "dangerous") return a;
    return null;
  }

  function markWarned(url) {
    recentWarn.set(url, Date.now());
    if (recentWarn.size > 200) recentWarn.clear();
  }
  const warnedRecently = (url) => Date.now() - (recentWarn.get(url) || 0) < 8000;

  // ── 1) navigations (link clicks, new tabs, links opened from other apps, typed URLs) ──
  async function onNav(details, isCommit) {
    try {
      if (details.frameId !== 0 || !(await guardEnabled())) return;
      if (isCommit) {
        const q = details.transitionQualifiers || [];
        if (!q.includes("server_redirect") && !q.includes("client_redirect")) return;   // already checked before
      }
      const a = await needsWarning(details.url);
      if (!a) return;
      markWarned(details.url);
      await chrome.tabs.update(details.tabId, { url: warningUrl(a, "nav") });
    } catch (_) { /* tab closed meanwhile, etc. */ }
  }
  chrome.webNavigation.onBeforeNavigate.addListener((d) => onNav(d, false));
  chrome.webNavigation.onCommitted.addListener((d) => onNav(d, true));   // catches short-link -> phishing redirects

  // ── 2) downloads (APK without .apk in the URL, <a download>, script-started downloads) ──
  async function checkDownload(id) {
    if (handledDownloads.has(id)) return;
    try {
      if (!(await guardEnabled())) return;
      const [d] = await chrome.downloads.search({ id });
      if (!d) return;
      const urls = [d.finalUrl, d.url].filter(Boolean);
      const isApk = urls.some(looksLikeApk) || APK_EXT.test(d.filename || "") || APK_MIME.test(d.mime || "");
      const target = urls.find((u) => parse(u)) || "";
      if (!target) return;
      let a = null;
      if (isApk) {
        for (const u of urls) if (await isAllowed(u, true)) return;   // original or post-redirect URL
        a = { ...(await assess(target)), apk: true };
      } else {
        a = await needsWarning(d.finalUrl || d.url);
        if (!a) return;
      }
      handledDownloads.add(id);
      await chrome.downloads.cancel(id).catch(() => {});
      try { await chrome.downloads.removeFile(id); } catch (_) {}
      await chrome.downloads.erase({ id }).catch(() => {});
      if (warnedRecently(target)) return;                  // the navigation hook already showed the warning
      markWarned(target);
      await chrome.tabs.create({ url: warningUrl(a, "dl") });
    } catch (_) {}
  }
  chrome.downloads.onCreated.addListener((d) => checkDownload(d.id));
  chrome.downloads.onChanged.addListener((delta) => {
    if (delta.filename || delta.mime) checkDownload(delta.id);   // filename / type become known after creation
  });
})();
