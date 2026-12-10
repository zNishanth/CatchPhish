(() => {
  "use strict";
  const $ = (id) => document.getElementById(id);

  function populateLangs() {
    const sel = $("langSelect");
    sel.textContent = "";
    const i18n = globalThis.CatchPhishI18n;
    i18n.SUPPORTED.forEach((code) => {
      const opt = document.createElement("option");
      opt.value = code;
      opt.textContent = i18n.LANG_NAMES[code] || code;
      if (code === i18n.getLanguage()) opt.selected = true;
      sel.appendChild(opt);
    });
  }

  function renderTabState(st) {
    const t = globalThis.CatchPhishI18n.t;
    const list = $("tabFactors");
    list.textContent = "";
    if (!st) {
      $("tabScore").textContent = "—";
      $("tabVerdict").textContent = t("popup_no_scan");
      return;
    }
    $("tabScore").textContent = `${st.risk_score}/100`;
    $("tabVerdict").textContent = t(`verdict_${st.verdict || "safe"}`);
    (st.reasons || []).forEach((r) => {
      const li = document.createElement("li");
      li.textContent = t(`reason_${r.code}_title`, r.params || {});
      list.appendChild(li);
    });
  }

  $("langSelect").addEventListener("change", (e) => {
    globalThis.CatchPhishI18n.setLanguage(e.target.value);
  });

  $("optionsBtn").addEventListener("click", () => {
    chrome.runtime.openOptionsPage();
  });

  (async () => {
    await globalThis.CatchPhishI18n.init();
    populateLangs();
    let lastState = null;
    globalThis.CatchPhishI18n.onChange(() => {
      populateLangs();
      renderTabState(lastState);
    });
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs && tabs[0];
      if (!tab) return renderTabState(null);
      chrome.runtime.sendMessage({ type: "GET_TAB_STATE", tabId: tab.id }, (st) => {
        lastState = st;
        renderTabState(st);
      });
    });
  })();
})();
