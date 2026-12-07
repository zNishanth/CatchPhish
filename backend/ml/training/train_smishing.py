"""
Smishing text model (Section 3.2) trained on Dataset_5971.csv.

- Normalizes LABEL to lowercase (ham, spam, smishing)
- Drops duplicate TEXT rows before splitting
- Stratified 70/15/15 split, random_state=42
- TF-IDF word (1,2) + char_wb (3,5) -> calibrated linear classifier
- Reports 5-fold CV mean/std, per-class metrics, confusion matrix, and binary malicious metrics
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List

import joblib
import numpy as np
import pandas as pd
from sklearn.calibration import CalibratedClassifierCV
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression, SGDClassifier
from sklearn.model_selection import StratifiedKFold, cross_validate, train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline

from ml.training.common import (
    MODELS_DIR,
    RANDOM_STATE,
    binary_metrics,
    multiclass_metrics,
    resolve_dataset_file,
)

CLASSES = ["ham", "spam", "smishing"]


def _build_pipeline() -> Pipeline:
    feats = FeatureUnion([
        ("word", TfidfVectorizer(ngram_range=(1, 2), max_features=12000, sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), max_features=15000, sublinear_tf=True)),
    ])
    base_clf = SGDClassifier(
        loss="hinge",
        alpha=1e-4,
        class_weight="balanced",
        max_iter=1500,
        random_state=RANDOM_STATE,
    )
    cal = CalibratedClassifierCV(base_clf, cv=3, method="sigmoid")
    return Pipeline([("features", feats), ("clf", cal)])


def _top_words_per_class(texts: pd.Series, labels: pd.Series, top_n: int = 10) -> Dict[str, List[str]]:
    vec = TfidfVectorizer(ngram_range=(1, 2), max_features=8000, stop_words="english")
    X = vec.fit_transform(texts)
    lr = LogisticRegression(max_iter=1000, class_weight="balanced", random_state=RANDOM_STATE)
    lr.fit(X, labels)
    names = np.array(vec.get_feature_names_out())
    out: Dict[str, List[str]] = {}
    for idx, cls in enumerate(lr.classes_):
        top_idx = np.argsort(lr.coef_[idx])[-top_n:][::-1]
        out[str(cls)] = names[top_idx].tolist()
    return out


def train_smishing_model(datasets_dir: Path, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    models_dir.mkdir(parents=True, exist_ok=True)
    raw = pd.read_csv(resolve_dataset_file(datasets_dir, "Dataset_5971.csv"))
    raw_rows = int(len(raw))
    raw["label_norm"] = raw["LABEL"].astype(str).str.strip().str.lower()
    raw["text_clean"] = raw["TEXT"].astype(str).str.strip()
    df = raw.drop_duplicates(subset=["text_clean"], keep="first").reset_index(drop=True)
    deduped_rows = int(len(df))
    dupes_removed = raw_rows - deduped_rows

    X = df["text_clean"]
    y = df["label_norm"]

    X_train, X_temp, y_train, y_temp = train_test_split(
        X, y, test_size=0.30, stratify=y, random_state=RANDOM_STATE
    )
    X_val, X_test, y_val, y_test = train_test_split(
        X_temp, y_temp, test_size=0.50, stratify=y_temp, random_state=RANDOM_STATE
    )

    cv = StratifiedKFold(n_splits=5, shuffle=True, random_state=RANDOM_STATE)
    cv_res = cross_validate(
        _build_pipeline(),
        X_train,
        y_train,
        cv=cv,
        scoring=["f1_macro", "accuracy"],
        n_jobs=1,
    )

    # 5-fold smishing recall/F1 on train
    smish_recalls, smish_f1s = [], []
    for tr_i, va_i in cv.split(X_train, y_train):
        p = _build_pipeline()
        p.fit(X_train.iloc[tr_i], y_train.iloc[tr_i])
        pr = p.predict(X_train.iloc[va_i])
        yt_b = (y_train.iloc[va_i] == "smishing").astype(int)
        yp_b = (pd.Series(pr) == "smishing").astype(int)
        bm = binary_metrics(yt_b, yp_b)
        smish_recalls.append(bm["recall"])
        smish_f1s.append(bm["f1"])

    model = _build_pipeline()
    model.fit(X_train, y_train)

    val_pred = model.predict(X_val)
    test_pred = model.predict(X_test)
    test_proba = model.predict_proba(X_test)
    cls_list = list(model.classes_)
    smish_idx = cls_list.index("smishing")

    val_m = multiclass_metrics(y_val, val_pred, labels=CLASSES)
    test_m = multiclass_metrics(y_test, test_pred, labels=CLASSES)
    binary_malicious_test = binary_metrics(
        (y_test == "smishing").astype(int),
        (pd.Series(test_pred) == "smishing").astype(int),
        test_proba[:, smish_idx],
    )

    joblib.dump(model, models_dir / "smishing_model.joblib")

    return {
        "raw_rows": raw_rows,
        "dupes_removed": dupes_removed,
        "deduped_rows": deduped_rows,
        "class_counts": y.value_counts().to_dict(),
        "split_sizes": {"train": len(X_train), "val": len(X_val), "test": len(X_test)},
        "cv_5fold": {
            "f1_macro_mean": round(float(cv_res["test_f1_macro"].mean()), 4),
            "f1_macro_std": round(float(cv_res["test_f1_macro"].std()), 4),
            "accuracy_mean": round(float(cv_res["test_accuracy"].mean()), 4),
            "smishing_recall_mean": round(float(np.mean(smish_recalls)), 4),
            "smishing_recall_std": round(float(np.std(smish_recalls)), 4),
            "smishing_f1_mean": round(float(np.mean(smish_f1s)), 4),
            "smishing_f1_std": round(float(np.std(smish_f1s)), 4),
        },
        "val_metrics": val_m,
        "test_metrics": test_m,
        "binary_malicious_test": binary_malicious_test,
        "top_words_per_class": _top_words_per_class(X_train, y_train),
    }


if __name__ == "__main__":
    import json
    from ml.training.common import resolve_datasets_dir
    print(json.dumps(train_smishing_model(resolve_datasets_dir()), indent=2))
