# CatchPhish Verification Report

## 1. Command Execution Summary

| Command | Result | Details |
|---|---|---|
| `python -m ml.training.train_all` | **PASS** | Trained all models (`random_state=42`), wrote `backend/ml/models/*.joblib`, `hybrid_ensemble.joblib`, `metrics.json`, `extension/model_url.json`, `frontend/src/lib/model_url.json`, and 6 processed teacher artifacts in `backend/ml/data/processed/`. |
| `python -m unittest ml.test_scanner ml.test_safe_fetch ml.test_features_predictor ml.test_training catchphish.test_settings -v` | **PASS** | **51 / 51 tests OK** (includes 200-URL Python vs JS feature parity, `< 1e-6` sklearn vs JSON probability parity, smishing normalization & dedupe, `GroupShuffleSplit` zero-overlap check, top-20 `top-1m.csv` domains check, dataset smoke samples, synthetic no-data vector rules tests, retrain F1 guard). |
| `python manage.py check` | **PASS** | `System check identified no issues (0 silenced).` |
| `python manage.py makemigrations --check --dry-run` | **PASS** | `No changes detected` |
| `python manage.py test api` | **PASS** | **37 / 37 tests OK** (existing 31 tests + 6 new tests covering `/api/analyze/` including QR `image_base64` quishing, `/api/feed/`, `/api/feed/stream/?once=1`, `/api/models/`, `/api/models/retrain/`, `/api/blocklist/`). |
| `npm.cmd run build` (`frontend/`, Vite + `vite-plugin-singlefile`) | **PASS** | `tsc` 0 errors; built self-contained `frontend/dist/index.html` (`328.34 kB`) and copied to `LAUNCH_FRONTEND.html`. |
| `python -m jupyter nbconvert --to notebook --execute colab/CatchPhish_Model_Demo.ipynb --output CatchPhish_Model_Demo.ipynb` | **PASS** | Executed all 14 cells cleanly with saved outputs & plots (`408,491` bytes). |
| `python -m jupyter nbconvert --to html colab/CatchPhish_Model_Demo.ipynb --output CatchPhish_Model_Demo.html` | **PASS** | Exported static HTML report (`844,788` bytes); copied `.ipynb` and `.html` to repo root. |
| Bootstrap check (`ModelManager` on empty temp dir) | **PASS** | `bootstrapped=True`, fast URL scoring functional from CSV subsample. |

---

## 2. Held-Out Test Metrics (from `backend/ml/models/metrics.json`, `random_state=42`)

