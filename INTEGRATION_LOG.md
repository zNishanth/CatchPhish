# CatchPhish Integration Log

## 1. Environment & Workspace Setup
- Created fresh copy at `catchphish-web3-final/` from `CommunityPrj/catchphish-web3`.
- Extracted `datasets.zip` (8 user-supplied files) into `datasets_raw/datasets/` (no external datasets downloaded).
- Extracted `investing-platform-landing-page-v1.zip` (`stipple-orb-landing`) into `frontend_template/stipple-orb-landing/`.
- Installed Python data/notebook dependencies (`pandas`, `matplotlib`, `seaborn`, `nbformat`, `nbconvert`, `ipykernel`) and portable Node.js `v22.14.0` (`npm 10.9.2`) for Vite bundling and JS/Python parity tests.

## 2. ML Training Pipeline (`backend/ml/`)
- Created `backend/ml/features.py` implementing the 26 URL-derived features (Model A) and 22 page-derived features (Model B, via `ml/safe_fetch.py` + BeautifulSoup), plus `backend/ml/data/FEATURE_DEFINITIONS.md`.
- Created `backend/ml/training/` (`common.py`, `train_website.py`, `train_smishing.py`, `train_scam_call.py`, `train_domain.py`, `validate_email.py`, `build_processed_datasets.py`, `train_all.py`).
- Generated `backend/ml/models/*.joblib`, `hybrid_ensemble.joblib`, `metrics.json`, `allowlist_top5k.json`, `top500_brands.json`, `extension/model_url.json`, `extension/allowlist_top5k.json`, `frontend/src/lib/model_url.json`, `frontend/src/lib/metrics_snapshot.json`.
- Generated teacher dataset deliverables in `backend/ml/data/processed/`: `catchphish_master_text_dataset.csv`, `catchphish_master_domain_dataset.csv`, `DATA_INVENTORY.csv`, `DATA_DICTIONARY.csv`, `model_comparison.csv`, `DATASET_CARD.md`.
- Implemented `backend/ml/dynamic_model.py` (`get_model_manager()`, `<5s` deterministic bootstrap, `retrain()` with validation-F1 non-regression guard) and `backend/ml/vector_analyzer.py` (`analyze_vector` across all 12 vectors).

## 3. Backend API (`backend/api/`)
- Preserved all existing endpoints (`/api/health/`, `/api/signup/`, `/api/token/`, `/api/token/refresh/`, `/api/scan/`, `/api/detect/`, `/api/report/`, `/api/chain-report/`, `/api/stats/`).
- Added `/api/analyze/`, `/api/feed/`, `/api/feed/stream/` (SSE), `/api/models/`, `/api/models/retrain/`, `/api/blocklist/`.
- Updated `ml/predictor.py` to support Model B 48-feature fallback while preserving `PHISH_MODEL_PATH` and legacy 16-feature tests.

## 4. Frontend Template Port (`frontend/` -> `LAUNCH_FRONTEND.html`)
- Audited `frontend_template/stipple-orb-landing/` (`stipple-orb-landing.tsx`): React + TS, zero external URLs, quiet warm grey/card surfaces (`#efefed` / `#ffffff` light, `#121211` / `#1a1a19` dark), `#f0883e` ember accent, `#1f2c4a` navy pill buttons, interactive 2D canvas `Orb` and `Horizon`.
- Ported template visual system to Vite + React + TS + `vite-plugin-singlefile` (`base: './'`, `HashRouter`): `WorkbenchPage` (`/` & `#/check?url=`), `LiveFeedPage` (`#/feed` SSE), `ModelHubPage` (`#/models`), `SettingsPage` (`#/settings` with 3s/15s `BackendContext` auto-probe & JWT login/signup), and `offlineEngine.ts` using `model_url.json`.
- Built single-file bundle `frontend/dist/index.html` and copied to `LAUNCH_FRONTEND.html`.

## 5. Chrome Extension (`extension/`)
- Added `extension/url_scorer.js` (1:1 JS mirror of `backend/ml/features.py` 26 URL features + `model_url.json` scorer), `extension/model_url.json`, and `extension/allowlist_top5k.json`.
- Updated `extension/background.js`, `popup.html`, and `popup.js` with `LOCAL_SCAN` and `/api/blocklist/` sync while preserving all existing Gmail content-script protections.

## 6. Standalone Colab Notebook (`colab/CatchPhish_Model_Demo.ipynb`)
- Built 14-cell standalone notebook (`random_state=42`, zero app imports, Colab upload/Drive + local Jupyter switch).
- Executed end-to-end with `nbconvert --execute` and exported `.html` (`colab/` and repo root).

## 7. Quishing Dataset Integration (`ikhwanulahsan/qr-code-quishing-200k`)
- Per user request, downloaded `ikhwanulahsan/qr-code-quishing-200k` (`200,000` QR PNGs: `100k` benign, `100k` malicious).
- Added `backend/ml/training/train_quishing.py` decoding a deterministic 20,000-image stratified sample (`zxingcpp` + `PIL`) and training both `quishing_payload_model.joblib` (26 URL + word/char TF-IDF, `GroupShuffleSplit` overlap=0) and `quishing_image_model.joblib` (263 visual QR features).
- Integrated `quishing` QR image upload (`image_base64`) and ML scoring into `dynamic_model.py`, `vector_analyzer.py`, `AnalyzeView`, `WorkbenchPage.tsx`, `ModelHubPage.tsx`, and `CatchPhish_Model_Demo.ipynb`.

