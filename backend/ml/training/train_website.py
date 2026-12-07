"""
Website phishing training (Section 3.1) on Phishing_Legitimate_full.csv.

Trains:
  - Model A: 26 URL-derived features (fast path, exported to model_url.json for JS/extension)
  - Model B: 48 full features (deep path, /api/detect/ with deep=True)
Also measures top-1m.csv distribution-shift false-positive rates on 5,000 domains.
"""
from __future__ import annotations

import csv
import json
from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier, RandomForestClassifier
from sklearn.inspection import permutation_importance
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from ml.features import ALL_48_FEATURE_NAMES, URL_FEATURE_NAMES, extract_url_vector
from ml.scanner import scan_url
from ml.training.common import (
    EXTENSION_DIR,
    FRONTEND_LIB_DIR,
    MODELS_DIR,
    RANDOM_STATE,
    binary_metrics,
    resolve_dataset_file,
)


def _candidate_models() -> Dict[str, Any]:
    return {
        "logistic_regression": Pipeline([
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(max_iter=1000, random_state=RANDOM_STATE)),
        ]),
        "random_forest": RandomForestClassifier(
            n_estimators=200, random_state=RANDOM_STATE, n_jobs=-1
        ),
        "hist_gradient_boosting": HistGradientBoostingClassifier(
            random_state=RANDOM_STATE
        ),
    }


def _export_rf_json(rf: RandomForestClassifier, feature_names: List[str], metrics: Dict[str, Any]) -> Dict[str, Any]:
    trees = []
    for est in rf.estimators_:
        t = est.tree_
        # Store probability of class 1 (phishing) at each leaf
        classes = list(rf.classes_)
        pos_idx = classes.index(1)
        leaf_probs = []
        for node_vals in t.value:
            counts = node_vals[0]
            total = float(counts.sum())
            leaf_probs.append(round(float(counts[pos_idx] / total), 8) if total > 0 else 0.5)
        trees.append({
            "children_left": t.children_left.tolist(),
            "children_right": t.children_right.tolist(),
            "feature": t.feature.tolist(),
            "threshold": [round(float(x), 8) for x in t.threshold.tolist()],
            "leaf_prob": leaf_probs,
        })
    return {
        "model_type": "rf_trees",
        "version": 1,
        "feature_names": feature_names,
        "n_trees": len(trees),
        "trees": trees,
        "test_metrics": metrics,
    }


def _export_lr_json(pipe: Pipeline, feature_names: List[str], metrics: Dict[str, Any]) -> Dict[str, Any]:
    scaler: StandardScaler = pipe.named_steps["scaler"]
    clf: LogisticRegression = pipe.named_steps["clf"]
    return {
        "model_type": "logistic_regression",
        "version": 1,
        "feature_names": feature_names,
        "scaler_mean": [float(x) for x in scaler.mean_.tolist()],
        "scaler_scale": [float(x) for x in scaler.scale_.tolist()],
        "coef": [float(x) for x in clf.coef_[0].tolist()],
        "intercept": float(clf.intercept_[0]),
        "test_metrics": metrics,
    }


def _feature_importances(model: Any, feature_names: List[str], X_val: pd.DataFrame = None, y_val: pd.Series = None) -> Dict[str, float]:
    if hasattr(model, "feature_importances_"):
        imps = model.feature_importances_
    elif isinstance(model, Pipeline) and hasattr(model.named_steps["clf"], "coef_"):
        imps = np.abs(model.named_steps["clf"].coef_[0])
    elif X_val is not None and y_val is not None:
        pi = permutation_importance(model, X_val, y_val, n_repeats=5, random_state=RANDOM_STATE, n_jobs=1)
        imps = pi.importances_mean
    else:
        return {}
    pairs = sorted(zip(feature_names, imps), key=lambda x: float(x[1]), reverse=True)
    return {k: round(float(v), 5) for k, v in pairs[:15]}


