"""
Quishing (QR Code Phishing) trainer using Kaggle `ikhwanulahsan/qr-code-quishing-200k`.

Trains TWO complementary models on a deterministic stratified 20,000-image sample
(10,000 benign + 10,000 malicious, random_state=42):
  1. Quishing Decoded-Payload Model (`quishing_payload_model.joblib`):
     Decodes QR codes via zxingcpp, extracts 26 URL-lexical features + word/char TF-IDF,
     deduplicates, and evaluates with GroupShuffleSplit by registrable domain (zero overlap).
  2. Quishing Image-Only Model (`quishing_image_model.joblib`):
     Extracts 263 visual/structural QR image features (dimensions, pixel density, transitions,
     16x16 downsampled grid) and trains HistGradientBoostingClassifier on the same group split.
"""
from __future__ import annotations

import io
import json
import random
import zipfile
from pathlib import Path
from typing import Any, Dict, Iterable, List
from urllib.parse import urlparse

import joblib
import numpy as np
import pandas as pd
from PIL import Image
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.preprocessing import StandardScaler

from ml.features import extract_url_vector, normalize_url_for_features, registrable_domain
from ml.training.common import (
    MODELS_DIR,
    PROCESSED_DIR,
    RANDOM_STATE,
    REPO_ROOT,
    binary_metrics,
)


def resolve_quishing_zip() -> Path:
    candidates = [
        REPO_ROOT / "datasets_raw" / "quishing" / "qr-code-quishing-200k.zip",
        REPO_ROOT / "datasets_raw" / "qr-code-quishing-200k.zip",
    ]
    for c in candidates:
        if c.exists():
            return c
    raise FileNotFoundError(f"qr-code-quishing-200k.zip not found in {candidates}")


def extract_qr_image_features(im: Image.Image) -> np.ndarray:
    """Extract 263 visual/structural features from a QR image (PIL Image)."""
    gray = im.convert("L")
    w, h = gray.size
    arr = np.asarray(gray, dtype=np.float32) / 255.0
    binary = (arr < 0.5).astype(np.float32)
    black_ratio = float(binary.mean())
    row_trans = float(np.abs(np.diff(binary, axis=1)).mean()) if w > 1 else 0.0
    col_trans = float(np.abs(np.diff(binary, axis=0)).mean()) if h > 1 else 0.0
    ch0, ch1 = h // 4, (3 * h) // 4
    cw0, cw1 = w // 4, (3 * w) // 4
    center_black = float(binary[ch0:ch1, cw0:cw1].mean()) if (ch1 > ch0 and cw1 > cw0) else black_ratio
    patch = np.asarray(gray.resize((16, 16), Image.Resampling.BILINEAR), dtype=np.float32).flatten() / 255.0
    meta = np.array([float(w), float(h), float(w) / max(1.0, float(h)), black_ratio, row_trans, col_trans, center_black], dtype=np.float32)
    return np.concatenate([meta, patch])


class Url26Transformer(BaseEstimator, TransformerMixin):
    """Extract the 26 URL-lexical features from decoded QR payload strings."""

    def fit(self, X: Iterable[str], y: Any = None):
        return self

    def transform(self, X: Iterable[str]) -> np.ndarray:
        return np.asarray([extract_url_vector(str(s)) for s in X], dtype=np.float32)


def _domain_group(raw_payload: str) -> str:
    norm = normalize_url_for_features(raw_payload)
    host = (urlparse(norm).hostname or raw_payload).lower().strip(".")
    return registrable_domain(host) or raw_payload[:40]


def _load_or_decode_sample(zip_path: Path, sample_per_class: int = 10000) -> tuple[pd.DataFrame, np.ndarray]:
    PROCESSED_DIR.mkdir(parents=True, exist_ok=True)
    csv_cache = PROCESSED_DIR / "quishing_decoded_20k.csv"
    img_cache = PROCESSED_DIR / "quishing_image_feats_20k.npz"
    if csv_cache.exists() and img_cache.exists():
        df = pd.read_csv(csv_cache)
        feats = np.load(img_cache)["X_img"]
        if len(df) == len(feats):
            return df, feats

    import zxingcpp

    rng = random.Random(RANDOM_STATE)
    with zipfile.ZipFile(zip_path, "r") as zf:
        all_names = zf.namelist()
        benign_files = sorted(n for n in all_names if "/benign/" in n and n.lower().endswith(".png"))
        mal_files = sorted(n for n in all_names if "/malicious/" in n and n.lower().endswith(".png"))
        sel_b = rng.sample(benign_files, min(sample_per_class, len(benign_files)))
        sel_m = rng.sample(mal_files, min(sample_per_class, len(mal_files)))

        rows: List[Dict[str, Any]] = []
        img_feats: List[np.ndarray] = []
        decode_failures = 0

        for label, files in ((0, sel_b), (1, sel_m)):
            for fname in files:
                raw_bytes = zf.read(fname)
                im = Image.open(io.BytesIO(raw_bytes))
                fvec = extract_qr_image_features(im)
                res = zxingcpp.read_barcodes(im.convert("L"))
                decoded = res[0].text.strip() if res else ""
                if not decoded:
                    decode_failures += 1
                    continue
                rows.append({
                    "filename": fname,
                    "label": label,
                    "label_name": "malicious" if label == 1 else "benign",
                    "decoded_text": decoded,
                    "img_width": int(im.size[0]),
                    "img_height": int(im.size[1]),
                    "black_ratio": round(float(fvec[3]), 4),
                })
                img_feats.append(fvec)

    df = pd.DataFrame(rows)
    X_img = np.vstack(img_feats).astype(np.float32)
    df.to_csv(csv_cache, index=False)
    np.savez_compressed(img_cache, X_img=X_img)
    return df, X_img


