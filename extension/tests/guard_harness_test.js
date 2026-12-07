// Runs the REAL background.js + link_guard.js + url_scorer.js + model/allowlist inside a Node vm
// with a mocked chrome.* API. The backend is the real Python scanner via tests/fake_backend.py.
//   python extension/tests/fake_backend.py &   node extension/tests/guard_harness_test.js
const vm = require("vm"), fs = require("fs"), path = require("path");
const EXT = path.resolve(__dirname, "..");
const fails = [];
const check = (n, c, x = "") => { console.log((c ? "PASS " : "FAIL ") + n + (!c && x ? "  [" + x + "]" : "")); if (!c) fails.push(n); };

function makeEnv(backendUp) {
  const L = {}, S = {}; // local / session storage
  const listeners = {};
  const ev = (name) => ({ addListener: (f) => (listeners[name] = f) });
  const calls = { update: [], create: [], cancel: [], erase: [], removeFile: [] };
  const dls = {};
  const store = (obj) => ({
    get: async (d) => { if (typeof d === "string") return { [d]: obj[d] }; const o = { ...(d || {}) }; for (const k in o) if (k in obj) o[k] = obj[k]; return o; },
    set: async (v) => { Object.assign(obj, v); },
  });
  const chrome = {
    runtime: { id: "abc", getURL: (p) => "chrome-extension://abc/" + p, onMessage: ev("msg"), onInstalled: ev("inst") },
    storage: { local: store(L), session: store(S), onChanged: ev("chg") },
    webNavigation: { onBeforeNavigate: ev("before"), onCommitted: ev("commit") },
    downloads: {
      onCreated: ev("dlCreated"), onChanged: ev("dlChanged"),
      search: async ({ id }) => (dls[id] ? [dls[id]] : []),
      cancel: async (id) => { calls.cancel.push(id); }, erase: async ({ id }) => { calls.erase.push(id); },
      removeFile: async (id) => { calls.removeFile.push(id); },
    },
    tabs: { update: async (id, o) => { calls.update.push({ id, url: o.url }); }, create: async (o) => { calls.create.push(o.url); } },
  };
  const realFetch = fetch;
  const sandbox = {
    chrome, console, URL, URLSearchParams, AbortController, setTimeout, clearTimeout, Promise, Set, Map, JSON, Date, Math, Array, Object, Number, String, RegExp, Error, decodeURIComponent, encodeURIComponent,
    fetch: async (u, o) => {
      if (String(u).startsWith("chrome-extension://abc/")) {
        const f = path.join(EXT, String(u).slice("chrome-extension://abc/".length));
        return { ok: true, json: async () => JSON.parse(fs.readFileSync(f, "utf8")) };
      }
      if (!backendUp) throw new Error("unreachable");
      return realFetch(u, o);
    },
  };
  sandbox.globalThis = sandbox;
  const ctx = vm.createContext(sandbox);
  sandbox.importScripts = (...fs_) => fs_.forEach((f) => vm.runInContext(fs.readFileSync(path.join(EXT, f), "utf8"), ctx, { filename: f }));
  vm.runInContext(fs.readFileSync(path.join(EXT, "background.js"), "utf8"), ctx, { filename: "background.js" });
  return { L, S, listeners, calls, dls };
}

const nav = (env, url, extra = {}) => env.listeners.before({ frameId: 0, tabId: 7, url, ...extra });
const lastWarn = (env) => { const u = env.calls.update.at(-1); return u ? new URL(u.url) : null; };

