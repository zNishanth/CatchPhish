// catchPhish — Gmail content script.
//
// SECURITY: email content is attacker-controlled. This file never uses innerHTML; every string
// (including backend reasons) is inserted with textContent.
//
// FRAGILITY: Gmail has no public DOM API. The selectors below (div.a3s = message body,
// .adn = message container, span.gD[email] = sender) are Gmail internals that Google can rename.
// If scanning stops working after a Gmail update, adjust ONLY these three constants.
(() => {
  "use strict";
  if (window.__catchPhishLoaded) return;
  window.__catchPhishLoaded = true;

  const BODY_SELECTOR = "div.a3s";
  const MESSAGE_SELECTOR = ".adn";
  const SENDER_SELECTOR = "span.gD[email]";

  const MAX_LINKS = 60;
  const DEBOUNCE_MS = 350;
  const RETRY_MS = 30000; // after a failed scan (backend down), retry no sooner than this
  // Link text is only sent to the server when it itself looks like a URL/domain (to detect
  // "text says paypal.com, link goes elsewhere"). Ordinary text like "Click here" stays local.
  const URL_LIKE = /^(?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[\/:?#]|$)/i;

  let enabled = true;

  // ── helpers ────────────────────────────────────────────────────────────────
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function send(msg) {
    return new Promise((resolve) => {
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          if (chrome.runtime.lastError || !res) resolve({ ok: false, status: 0, data: { error: "no-response" } });
          else resolve(res);
        });
      } catch (_) {
        // "Extension context invalidated" after the extension was reloaded: user must refresh Gmail.
        resolve({ ok: false, status: 0, data: { error: "extension-reloaded" } });
      }
    });
  }

  // ── collecting what to scan ────────────────────────────────────────────────
  function collectLinks(body) {
    const anchors = []; // {a, idx}
    const payload = [];
    const seen = new Map();
    for (const a of body.querySelectorAll("a[href]")) {
      if (a.closest(".cp-banner, .cp-chip")) continue;
      const href = a.href; // absolute, resolved by the browser
      if (!/^https?:/i.test(href)) continue; // skip mailto:, tel:, javascript:
      const text = (a.textContent || "").trim().slice(0, 300);
      const textForServer = URL_LIKE.test(text) ? text : "";
      const key = href + "\n" + textForServer;
      if (!seen.has(key)) {
        if (payload.length >= MAX_LINKS) continue;
        seen.set(key, payload.length);
        payload.push({ url: href, text: textForServer });
      }
      anchors.push({ a, idx: seen.get(key) });
    }
    return { anchors, payload };
  }

  function readSender(body) {
    try {
      const msg = body.closest(MESSAGE_SELECTOR);
      const s = msg && msg.querySelector(SENDER_SELECTOR);
      if (!s) return null;
      const email = s.getAttribute("email");
      if (!email) return null;
      const name = s.getAttribute("name") || s.textContent || "";
      return { name: String(name).trim().slice(0, 150), email: String(email).slice(0, 250) };
    } catch (_) {
      return null;
    }
  }

  // ── rendering ──────────────────────────────────────────────────────────────
  function clearMarks(body) {
    delete body.dataset.cpRetryAt;
    body.querySelectorAll(".cp-banner, .cp-chip, .cp-badge").forEach((n) => n.remove());
    body.querySelectorAll("a[data-cp-verdict]").forEach((a) => {
      a.classList.remove("cp-link-danger", "cp-link-warn");
      delete a.dataset.cpVerdict;
      delete a.dataset.cpReasons;
    });
  }

  function chip(body, text, cls) {
    body.prepend(el("div", "cp-chip " + (cls || ""), text));
  }

  function render(body, anchors, payload, res) {
    clearMarks(body);

    if (!res.ok) {
      body.dataset.cpRetryAt = String(Date.now() + RETRY_MS);   // try again later (see processBody)
      setTimeout(schedule, RETRY_MS + 100);
      const why =
        res.status === 429 ? "rate-limited, will retry" :
        res.data && res.data.error === "extension-reloaded" ? "extension was reloaded — refresh Gmail" :
        "backend not reachable (is it running on :8000?)";
      chip(body, "catchPhish: " + why, "cp-chip-off");
      return;
    }

    const results = (res.data && res.data.results) || [];
    const senderRes = res.data && res.data.sender;
    const flaggedByUrl = new Map(); // resolved/original url -> result

    for (const { a, idx } of anchors) {
      const r = results[idx];
      if (!r || (r.verdict !== "dangerous" && r.verdict !== "suspicious")) continue;
      const danger = r.verdict === "dangerous";
      a.classList.add(danger ? "cp-link-danger" : "cp-link-warn");
      a.dataset.cpVerdict = r.verdict;
      a.dataset.cpReasons = r.reasons.join(" • ");
      a.title = "catchPhish: " + r.reasons.join(" • ");
      a.after(el("span", "cp-badge " + (danger ? "cp-badge-danger" : "cp-badge-warn"), danger ? " ⚠ phishing?" : " ⚠ check"));
      flaggedByUrl.set(r.url, r);
    }

    const flagged = [...flaggedByUrl.values()];
    const hasDanger = flagged.some((r) => r.verdict === "dangerous") || (senderRes && senderRes.verdict === "dangerous");
    const hasWarn = flagged.length > 0 || (senderRes && senderRes.verdict !== "low");

    if (!hasDanger && !hasWarn) {
      chip(body, `catchPhish: ${payload.length} link${payload.length === 1 ? "" : "s"} checked — nothing suspicious`, "cp-chip-ok");
      return;
    }

    // ── banner ──
    const banner = el("div", "cp-banner " + (hasDanger ? "cp-banner-danger" : "cp-banner-warn"));
    const nDanger = flagged.filter((r) => r.verdict === "dangerous").length;
    const title = hasDanger
      ? "⚠ catchPhish: this email looks like PHISHING"
      : "catchPhish: this email has suspicious elements";
    banner.append(el("div", "cp-banner-title", title));

    const ul = el("ul", "cp-reasons");
    const reasons = [];
    if (senderRes) reasons.push(...senderRes.reasons);
    flagged.sort((a, b) => b.score - a.score).forEach((r) => reasons.push(...r.reasons));
    [...new Set(reasons)].slice(0, 5).forEach((t) => ul.append(el("li", "", t)));
    banner.append(ul);
    if (flagged.length) {
      banner.append(el("div", "cp-sub", `${flagged.length} link${flagged.length === 1 ? "" : "s"} flagged${nDanger ? ` (${nDanger} dangerous — clicks will be blocked)` : ""}. Do not enter passwords or OTPs.`));
    }

    const status = el("span", "cp-status");
    const actions = el("div", "cp-actions");

    if (flagged.length) {
      const deepBtn = el("button", "cp-btn", "Deep scan");
      deepBtn.type = "button";
      deepBtn.addEventListener("click", async () => {
        deepBtn.disabled = true;
        status.textContent = "Deep scanning (can take ~10 s)…";
        const r = await send({ type: "DEEP", url: flagged[0].url });
        deepBtn.disabled = false;
        if (!r.ok) status.textContent = r.status === 429 ? "Deep scan rate-limited — wait a minute." : "Deep scan failed.";
        else if (r.data.verdict === "Unknown") status.textContent = "Deep scan unavailable: ML model not installed on the backend.";
        else status.textContent = `Deep scan: ${r.data.verdict} (${Math.round(r.data.confidence * 100)}% confidence)`;
      });

      const reportBtn = el("button", "cp-btn", "Report as phishing");
      reportBtn.type = "button";
      reportBtn.addEventListener("click", async () => {
        reportBtn.disabled = true;
        status.textContent = "Reporting…";
        let ok = 0, needLogin = false;
        for (const r of flagged) {
          const res = await send({ type: "REPORT", url: r.url });
          if (res.ok) ok++;
          else if (res.status === 401) needLogin = true;
        }
        status.textContent = needLogin
          ? "Sign in first: click the catchPhish toolbar icon."
          : `Reported ${ok}/${flagged.length}. Thank you.`;
        reportBtn.disabled = needLogin ? false : true;
      });
      actions.append(deepBtn, reportBtn);
    }
    actions.append(status);
    banner.append(actions);
    body.prepend(banner);
  }

  // ── click protection for dangerous links ───────────────────────────────────
  function showModal(a) {
    document.getElementById("cp-modal")?.remove();
    const overlay = el("div", "cp-overlay");
    overlay.id = "cp-modal";
    const box = el("div", "cp-modal");
    box.setAttribute("role", "alertdialog");
    box.setAttribute("aria-modal", "true");
    box.append(el("h2", "", "⚠ Dangerous link blocked"));
    box.append(el("p", "cp-url", a.href.length > 160 ? a.href.slice(0, 160) + "…" : a.href));
    box.append(el("p", "", a.dataset.cpReasons || "This link matched several phishing signals."));

    const row = el("div", "cp-actions");
    const back = el("button", "cp-btn cp-btn-primary", "Go back (recommended)");
    const go = el("button", "cp-btn", "Open anyway");
    back.type = go.type = "button";
    const close = () => { overlay.remove(); document.removeEventListener("keydown", onKey, true); };
    const onKey = (e) => { if (e.key === "Escape") close(); };
    back.addEventListener("click", close);
    go.addEventListener("click", () => { window.open(a.href, "_blank", "noopener,noreferrer"); close(); });
    overlay.addEventListener("click", (e) => { if (e.target === overlay) close(); });
    document.addEventListener("keydown", onKey, true);
    row.append(back, go);
    box.append(row);
    overlay.append(box);
    document.body.append(overlay);
    back.focus();
  }

  function onLinkClick(ev) {
    if (!enabled || !(ev.target instanceof Element)) return;
    const a = ev.target.closest("a[data-cp-verdict='dangerous']");
    if (!a) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
    showModal(a);
  }
  document.addEventListener("click", onLinkClick, true);
  document.addEventListener("auxclick", onLinkClick, true); // middle-click

  // ── scanning loop ──────────────────────────────────────────────────────────
  async function processBody(body) {
    if (body.dataset.cpBusy) return;
    const { anchors, payload } = collectLinks(body);
    const sender = readSender(body);
    const sig = JSON.stringify([payload, sender]);
    if (body.dataset.cpSig === sig) {
      // Unchanged since last scan -> no work and no loop (our own banner/badges re-trigger the
      // observer, but they are excluded from `sig`). Only exception: a failed scan may be retried.
      const retryAt = Number(body.dataset.cpRetryAt || 0);
      if (!retryAt || Date.now() < retryAt) return;
    }

    body.dataset.cpBusy = "1";
    try {
      if (!payload.length && !sender) {
        body.dataset.cpSig = sig;
        return;
      }
      const res = await send({ type: "SCAN", links: payload, sender });
      if (!enabled) return;
      // Re-collect: Gmail may have re-rendered while we waited; only render if still the same email.
      const again = collectLinks(body);
      if (JSON.stringify([again.payload, readSender(body)]) !== sig) return; // next tick will rescan
      body.dataset.cpSig = sig;
      render(body, again.anchors, again.payload, res);
    } finally {
      delete body.dataset.cpBusy;
    }
  }

  function scanAll() {
    if (!enabled) return;
    document.querySelectorAll(BODY_SELECTOR).forEach((b) => {
      if (b.getClientRects().length) processBody(b); // only visible (expanded) messages
    });
  }

  let timer = null;
  const schedule = () => { clearTimeout(timer); timer = setTimeout(scanAll, DEBOUNCE_MS); };
  new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true });

  function clearAll() {
    document.querySelectorAll(BODY_SELECTOR).forEach((b) => { clearMarks(b); delete b.dataset.cpSig; });
  }

  chrome.storage.local.get({ enabled: true }, (v) => { enabled = v.enabled !== false; schedule(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.enabled) return;
    enabled = changes.enabled.newValue !== false;
    if (enabled) schedule(); else clearAll();
  });
})();
