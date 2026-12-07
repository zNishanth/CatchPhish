// catchPhish warning page. Everything is inserted with textContent (the URL and reasons are
// attacker-influenced strings) — never innerHTML.
(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  const target = q.get("u") || q.get("url") || "";
  const score = Math.max(0, Math.min(100, parseInt(q.get("s") || "0", 10) || 0));
  const verdict = q.get("v") || "low";
  const kind = q.get("k") === "dl" ? "dl" : "nav";
  const isApk = q.get("a") === "1";
  const reasons = (q.get("r") || "").split("|").filter(Boolean);

  let safeTarget = "";
  try { const x = new URL(target); if (/^https?:$/.test(x.protocol)) safeTarget = x.href; } catch (_) {}

  const send = (m) => new Promise((r) => chrome.runtime.sendMessage(m, (res) => r(res || { ok: false, status: 0, data: {} })));

  // ── render ──
  const danger = verdict === "dangerous" || (isApk && score >= 70);
  if (!danger) document.body.classList.add("warn");
  $("title").textContent = isApk ? "Android app (.apk) — check before you install"
    : danger ? "Dangerous link — likely phishing" : "Suspicious link — be careful";
  $("sub").textContent = kind === "dl" ? "catchPhish stopped a download from starting."
    : "catchPhish stopped this page from loading until you decide.";
  $("scoreNum").textContent = String(score);
  $("gauge").style.background = `conic-gradient(${score >= 70 ? "#d93025" : score >= 50 ? "#f9ab00" : "#34a853"} ${score * 3.6}deg, #e0e0e0 0deg)`;
  const vEl = $("verdict");
  vEl.textContent = verdict === "dangerous" ? "Dangerous" : verdict === "suspicious" ? "Suspicious" : isApk ? "Not a known threat, but APK files are risky" : "Low risk";
  vEl.className = "verdict " + verdict;
  $("apkBox").hidden = !isApk;
  $("url").textContent = safeTarget || target;
  const ul = $("reasons");
  if (!reasons.length) reasons.push(isApk ? "Files that install apps outside Google Play are a common malware route" : "Matched phishing patterns in the URL");
  reasons.forEach((t) => { const li = document.createElement("li"); li.textContent = t; ul.append(li); });
  if (!safeTarget) { $("proceed").disabled = true; $("report").disabled = true; }

  // ── actions ──
  $("back").addEventListener("click", async () => {
    // Tab has earlier history (we replaced a page in an existing tab) -> step back to it.
    // Otherwise (link opened in a fresh tab) there is nothing to go back to -> close the tab.
    if (history.length > 1) { history.back(); return; }
    const t = await chrome.tabs.getCurrent();
    if (t) chrome.tabs.remove(t.id); else window.close();
  });

  $("report").addEventListener("click", async () => {
    $("report").disabled = true; $("status").textContent = "Reporting…";
    const r = await send({ type: "REPORT", url: safeTarget });
    $("status").textContent = r.ok ? "Reported. Thank you." : r.status === 401 ? "Sign in first: click the catchPhish toolbar icon." : "Could not report (backend unreachable?).";
    $("report").disabled = r.ok;
  });

  let armed = false;
  $("proceed").addEventListener("click", async () => {
    if (!armed) {   // second click required: avoids an accidental "Open anyway"
      armed = true;
      $("proceed").textContent = "Click again to confirm";
      $("proceed").classList.add("confirm");
      setTimeout(() => { armed = false; $("proceed").textContent = "Open anyway"; $("proceed").classList.remove("confirm"); }, 5000);
      return;
    }
    const x = new URL(safeTarget);
    const { cpAllow = {} } = await chrome.storage.session.get("cpAllow");
    const now = Date.now();
    for (const k of Object.keys(cpAllow)) if (cpAllow[k] < now) delete cpAllow[k];
    if (isApk) cpAllow["f:" + x.href] = now + 5 * 60 * 1000;          // this exact file, 5 min
    else cpAllow["h:" + x.hostname] = now + 30 * 60 * 1000;           // this site, 30 min
    await chrome.storage.session.set({ cpAllow });
    if (kind === "dl") {
      $("status").textContent = "Starting download…";
      try { await chrome.downloads.download({ url: x.href }); $("status").textContent = "Download started. You can close this tab."; }
      catch (e) { $("status").textContent = "Could not start the download."; }
    } else {
      location.replace(x.href);
    }
  });
})();
