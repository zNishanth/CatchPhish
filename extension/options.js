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

  $("langSelect").addEventListener("change", (e) => {
    globalThis.CatchPhishI18n.setLanguage(e.target.value);
  });

  $("saveBtn").addEventListener("click", async () => {
    await chrome.storage.local.set({
      backendUrl: $("backendUrl").value.trim() || "http://127.0.0.1:8000",
      gateEnabled: $("gateEnabled").checked,
      sendFullUrlDeep: $("sendFullUrlDeep").checked,
      scanFileUrls: $("scanFileUrls").checked,
    });
    $("savedMsg").textContent = globalThis.CatchPhishI18n.t("saved_ok");
  });

  (async () => {
    await globalThis.CatchPhishI18n.init();
    populateLangs();
    const st = await chrome.storage.local.get({
      backendUrl: "http://127.0.0.1:8000",
      gateEnabled: true,
      sendFullUrlDeep: true,
      scanFileUrls: false,
    });
    $("backendUrl").value = st.backendUrl;
    $("gateEnabled").checked = st.gateEnabled;
    $("sendFullUrlDeep").checked = st.sendFullUrlDeep;
    $("scanFileUrls").checked = st.scanFileUrls;
  })();
})();
