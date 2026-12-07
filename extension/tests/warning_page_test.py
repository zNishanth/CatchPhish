"""Renders the real warning.html/js/css in Chromium with a stubbed chrome.* API.  python extension/tests/warning_page_test.py"""
import os, sys, urllib.parse
from playwright.sync_api import sync_playwright
EXT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
SHOT = sys.argv[1] if len(sys.argv) > 1 else None
FAILS = []
def check(n, c, x=""):
    print(("PASS " if c else "FAIL ") + n + (f"  [{x}]" if x and not c else ""))
    if not c: FAILS.append(n)

STUB = """
window.__log = {sent: [], session: {}, removed: [], dl: []};
window.chrome = {
  runtime: { sendMessage: (m, cb) => { window.__log.sent.push(m); cb({ok: true, status: 200, data: {}}); } },
  storage: { session: { get: async () => ({cpAllow: window.__log.session.cpAllow || {}}), set: async (v) => { Object.assign(window.__log.session, v); } } },
  tabs: { getCurrent: async () => ({id: 42}), remove: (id) => window.__log.removed.push(id) },
  downloads: { download: async (o) => { window.__log.dl.push(o.url); } },
};
"""
def url(**kw): return "file://" + EXT + "/warning.html?" + urllib.parse.urlencode(kw)

with sync_playwright() as p:
    b = p.chromium.launch(args=["--no-sandbox"])
    pg = b.new_page(viewport={"width": 900, "height": 760})
    pg.add_init_script(STUB)
    pg.route("https://evil-site.xyz/**", lambda r: r.fulfill(body="<h1 id=landed>EVIL LANDED</h1>", content_type="text/html"))
    errs = []; pg.on("pageerror", lambda e: errs.append(str(e)))

    pg.goto(url(u="https://evil-site.xyz/login", s=87, v="dangerous", k="nav", a=0,
                r="Brand name in URL|Throwaway TLD .xyz|<img src=x onerror=alert(1)>"))
    check("score shown", pg.inner_text("#scoreNum") == "87")
    check("verdict shown", pg.inner_text("#verdict") == "Dangerous")
    check("destination shown", pg.inner_text("#url") == "https://evil-site.xyz/login")
    check("3 reasons listed", pg.locator("#reasons li").count() == 3)
    check("HTML in reasons is NOT interpreted", pg.locator("#reasons img").count() == 0)
    check("APK box hidden", pg.locator("#apkBox").is_hidden())
    check("red (danger) theme", "warn" not in (pg.get_attribute("body", "class") or ""))
    if SHOT: pg.screenshot(path=SHOT + "_danger.png")

    pg.click("#report")
    check("Report sends REPORT message with URL", any(m.get("type") == "REPORT" and m.get("url") == "https://evil-site.xyz/login" for m in pg.evaluate("__log.sent")))
    hl = pg.evaluate("history.length")
    pg.click("#back"); pg.wait_for_timeout(700)
    if hl <= 1: check("Go back with no history closes the tab", pg.evaluate("__log.removed") == [42])
    else: check("Go back with history steps back (page left)", pg.url != url(u="https://evil-site.xyz/login", s=87, v="dangerous", k="nav", a=0, r="Brand name in URL|Throwaway TLD .xyz|<img src=x onerror=alert(1)>"), pg.url)
    pg.goto(url(u="https://evil-site.xyz/login", s=87, v="dangerous", k="nav", a=0, r="x"))
    pg.evaluate("Object.defineProperty(history,'length',{get:()=>1})"); pg.click("#back")
    check("Go back with NO history closes the tab", pg.evaluate("__log.removed") == [42])

    pg.click("#proceed")
    check("first click only arms the button", pg.inner_text("#proceed").startswith("Click again") and pg.locator("#landed").count() == 0)
    pg.click("#proceed")
    pg.wait_for_selector("#landed", timeout=5000)
    check("second click navigates to the real URL", pg.url == "https://evil-site.xyz/login")

    pg.goto(url(u="https://evil-site.xyz/login", s=87, v="dangerous", k="nav", a=0, r="x"))
    pg.click("#proceed"); pg.click("#proceed"); pg.wait_for_selector("#landed")
    # allow entry (host) was written before navigating
    pg.goto(url(u="https://evil-site.xyz/login", s=60, v="suspicious", k="nav", a=0, r="x"))
    pg.evaluate("__log.session.cpAllow = {}")
    pg.click("#proceed"); pg.click("#proceed"); pg.wait_for_selector("#landed")

    # APK / download flavour
    pg.goto(url(u="https://files-host.com/app/release.apk", s=35, v="low", k="dl", a=1, r=""))
    check("APK box visible", pg.locator("#apkBox").is_visible())
    check("APK title", "apk" in pg.inner_text("#title").lower())
    check("default APK reason shown when none given", pg.locator("#reasons li").count() == 1)
    check("amber (warn) theme for low-score APK", "warn" in (pg.get_attribute("body", "class") or ""))
    if SHOT: pg.screenshot(path=SHOT + "_apk.png")
    pg.click("#proceed"); pg.click("#proceed"); pg.wait_for_timeout(300)
    check("APK allow entry is per exact file", "f:https://files-host.com/app/release.apk" in pg.evaluate("__log.session.cpAllow"))
    check("download-kind proceeds via downloads API", pg.evaluate("__log.dl") == ["https://files-host.com/app/release.apk"])

    # bad / hostile target
    pg.goto(url(u="javascript:alert(1)", s=90, v="dangerous", k="nav", a=0, r="x"))
    check("non-http target cannot be opened", pg.is_disabled("#proceed"))
    check("no page errors", not errs, errs)
    b.close()
print("\nALL PASSED" if not FAILS else f"\n{len(FAILS)} FAILED"); sys.exit(1 if FAILS else 0)
