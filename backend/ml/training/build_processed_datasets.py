"""
Generate teacher deliverables in backend/ml/data/processed/ (Section 3.6):
  - catchphish_master_text_dataset.csv
  - catchphish_master_domain_dataset.csv
  - DATA_INVENTORY.csv
  - DATA_DICTIONARY.csv
  - model_comparison.csv
  - DATASET_CARD.md
"""
from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any, Dict, List

import pandas as pd

from ml.features import ALL_48_FEATURE_NAMES, PAGE_FEATURE_NAMES, URL_FEATURE_NAMES
from ml.training.common import PROCESSED_DIR, resolve_dataset_file

_DOCX_MEANINGS: Dict[str, str] = {
    "id": "Row identifier (dropped prior to modeling).",
    "NumDots": "Count of '.' characters in the URL.",
    "SubdomainLevel": "Number of subdomain labels after omitting leading 'www.' and removing registrable domain.",
    "PathLevel": "Number of non-empty '/' path segments in the URL.",
    "UrlLength": "Total character length of the URL string (docx threshold >= 54).",
    "NumDash": "Total '-' characters in the URL.",
    "NumDashInHostname": "Total '-' characters inside the hostname (prefix/suffix '-' trick).",
    "AtSymbol": "1 if '@' appears in the URL (browser ignores text before '@').",
    "TildeSymbol": "1 if '~' appears in the URL.",
    "NumUnderscore": "Total '_' characters in the URL.",
    "NumPercent": "Total '%' percent-encoded characters in the URL.",
    "NumQueryComponents": "Count of query parameters separated by '&'.",
    "NumAmpersand": "Total '&' characters in the URL.",
    "NumHash": "1 if '#' fragment delimiter appears in the URL.",
    "NumNumericChars": "Count of digits 0-9 in the URL.",
    "NoHttps": "0 if HTTPS scheme is used, 1 otherwise.",
    "RandomString": "1 if hostname/path/query contains a high-entropy or random-looking token.",
    "IpAddress": "1 if hostname is an IPv4/IPv6/hex IP address instead of a domain name.",
    "DomainInSubdomains": "1 if a TLD token (com/net/org/etc.) appears inside subdomain labels.",
    "DomainInPaths": "1 if a domain-like or web-file pattern appears inside the URL path or query.",
    "HttpsInHostname": "1 if 'https' substring appears in the hostname (e.g. http://https-www-paypal...).",
    "HostnameLength": "Character length of the hostname.",
    "PathLength": "Character length of the URL path.",
    "QueryLength": "Character length of the URL query string.",
    "DoubleSlashInPath": "1 if '//' redirect appears inside the URL path.",
    "NumSensitiveWords": "Count of security/banking lure keywords (login, verify, kyc, etc.) in URL.",
    "EmbeddedBrandName": "1 if a protected brand name appears in subdomains/path of a non-official domain.",
    "PctExtHyperlinks": "Fraction of <a> anchor links pointing to external domains.",
    "PctExtResourceUrls": "Fraction of embedded media/script/link resources loaded from external domains.",
    "ExtFavicon": "1 if the page favicon is loaded from an external domain.",
    "InsecureForms": "1 if an HTML <form> submits over plain HTTP.",
    "RelativeFormAction": "1 if a <form> uses a relative action URL.",
    "ExtFormAction": "1 if a <form> action points to an external domain.",
    "AbnormalFormAction": "1 if a <form> action is empty, '#', 'about:blank', or mailto:.",
    "PctNullSelfRedirectHyperlinks": "Fraction of <a> links that are empty, '#', or javascript:void(0).",
    "FrequentDomainNameMismatch": "1 if most anchor links point to a different domain than the page host.",
    "FakeLinkInStatusBar": "1 if HTML/JS uses onMouseOver to alter status-bar text.",
    "RightClickDisabled": "1 if JS disables contextmenu / event.button == 2.",
    "PopUpWindow": "1 if page invokes window.open pop-ups.",
    "SubmitInfoToEmail": "1 if page uses mailto: or mail() submission.",
    "IframeOrFrame": "1 if page embeds <iframe> or <frame>.",
    "MissingTitle": "1 if <title> tag is missing or empty.",
    "ImagesOnlyInForm": "1 if a form contains images with no visible text.",
    "SubdomainLevelRT": "Ternary rule-transformed SubdomainLevel (1=legit, 0=suspicious, -1=phishing).",
    "UrlLengthRT": "Ternary rule-transformed UrlLength (<54: 1, 54..75: 0, >75: -1).",
    "PctExtResourceUrlsRT": "Ternary rule-transformed PctExtResourceUrls.",
    "AbnormalExtFormActionR": "Ternary rule-transformed form action risk.",
    "ExtMetaScriptLinkRT": "Ternary rule-transformed external <meta>/<script>/<link> ratio.",
    "PctExtNullSelfRedirectHyperlinksRT": "Ternary rule-transformed null/self-redirect anchor ratio.",
    "CLASS_LABEL": "Target label: 1 = phishing, 0 = legitimate.",
}