(async () => {
  let env = makeEnv(true);
  await new Promise((r) => setTimeout(r, 50));

  // 1. suspicious / phishing links
  for (const [u, name] of [["https://evil-site.xyz/login", "evil-site.xyz"], ["http://sbi-kyc-update.top/verify-account", "sbi-kyc-update.top"],
                           ["http://45.33.1.2/login/verify", "raw-IP login"], ["http://paypal.com.secure-login.tk/webscr?cmd=login", "paypal lookalike"],
                           ["https://hdfc-netbanking-secure.xyz/update-kyc", "hdfc lookalike"]]) {
    env.calls.update.length = 0;
    await nav(env, u);
    const w = lastWarn(env);
    check(`${name} -> redirected to warning.html`, !!w && w.href.startsWith("chrome-extension://abc/warning.html"));
    check(`${name} -> score >= 50 and destination kept`, !!w && Number(w.searchParams.get("s")) >= 50 && w.searchParams.get("u") === u, w && w.search);
  }
  // 2. no false alarms
  for (const u of ["https://github.com/torvalds/linux", "https://www.google.com/search?q=cats", "https://smallshop.in/products/blue-shirt-xl",
                   "https://randomstartup.io/blog/introducing-our-new-product", "https://stackoverflow.com/questions/1/x"]) {
    env.calls.update.length = 0; await nav(env, u);
    check(`no warning for ${u}`, env.calls.update.length === 0);
  }
  // 3. skipped: subframes, private hosts, own backend, non-http
  for (const [d, n] of [[{ frameId: 3, url: "https://evil-site.xyz/" }, "subframe"], [{ url: "http://localhost:3000/" }, "localhost"], [{ url: "http://192.168.1.5/login/verify" }, "LAN IP"],
                        [{ url: "http://127.0.0.1:8000/api/health/" }, "own backend"], [{ url: "chrome://extensions" }, "chrome://"]]) {
    env.calls.update.length = 0; await env.listeners.before({ frameId: 0, tabId: 7, ...d });
    check(`not checked: ${n}`, env.calls.update.length === 0);
  }
  // 4. APK links: always warned (even on allowlisted host), reflected in query
  for (const u of ["https://files-host.com/app/release.apk", "https://github.com/org/repo/releases/download/v1/app.apk", "https://x.com/dl?file=bank.apk", "https://x.com/a%2Fb.APK"]) {
    env.calls.update.length = 0; await nav(env, u);
    const w = lastWarn(env);
    check(`APK link warned: ${u}`, !!w && w.searchParams.get("a") === "1");
  }
  // 5. "Open anyway" state written by warning.js is honoured: host for pages, exact URL for APK
  env.S.cpAllow = { "h:evil-site.xyz": Date.now() + 60000 };
  env.calls.update.length = 0; await nav(env, "https://evil-site.xyz/other");
  check("host allowed after Open anyway -> no re-warn", env.calls.update.length === 0);
  await nav(env, "https://evil-site.xyz/app.apk");
  check("allowing a host does NOT allow an APK from it", env.calls.update.length === 1);
  env.S.cpAllow = { "f:https://files-host.com/app/release.apk": Date.now() + 60000 };
  env.calls.update.length = 0; await nav(env, "https://files-host.com/app/release.apk");
  check("APK allowed after Open anyway for that exact file", env.calls.update.length === 0);
  env.S.cpAllow = { "h:evil-site.xyz": Date.now() - 1 };
  await nav(env, "https://evil-site.xyz/login");
  check("expired allow entry is ignored", env.calls.update.length === 1);

  // 6. redirect chain: committed page that arrived via redirect is re-checked
  env.calls.update.length = 0;
  await env.listeners.commit({ frameId: 0, tabId: 7, url: "https://evil-site.xyz/login", transitionQualifiers: ["server_redirect"] });
  check("short-link -> phishing redirect is caught on commit", env.calls.update.length === 1);
  env.calls.update.length = 0;
  await env.listeners.commit({ frameId: 0, tabId: 7, url: "https://evil-site.xyz/login", transitionQualifiers: [] });
  check("plain commit is not re-checked", env.calls.update.length === 0);

  // 7. downloads
  env.S.cpAllow = {};
  env.dls[1] = { id: 1, url: "https://files-host.com/get?id=7", finalUrl: "https://files-host.com/get?id=7", filename: "/tmp/update.apk", mime: "application/octet-stream" };
  await env.listeners.dlCreated(env.dls[1]);
  check("hidden APK download (by filename) is cancelled+erased", env.calls.cancel.includes(1) && env.calls.erase.includes(1));
  check("... and a warning tab opens (kind=dl, apk)", env.calls.create.length === 1 && /k=dl/.test(env.calls.create[0]) && /a=1/.test(env.calls.create[0]), env.calls.create[0]);
  env.dls[2] = { id: 2, url: "https://files-host.com/x", finalUrl: "https://files-host.com/x", filename: "", mime: "application/vnd.android.package-archive" };
  await env.listeners.dlCreated(env.dls[2]);
  check("APK download detected by MIME type", env.calls.cancel.includes(2));
  env.dls[3] = { id: 3, url: "https://github.com/a/b/releases/x.zip", finalUrl: "https://github.com/a/b/releases/x.zip", filename: "/tmp/x.zip", mime: "application/zip" };
  await env.listeners.dlCreated(env.dls[3]);
  check("normal download from trusted site untouched", !env.calls.cancel.includes(3));
  env.dls[4] = { id: 4, url: "https://evil-site.xyz/a.pdf", finalUrl: "https://evil-site.xyz/a.pdf", filename: "/tmp/a.pdf", mime: "application/pdf" };
  await env.listeners.dlCreated(env.dls[4]);
  check("any download from a phishing-looking host is stopped", env.calls.cancel.includes(4));
  env.S.cpAllow = { "f:https://files-host.com/get?id=9": Date.now() + 60000 };
  env.dls[5] = { id: 5, url: "https://files-host.com/get?id=9", finalUrl: "https://cdn.files-host.com/z", filename: "/tmp/z.apk", mime: "" };
  await env.listeners.dlCreated(env.dls[5]);
  check("APK allowed via Open anyway (original URL) downloads", !env.calls.cancel.includes(5));
  // nav + download for same APK -> only one warning
  env = makeEnv(true); await new Promise((r) => setTimeout(r, 50));
  await nav(env, "https://files-host.com/app/release.apk");
  env.dls[9] = { id: 9, url: "https://files-host.com/app/release.apk", finalUrl: "https://files-host.com/app/release.apk", filename: "/tmp/release.apk", mime: "application/vnd.android.package-archive" };
  await env.listeners.dlCreated(env.dls[9]);
  check("navigation + download of the same APK shows ONE warning", env.calls.update.length === 1 && env.calls.create.length === 0);

  // 8. toggle off
  env.L.guardEnabled = false; env.calls.update.length = 0;
  await nav(env, "https://evil-site.xyz/login");
  check("guard switched off in popup -> nothing happens", env.calls.update.length === 0);

  // 9. backend down: local model still decides, quickly
  const off = makeEnv(false); await new Promise((r) => setTimeout(r, 50));
  let t = Date.now(); await nav(off, "http://45.33.1.2/login/verify");
  check("backend offline: raw-IP login still stopped (local model)", off.calls.update.length === 1);
  check("... in under 3 s", Date.now() - t < 3000, Date.now() - t);
  await nav(off, "https://github.com/x/y"); 
  check("backend offline: allowlisted site untouched", off.calls.update.length === 1);

  console.log(fails.length ? `\n${fails.length} FAILED` : "\nALL PASSED");
  process.exit(fails.length ? 1 : 0);
})();
