# CatchPhish Dataset Card

## Overview & Strict Sourcing
Core models were trained on the 8 user-supplied files in `datasets.zip`, plus Kaggle `ikhwanulahsan/qr-code-quishing-200k` added per explicit user request for the `quishing` vector.

## File-by-File Notes & Caveats
1. **`Phishing_Legitimate_full.csv`** (10,000 rows, 5,000 phishing / 5,000 legitimate)
   - Contains pre-extracted 26 URL-derived and 22 page-derived features with **no raw URL or domain column**.
   - Domain-level leakage cannot be checked.
   - **Distribution shift:** 9,888/10,000 rows have `NoHttps=1` and 94/112 HTTPS rows are phishing. Modern top sites use `https://`, so top-5k registrable-domain allowlisting and brand-aware rules guard the fast path.
2. **`Dataset_5971.csv`** (5,971 rows -> 5831 after removing 140 duplicate texts)
   - Real SMS dataset normalized to `ham`, `spam`, `smishing` (`smishing` is minority: ~638 rows).
3. **`India_Cyber_Scam_Hinglish_Dataset.csv`** (10,000 rows, balanced 5,000/5,000) & **`gen_conver_noIdentifier_1000.csv`** (1,000 rows, 524/476)
   - **Synthetic / LLM-generated warning:** Both phone-call scam datasets are synthetic/LLM-generated scripts, NOT real call-center ASR transcripts. They are NOT used for headline accuracy claims and serve only as a secondary `"scam call script pattern"` signal.
4. **`dnsspoofing.csv`** (620,703 rows -> 620696 deduped)
   - **Naming caveat:** Despite the filename, this file contains domain strings only, NOT DNS spoofing answers or packet captures. Sample inspection indicates: `class 0` = normal domains, `class 1` = random-looking / likely DGA domains, `class 2` = long encoded subdomains / likely DNS tunneling (many sharing `securitytesting.online` / `securitytesting.harpozedcompute.com`).
   - Leakage guard: split with `GroupShuffleSplit` on registrable domain and evaluated both with and without suffixes.
5. **`phishing and benign email dataset.jsonl`** (200 rows: 100 phishing, 100 benign; 2 BEC rows)
   - Too small for a headline ML classifier (wide error bars). Used primarily to validate the deterministic email/BEC rule engine, with a tiny TF-IDF secondary signal.
6. **`top-1m.csv`** (1,000,000 ranked popular domains)
   - Used for the extension/backend top-5,000 allowlist, top-500 brand-name list, and distribution-shift false-positive checks.

## Vector Coverage Matrix (Honest Claims)
| Vector | Real Training Data? | Approach |
|---|---|---|
| `url` (website phishing) | **Yes** (`Phishing_Legitimate_full.csv`) | Model A (26 URL features) + Model B (48 features when `deep=True`) + rules |
| `smishing` | **Yes** (`Dataset_5971.csv`) | Supervised TF-IDF + calibrated linear model + rules + call-scam signal |
| `vishing` (scam call text) | **Synthetic/LLM only** (Hinglish + English) | Exposed only as `"scam call script pattern"` signal inside `smishing`/`auto` |
| `pharming` / suspicious domains | **Partial** (`dnsspoofing.csv` + `top-1m.csv`) | Domain-lexical/char model for generated/tunneling domains + rules (punycode, homograph, deep resolver) |
| `quishing` (QR phishing) | **Yes** (`ikhwanulahsan/qr-code-quishing-200k`) | Decoded-URL ML + QR Image (263-feat) ML + QR pretext rules |
| `email` / `bec` / `clone` / `bulk` | **Tiny (200 rows)** | Rules primary (validated on 200 emails) + tiny TF-IDF secondary signal |
| `whaling`, `oauth`, `angler` | **None** | **Rules only** (tested on synthetic test cases; zero ML claims) |