def generate_processed_artifacts(
    datasets_dir: Path,
    metrics: Dict[str, Any],
    out_dir: Path = PROCESSED_DIR,
) -> Dict[str, str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    paths: Dict[str, str] = {}

    # 1. catchphish_master_text_dataset.csv
    sms_df = pd.read_csv(resolve_dataset_file(datasets_dir, "Dataset_5971.csv"))
    sms_df["label_norm"] = sms_df["LABEL"].astype(str).str.strip().str.lower()
    sms_rows = pd.DataFrame({
        "sample_id": [f"sms_{i+1}" for i in range(len(sms_df))],
        "source_file": "Dataset_5971.csv",
        "source_type": "real",
        "vector": "smishing",
        "text": sms_df["TEXT"].astype(str),
        "label": (sms_df["label_norm"] == "smishing").astype(int),
        "label_name": sms_df["label_norm"],
    })

    hing_df = pd.read_csv(resolve_dataset_file(datasets_dir, "India_Cyber_Scam_Hinglish_Dataset.csv"))
    hing_rows = pd.DataFrame({
        "sample_id": [f"hing_{i+1}" for i in range(len(hing_df))],
        "source_file": "India_Cyber_Scam_Hinglish_Dataset.csv",
        "source_type": "synthetic",
        "vector": "vishing_hinglish",
        "text": hing_df["text"].astype(str),
        "label": hing_df["label"].astype(int),
        "label_name": hing_df["label"].map({1: "scam", 0: "benign"}),
    })

    eng_df = pd.read_csv(resolve_dataset_file(datasets_dir, "gen_conver_noIdentifier_1000.csv"))
    eng_rows = pd.DataFrame({
        "sample_id": [f"eng_{i+1}" for i in range(len(eng_df))],
        "source_file": "gen_conver_noIdentifier_1000.csv",
        "source_type": "llm_generated",
        "vector": "vishing_english",
        "text": eng_df["conversation"].astype(str),
        "label": eng_df["label"].astype(int),
        "label_name": eng_df["label"].map({1: "scam", 0: "benign"}),
    })

    with open(resolve_dataset_file(datasets_dir, "phishing and benign email dataset.jsonl"), encoding="utf-8") as f:
        emails = [json.loads(line) for line in f if line.strip()]
    email_rows = pd.DataFrame({
        "sample_id": [f"email_{r.get('id', i+1)}" for i, r in enumerate(emails)],
        "source_file": "phishing and benign email dataset.jsonl",
        "source_type": "synthetic",
        "vector": [
            "bec" if "business email compromise" in str(r.get("technique", "")).lower() else "email"
            for r in emails
        ],
        "text": [f"Subject: {r.get('subject', '')}\n\n{r.get('body', '')}" for r in emails],
        "label": [1 if str(r.get("label", "")).lower() == "phishing" else 0 for r in emails],
        "label_name": [str(r.get("label", "")).lower() for r in emails],
    })

    master_text = pd.concat([sms_rows, hing_rows, eng_rows, email_rows], ignore_index=True)
    p_text = out_dir / "catchphish_master_text_dataset.csv"
    master_text.to_csv(p_text, index=False)
    paths["master_text"] = str(p_text)

    # 2. catchphish_master_domain_dataset.csv
    dns_df = pd.read_csv(resolve_dataset_file(datasets_dir, "dnsspoofing.csv"))
    dns_df["domain"] = dns_df["domain"].astype(str).str.strip().str.lower()
    dns_df = dns_df.drop_duplicates(subset=["domain"], keep="first")
    class_map = {0: "normal", 1: "generated_dga", 2: "tunneling"}
    dns_part = pd.DataFrame({
        "domain": dns_df["domain"],
        "class": dns_df["class"].astype(int),
        "class_name": dns_df["class"].astype(int).map(class_map),
        "source": "dnsspoofing.csv",
    })
    top20k_rows = []
    with open(resolve_dataset_file(datasets_dir, "top-1m.csv"), "r", encoding="utf-8", errors="replace") as f:
        for row in csv.reader(f):
            if len(row) >= 2:
                top20k_rows.append(row[1].strip().lower())
                if len(top20k_rows) >= 20000:
                    break
    top_part = pd.DataFrame({
        "domain": top20k_rows,
        "class": 0,
        "class_name": "popular_benign",
        "source": "top-1m.csv (top 20k)",
    })
    master_dom = pd.concat([dns_part, top_part], ignore_index=True)
    p_dom = out_dir / "catchphish_master_domain_dataset.csv"
    master_dom.to_csv(p_dom, index=False)
    paths["master_domain"] = str(p_dom)

    # 3. DATA_INVENTORY.csv
    phish_df = pd.read_csv(resolve_dataset_file(datasets_dir, "Phishing_Legitimate_full.csv"))
    inv_rows = [
        {
            "file": "Phishing_Legitimate_full.csv",
            "rows": len(phish_df),
            "columns": phish_df.shape[1],
            "label_counts": json.dumps(phish_df["CLASS_LABEL"].value_counts().to_dict()),
            "meaning": "Pre-extracted website features (26 URL-derived + 22 page-derived)",
            "limits": "No raw URL or domain column; 98.9% NoHttps=1 creates HTTPS distribution shift.",
        },
        {
            "file": "Dataset_5971.csv",
            "rows": len(sms_df),
            "columns": sms_df.shape[1] - 1,
            "label_counts": json.dumps(sms_df["label_norm"].value_counts().to_dict()),
            "meaning": "SMS messages labeled ham, spam, and smishing",
            "limits": "22 duplicate TEXT rows; smishing minority (638 rows); mixed case raw labels.",
        },
        {
            "file": "India_Cyber_Scam_Hinglish_Dataset.csv",
            "rows": len(hing_df),
            "columns": hing_df.shape[1],
            "label_counts": json.dumps(hing_df["label"].value_counts().to_dict()),
            "meaning": "Hinglish phone-call scam transcripts (digital arrest, KYC, Aadhaar, lottery)",
            "limits": "Synthetic/curated script lines; not natural ASR transcripts.",
        },
        {
            "file": "gen_conver_noIdentifier_1000.csv",
            "rows": len(eng_df),
            "columns": eng_df.shape[1],
            "label_counts": json.dumps(eng_df["label"].value_counts().to_dict()),
            "meaning": "English Person A/B phone-scam dialogues",
            "limits": "LLM-generated; 1,000 rows; poor cross-lingual transfer with Hinglish.",
        },
        {
            "file": "phishing and benign email dataset.jsonl",
            "rows": len(emails),
            "columns": 8,
            "label_counts": json.dumps({"phishing": sum(email_rows["label"]), "benign": len(emails) - int(sum(email_rows["label"]))}),
            "meaning": "Phishing and benign emails with intent, technique, target, spoofed_sender",
            "limits": "Only 200 rows (including 2 BEC rows); used for rule validation + wide-CI secondary signal.",
        },
        {
            "file": "dnsspoofing.csv",
            "rows": len(dns_df),
            "columns": 2,
            "label_counts": json.dumps(dns_df["class"].value_counts().to_dict()),
            "meaning": "Domain strings across 3 inferred classes: 0=normal, 1=generated/DGA, 2=tunneling",
            "limits": "NOT DNS spoofing packet/answer data despite filename; class 2 shares common suffixes.",
        },
        {
            "file": "top-1m.csv",
            "rows": 1000000,
            "columns": 2,
            "label_counts": "none (ranked popular domains)",
            "meaning": "Top 1M popular domains used for allowlist, brand list, and FPR sanity checks",
            "limits": "Popularity rank != guaranteed safety; used with registrable-domain allowlist.",
        },
        {
            "file": "Phishing Websites Features.docx",
            "rows": 0,
            "columns": 0,
            "label_counts": "n/a",
            "meaning": "UCI paper defining phishing website features",
            "limits": "Reference documentation only, not training data.",
        },
        {
            "file": "qr-code-quishing-200k.zip (Kaggle)",
            "rows": 200000,
            "columns": 2,
            "label_counts": json.dumps({"benign": 100000, "malicious": 100000}),
            "meaning": "Benign and malicious QR code PNG images decoded and trained on a 20k stratified sample",
            "limits": "Added per explicit user request; evaluated with GroupShuffleSplit by registrable domain.",
        },
    ]
    p_inv = out_dir / "DATA_INVENTORY.csv"
    pd.DataFrame(inv_rows).to_csv(p_inv, index=False)
    paths["data_inventory"] = str(p_inv)

    # 4. DATA_DICTIONARY.csv
    dict_rows = []
    for col in phish_df.columns:
        group = "identifier" if col == "id" else ("target" if col == "CLASS_LABEL" else ("url_26" if col in URL_FEATURE_NAMES else "page_22"))
        dict_rows.append({
            "column": col,
            "group": group,
            "dtype": str(phish_df[col].dtype),
            "min": float(phish_df[col].min()),
            "max": float(phish_df[col].max()),
            "meaning": _DOCX_MEANINGS.get(col, "Feature from Phishing_Legitimate_full.csv"),
        })
    p_dict = out_dir / "DATA_DICTIONARY.csv"
    pd.DataFrame(dict_rows).to_csv(p_dict, index=False)
    paths["data_dictionary"] = str(p_dict)

    # 5. model_comparison.csv
    comp_rows: List[Dict[str, Any]] = []
    for key, label in [("model_a", "Website Model A (26 URL)"), ("model_b", "Website Model B (48 Full)")]:
        sec = metrics.get(key, {})
        for cname, cvals in sec.get("candidates", {}).items():
            comp_rows.append({
                "task": label,
                "model": cname,
                "split": "val (5-fold CV + 15% val)",
                "accuracy": cvals["val"]["accuracy"],
                "f1": cvals["val"]["f1"],
                "roc_auc": cvals["val"].get("roc_auc"),
                "notes": f"cv_f1={cvals['cv_f1_mean']}+/-{cvals['cv_f1_std']}",
            })
        tm = sec.get("test_metrics", {})
        if tm:
            comp_rows.append({
                "task": label,
                "model": f"WINNER ({sec.get('winner_name')})",
                "split": f"test (n={tm.get('support')})",
                "accuracy": tm.get("accuracy"),
                "f1": tm.get("f1"),
                "roc_auc": tm.get("roc_auc"),
                "notes": "Held-out test split",
            })
    sm = metrics.get("smishing", {})
    if sm:
        tm = sm["test_metrics"]
        comp_rows.append({
            "task": "Smishing (Dataset_5971)",
            "model": "TF-IDF + Calibrated Linear",
            "split": f"test (n={tm['support']})",
            "accuracy": tm["accuracy"],
            "f1": tm["per_class"]["smishing"]["f1-score"],
            "roc_auc": sm["binary_malicious_test"].get("roc_auc"),
            "notes": f"smishing_recall={tm['per_class']['smishing']['recall']}",
        })
    sc = metrics.get("scam_call", {})
    if sc:
        for sub, lbl in [("hinglish", "Scam Call Hinglish"), ("english_conversations", "Scam Call English")]:
            tm = sc[sub]["test_metrics"]
            comp_rows.append({
                "task": lbl,
                "model": "TF-IDF + LogisticRegression",
                "split": f"test (n={tm['support']})",
                "accuracy": tm["accuracy"],
                "f1": tm["f1"],
                "roc_auc": tm.get("roc_auc"),
                "notes": "Synthetic/LLM-generated",
            })
        for ckey, lbl in [("train_hinglish_test_english", "Cross-set Hinglish->English"), ("train_english_test_hinglish", "Cross-set English->Hinglish")]:
            cm = sc["cross_set_transfer"][ckey]
            comp_rows.append({
                "task": lbl,
                "model": "TF-IDF + LogisticRegression",
                "split": f"cross-set (n={cm['support']})",
                "accuracy": cm["accuracy"],
                "f1": cm["f1"],
                "roc_auc": cm.get("roc_auc"),
                "notes": "Cross-lingual transfer check",
            })
    dm = metrics.get("domain", {})
    if dm:
        comp_rows.append({
            "task": "Domain (with suffix)",
            "model": "Lexical + Char TF-IDF SGD",
            "split": f"group test (n={dm['test_with_suffix']['support']})",
            "accuracy": dm["test_with_suffix"]["accuracy"],
            "f1": dm["test_with_suffix"]["macro_f1"],
            "roc_auc": None,
            "notes": f"top20k_fpr={dm['top20k_sanity_set']['false_positive_rate']}",
        })
        comp_rows.append({
            "task": "Domain (without suffix)",
            "model": "Lexical + Char TF-IDF SGD",
            "split": f"group test (n={dm['test_without_suffix']['support']})",
            "accuracy": dm["test_without_suffix"]["accuracy"],
            "f1": dm["test_without_suffix"]["macro_f1"],
            "roc_auc": None,
            "notes": "Leakage guard check",
        })
    em = metrics.get("email", {})
    if em:
        rm = em["rule_validation"]
        comp_rows.append({
            "task": "Email Rules Validation",
            "model": "Deterministic Rule Engine",
            "split": f"full (n={rm['support']})",
            "accuracy": rm["accuracy"],
            "f1": rm["f1"],
            "roc_auc": None,
            "notes": "Small sample (n=200), wide CI",
        })
    qm = metrics.get("quishing", {})
    if "payload_model" in qm:
        qp = qm["payload_model"]["test_metrics"]
        qi = qm["image_model"]["test_metrics"]
        comp_rows.append({
            "task": "Quishing Decoded Payload",
            "model": "URL-26 + Word/Char TF-IDF LR",
            "split": f"group test (n={qp['support']})",
            "accuracy": qp["accuracy"],
            "f1": qp["f1"],
            "roc_auc": qp["roc_auc"],
            "notes": "Kaggle qr-code-quishing-200k (20k stratified sample)",
        })
        comp_rows.append({
            "task": "Quishing QR Image Only",
            "model": "263 Visual Features HistGB",
            "split": f"group test (n={qi['support']})",
            "accuracy": qi["accuracy"],
            "f1": qi["f1"],
            "roc_auc": qi["roc_auc"],
            "notes": "Visual/structural QR baseline",
        })
    p_comp = out_dir / "model_comparison.csv"
    pd.DataFrame(comp_rows).to_csv(p_comp, index=False)
    paths["model_comparison"] = str(p_comp)

    # 6. DATASET_CARD.md
    card = f"""# CatchPhish Dataset Card

## Overview & Strict Sourcing
Core models were trained on the 8 user-supplied files in `datasets.zip`, plus Kaggle `ikhwanulahsan/qr-code-quishing-200k` added per explicit user request for the `quishing` vector.

## File-by-File Notes & Caveats
1. **`Phishing_Legitimate_full.csv`** (10,000 rows, 5,000 phishing / 5,000 legitimate)
   - Contains pre-extracted 26 URL-derived and 22 page-derived features with **no raw URL or domain column**.
   - Domain-level leakage cannot be checked.
   - **Distribution shift:** 9,888/10,000 rows have `NoHttps=1` and 94/112 HTTPS rows are phishing. Modern top sites use `https://`, so top-5k registrable-domain allowlisting and brand-aware rules guard the fast path.
2. **`Dataset_5971.csv`** (5,971 rows -> {sm.get('deduped_rows', 5949)} after removing {sm.get('dupes_removed', 22)} duplicate texts)
   - Real SMS dataset normalized to `ham`, `spam`, `smishing` (`smishing` is minority: ~638 rows).
3. **`India_Cyber_Scam_Hinglish_Dataset.csv`** (10,000 rows, balanced 5,000/5,000) & **`gen_conver_noIdentifier_1000.csv`** (1,000 rows, 524/476)
   - **Synthetic / LLM-generated warning:** Both phone-call scam datasets are synthetic/LLM-generated scripts, NOT real call-center ASR transcripts. They are NOT used for headline accuracy claims and serve only as a secondary `"scam call script pattern"` signal.
4. **`dnsspoofing.csv`** (620,703 rows -> {dm.get('deduped_rows', 620703)} deduped)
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
"""
    p_card = out_dir / "DATASET_CARD.md"
    p_card.write_text(card, encoding="utf-8")
    paths["dataset_card"] = str(p_card)

    return paths