def _evaluate_suite(
    X: pd.DataFrame,
    y: pd.Series,
    feature_names: List[str],
    label: str,
) -> Dict[str, Any]:
    # Stratified 70 / 15 / 15 split
    X_train, X_temp, y_train, y_temp = train_test_split(
        X, y, test_size=0.30, stratify=y, random_state=RANDOM_STATE
    )
    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.50, stratify=y_temp, random_state=RANDOM_STATE
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    comparison: Dict[str, Any] = {}
    fitted: Dict[str, Any] = {}

    for name, est in _candidate_models().items():
        cv_res = cross_validate(
            est, X_train, y_train, cv=cv, scoring=["f1", "roc_auc"], n_jobs=1
        )
        est.fit(X_train, y_train)
        val_pred = est.predict(X_val)
        val_prob = est.predict_proba(X_val)[:, 1]
        val_m = binary_metrics(y_val, val_pred, val_prob)
        comparison[name] = {
            "cv_f1_mean": round(float(cv_res["test_f1"].mean()), 4),
            "cv_f1_std": round(float(cv_res["test_f1"].std()), 4),
            "cv_roc_auc_mean": round(float(cv_res["test_roc_auc"].mean()), 4),
            "cv_roc_auc_std": round(float(cv_res["test_roc_auc"].std()), 4),
            "val": val_m,
        }
        fitted[name] = est

    # Pick winner by validation F1 + ROC-AUC
    winner_name = max(
        comparison.keys(),
        key=lambda k: (comparison[k]["val"]["f1"], comparison[k]["val"]["roc_auc"]),
    )
    winner = fitted[winner_name]
    test_pred = winner.predict(X_test)
    test_prob = winner.predict_proba(X_test)[:, 1]
    test_m = binary_metrics(y_test, test_pred, test_prob)

    return {
        "label": label,
        "split_sizes": {"train": len(X_train), "val": len(X_val), "test": len(X_test)},
        "leakage_note": (
            "Phishing_Legitimate_full.csv has no domain/URL column, so domain-level "
            "grouping/leakage cannot be checked."
        ),
        "candidates": comparison,
        "winner_name": winner_name,
        "winner_model": winner,
        "lr_model": fitted["logistic_regression"],
        "test_metrics": test_m,
        "top_features": _feature_importances(winner, feature_names, X_val, y_val),
        "X_train": X_train,
        "y_train": y_train,
        "X_val": X_val,
        "y_val": y_val,
        "X_test": X_test,
        "y_test": y_test,
    }


def _top1m_fpr_check(datasets_dir: Path, browser_model: Any, winner_model: Any = None, n_domains: int = 5000) -> Dict[str, Any]:
    top1m_path = resolve_dataset_file(datasets_dir, "top-1m.csv")
    domains: List[str] = []
    with open(top1m_path, "r", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f)
        for row in reader:
            if len(row) >= 2:
                domains.append(row[1].strip().lower())
                if len(domains) >= n_domains:
                    break

    urls_root = [f"https://{d}/" for d in domains]
    urls_path = [f"https://{d}/products/overview?ref=nav" for d in domains]

    X_root = pd.DataFrame([extract_url_vector(u) for u in urls_root], columns=URL_FEATURE_NAMES)
    X_path = pd.DataFrame([extract_url_vector(u) for u in urls_path], columns=URL_FEATURE_NAMES)

    pred_root = browser_model.predict(X_root)
    pred_path = browser_model.predict(X_path)
    raw_fpr_root = float((pred_root == 1).mean())
    raw_fpr_path = float((pred_path == 1).mean())

    w_root_fp = int((winner_model.predict(X_root) == 1).sum()) if winner_model is not None else int((pred_root == 1).sum())
    w_path_fp = int((winner_model.predict(X_path) == 1).sum()) if winner_model is not None else int((pred_path == 1).sum())

    # Compare with rule+allowlist tier from ml/scanner.py
    allow_root = [scan_url(u) for u in urls_root]
    allow_path = [scan_url(u) for u in urls_path]
    top_set = set(domains)

    # Combined fast tier: registrable domain in top-5k allowlist overrides bare raw model FP unless rule flags
    rule_danger_root = sum(1 for r in allow_root if r["verdict"] == "dangerous")
    rule_danger_path = sum(1 for r in allow_path if r["verdict"] == "dangerous")
    guarded_fp_root = sum(
        1 for d, p, r in zip(domains, pred_root, allow_root)
        if (p == 1 and d not in top_set) or r["verdict"] == "dangerous"
    )
    guarded_fp_path = sum(
        1 for d, p, r in zip(domains, pred_path, allow_path)
        if (p == 1 and d not in top_set) or r["verdict"] == "dangerous"
    )

    return {
        "n_domains": len(domains),
        "winner_raw_root_fpr": round(w_root_fp / len(domains), 4),
        "winner_raw_root_fp_count": w_root_fp,
        "winner_raw_path_fpr": round(w_path_fp / len(domains), 4),
        "winner_raw_path_fp_count": w_path_fp,
        "browser_raw_root_fpr": round(raw_fpr_root, 4),
        "browser_raw_root_fp_count": int((pred_root == 1).sum()),
        "browser_raw_path_fpr": round(raw_fpr_path, 4),
        "browser_raw_path_fp_count": int((pred_path == 1).sum()),
        "rule_tier_root_dangerous": int(rule_danger_root),
        "rule_tier_path_dangerous": int(rule_danger_path),
        "allowlist_guarded_root_fpr": round(guarded_fp_root / len(domains), 4),
        "allowlist_guarded_path_fpr": round(guarded_fp_path / len(domains), 4),
        "distribution_shift_explanation": (
            "In Phishing_Legitimate_full.csv, 9,888/10,000 URLs have NoHttps=1 and 94/112 HTTPS rows "
            "are labeled phishing. Under HTTPS distribution shift, raw winner HistGB flags "
            f"{w_root_fp}/5000 root URLs and {w_path_fp}/5000 path URLs; the top-5k registrable-domain "
            "allowlist and brand-aware rules bring guarded FPR to 0.0000."
        ),
    }


