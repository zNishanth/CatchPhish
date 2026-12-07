# Master prompt — paste into Claude Code / Cursor / ChatGPT (with the repo attached)

```
ROLE
You are a senior full-stack + security engineer. Work inside the attached repo
`CommunityPrj/catchphish-web3` (Django REST backend, scikit-learn model, Hardhat contract,
React/Vite frontend). Make phishing detection run REAL-TIME inside Gmail via a Chrome
Manifest V3 extension, and fix every bug you find in the frontend and backend.

GOAL
When the user opens an email in Gmail (https://mail.google.com), within ~500 ms:
  1. collect the email's links (href + visible text) and the sender (name + address),
  2. score them on the backend,
  3. show a warning banner, mark risky links inline, and block clicks on dangerous links.

HARD CONSTRAINTS
- Latency: the automatic path must do ZERO network I/O on the server (no WHOIS, no page fetch,
  no third-party APIs). Pure string analysis, batched (≤60 links per request), cached.
  Slow ML (WHOIS + page fetch) is only an on-demand "Deep scan" button, rate-limited.
- Security: the server must never fetch arbitrary user URLs without an SSRF guard (public IPs only,
  ports 80/443, re-validate every redirect hop, size + time caps). Email content is attacker-
  controlled: in the extension NEVER use innerHTML; use textContent only.
- No email body leaves the browser. Send only URLs, link text that itself looks like a URL, and
  the sender. Document this.
- All backend HTTP calls from the extension go through the MV3 service worker
  (host_permissions), not the content script (mixed content / Gmail CSP).
- Be conservative: a false alarm on legitimate mail is worse than a miss. "dangerous" needs
  several independent signals; allow-list well-known domains by REGISTRABLE domain
  (so google.com.evil.tk is NOT trusted).
- No build step for the extension (plain JS). One backend terminal must be enough.

SIGNALS (backend `ml/scanner.py`, zero third-party imports, unit-tested)
IP host, '@' user-info trick, punycode, shorteners, http, throwaway TLDs, many subdomains/hyphens,
brand impersonation (brand in host but wrong registrable domain; include Indian banks/UPI),
credential keywords, link-text-vs-destination mismatch, Google redirect unwrapping
(google.com/url?q=), community-reported URLs from the DB, and sender display-name spoofing
(e.g. "PayPal Support <x@secure-mail.tk>") with a list of legitimate alternate sender domains.

API
  GET  /api/health/       POST /api/scan/ {links:[{url,text}], sender:{name,email}}
  POST /api/detect/ (deep) POST /api/report/ (JWT)  POST /api/chain-report/ (JWT)
  /api/scan/ returns results 1:1 with input order, plus sender verdict.

BUGS TO LOOK FOR (verify, don't assume) — fix and add a regression test for each
  .env never loaded; no migrations; SSRF in feature extraction; dead Alexa API feature
  (train/serve skew); no timeouts on WHOIS; get_or_create → MultipleObjectsReturned → 500;
  chain-report abusable + non-idempotent + sha256/keccak mismatch + web3 v6/v7 `rawTransaction`;
  CORS allow-all / ALLOWED_HOSTS=*; no throttling; password validators never run; deploy script
  writes ABI to the wrong directory; frontend has no login UI so reporting can't work; raw axios
  error strings; hard-coded accuracy claims; "Open URL" offered for phishing verdicts.
  Make the predictor feed the model exactly `model.feature_names_in_` so retraining with fewer
  columns needs no backend change.

EXTENSION
manifest.json (MV3), background.js (cache, 4 s timeout, JWT + refresh), content.js
(MutationObserver, debounced; signature-based so DOM changes it makes itself never cause a loop),
content.css (prefixed cp-), popup (backend URL, enable toggle, login, test connection).
Isolate the three fragile Gmail selectors (message body, container, sender) as constants at the
top of content.js with a comment that Gmail can rename them.

DELIVERABLES
1. All code changes. 2. Tests: backend unit tests, Django API tests, and a headless-Chromium
   end-to-end test of the real extension against a fake Gmail page. RUN them; report real output.
3. INTEGRATION_GUIDE.md: exact terminal commands, how many terminals (1 minimum; +1 Hardhat,
   +1 Vite optional), troubleshooting, and an honest "known limitations" section.
4. At the end, list what you could NOT verify (e.g. live Gmail, anything you couldn't execute).

ACCEPTANCE
- Opening a test email with link text "www.hdfcbank.com" pointing to https://evil-site.xyz shows a
  red banner; clicking it opens a block dialog; github.com links stay quiet.
- Re-opening the same email makes no new link-scoring requests (cache); no re-scan loop.
- Backend down → grey "not reachable" chip, no console errors.
- `python manage.py test`, scanner tests, and the e2e test all pass.
```
