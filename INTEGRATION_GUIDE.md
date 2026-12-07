# catchPhish → Gmail extension: integration guide

## What was built

```
Gmail tab (mail.google.com)
   │  content.js  — finds the opened email, collects links + sender, draws warnings,
   │                blocks clicks on dangerous links
   ▼  chrome.runtime.sendMessage
background.js (extension service worker) — caching, 4 s timeout, JWT + auto-refresh
   ▼  HTTP  (http://127.0.0.1:8000/api/…)
Django backend
   ├─ POST /api/scan/          FAST  (≈ms, no network)   ← used automatically for every email
   ├─ POST /api/detect/        DEEP  (ML + WHOIS + page fetch, ~10 s, rate-limited) ← "Deep scan" button
   ├─ POST /api/report/        community report (JWT)    ← "Report as phishing" button
   └─ POST /api/chain-report/  hash on-chain (JWT)       ← optional (Hardhat)
```

Why two scan modes: the original ML pipeline needs WHOIS + a live page fetch per URL (5–20 s).
That cannot run on every link of every email you open, so real-time scanning uses a fast
rule-based scorer (`backend/ml/scanner.py`), and the ML model is kept for an on-demand deep scan.

## How many terminals?

| Setup | Long-running terminals | Notes |
|---|---|---|
| **Gmail extension only (recommended start)** | **1** | Django backend. The extension needs no terminal: load it in Chrome. |
| + on-chain reporting | **2** (+1 one-shot) | Hardhat node, Django; `deploy:local` is a command that runs and exits |
| + web dashboard (React) | **3** | Hardhat node, Django, Vite |

## Step 1 — Backend (Terminal 1)

```bash
cd catchphish-web3-final/backend
python -m venv .venv
# Windows:      .venv\Scripts\activate
# macOS/Linux:  source .venv/bin/activate
pip install -r requirements.txt

# Windows: copy .env.example .env      macOS/Linux: cp .env.example .env
python manage.py migrate                # api/migrations/0001_initial.py is shipped with the repo
python manage.py check
python manage.py test                   # ALL backend tests: Django API tests + scanner/SSRF/predictor/settings tests
python manage.py makemigrations --check --dry-run   # must say "No changes detected"
python manage.py createsuperuser        # email + username + password (used to sign in/report)
python manage.py runserver 8000         # leave running
```

Check: open <http://127.0.0.1:8000/api/health/> → `{"status":"ok",...}`.

## Step 2 — Load the extension (no terminal)

1. Chrome → `chrome://extensions` → switch on **Developer mode**.
2. **Load unpacked** → select the `catchphish-web3-final/extension` folder.
3. Click the 🛡️ toolbar icon → **Test connection** → should say *Connected ✓*.
4. (Optional) sign in there with the account from `createsuperuser` to enable "Report".

After you edit any extension file: `chrome://extensions` → ↻ reload, then **refresh Gmail**.

## Step 3 — Test it safely in Gmail

Send yourself an email (compose → Ctrl+K to insert a link) containing:

| Link text | Link target | Expected |
|---|---|---|
| `www.hdfcbank.com` | `https://evil-site.xyz/login` | red banner (text ≠ destination) |
| `Update KYC` | `http://sbi-kyc-update.top/verify-account` | dangerous, click blocked |
| `GitHub` | `https://github.com` | no warning, grey/green "checked" chip |

Those domains don't exist; clicking is blocked anyway. Open the email → within ~0.5 s the banner appears.

## Step 4 (optional) — Deep scan with the ML model

