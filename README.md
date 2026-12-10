# CatchPhish

CatchPhish is a multi-vector phishing and scam detection platform. Instead of looking only at email, it inspects the many channels attackers actually use: malicious URLs, emails, SMS, QR codes, lookalike domains, and scam phone calls. It combines dataset-trained machine learning models with deterministic rules, a web dashboard, a Chrome extension, and an optional Web3 registry of confirmed threats.

The project is built around three ideas:
- **Catch it before the click.** Links and messages are scored before the user acts on them.
- **ML plus rules.** Trained models handle the vectors with good datasets, and transparent rules back them up where data is limited.
- **Works offline.** The dashboard and extension fall back to bundled model data when the backend is unreachable.

## Table of Contents
- [Threat Vectors Covered](#threat-vectors-covered)
- [Model Performance](#model-performance)
- [System Architecture](#system-architecture)
- [Project Structure](#project-structure)
- [Datasets and Training](#datasets-and-training)
- [Getting Started](#getting-started)
- [API Reference](#api-reference)
- [Configuration](#configuration)
- [Testing](#testing)
- [Roadmap](#roadmap)

---

## Threat Vectors Covered

| # | Vector | What it catches | How it is detected |
|---|---|---|---|
| 1 | **Malicious URLs / phishing websites** | Fake or lookalike links that steal credentials | Lexical URL features, optional deep page/network inspection (WHOIS, TLS), rules |
| 2 | **Email phishing (incl. BEC)** | Emails impersonating people or companies, sender and display name mismatch | Rules first, with a small TF-IDF text signal |
| 3 | **SMS phishing (smishing)** | Fake KYC, payment, and delivery texts | TF-IDF plus linear classifier, with rules |
| 4 | **QR code phishing (quishing)** | Malicious links hidden inside QR codes | Decoded-URL model, QR image features, rules |
| 5 | **Domain spoofing, DGA & DNS anomalies** | Algorithmically generated, typosquatted, and tunneling domains | Domain model plus homograph/punycode rules |
| 6 | **Scam call transcripts (vishing)** | OTP theft and impersonation calls in English and Hinglish | Text classifier trained on call-scam transcripts |

---

## Model Performance

Headline results from the bundled evaluation snapshot (`metrics_snapshot.json`):

| Model | Input | Key metrics |
|---|---|---|
| **Model A (26 URL features)** | URL string only | Test F1 `92.3%`, ROC-AUC `0.9719` |
| **Model B (48 deep features)** | URL plus page/network features | Test F1 `98.6%`, ROC-AUC `0.9986` |
| **Smishing** | SMS text | Recall `90.1%`, Macro F1 `0.9061` |
| **Domain / DNS** | Domain name | Group-split accuracy `93.5%` |

- **Algorithms used:** Logistic Regression, Random Forest, Histogram Gradient Boosting, and TF-IDF text vectorization.
- **Metrics explained:**
  - **F1:** Balance between precision and recall.
  - **ROC-AUC:** How well phishing is separated from legitimate samples.
  - **Recall:** Share of real phishing that is caught.
  - **Accuracy:** Overall share of correct predictions.

---

## System Architecture

CatchPhish has four components that work together:

```text
┌──────────────────────┐
│   Chrome Extension   │  Pre-navigation safety gate + Gmail protection
└──────────┬───────────┘
           │
           ▼
┌──────────────────┐     ┌──────────────────────┐     ┌──────────────────────┐
│  Web Dashboard   │────►│   Django REST API    │◄────│    Web3 Registry     │
│   (frontend/)    │     │   + ML (backend/)    │     │     (contracts/)     │
└──────────────────┘     └──────────────────────┘     └──────────────────────┘
```

1. **Backend (`backend/`):** Django and Django REST Framework serve the ML predictors, fast/deep URL scanning, multi-vector analysis, community reporting, and on-chain checks.
2. **Web Dashboard (`frontend/`):** Multi-vector Threat Workbench with a 4-level Risk Gauge, Live Feed, Model Hub (with dynamic Feature Importance and Smishing Confusion Matrix), and Settings/Reporting—with 12-language support and offline fallback.
3. **Chrome Extension (`extension/`):** Manifest V3 pre-navigation safety gate (`interstitial.html`) + Gmail scanner + 12-language runtime i18n (with RTL for Urdu) + periodic blocklist sync.
4. **Web3 Threat Registry (`contracts/`, optional):** `PhishRegistry.sol` (Hardhat) stores `keccak256` hashes of confirmed phishing URLs on-chain.

---

## Project Structure

```text
CatchPhish/
├── backend/                 # Django REST API, ML predictors, and tests
│   ├── api/                 # Views, serializers, models, tests
│   ├── catchphish/          # Django settings, URLs, WSGI
│   └── ml/                  # Feature extraction, scanner, training scripts, saved models
├── frontend/                # React + TypeScript + Vite dashboard
├── extension/               # Chrome extension (Manifest V3, 12-language i18n)
├── contracts/               # Hardhat project and PhishRegistry.sol
├── colab/                   # Training notebook for Google Colab
└── datasets_raw/datasets/   # Raw datasets used for training and evaluation
```

---

## Datasets and Training

| Dataset | Used for |
|---|---|
| `Phishing_Legitimate_full.csv` | Tabular webpage/URL phishing features |
| `Dataset_5971.csv` | SMS / smishing messages |
| `phishing and benign email dataset.jsonl` | Phishing vs benign emails |
| `India_Cyber_Scam_Hinglish_Dataset.csv` | Scam call transcripts (Hinglish and English) |
| `dnsspoofing.csv` | DNS spoofing and network anomaly features |
| `top-1m.csv` | Benign domain baseline |

To reproduce dataset loading and model training, open `colab/CatchPhish_Datasets_Training.ipynb` in Google Colab.

---

## Getting Started

### Prerequisites
- Python 3.10+ and `pip`
- Node.js 18+ and `npm`
- Google Chrome (for the extension)
- Optional: a local Hardhat node for the Web3 registry

### 1. Clone the repository
```bash
git clone https://github.com/zNishanth/CatchPhish.git
cd CatchPhish
```

### 2. Start the backend
```bash
cd backend
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver 127.0.0.1:8000
```

### 3. Start the dashboard
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173/` in your browser.

### 4. Load the Chrome extension
1. Open `chrome://extensions/`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.

### 5. Run the local blockchain (optional)
```bash
cd contracts
npm install
npx hardhat node
```
In a second terminal inside `contracts/`:
```bash
npm run deploy:local
```
Then set `CONTRACT_ADDRESS` in `backend/.env` and restart the Django server.

---

## API Reference

| Method | Endpoint | Description |
|---|---|---|
| `POST` | `/api/scan/` | Fast, no-network scoring of links and sender details |
| `POST` | `/api/detect/` | Deep URL inspection with network and WHOIS features (SSRF-guarded) |
| `POST` | `/api/analyze/` | Multi-vector analysis for URL, SMS, email, domain, quishing, and scam-call inputs |
| `POST` | `/api/report/` | Community report of a suspicious URL |
| `GET` | `/api/blocklist/` | Confirmed phishing URLs and domains, used by the extension |
| `GET` | `/api/chain-check/` | Checks if a URL hash (`?hash=` or `?url=`) is registered on-chain |
| `POST` | `/api/chain-report/` | Records the hash of a confirmed phishing URL on-chain |

A URL becomes confirmed and joins the blocklist once it has been reported by `REPORT_CONFIRM_THRESHOLD` distinct users (default: `3`).

---

## Configuration

Backend settings live in `backend/.env`:

| Variable | Purpose |
|---|---|
| `CONTRACT_ADDRESS` | Address of the deployed `PhishRegistry` contract (optional, enables on-chain reporting) |
| `REPORT_CONFIRM_THRESHOLD` | Distinct reporters needed before a URL is confirmed (default `3`) |

---

## Testing

```bash
# Backend tests
cd backend
python manage.py test

# Extension 12-language locale validation
cd extension
npm test
```

---

## Roadmap
- Improve rule-based vectors (email, BEC, whaling, OAuth) with larger labelled datasets.
- Expand scam-call coverage to more regional languages.
- Publish the extension to the Chrome Web Store.

## Author
Built by [zNishanth](https://github.com/zNishanth).
