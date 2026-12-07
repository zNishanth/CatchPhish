# FindPhish (catchPhish)

FindPhish is a multi-vector phishing and scam detection system that combines a Chrome extension, a Django REST API with machine learning models, a React dashboard, and an optional Ethereum/Hardhat smart contract registry for community-confirmed threats.

---

## Core Concept

Phishing attacks rarely rely on a single channel. A user might receive a suspicious link in Gmail, an SMS smishing message, a QR code (quishing), a spoofed domain, or a scam phone call. FindPhish addresses this in three layers:

1. **Fast Local & Browser Protection (Chrome Extension)**
   - Runs in Gmail (`content.js`) and across general browsing (`link_guard.js`, `background.js`).
   - Uses a local decision-tree URL scorer (`url_scorer.js` + `model_url.json`), a cleaned domain allowlist (`allowlist_top5k.json`, excluding shared hosting and URL shorteners), and a synced community blocklist (`chrome.storage.local` + `chrome.alarms`).
   - Suspicious or dangerous links are intercepted before navigation and redirected to a local warning page (`warning.html`), which can optionally run a deeper backend check.

2. **Multi-Vector ML Backend (Django REST Framework)**
   - **Fast Scan (`POST /api/scan/`)**: Scores batches of links and sender metadata in milliseconds without making outbound network requests, while checking confirmed community reports.
   - **Deep Scan (`POST /api/detect/`)**: Performs deeper inspection (network/WHOIS/page features, SSRF-guarded) when requested from the warning page or dashboard.
   - **Multi-Vector Analysis (`POST /api/analyze/`)**: Supports URL, SMS/smishing, email, domain/DGA, quishing (QR), and scam-call transcript analysis.
   - **Community Reporting (`POST /api/report/`)**: Authenticated users can report phishing URLs. Once a URL reaches the confirmation threshold (`REPORT_CONFIRM_THRESHOLD=3` distinct reporters), it is marked `confirmed=True` and added to `/api/blocklist/`.

3. **On-Chain Threat Registry (Optional Web3 / Hardhat)**
   - `contracts/PhishRegistry.sol` stores `keccak256` hashes of confirmed phishing URLs on-chain.
   - When a reported URL reaches `REPORT_CONFIRM_THRESHOLD`, the backend can automatically submit its hash on-chain (or via `POST /api/chain-report/`), providing a tamper-evident record of confirmed threats.

---

## Project Structure

```text
FindPhish/
├── backend/                 # Django REST API, ML predictors, and tests
│   ├── api/                 # Views, serializers, models (User, ReportedURL), tests
│   ├── catchphish/          # Django settings, URLs, WSGI
│   └── ml/                  # Feature extraction, scanner, training scripts, saved models
├── extension/               # Chrome Extension (Manifest V3)
│   ├── background.js        # Service worker, blocklist sync (chrome.alarms), API client
│   ├── content.js           # Gmail link & sender scanner
│   ├── link_guard.js        # Navigation & download guard
│   ├── url_scorer.js        # Local browser-side URL scorer
│   └── warning.html/.js     # Interstitial warning page
├── frontend/                # React + Vite + TypeScript dashboard
├── contracts/               # Hardhat project & PhishRegistry.sol smart contract
├── colab/                   # Google Colab notebooks (CatchPhish_Datasets_Training.ipynb)
└── datasets_raw/datasets/   # Training datasets (URL, SMS, email, DNS spoofing, scam calls, top-1m)
```

---

## Datasets & Training

The models are trained on the datasets in `datasets_raw/datasets/`:
- `Phishing_Legitimate_full.csv` — Tabular webpage/URL phishing features
- `Dataset_5971.csv` — SMS / smishing messages
- `phishing and benign email dataset.jsonl` — Phishing vs. benign emails
- `India_Cyber_Scam_Hinglish_Dataset.csv` — Scam call transcripts
- `dnsspoofing.csv` — DNS spoofing / network anomaly features
- `top-1m.csv` — Top benign domains baseline

A standalone Google Colab notebook is available at `colab/CatchPhish_Datasets_Training.ipynb` to reproduce dataset loading and model training.

---

## How to Run Locally

### 1. Backend (Django)
```powershell
cd backend
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```
To run the backend test suite:
```powershell
python manage.py test
```

### 2. Frontend (React / Vite)
```powershell
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173/` in your browser.

### 3. Chrome Extension
1. Open `chrome://extensions/` in Chrome.
2. Enable **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.

### 4. Local Blockchain (Optional)
```powershell
cd contracts
npm install
npx hardhat node
```
In another terminal inside `contracts/`:
```powershell
npm run deploy:local
```
Set `CONTRACT_ADDRESS` in `backend/.env` and restart the Django server.