def train_quishing_models(models_dir: Path = MODELS_DIR, sample_per_class: int = 10000) -> Dict[str, Any]:
    models_dir.mkdir(parents=True, exist_ok=True)
    zip_path = resolve_quishing_zip()
    df_raw, X_img_raw = _load_or_decode_sample(zip_path, sample_per_class=sample_per_class)

    # Deduplicate by decoded_text while aligning image feature matrix
    keep_mask = ~df_raw.duplicated(subset=["decoded_text"], keep="first")
    df = df_raw.loc[keep_mask].reset_index(drop=True)
    X_img = X_img_raw[keep_mask.to_numpy()]

    df["group_key"] = df["decoded_text"].map(_domain_group)

    gss1 = GroupShuffleSplit(n_splits=1, test_size=0.30, random_state=RANDOM_STATE)
    tr_i, tmp_i = next(gss1.split(df, df["label"], groups=df["group_key"]))
    tmp_df = df.iloc[tmp_i].reset_index(drop=True)
    gss2 = GroupShuffleSplit(n_splits=1, test_size=0.50, random_state=RANDOM_STATE)
    va_r, te_r = next(gss2.split(tmp_df, tmp_df["label"], groups=tmp_df["group_key"]))
    va_i = tmp_i[va_r]
    te_i = tmp_i[te_r]

    group_overlap = len(set(df.iloc[tr_i]["group_key"]) & set(df.iloc[te_i]["group_key"]))

    # 1. Decoded-payload model (URL 26 + word/char TF-IDF -> LogisticRegression)
    payload_pipe = Pipeline([
        ("features", FeatureUnion([
            ("url26", Pipeline([("ext", Url26Transformer()), ("sc", StandardScaler())])),
            ("word", TfidfVectorizer(ngram_range=(1, 2), max_features=8000, sublinear_tf=True)),
            ("char", TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), max_features=12000, sublinear_tf=True)),
        ])),
        ("clf", LogisticRegression(max_iter=1000, class_weight="balanced", random_state=RANDOM_STATE)),
    ])
    payload_pipe.fit(df.iloc[tr_i]["decoded_text"], df.iloc[tr_i]["label"])
    val_p = binary_metrics(
        df.iloc[va_i]["label"],
        payload_pipe.predict(df.iloc[va_i]["decoded_text"]),
        payload_pipe.predict_proba(df.iloc[va_i]["decoded_text"])[:, 1],
    )
    test_p = binary_metrics(
        df.iloc[te_i]["label"],
        payload_pipe.predict(df.iloc[te_i]["decoded_text"]),
        payload_pipe.predict_proba(df.iloc[te_i]["decoded_text"])[:, 1],
    )

    # 2. Image-only visual QR model (263 features -> HistGradientBoosting)
    img_pipe = Pipeline([
        ("sc", StandardScaler()),
        ("clf", HistGradientBoostingClassifier(random_state=RANDOM_STATE)),
    ])
    img_pipe.fit(X_img[tr_i], df.iloc[tr_i]["label"])
    val_img = binary_metrics(
        df.iloc[va_i]["label"],
        img_pipe.predict(X_img[va_i]),
        img_pipe.predict_proba(X_img[va_i])[:, 1],
    )
    test_img = binary_metrics(
        df.iloc[te_i]["label"],
        img_pipe.predict(X_img[te_i]),
        img_pipe.predict_proba(X_img[te_i])[:, 1],
    )

    joblib.dump(payload_pipe, models_dir / "quishing_payload_model.joblib")
    joblib.dump(img_pipe, models_dir / "quishing_image_model.joblib")

    return {
        "dataset": "ikhwanulahsan/qr-code-quishing-200k",
        "total_archive_images": 200000,
        "sampled_decoded_rows": int(len(df_raw)),
        "deduped_rows": int(len(df)),
        "label_counts": df["label"].value_counts().to_dict(),
        "split_sizes": {"train": int(len(tr_i)), "val": int(len(va_i)), "test": int(len(te_i))},
        "group_overlap_count": group_overlap,
        "payload_model": {
            "val_metrics": val_p,
            "test_metrics": test_p,
        },
        "image_model": {
            "feature_count": int(X_img.shape[1]),
            "val_metrics": val_img,
            "test_metrics": test_img,
        },
        "caveat": (
            "Trained on a deterministic 20,000-image stratified subset (10k benign + 10k malicious) "
            "decoded via zxingcpp and split by registrable domain via GroupShuffleSplit."
        ),
    }


if __name__ == "__main__":
    print(json.dumps(train_quishing_models(), indent=2))
