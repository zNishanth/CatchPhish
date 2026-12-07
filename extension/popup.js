const $ = (id) => document.getElementById(id);
const send = (m) => new Promise((r) => chrome.runtime.sendMessage(m, (res) => r(res || { ok: false, status: 0, data: {} })));

async function refresh() {
  const v = await chrome.storage.local.get({ enabled: true, guardEnabled: true, backendUrl: "http://127.0.0.1:8000", accessToken: null });
  $("enabled").checked = v.enabled !== false;
  $("guard").checked = v.guardEnabled !== false;
  $("backendUrl").value = v.backendUrl;
  $("loggedIn").hidden = !v.accessToken;
  $("loggedOut").hidden = !!v.accessToken;
}

$("enabled").addEventListener("change", (e) => chrome.storage.local.set({ enabled: e.target.checked }));
$("guard").addEventListener("change", (e) => chrome.storage.local.set({ guardEnabled: e.target.checked }));

$("save").addEventListener("click", async () => {
  const url = $("backendUrl").value.trim().replace(/\/+$/, "");
  let origin;
  try { origin = new URL(url).origin; } catch { $("msg").textContent = "Enter a valid URL."; return; }
  const isDefault = /^http:\/\/(127\.0\.0\.1|localhost):8000$/.test(origin);
  if (!isDefault) {
    // Must be called straight from the click (before any other await). Chrome shows a permission prompt.
    let granted = false;
    try { granted = await chrome.permissions.request({ origins: [origin + "/*"] }); } catch (_) {}
    if (!granted) { $("msg").textContent = "Permission to contact " + origin + " was not granted, so it was not saved."; return; }
    if (origin.startsWith("http://")) $("msg").textContent = "Saved — warning: plain http, traffic is not encrypted.";
  }
  await chrome.storage.local.set({ backendUrl: url });
  if (!$("msg").textContent.startsWith("Saved")) $("msg").textContent = "Saved.";
});

$("ping").addEventListener("click", async () => {
  $("pingStatus").className = ""; $("pingStatus").textContent = "…";
  const r = await send({ type: "PING" });
  $("pingStatus").className = r.ok ? "ok" : "bad";
  $("pingStatus").textContent = r.ok ? "Connected ✓" : "Unreachable ✗";
});

$("login").addEventListener("click", async () => {
  $("msg").textContent = "Signing in…";
  const r = await send({ type: "LOGIN", email: $("email").value.trim(), password: $("password").value });
  $("password").value = "";
  $("msg").textContent = r.ok ? "" : (r.status === 401 ? "Wrong email or password." : "Could not reach the backend.");
  refresh();
});

$("logout").addEventListener("click", async () => { await send({ type: "LOGOUT" }); refresh(); });

$("quickCheck")?.addEventListener("click", async () => {
  const u = $("quickUrl").value.trim();
  if (!u) return;
  $("quickResult").textContent = "Scoring…";
  const r = await send({ type: "LOCAL_SCAN", url: u });
  if (r.ok) {
    $("quickResult").textContent = `${r.data.verdict.toUpperCase()} (${Math.round(r.data.prob * 100)}% Model A${r.data.allowlisted ? ", top-5k allowlisted" : ""})`;
  } else {
    $("quickResult").textContent = "Error";
  }
});

refresh();