1. Open `colab/catchphish_training.ipynb` in Google Colab → Run all. (It now drops the dead
   `Web_Traffic` feature; see "Bugs fixed" #9.)
2. Download `phishing_rf_model.pkl` → place at `backend/ml/models/phishing_rf_model.pkl`.
3. Restart Django. The banner's **Deep scan** button now returns a verdict.

## Step 5 (optional) — Blockchain registry (Terminals 2 + 3)

```bash
# Terminal 2 — keep open
cd catchphish-web3-final/contracts
npm install
npm run node

# Terminal 3 — one-shot, then close
cd catchphish-web3-final/contracts
npm test                 # 6 contract tests
npm run deploy:local     # prints:  CONTRACT_ADDRESS=0x…
```

Paste that line into `backend/.env`, restart Django (Terminal 1). Hardhat's in-memory chain
**resets every time you restart `npm run node`** → you must redeploy and update `CONTRACT_ADDRESS`.

A URL can only be written on-chain after **`REPORT_CONFIRM_THRESHOLD` different users** reported it
(default 2, so one account cannot make a URL "dangerous" for everyone). For a single-user local demo
set `REPORT_CONFIRM_THRESHOLD=1` in `backend/.env`, or sign in as a superuser (they bypass the threshold).

## Step 6 (optional) — Web dashboard (Terminal 4, or 3 if no blockchain)

```bash
cd catchphish-web3-final/frontend
npm install
npm run dev            # http://localhost:5173  (proxies /api → :8000)
```

## Test the extension without Django (what was verified)

```bash
pip install playwright && playwright install chromium
python extension/tests/e2e_test.py
```
Starts a stand-in backend (`extension/tests/fake_backend.py`, which imports the real `ml/scanner.py`
and mirrors the JSON contract of `/api/scan/`) and drives real Chromium with the real extension against
a fake Gmail page: 29 checks (the spec's acceptance scenario, click blocking, zero-request re-open,
no rescan loop, offline mode with no console errors, enable/disable …).

Pure-Python backend tests (no Django needed): `cd backend && python -m unittest ml.test_scanner
ml.test_safe_fetch ml.test_features_predictor catchphish.test_settings` (43 tests; the last needs
numpy/pandas/scikit-learn for the predictor tests).

## Bugs found in the original and fixed

| # | Where | Problem | Fix |
|---|---|---|---|
| 1 | `settings.py` | `.env` never loaded (python-dotenv unused) → every setting silently defaulted | `load_dotenv()` |
| 2 | repo | No migrations → `migrate` created no tables → "no such table api_user" | shipped `api/migrations/0001_initial.py` (+ test that fails if models drift from it) |
| 3 | `feature_extraction.py` | **SSRF**: server fetched any user URL (localhost, 169.254.169.254, LAN) | `ml/safe_fetch.py` (public IPs only, 80/443, re-validated redirects, size/time caps) |
| 4 | `feature_extraction.py` | Alexa API (shut down 2022) → every request waited 5 s then returned a constant | removed the call; retrain without `Web_Traffic` |
| 5 | `feature_extraction.py` | WHOIS had no timeout | 6 s hard timeout |
| 6 | `views.py` DetectView | `get_or_create(url=…)` → HTTP 500 once two users reported the same URL | `exists()` check |
| 7 | `views.py` ChainReport | any logged-in user could make the server spend gas on any string; same URL twice → revert → 503; **a single account could report + chain-confirm any URL (even github.com) and flag it dangerous in everyone's Gmail** | must be reported by ≥ `REPORT_CONFIRM_THRESHOLD` different users (superuser bypass), throttle 10/h, idempotent via `hasReported` |
| 8 | `views.py` | sha256 hash vs keccak256 in contract docs/tests; `rawTransaction` breaks on web3 v7; hard-coded gas | keccak256, v6/v7 compatible, estimated gas, pending nonce |
| 9 | model/serving | train/serve skew (dead feature) and rigid 16-column order | predictor feeds the model exactly `feature_names_in_` |
| 10 | `settings.py` | `CORS_ALLOW_ALL_ORIGINS`, `ALLOWED_HOSTS=*`, no throttling, validators never run on signup | restricted CORS, hosts, DRF throttles, `validate_password` |
| 11 | `deploy.js` | 2nd copy of ABI written 3 levels up (outside the project); the backend never read it | removed; backend reads `contracts/PhishRegistry.json` |
| 12 | frontend | **no login UI** → "Community Report" could never work; raw axios error text; hard-coded "97.6 %" claim; "Open URL" on a phishing verdict | AuthPanel, `errMsg`, token refresh, honest copy |
| 14 | `scanner.py` | **Spec scenario failed**: link text `www.hdfcbank.com` → `https://evil-site.xyz` scored 55 = amber, no click block | text claiming a well-known site now weighs 45 (+15 throwaway TLD = dangerous) |
| 15 | `scanner.py` | False alarms: `applewood.org` (contains "apple"), `google.co.in`, `paypal.me`, `Applebee's` sender, `invoice.pdf` as link text, ESP click-trackers | whole-token brand matching, country-site/alternate-domain owners, `.bank.in`, file-name + tracker exemptions |
| 16 | `auth` | login/signup/refresh limited only by the generic 300/min | dedicated `auth` throttle scope (20/min) |
| 17 | `safe_fetch.py` | blacklist missed CGNAT `100.64/10` and `::ffff:127.0.0.1` | `is_global` allow-list + IPv4-mapped unwrap |
| 18 | extension | re-opening an email still sent a request (sender check); a failed scan was never retried | sender verdicts cached; retry after 30 s without re-render loops |
| 19 | frontend | "Unknown" verdict shown as green ✓ with "Open URL"; hard-coded "ML Features 15 / Registry Live" | neutral Unknown card, Open URL only for Legitimate, honest stat labels |
| 13 | `.gitignore` | `.venv`, `artifacts/`, `cache/` not ignored | added |

## Known limitations — read before relying on this

* **Gmail DOM is not an API.** `content.js` uses `div.a3s`, `.adn`, `span.gD[email]`. They match Gmail
  as I know it and my fixture, but I could not test against live Gmail from here. If banners don't
  appear, tweak the three constants at the top of `content.js` (inspect an open email with DevTools).
* **The real-time scorer is heuristic, not the ML model.** It is deliberately conservative
  (needs several signals to say "dangerous") but will miss well-crafted phishing on a clean-looking
  domain, and brand/allow lists need tuning for your region.
* **The "97.6 % accuracy" figure** (removed from the UI) comes from the original dataset (mostly homepages of top sites vs
  PhishTank URLs) and will not carry over to real inbox links. Don't quote it as real-world accuracy.
* **The Django layer has never been executed.** The environment this was written in had no Django,
  DRF, simplejwt or web3 and no package access. `views.py`, `settings.py`, `urls.py`, the hand-written
  migration and `api/tests.py` were only syntax-compiled. Run `python manage.py test` first; if
  `MigrationTests` fails, run `python manage.py makemigrations api` and keep the generated file.
* The frontend and Hardhat contract tests were not built/run (no `npm install` possible): run
  `npm run build` in `frontend/` and `npm test` in `contracts/` once.
* Chrome's permission prompt for a non-default backend URL (popup → Save) is untested.
* The extension e2e test talks to a stand-in backend, not Django.
* `/api/scan/` is unauthenticated (the extension works without an account) and only rate-limited per IP.
  Anyone who can reach your backend can use it as a free URL-scoring service. Fine on localhost.
* DNS-rebinding between `assert_public_url` and the actual connect in deep scan is not fully closed;
  run deep scans on an isolated host in production.
* **Privacy:** link URLs (and link text only if it looks like a URL) plus sender name/address are
  sent to *your* backend. No email body is sent. Don't point `backendUrl` at a server you don't control.
* **Production:** use HTTPS, add the real host to `host_permissions`, require auth/API keys on
  `/api/scan/`, run `DEBUG=False` with a real `DJANGO_SECRET_KEY`, never reuse Hardhat's public test key.
* Right-click → "Open in new tab" can't be intercepted by an extension; left/middle/ctrl-click are.
* Chrome/Chromium/Edge only (Manifest V3).

## All-websites link guard (v1.1.0)

On **every website** (not just Gmail) the extension now checks each top-level navigation and each download
*before* the page loads. A suspicious / dangerous URL, or **any `.apk` link/download**, is redirected to the
extension's own `warning.html`, which shows the **risk score (0-100)**, the reasons and the real destination.
The user can **Go back**, **Report as phishing**, or **Open anyway** (asks for a second click).

```
link click / new tab / link opened from another app / short-link redirect / download
   -> background.js + link_guard.js  (chrome.webNavigation + chrome.downloads)
        allowlisted top-5k site  -> opens, nothing leaves the browser
        otherwise                -> local ML model + backend /api/scan/ rules (URL only, 1.5 s timeout)
        score >= 50 or APK       -> warning.html?...   (score, reasons, Go back / Open anyway)
```

* "Open anyway" is remembered in session storage: 30 min for that site, 5 min for that exact APK file.
  Allowing a site never allows an APK from it.
* Skipped: localhost / private IPs, your own backend, sub-frames, non-http(s).
* Toggle in the popup: "Warn before opening suspicious / APK links (all sites)". Gmail scanning is unchanged.
* Backend offline -> the local model alone decides (no delay, no crash).
* Limits: a blocked page may flash for a moment (MV3 cannot pause a navigation); `Open anyway` for a
  download re-downloads via `chrome.downloads.download` (cookie-/POST-protected files may not work);
  sites in the top-5k allowlist are trusted; the check is URL-based, not page-content-based.
* Tests: `node extension/tests/guard_harness_test.js` (start `tests/fake_backend.py` first) and
  `python extension/tests/warning_page_test.py`.
* After updating: `chrome://extensions` -> reload the extension. Chrome will ask to approve the new
  permissions (webNavigation, downloads).
