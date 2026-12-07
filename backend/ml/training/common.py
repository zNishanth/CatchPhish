"""Common paths, dataset resolution, and metric utilities for CatchPhish training."""
from __future__ import annotations

import os
from pathlib import Path
from typing import Any, Dict, Iterable, Optional

import numpy as np
from sklearn.metrics import (
    accuracy_score,
    average_precision_score,
    classification_report,
    confusion_matrix,
    f1_score,
    precision_score,
    recall_score,
    roc_auc_score,
)

RANDOM_STATE = 42

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
MODELS_DIR = BACKEND_DIR / "ml" / "models"
PROCESSED_DIR = BACKEND_DIR / "ml" / "data" / "processed"
EXTENSION_DIR = REPO_ROOT / "extension"
FRONTEND_LIB_DIR = REPO_ROOT / "frontend" / "src" / "lib"


def resolve_datasets_dir() -> Path:
    """Locate the supplied datasets folder without downloading anything."""
    candidates = []
    env_dir = os.getenv("CATCHPHISH_DATASETS_DIR")
    if env_dir:
        candidates.append(Path(env_dir))
    candidates.extend([
        REPO_ROOT / "datasets_raw" / "datasets",
        REPO_ROOT / "datasets_raw",
        REPO_ROOT / "datasets",
        BACKEND_DIR / "ml" / "data" / "raw",
    ])
    for cand in candidates:
        if cand.exists() and (cand / "Phishing_Legitimate_full.csv").exists():
            return cand
    raise FileNotFoundError(
        "Supplied datasets directory not found. Place extracted files from datasets.zip into "
        f"{REPO_ROOT / 'datasets_raw' / 'datasets'} or set CATCHPHISH_DATASETS_DIR."
    )


def resolve_dataset_file(datasets_dir: Path, filename: str) -> Path:
    """Resolve dataset filenames including URL-encoded spaces (e.g. %20 in zip entries)."""
    direct = datasets_dir / filename
    if direct.exists():
        return direct
    encoded = datasets_dir / filename.replace(" ", "%20")
    if encoded.exists():
        return encoded
    decoded = datasets_dir / filename.replace("%20", " ")
    if decoded.exists():
        return decoded
    raise FileNotFoundError(f"Required dataset file not found: {direct}")


def binary_metrics(y_true: Iterable[int], y_pred: Iterable[int], y_prob: Optional[Iterable[float]] = None) -> Dict[str, Any]:
    yt = np.asarray(list(y_true))
    yp = np.asarray(list(y_pred))
    out: Dict[str, Any] = {
        "accuracy": round(float(accuracy_score(yt, yp)), 4),
        "precision": round(float(precision_score(yt, yp, zero_division=0)), 4),
        "recall": round(float(recall_score(yt, yp, zero_division=0)), 4),
        "f1": round(float(f1_score(yt, yp, zero_division=0)), 4),
        "confusion_matrix": confusion_matrix(yt, yp).tolist(),
        "support": int(len(yt)),
    }
    if y_prob is not None and len(np.unique(yt)) > 1:
        ypr = np.asarray(list(y_prob))
        out["roc_auc"] = round(float(roc_auc_score(yt, ypr)), 4)
        out["pr_auc"] = round(float(average_precision_score(yt, ypr)), 4)
    return out


def multiclass_metrics(y_true: Iterable[Any], y_pred: Iterable[Any], labels: Optional[list] = None) -> Dict[str, Any]:
    yt = list(y_true)
    yp = list(y_pred)
    rep = classification_report(yt, yp, labels=labels, output_dict=True, zero_division=0)
    cm = confusion_matrix(yt, yp, labels=labels).tolist()
    return {
        "accuracy": round(float(accuracy_score(yt, yp)), 4),
        "macro_f1": round(float(f1_score(yt, yp, average="macro", zero_division=0)), 4),
        "weighted_f1": round(float(f1_score(yt, yp, average="weighted", zero_division=0)), 4),
        "per_class": {
            str(k): {m: round(float(v), 4) for m, v in vals.items()} if isinstance(vals, dict) else round(float(vals), 4)
            for k, vals in rep.items()
        },
        "confusion_matrix": cm,
        "labels": [str(l) for l in labels] if labels else sorted(list({str(x) for x in yt})),
        "support": int(len(yt)),
    }
