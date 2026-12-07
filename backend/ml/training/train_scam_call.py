"""
Scam-call text model (Section 3.3) trained on Hinglish + English synthetic/LLM conversations.

Evaluates Hinglish separately, English separately, and cross-set transfer in both directions.
Explicitly marked as LLM-generated / synthetic-origin data (not for headline accuracy claims).
"""
from __future__ import annotations

from pathlib import Path
from typing import Any, Dict

import joblib
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import train_test_split
from sklearn.pipeline import FeatureUnion, Pipeline

from ml.training.common import (
    MODELS_DIR,
    RANDOM_STATE,
    binary_metrics,
    resolve_dataset_file,
)


def _build_clf() -> Pipeline:
    feats = FeatureUnion([
        ("word", TfidfVectorizer(ngram_range=(1, 2), max_features=12000, sublinear_tf=True)),
        ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), max_features=12000, sublinear_tf=True)),
    ])
    return Pipeline([
        ("features", feats),
        ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=RANDOM_STATE)),
    ])


def _eval_split(texts: pd.Series, labels: pd.Series) -> Dict[str, Any]:
    X_tr, X_tmp, y_tr, y_tmp = train_test_split(
        texts, labels, test_size=0.30, stratify=labels, random_state=RANDOM_STATE
    )
    X_val, X_te, y_val, y_te = train_test_split(
        X_tmp, y_tmp, test_size=0.50, stratify=y_tmp, random_state=RANDOM_STATE
    )
    m = _build_clf()
    m.fit(X_tr, y_tr)
    val_m = binary_metrics(y_val, m.predict(X_val), m.predict_proba(X_val)[:, 1])
    test_m = binary_metrics(y_te, m.predict(X_te), m.predict_proba(X_te)[:, 1])
    return {"split_sizes": {"train": len(X_tr), "val": len(X_val), "test": len(X_te)}, "val": val_m, "test": test_m, "model": m}


def train_scam_call_models(datasets_dir: Path, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    models_dir.mkdir(parents=True, exist_ok=True)
    hing = pd.read_csv(resolve_dataset_file(datasets_dir, "India_Cyber_Scam_Hinglish_Dataset.csv"))
    eng = pd.read_csv(resolve_dataset_file(datasets_dir, "gen_conver_noIdentifier_1000.csv"))

    hing_x = hing["text"].astype(str).fillna("")
    hing_y = hing["label"].astype(int)
    eng_x = eng["conversation"].astype(str).fillna("")
    eng_y = eng["label"].astype(int)

    res_hing = _eval_split(hing_x, hing_y)
    res_eng = _eval_split(eng_x, eng_y)

    # Cross-set transfer
    m_hing_all = _build_clf().fit(hing_x, hing_y)
    hing_to_eng = binary_metrics(eng_y, m_hing_all.predict(eng_x), m_hing_all.predict_proba(eng_x)[:, 1])

    m_eng_all = _build_clf().fit(eng_x, eng_y)
    eng_to_hing = binary_metrics(hing_y, m_eng_all.predict(hing_x), m_eng_all.predict_proba(hing_x)[:, 1])

    # Combined runtime signal model
    comb_x = pd.concat([hing_x, eng_x], ignore_index=True)
    comb_y = pd.concat([hing_y, eng_y], ignore_index=True)
    res_comb = _eval_split(comb_x, comb_y)
    combined_runtime = _build_clf().fit(comb_x, comb_y)
    joblib.dump(combined_runtime, models_dir / "scam_call_model.joblib")

    return {
        "origin_warning": (
            "Both call-scam files are LLM-generated / synthetic-origin datasets. "
            "Not used for headline real-world accuracy; exposed only as 'scam call script pattern' signal."
        ),
        "hinglish": {
            "rows": int(len(hing)),
            "label_counts": hing_y.value_counts().to_dict(),
            "split_sizes": res_hing["split_sizes"],
            "val_metrics": res_hing["val"],
            "test_metrics": res_hing["test"],
        },
        "english_conversations": {
            "rows": int(len(eng)),
            "label_counts": eng_y.value_counts().to_dict(),
            "split_sizes": res_eng["split_sizes"],
            "val_metrics": res_eng["val"],
            "test_metrics": res_eng["test"],
        },
        "cross_set_transfer": {
            "train_hinglish_test_english": hing_to_eng,
            "train_english_test_hinglish": eng_to_hing,
            "note": "Poor cross-set transfer is expected due to language (Hinglish vs English) and synthetic script format.",
        },
        "combined_runtime_eval": {
            "rows": int(len(comb_x)),
            "test_metrics": res_comb["test"],
        },
    }


if __name__ == "__main__":
    import json
    from ml.training.common import resolve_datasets_dir
    print(json.dumps(train_scam_call_models(resolve_datasets_dir()), indent=2))
