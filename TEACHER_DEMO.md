# CatchPhish — One-Page Teacher Demo Guide

## 1. Open the Standalone Frontend (No Server Needed)
1. Double-click **`LAUNCH_FRONTEND.html`** at the repository root (opens in any browser).
2. Even with the backend offline (`Offline · Model A` amber badge in the top bar), URL scans execute directly in-browser using the dataset-trained **`model_url.json`** (`26` URL features).

## 2. Start the Django Backend (1 Terminal)
```bash
cd backend
python manage.py migrate
python manage.py runserver 8000
```
Wait ~3 seconds: the frontend status chip turns green (**`Backend Online`**) and unlocks deep 48-feature Model B scans, Smishing/Domain NLP models, Live Feed SSE (`#/feed`), and feedback retraining (`#/models`).

## 3. Demo 3 Phishing Samples + 1 Safe Sample in the Workbench
Click the sample presets in the **Threat Workbench**:
1. **Phishing URL (`SBI KYC`):** `http://sbi-kyc-update.top/verify-account?id=9182` (with link text `www.sbi.co.in`) → **`DANGEROUS`** (brand impersonation, text/destination mismatch, throwaway `.top` TLD, HTTP).
2. **Smishing SMS (`Dataset_5971`):** `BankOfAmerica Alert 137943. Please follow http://bit.do/cgjK and re-activate your KYC immediately.` → **`DANGEROUS`** (Smishing TF-IDF model + URL shortener + KYC lure).
3. **DGA Domain (`dnsspoofing.csv` class 1):** `myomgeocygocsouc.org` → **`SUSPICIOUS / DANGEROUS`** (`machine_generated_domain_pattern` signal).
4. **Safe Sample (`GitHub`):** `https://github.com/anthropics` → **`SAFE`** (Tranco top-5k allowlist + clean Model A score).

## 4. Show the Honest Coverage Matrix
Open **`#/models` (Model Hub)** in the frontend (or scroll to the Coverage Matrix in `CatchPhish_Model_Demo.html`):
- Point out which vectors have **real supervised data** (`url`, `smishing`, `pharming` partial DGA/tunneling), which use **synthetic/LLM data** (`vishing` call-scam signal only), which are **tiny validation sets** (`email` n=200), and which are **strictly rules-only** (`whaling`, `oauth`, `quishing`, `angler`).

## 5. Open the Colab Notebook & Teacher CSVs
- **Colab / Static Report:** Open `colab/CatchPhish_Model_Demo.ipynb` in Google Colab (upload `datasets.zip` and **Run all**), or view the pre-executed **`CatchPhish_Model_Demo.html`** directly in a browser.
- **Inspect Datasets in Excel:** Open `backend/ml/data/processed/catchphish_master_text_dataset.csv`, `DATA_INVENTORY.csv`, `DATA_DICTIONARY.csv`, and `model_comparison.csv`.
