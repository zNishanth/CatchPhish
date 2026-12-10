"""
Compute Model A top-12 permutation importances and Smishing 3x3 confusion matrix
from saved models and datasets, then write them into backend/ml/models/metrics.json
and frontend/src/lib/metrics_snapshot.json.

Run from backend/:
    python -m ml.training.compute_chart_metrics
"""
from __future__ import annotations

import json
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
from sklearn.inspection import permutation_importance
from sklearn.metrics import confusion_matrix
from sklearn.model_selection import train_test_split

from ml.training.common import resolve_datasets_dir

ROOT = Path(__file__).resolve().parents[2]
METRICS_PATH = ROOT / "ml" / "models" / "metrics.json"
FRONTEND_SNAPSHOT = ROOT.parent / "frontend" / "src" / "lib" / "metrics_snapshot.json"


def compute_all() -> dict:
    ds_dir = resolve_datasets_dir()
    metrics = json.loads(METRICS_PATH.read_text(encoding="utf-8")) if METRICS_PATH.exists() else {}

    # 1. Model A permutation importances on validation split
    df_url = pd.read_csv(ds_dir / "Phishing_Legitimate_full.csv")
    label_col = "CLASS_LABEL" if "CLASS_LABEL" in df_url.columns else df_url.columns[-1]
    model_a = joblib.load(ROOT / "ml" / "models" / "model_a_url.joblib")
    feats = list(getattr(model_a, "feature_names_in_", [c for c in df_url.columns if c not in ("id", label_col)][:26]))
    X = df_url[feats]
    y = df_url[label_col]
    _, X_val, _, y_val = train_test_split(X, y, test_size=0.2, random_state=42, stratify=y)
    perm = permutation_importance(model_a, X_val, y_val, n_repeats=5, random_state=42, n_jobs=-1)
    imp_list = [
        {"feature": feats[i], "importance": round(float(perm.importances_mean[i]), 5)}
        for i in np.argsort(perm.importances_mean)[::-1][:12]
    ]
    metrics.setdefault("model_a", {})["feature_importances"] = imp_list

    # 2. Smishing 3x3 confusion matrix on held-out test split
    df_sms = pd.read_csv(ds_dir / "Dataset_5971.csv")
    text_col = next(c for c in df_sms.columns if "text" in c.lower() or "msg" in c.lower() or "sms" in c.lower())
    lbl_col = next(c for c in df_sms.columns if "label" in c.lower() or "class" in c.lower() or "type" in c.lower())
    _, X_te, _, y_te = train_test_split(
        df_sms[text_col].astype(str),
        df_sms[lbl_col].astype(str).str.lower(),
        test_size=0.2,
        random_state=42,
        stratify=df_sms[lbl_col].astype(str).str.lower(),
    )
    sm_model = joblib.load(ROOT / "ml" / "models" / "smishing_model.joblib")
    y_pred = [str(p).lower() for p in sm_model.predict(X_te)]
    labels = ["ham", "spam", "smishing"]
    cm = confusion_matrix(y_te, y_pred, labels=labels).tolist()
    metrics.setdefault("smishing", {})["confusion_matrix"] = {"labels": labels, "matrix": cm}

    METRICS_PATH.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    if FRONTEND_SNAPSHOT.parent.exists():
        FRONTEND_SNAPSHOT.write_text(json.dumps(metrics, indent=2) + "\n", encoding="utf-8")
    return metrics


if __name__ == "__main__":
    out = compute_all()
    print("Updated metrics.json & metrics_snapshot.json")
    print("Model A top 3:", out["model_a"]["feature_importances"][:3])
    print("Smishing CM:", out["smishing"]["confusion_matrix"])