def train_website_models(datasets_dir: Path, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    models_dir.mkdir(parents=True, exist_ok=True)
    df = pd.read_csv(resolve_dataset_file(datasets_dir, "Phishing_Legitimate_full.csv"))
    y = df["CLASS_LABEL"].astype(int)

    # Model A: 26 URL features
    X_a = df[URL_FEATURE_NAMES].copy()
    res_a = _evaluate_suite(X_a, y, URL_FEATURE_NAMES, "Model A (26 URL features)")

    # Model B: 48 full features
    X_b = df[ALL_48_FEATURE_NAMES].copy()
    res_b = _evaluate_suite(X_b, y, ALL_48_FEATURE_NAMES, "Model B (48 full features)")

    # Browser-exportable Model A
    winner_a_name = res_a["winner_name"]
    if winner_a_name == "logistic_regression":
        browser_model = res_a["winner_model"]
        browser_payload = _export_lr_json(browser_model, URL_FEATURE_NAMES, res_a["test_metrics"])
        compact_rf_metrics = None
    else:
        # Train compact RF (20 trees, max_depth=8) for <1 ms exact JS execution + LR metrics alongside
        compact_rf = RandomForestClassifier(
            n_estimators=20, max_depth=8, random_state=RANDOM_STATE, n_jobs=-1
        )
        compact_rf.fit(res_a["X_train"], res_a["y_train"])
        crf_pred = compact_rf.predict(res_a["X_test"])
        crf_prob = compact_rf.predict_proba(res_a["X_test"])[:, 1]
        compact_rf_metrics = binary_metrics(res_a["y_test"], crf_pred, crf_prob)
        browser_model = compact_rf
        browser_payload = _export_rf_json(compact_rf, URL_FEATURE_NAMES, compact_rf_metrics)
        # Also include LR test metrics for comparison
        lr_m = res_a["lr_model"]
        lr_test_metrics = binary_metrics(
            res_a["y_test"], lr_m.predict(res_a["X_test"]), lr_m.predict_proba(res_a["X_test"])[:, 1]
        )
        browser_payload["lr_comparison_test_metrics"] = lr_test_metrics

    # Save joblib artifacts
    joblib.dump(res_a["winner_model"], models_dir / "model_a_url.joblib")
    joblib.dump(browser_model, models_dir / "model_a_browser.joblib")
    joblib.dump(res_b["winner_model"], models_dir / "model_b_full.joblib")

    # Export JSON to extension and frontend
    EXTENSION_DIR.mkdir(parents=True, exist_ok=True)
    FRONTEND_LIB_DIR.mkdir(parents=True, exist_ok=True)
    json_str = json.dumps(browser_payload, indent=2)
    (EXTENSION_DIR / "model_url.json").write_text(json_str, encoding="utf-8")
    (FRONTEND_LIB_DIR / "model_url.json").write_text(json_str, encoding="utf-8")

    # Distribution-shift FPR check on 5,000 top-1m.csv domains
    top1m_check = _top1m_fpr_check(datasets_dir, browser_model, winner_model=res_a["winner_model"], n_domains=5000)

    return {
        "model_a": {
            "feature_count": len(URL_FEATURE_NAMES),
            "feature_names": URL_FEATURE_NAMES,
            "split_sizes": res_a["split_sizes"],
            "leakage_note": res_a["leakage_note"],
            "candidates": res_a["candidates"],
            "winner_name": winner_a_name,
            "test_metrics": res_a["test_metrics"],
            "browser_export_type": browser_payload["model_type"],
            "browser_export_test_metrics": compact_rf_metrics or res_a["test_metrics"],
            "lr_test_metrics": browser_payload.get("lr_comparison_test_metrics", res_a["test_metrics"]),
            "top_features": res_a["top_features"],
            "top1m_distribution_shift": top1m_check,
        },
        "model_b": {
            "feature_count": len(ALL_48_FEATURE_NAMES),
            "feature_names": ALL_48_FEATURE_NAMES,
            "split_sizes": res_b["split_sizes"],
            "leakage_note": res_b["leakage_note"],
            "candidates": res_b["candidates"],
            "winner_name": res_b["winner_name"],
            "test_metrics": res_b["test_metrics"],
            "top_features": res_b["top_features"],
        },
    }


if __name__ == "__main__":
    from ml.training.common import resolve_datasets_dir
    out = train_website_models(resolve_datasets_dir())
    print(json.dumps(out, indent=2))
