(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const q = new URLSearchParams(location.search);
  const rawTarget = q.get("u") || q.get("url") || "";

  let safeHttpTarget = "";
  try {
    const parsed = new URL(rawTarget);
    if (/^https?:$/.test(parsed.protocol)) safeHttpTarget = parsed.href;
  } catch (_) {}

  function defang(url) {
    return String(url || "").replace(/^http/i, "hxxp").replace(/\./g, "[.]");
  }

  let currentResult = null;
  let delayDone = false;

  function renderFactors(reasons) {
    const list = $("factorsList");
    list.textContent = "";
    const t = globalThis.CatchPhishI18n.t;
    if (!reasons || !reasons.length) {
      const li = document.createElement("li");
      li.className = "factor-item";
      li.textContent = t("no_risk_factors");
      list.appendChild(li);
      return;
    }
    reasons.forEach((r) => {
      const li = document.createElement("li");
      li.className = "factor-item";

      const sev = document.createElement("span");
      sev.className = "factor-sev " + (r.severity || "low");
      sev.textContent = r.severity === "high" ? "▲" : r.severity === "med" ? "●" : "•";

      const body = document.createElement("div");
      const title = document.createElement("div");
      title.className = "factor-title";
      title.textContent = t(`reason_${r.code}_title`, r.params || {});

      const desc = document.createElement("div");
      desc.className = "factor-desc";
      desc.textContent = t(`reason_${r.code}_desc`, r.params || {});

      body.appendChild(title);
      body.appendChild(desc);
      li.appendChild(sev);
      li.appendChild(body);
      list.appendChild(li);
    });
  }

  function renderResult(res) {
    currentResult = res;
    const t = globalThis.CatchPhishI18n.t;
    const score = Math.max(0, Math.min(100, Math.round(res.risk_score || 0)));
    const verdict = res.verdict || "safe";

    $("checkingView").classList.add("hidden");
    $("resultView").classList.remove("hidden");

    if (res.offlineLimited) $("offlineBadge").classList.remove("hidden");
    else $("offlineBadge").classList.add("hidden");

    if (res.onChainVerified) $("onChainBadge").classList.remove("hidden");
    else $("onChainBadge").classList.add("hidden");

    $("scoreNum").textContent = String(score);
    const color = verdict === "dangerous" ? "#d93025" : verdict === "suspicious" ? "#e37400" : "#188038";
    $("gauge").style.background = `conic-gradient(${color} ${score * 3.6}deg, #e0e0e0 0deg)`;

    const vb = $("verdictBadge");
    vb.className = "verdict-badge " + verdict;
    vb.textContent = t(`verdict_${verdict}`);

    $("resultTitle").textContent = t(`title_${verdict}`);
    $("targetUrl").textContent = verdict === "dangerous" ? defang(safeHttpTarget || rawTarget) : (safeHttpTarget || rawTarget);

    renderFactors(res.reasons || []);

    if (verdict === "safe") {
      $("statusMsg").textContent = t("safe_redirecting", { score });
      if (safeHttpTarget) {
        setTimeout(() => {
          chrome.runtime.sendMessage({ type: "GATE_PROCEED_ONCE", url: safeHttpTarget }, () => {
            location.replace(safeHttpTarget);
          });
        }, 400);
      }
      return;
    }

    $("reportPhishBtn").classList.remove("hidden");
    if (verdict === "suspicious") {
      $("suspiciousControls").classList.remove("hidden");
      $("proceedBtn").classList.remove("hidden");
      $("proceedBtn").disabled = true;
      let rem = 3;
      const updateProceedState = () => {
        $("proceedBtn").disabled = !(delayDone && $("confirmCheck").checked && safeHttpTarget);
      };
      $("confirmCheck").addEventListener("change", updateProceedState);
      const timer = setInterval(() => {
        rem -= 1;
        if (rem <= 0) {
          clearInterval(timer);
          delayDone = true;
          $("proceedBtn").textContent = t("btn_proceed_anyway");
          updateProceedState();
        } else {
          $("proceedBtn").textContent = `${t("btn_proceed_anyway")} (${rem}s)`;
        }
      }, 1000);
    } else if (verdict === "dangerous") {
      // Hard block: never show proceed button
      $("suspiciousControls").classList.add("hidden");
      $("proceedBtn").classList.add("hidden");
      $("reportFpBtn").classList.remove("hidden");
    }
  }

  $("backBtn").addEventListener("click", () => {
    if (history.length > 1) history.back();
    else window.close();
  });

  $("proceedBtn").addEventListener("click", () => {
    if (!currentResult || currentResult.verdict === "dangerous" || !safeHttpTarget) return;
    chrome.runtime.sendMessage({ type: "GATE_PROCEED_ONCE", url: safeHttpTarget }, (r) => {
      if (r && r.ok) location.replace(safeHttpTarget);
    });
  });

  $("reportPhishBtn").addEventListener("click", () => {
    const t = globalThis.CatchPhishI18n.t;
    chrome.runtime.sendMessage({ type: "REPORT_URL", url: safeHttpTarget || rawTarget }, (r) => {
      if (r && r.ok) {
        const tx = r.data && r.data.tx_hash ? ` (tx: ${r.data.tx_hash})` : "";
        $("statusMsg").textContent = t("report_sent") + tx;
      } else {
        $("statusMsg").textContent = t("report_failed");
      }
    });
  });

  $("reportFpBtn").addEventListener("click", () => {
    const t = globalThis.CatchPhishI18n.t;
    $("statusMsg").textContent = t("fp_recorded");
  });

  (async () => {
    await globalThis.CatchPhishI18n.init();
    globalThis.CatchPhishI18n.onChange(() => {
      if (currentResult) renderResult(currentResult);
    });
    $("checkingUrl").textContent = defang(safeHttpTarget || rawTarget);
    if (!safeHttpTarget) {
      renderResult({ risk_score: 0, verdict: "safe", reasons: [] });
      return;
    }
    chrome.runtime.sendMessage({ type: "GATE_EVALUATE_URL", url: safeHttpTarget }, (res) => {
      if (chrome.runtime.lastError || !res) {
        renderResult({ risk_score: 50, verdict: "suspicious", reasons: [], offlineLimited: true });
      } else {
        renderResult(res);
      }
    });
  })();
})();
