"""
Email rules validation & tiny TF-IDF check (Section 3.5) on phishing and benign email dataset.jsonl (n=200).
"""
from __future__ import annotations

import json
import re
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_validate

from ml.scanner import check_sender, scan_url
from ml.training.common import MODELS_DIR, RANDOM_STATE, binary_metrics, resolve_dataset_file

_EMAIL_URL_RE = re.compile(r"https?://[^\s<>\"')]+", re.I)

_EMAIL_PHISH_PATTERNS = [
    (re.compile(r"\b(verify|confirm|update|suspend|locked|unusual activity|password expire|click below|reset your)\b", re.I), "urgent account/credential verification lure"),
    (re.compile(r"\b(wire transfer|urgent payment|gift card|bank details|invoice attached|remittance|ceo|cfo)\b", re.I), "BEC / wire transfer / invoice pretext"),
    (re.compile(r"\b(ssn|social security|routing number|otp|pin|credit card|cvv)\b", re.I), "sensitive credential or financial harvesting"),
    (re.compile(r"\.(zip|exe|scr|bat|js|vbs|iso|html)\b", re.I), "risky attachment or executable lure"),
]


def evaluate_email_rules(subject: str, body: str, spoofed_sender: str = "") -> Dict[str, Any]:
    """Pure rule-based email/BEC/clone/bulk analyzer used both at runtime and for 200-email validation."""
    text = f"{subject}\n{body}".strip()
    reasons: List[str] = []
    score = 0

    for pat, msg in _EMAIL_PHISH_PATTERNS:
        if pat.search(text):
            score += 25
            reasons.append(msg)

    urls = _EMAIL_URL_RE.findall(text)
    for u in urls[:10]:
        r = scan_url(u)
        if r["verdict"] == "dangerous":
            score += 45
            reasons.extend(r["reasons"][:2])
        elif r["verdict"] == "suspicious":
            score += 25
            reasons.extend(r["reasons"][:2])

    if spoofed_sender and "@" in spoofed_sender:
        s_res = check_sender("", spoofed_sender)
        if s_res and s_res["verdict"] != "low":
            score += 35
            reasons.extend(s_res["reasons"])

    # Deduplicate reasons
    reasons = list(dict.fromkeys(reasons))
    pred = 1 if score >= 25 else 0
    return {"pred": pred, "score": min(100, score), "reasons": reasons}


def validate_email_dataset(datasets_dir: Path, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    models_dir.mkdir(parents=True, exist_ok=True)
    path = resolve_dataset_file(datasets_dir, "phishing and benign email dataset.jsonl")
    rows = []
    with open(path, "r", encoding="utf-8", errors="replace") as f:
        for line in f:
            if line.strip():
                rows.append(json.loads(line))

    y_true = [1 if str(r.get("label", "")).lower() == "phishing" else 0 for r in rows]
    rule_preds = [
        evaluate_email_rules(
            r.get("subject", ""),
            r.get("body", ""),
            r.get("spoofed_sender") or "",
        )["pred"]
        for r in rows
    ]
    rule_metrics = binary_metrics(y_true, rule_preds)

    # Tiny TF-IDF secondary signal with 5-fold CV
    texts = [f"{r.get('subject', '')}\n{r.get('body', '')}" for r in rows]
    pipe = __import__("sklearn.pipeline", fromlist=["Pipeline"]).Pipeline([
        ("tfidf", TfidfVectorizer(ngram_range=(1, 2), max_features=4000, sublinear_tf=True)),
        ("clf", LogisticRegression(max_iter=1000, random_state=RANDOM_STATE)),
    ])
    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    cv_res = cross_validate(
        pipe, texts, y_true, cv=cv, scoring=["accuracy", "precision", "recall", "f1", "roc_auc"], n_jobs=1
    )
    pipe.fit(texts, y_true)
    joblib.dump(pipe, models_dir / "email_tfidf_secondary.joblib")

    bec_rows = [r for r in rows if "business email compromise" in str(r.get("technique", "")).lower()]
    bec_caught = sum(
        1 for r in bec_rows
        if evaluate_email_rules(r.get("subject", ""), r.get("body", ""), r.get("spoofed_sender") or "")["pred"] == 1
    )

    return {
        "rows": len(rows),
        "label_counts": {"phishing": sum(y_true), "benign": len(y_true) - sum(y_true)},
        "small_sample_warning": (
            "Only 200 emails are present (including just 2 BEC rows); error bars are wide (~+/-7% at 95% CI). "
            "Rules are primary; TF-IDF is a secondary signal only."
        ),
        "rule_validation": rule_metrics,
        "bec_subset": {"total": len(bec_rows), "caught_by_rules": bec_caught},
        "secondary_tfidf_5fold_cv": {
            "accuracy_mean": round(float(cv_res["test_accuracy"].mean()), 4),
            "accuracy_std": round(float(cv_res["test_accuracy"].std()), 4),
            "precision_mean": round(float(cv_res["test_precision"].mean()), 4),
            "recall_mean": round(float(cv_res["test_recall"].mean()), 4),
            "f1_mean": round(float(cv_res["test_f1"].mean()), 4),
            "f1_std": round(float(cv_res["test_f1"].std()), 4),
            "roc_auc_mean": round(float(cv_res["test_roc_auc"].mean()), 4),
        },
    }


if __name__ == "__main__":
    from ml.training.common import resolve_datasets_dir
    print(json.dumps(validate_email_dataset(resolve_datasets_dir()), indent=2))
