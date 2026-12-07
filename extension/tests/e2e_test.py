"""
Real-Chromium end-to-end test of the actual extension (manifest + service worker + content script)
against a fake Gmail page and fake_backend.py. Run:  python extension/tests/e2e_test.py
"""
import json, os, subprocess, sys, tempfile, time, urllib.request
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
EXT = os.path.abspath(os.path.join(HERE, ".."))
FIXTURE = open(os.path.join(HERE, "gmail_fixture.html")).read()
FAILS = []

def check(name, cond, extra=""):
    print(("PASS " if cond else "FAIL ") + name + (f"  [{extra}]" if extra and not cond else ""))
    if not cond: FAILS.append(name)

def stats():
    return json.load(urllib.request.urlopen("http://127.0.0.1:8000/_stats"))

srv = subprocess.Popen([sys.executable, os.path.join(HERE, "fake_backend.py")])
time.sleep(1.0)
try:
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            tempfile.mkdtemp(), headless=False,
            args=["--headless=new", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--no-sandbox"])
        ctx.route("https://mail.google.com/**", lambda r: r.fulfill(body=FIXTURE, content_type="text/html"))

        sw = ctx.service_workers[0] if ctx.service_workers else ctx.wait_for_event("serviceworker", timeout=15000)
        check("extension service worker started", sw is not None)

        page = ctx.new_page()
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.goto("https://mail.google.com/mail/u/0/#inbox/abc")
        page.wait_for_selector("#body1 .cp-banner", timeout=10000)

        # ---- phishing email ----
        b1 = page.locator("#body1")
        check("phishing email gets a DANGER banner", b1.locator(".cp-banner-danger").count() == 1)
        check("banner explains sender spoof", "sender name says" in b1.locator(".cp-banner").inner_text().lower() and "secure-mail.tk" in b1.locator(".cp-banner").inner_text())
        check("text/href mismatch link is marked dangerous", page.locator("#bad").get_attribute("data-cp-verdict") == "dangerous")
        check("SBI KYC lookalike marked dangerous", page.locator("#kyc").get_attribute("data-cp-verdict") == "dangerous")
        check("github link NOT flagged", page.locator("#good").get_attribute("data-cp-verdict") is None)
        check("mailto link ignored", page.locator("#mail").get_attribute("data-cp-verdict") is None)

        # ---- ACCEPTANCE: text "www.hdfcbank.com" -> https://evil-site.xyz (no path, no brand in URL) ----
        page.wait_for_selector("#body3 .cp-banner", timeout=10000)
        check("acceptance: hdfcbank text -> evil-site.xyz gets a RED banner", page.locator("#body3 .cp-banner-danger").count() == 1)
        check("acceptance: that link is marked dangerous", page.locator("#hdfc").get_attribute("data-cp-verdict") == "dangerous")
        check("acceptance: github link in same email stays quiet", page.locator("#gh3").get_attribute("data-cp-verdict") is None)
        page.locator("#hdfc").click()
        check("acceptance: clicking it opens the block dialog", page.locator("#cp-modal").count() == 1)
        check("acceptance: dialog shows the real destination", "evil-site.xyz" in page.locator("#cp-modal .cp-url").inner_text())
        page.keyboard.press("Escape")

        # ---- clean email ----
        check("clean email gets only the OK chip", page.locator("#body2 .cp-chip-ok").count() == 1 and page.locator("#body2 .cp-banner").count() == 0)

        # ---- click blocking ----
        page.locator("#bad").click()
        check("clicking dangerous link shows modal", page.locator("#cp-modal").count() == 1)
        check("page did not navigate away", page.url.startswith("https://mail.google.com/"))
        page.keyboard.press("Escape")
        check("Escape closes modal", page.locator("#cp-modal").count() == 0)
        page.locator("#good").evaluate("a => a.addEventListener('click', e => { e.preventDefault(); window.__goodClicked = true; })")
        page.locator("#good").click()
        check("safe link click not intercepted", page.evaluate("window.__goodClicked === true") and page.locator("#cp-modal").count() == 0)

        # ---- no render loop / efficiency ----
        s1 = stats(); time.sleep(2.0); s2 = stats()
        check("no rescan loop: request count is stable while idle", s1 == s2, f"{s1} -> {s2}")
        check("one scan request per email (3 emails)", s2["scan_calls"] == 3, str(s2))

        # ---- caching: reload the same page -> links AND senders served from the worker cache ----
        before = stats()
        page.reload(); page.wait_for_selector("#body1 .cp-banner", timeout=10000)
        page.wait_for_selector("#body3 .cp-banner", timeout=10000); time.sleep(1.0)
        after = stats()
        check("re-opening makes NO new link-scoring requests", after["links_scored"] == before["links_scored"], f"{before}->{after}")
        check("re-opening makes no request at all (sender cached too)", after["scan_calls"] == before["scan_calls"], f"{before}->{after}")

        # ---- report without login -> helpful message ----
        page.locator("#body1 .cp-btn", has_text="Report as phishing").click()
        page.wait_for_function("document.querySelector('#body1 .cp-status').textContent.includes('Sign in')", timeout=5000)
        check("report w/o login tells user to sign in", True)

        # ---- deep scan with no model ----
        page.locator("#body1 .cp-btn", has_text="Deep scan").click()
        page.wait_for_function("document.querySelector('#body1 .cp-status').textContent.includes('model not installed')", timeout=8000)
        check("deep scan w/o model reports it clearly", True)

        # ---- toggle off removes marks ----
        sw.evaluate("() => chrome.storage.local.set({ enabled: false })")
        page.wait_for_function("document.querySelectorAll('.cp-banner').length === 0", timeout=5000)
        check("disabling extension clears marks", True)
        sw.evaluate("() => chrome.storage.local.set({ enabled: true })")
        page.wait_for_selector("#body1 .cp-banner", timeout=8000)
        check("re-enabling rescans", True)

        check("no uncaught page errors", not errors, str(errors))
        ctx.close()

    # ---- backend down -> graceful chip ----
    srv.terminate(); srv.wait(); time.sleep(0.5)
    with sync_playwright() as p:
        ctx = p.chromium.launch_persistent_context(
            tempfile.mkdtemp(), headless=False,
            args=["--headless=new", f"--disable-extensions-except={EXT}", f"--load-extension={EXT}", "--no-sandbox"])
        ctx.route("https://mail.google.com/**", lambda r: r.fulfill(body=FIXTURE, content_type="text/html"))
        page = ctx.new_page()
        console_errors = []
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        page.goto("https://mail.google.com/mail/u/0/#inbox/abc")
        page.wait_for_selector("#body1 .cp-chip-off", timeout=10000)
        check("backend offline -> grey 'not reachable' chip, no crash", "not reachable" in page.locator("#body1 .cp-chip-off").inner_text())
        time.sleep(1.5)
        check("backend offline -> exactly one chip per email (no flicker loop)", page.locator("#body1 .cp-chip").count() == 1)
        check("backend offline -> no console errors", not console_errors, str(console_errors))
        ctx.close()
finally:
    if srv.poll() is None: srv.terminate()

print("\nRESULT:", "ALL PASSED" if not FAILS else f"{len(FAILS)} FAILED: {FAILS}")
sys.exit(1 if FAILS else 0)