| Model | Dataset & Split | Accuracy | Precision | Recall | F1 | ROC-AUC | PR-AUC | Notes / Caveats |
|---|---|---|---|---|---|---|---|---|
| **Website Model A** (26 URL, `HistGradientBoosting`) | `Phishing_Legitimate_full.csv` (7000/1500/**1500**) | 0.9220 | 0.9094 | 0.9373 | **0.9232** | 0.9719 | 0.9690 | No domain column -> domain leakage unchecked; LR test F1 = `0.8465`, RF val F1 = `0.9019`. |
| **Website Model A Browser Export** (`rf_trees`, 20 trees depth 8) | `Phishing_Legitimate_full.csv` (**1500** test) | 0.8860 | 0.8475 | 0.9413 | **0.8920** | 0.9501 | 0.9415 | Exported to `extension/model_url.json` & `frontend/src/lib/model_url.json`; matches sklearn within `1e-6`. |
| **Website Model B** (48 Full, `HistGradientBoosting`) | `Phishing_Legitimate_full.csv` (**1500** test) | 0.9860 | 0.9880 | 0.9840 | **0.9860** | 0.9986 | 0.9989 | Deep scan (`deep=True`) only via SSRF-guarded `ml/safe_fetch.py`. |
| **Smishing** (TF-IDF + Calibrated Linear) | `Dataset_5971.csv` (5971 raw -> **5831** deduped; **875** test) | 0.9703 | 0.9241 (smish) | **0.9012** (smish) | 0.9125 (smish) / 0.9061 (macro) | 0.9866 (bin) | — | 5-fold CV macro F1 = `0.8994 ± 0.0239`; smishing recall = `0.8763 ± 0.0626`. |
| **Scam Call — Hinglish** (`LogisticRegression`) | `India_Cyber_Scam_Hinglish_Dataset.csv` (10k; **1500** test) | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | **Synthetic script dataset** — NOT a headline real-world accuracy metric. |
| **Scam Call — English** (`LogisticRegression`) | `gen_conver_noIdentifier_1000.csv` (1k; **150** test) | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | 1.0000 | **LLM-generated dialogues** — NOT a headline real-world accuracy metric. |
| **Domain Classifier (with suffix)** (`SGDClassifier`) | `dnsspoofing.csv` (620,703 -> **620,703** deduped; **94,008** group test) | 0.9346 | 0.9460 (macro) | 0.7144 (macro) | 0.7583 (macro) | — | — | `GroupShuffleSplit` (`overlap=0`); tunneling class 2 recall = `0.2547` (unseen suffixes). |
| **Domain Classifier (without suffix)** (`SGDClassifier`) | `dnsspoofing.csv` (**94,008** group test) | 0.9196 | — | — | 0.7382 (macro) | — | — | Suffix-stripped leakage audit; verifies generalization beyond `securitytesting.online`. |
| **Email Rules Validation** | `phishing and benign email dataset.jsonl` (**200** rows) | 0.6550 | 0.7385 | 0.4800 | 0.5818 | — | — | Caught **2/2 BEC rows**. Tiny sample (`n=200`, wide CI); secondary TF-IDF 5-fold CV F1 = `0.9802 ± 0.0180`. |
| **Quishing Decoded Payload** (`LogisticRegression`) | Kaggle `ikhwanulahsan/qr-code-quishing-200k` (20k stratified; **2,512** group test) | 0.9506 | 0.9722 | 0.9371 | **0.9543** | 0.9870 | 0.9906 | Decoded via `zxingcpp`; `GroupShuffleSplit` by registrable domain (`overlap=0`). |
| **Quishing QR Image Only** (`HistGradientBoosting`) | Kaggle `ikhwanulahsan/qr-code-quishing-200k` (20k; **2,512** group test) | 0.7751 | 0.8437 | 0.7260 | **0.7804** | 0.8500 | 0.8947 | 263 visual/structural QR features baseline. |

### Notebook vs App Metrics Parity
- Model A (`0.9232`), Model A Browser Export (`0.8920`), and Model B (`0.9860`) match `metrics.json` **exactly**.
- Domain group-split accuracy in the standalone notebook is `0.9467` (vs `0.9346` in `train_domain.py`) because the notebook uses a compact 13-entry `TWO_LABEL_SUFFIXES` set vs `ml/features.py`'s 23-entry set when forming `GroupShuffleSplit` group keys.

---

## 3. Top-Site False-Positive & Cross-Set Results

- **Website Model A Distribution-Shift Check (`5,000` domains from `top-1m.csv`):**
  - Raw winner (`HistGradientBoosting`): **`4 / 5,000` (`0.0008`)** false positives on `https://domain/` and **`197 / 5,000` (`0.0394`)** false positives on `https://domain/products/overview?ref=nav` (due to `Phishing_Legitimate_full.csv` having 98.9% `NoHttps=1`).
  - Browser export (`rf_trees`): **`0 / 5,000` (`0.0000`)** on both root and path URLs.
  - Allowlist-guarded fast path (Top-5k registrable domain allowlist + brand-aware rules): **`0 / 5,000` (`0.0000`)** on both root and path URLs.
- **Domain Model Popular-Domain Sanity Set (`20,000` domains from `top-1m.csv`):**
  - Flagged **`1,237 / 20,000` (`0.0619` = 6.19%)** as class 1 (`generated_dga`) and `0` as class 2 (`tunneling`), reinforcing why top-5k allowlisting precedes domain ML alerts.
- **Scam-Call Cross-Set Transfer:**
  - Train Hinglish -> Test English (`n=1,000`): `Accuracy=0.5240`, `F1=0.6877` (predicts almost everything as class 1; `CM=[[0, 476], [0, 524]]`).
  - Train English -> Test Hinglish (`n=10,000`): `Accuracy=0.8302`, `F1=0.8283` (`CM=[[4207, 793], [905, 4095]]`).

---

## 4. Honest Vector Coverage Matrix

| Vector | Real Training Data? | Approach | ML Backed |
|---|---|---|---|
| `url` | Yes (`Phishing_Legitimate_full.csv`) | Model A (26 URL) + Model B (48 deep) + Rules | **Yes** |
| `smishing` | Yes (`Dataset_5971.csv`) | Calibrated TF-IDF Linear + Rules + Call-Scam signal | **Yes** |
| `vishing_signal` | Synthetic/LLM only (Hinglish + English) | Secondary `"scam call script pattern"` signal inside `smishing`/`auto` | **Yes (secondary)** |
| `pharming` | Partial (`dnsspoofing.csv` + `top-1m.csv`) | Generated/tunneling domain model + Homograph/Punycode/Deep DNS rules | **Partial** |
| `quishing` | Yes (Kaggle `qr-code-quishing-200k`, 20k decoded) | Decoded-URL ML + QR Image (263-feat) ML + QR pretext rules | **Yes** |
| `email`, `bec`, `clone`, `bulk` | Tiny (`200` emails; `2` BEC rows) | Deterministic rules primary + tiny TF-IDF secondary signal | **No (rules primary)** |
| `whaling`, `oauth`, `angler` | **None** | **Rules only** (verified via synthetic unit tests) | **No** |

---

## 5. Frontend Template Audit & Screen Mapping (`stipple-orb-landing`)

- **Template Audit:**
  - Source: `frontend_template/stipple-orb-landing/` (`stipple-orb-landing.tsx`, React + TypeScript + Tailwind-compatible CSS variables).
  - Visual tokens preserved: `#efefed` / `#ffffff` light surfaces, `#121211` / `#1a1a19` dark surfaces, `#f0883e` ember accent, `#1f2c4a` navy buttons, system UI font stack (`Inter` when installed + monospace `--sol-mono`), interactive 2D canvas `Orb`, `Horizon` stippled footer, frosted sticky nav with theme switch, segmented buttons, and disclosures. Verdict colors mapped to emerald (`--sol-safe`), amber (`--sol-warn`), and crimson (`--sol-danger`).
  - Network dependencies: **Zero** external CDN, font, or image URLs.
- **Screen Mapping (Template -> CatchPhish):**
  1. Hero + Interactive `Orb` -> CatchPhish Hero (`WorkbenchPage`) + Backend connection indicator
  2. Backers/Paths Calculators & Segmented Controls -> Multi-Vector Threat Workbench (`/` and `#/check?url=`) with 12 vectors, sample buttons, Deep Scan toggle, and offline `model_url.json` scorer
  3. How It Works 3-column section -> 3-stage CatchPhish architecture cards
  4. FAQ Disclosure grid -> Model limits & transparency FAQ
  5. Added in template style: **Live Feed** (`#/feed`, SSE `/api/feed/stream/`), **Model Hub** (`#/models`, metrics & coverage matrix & feedback retrain), **Settings / Login** (`#/settings`, 3s/15s auto-probe & JWT auth)

---

## 6. What Could Not Run Here & Manual Commands

1. **Extension Chromium E2E (`extension/tests/e2e_test.py`) & Headless Frontend Screenshots:** `playwright` is not installed in Python here, and standalone Chrome `--headless=new --screenshot` did not write output PNGs in this Windows session. Run manually in a terminal with Playwright installed:
   ```bash
   pip install playwright && playwright install chromium
   python extension/tests/e2e_test.py
   ```
2. **Hardhat On-Chain Contract Tests / Local Node (`contracts/`):** Not started during this run (on-chain failures are gracefully mocked/handled in `api/tests.py`). To run manually:
   ```bash
   cd contracts && npm install && npm test
   ```
3. **Inferred Master-Prompt Specs:** `CATCHPHISH_MASTER_BUILD_PROMPT.md` was not present on disk, so per user confirmation, multi-vector endpoints (`/api/analyze/`, `/api/feed/`, `/api/feed/stream/`, `/api/models/`, `/api/models/retrain/`, `/api/blocklist/`), `BackendContext` 3s/15s probing, and frontend pages were built to match all requirements referenced in `CATCHPHISH_FINAL_PROMPT_DATASETS_TEMPLATE_COLAB.md` and the existing `catchphish-web3` repository.

---

## 7. Claims CatchPhish Explicitly Does NOT Make

- **No ML claims for `whaling`, `oauth`, or `angler`:** these vectors have zero training data and run purely on deterministic rules. (`quishing` is ML-backed via `ikhwanulahsan/qr-code-quishing-200k` per explicit user request.)
- **No real DNS spoofing / cache-poisoning detection in the ML model:** `dnsspoofing.csv` detects machine-generated (DGA) and tunneling domain strings only.
- **No headline real-world accuracy from call-scam datasets:** `India_Cyber_Scam_Hinglish_Dataset.csv` and `gen_conver_noIdentifier_1000.csv` are synthetic/LLM-generated.
- **No domain-level leakage guarantee on Website Models:** `Phishing_Legitimate_full.csv` omits raw URLs/domains.
- **No statistical precision guarantee on Email ML:** `phishing and benign email dataset.jsonl` has only 200 rows (2 BEC rows), giving wide confidence intervals.
