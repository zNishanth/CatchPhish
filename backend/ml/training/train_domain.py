"""
Domain lexical + char n-gram model (Section 3.4) trained on dnsspoofing.csv + top-1m.csv.

Caveat documented honestly:
  Despite the filename `dnsspoofing.csv`, inspection shows it contains domain names only:
    class 0 (236,072): normal domains (e.g. askforspecial.com, irepair.in)
    class 1 (383,072): random-looking / likely DGA domains (e.g. xujozlat.ru)
    class 2 (  1,559): long encoded subdomains / likely DNS tunneling (e.g. *.securitytesting.online)
  It does NOT contain DNS spoofing answers or packet/resolver records.

Leakage guard:
  Uses GroupShuffleSplit by registered domain/suffix after deduplication, and evaluates both
  with-suffix and suffix-stripped variants. Also checks FPR on 20,000 top-1m.csv domains.
"""
from __future__ import annotations

import csv
import json
import math
import re
from collections import Counter
from pathlib import Path
from typing import Any, Dict, Iterable, List

import joblib
import numpy as np
import pandas as pd
from scipy.sparse import csr_matrix, hstack
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import SGDClassifier
from sklearn.model_selection import GroupShuffleSplit
from sklearn.pipeline import FeatureUnion, Pipeline
from sklearn.preprocessing import StandardScaler

from ml.features import registrable_domain
from ml.training.common import (
    EXTENSION_DIR,
    MODELS_DIR,
    RANDOM_STATE,
    multiclass_metrics,
    resolve_dataset_file,
)

CLASS_NAMES = {0: "normal", 1: "generated_dga", 2: "tunneling"}
_CONSONANT_RUN_RE = re.compile(r"[bcdfghjklmnpqrstvwxyz]+", re.I)
_VOWELS = set("aeiou")


def _domain_lexical_row(domain: str) -> List[float]:
    d = (domain or "").strip().lower().rstrip(".")
    if not d:
        return [0.0] * 7
    labels = [p for p in d.split(".") if p]
    length = float(len(d))
    label_count = float(len(labels))
    longest_label = float(max((len(p) for p in labels), default=0))
    alnum = [c for c in d if c.isalnum()]
    n_alnum = len(alnum) or 1
    digit_ratio = sum(1 for c in d if c.isdigit()) / len(d)
    vowel_ratio = sum(1 for c in alnum if c in _VOWELS) / n_alnum
    counts = Counter(d)
    entropy = -sum((c / len(d)) * math.log2(c / len(d)) for c in counts.values())
    runs = _CONSONANT_RUN_RE.findall(d)
    max_cons_run = float(max((len(r) for r in runs), default=0))
    return [length, label_count, longest_label, digit_ratio, vowel_ratio, entropy, max_cons_run]


class DomainLexicalTransformer(BaseEstimator, TransformerMixin):
    """Extract 7 domain-lexical numeric features as a dense array."""

    def fit(self, X: Iterable[str], y: Any = None):
        return self

    def transform(self, X: Iterable[str]) -> np.ndarray:
        return np.asarray([_domain_lexical_row(d) for d in X], dtype=np.float32)


def _strip_suffix(domain: str) -> str:
    d = (domain or "").strip().lower().rstrip(".")
    reg = registrable_domain(d)
    if d == reg:
        # Remove TLD only so at least the SLD label remains
        parts = d.split(".")
        return ".".join(parts[:-1]) if len(parts) > 1 else d
    # Remove the registrable domain suffix to prevent memorizing e.g. securitytesting.online
    if d.endswith("." + reg):
        prefix = d[: -(len(reg) + 1)]
        return prefix or d
    return d


def _build_domain_pipeline() -> Pipeline:
    lex = Pipeline([
        ("extract", DomainLexicalTransformer()),
        ("scale", StandardScaler()),
    ])
    tfidf = TfidfVectorizer(
        analyzer="char_wb", ngram_range=(2, 3), max_features=6000, sublinear_tf=True, dtype=np.float32
    )
    feats = FeatureUnion([
        ("lex", lex),
        ("char_ngram", tfidf),
    ])
    clf = SGDClassifier(
        loss="log_loss",
        alpha=1e-4,
        class_weight="balanced",
        max_iter=100,
        tol=1e-3,
        random_state=RANDOM_STATE,
    )
    return Pipeline([("features", feats), ("clf", clf)])


def export_top1m_artifacts(datasets_dir: Path, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    top1m_path = resolve_dataset_file(datasets_dir, "top-1m.csv")
    top5k: List[str] = []
    top20k: List[str] = []
    brands: List[str] = []
    seen_brands = set()

    with open(top1m_path, "r", encoding="utf-8", errors="replace") as f:
        reader = csv.reader(f)
        for row in reader:
            if len(row) < 2:
                continue
            dom = row[1].strip().lower()
            if len(top20k) < 20000:
                top20k.append(dom)
            if len(top5k) < 5000:
                top5k.append(dom)
            if len(brands) < 500:
                label = dom.split(".")[0]
                if len(label) >= 4 and label.isalnum() and label not in seen_brands:
                    seen_brands.add(label)
                    brands.append(label)
            if len(top20k) >= 20000 and len(brands) >= 500:
                break

    models_dir.mkdir(parents=True, exist_ok=True)
    EXTENSION_DIR.mkdir(parents=True, exist_ok=True)
    (models_dir / "allowlist_top5k.json").write_text(json.dumps(top5k), encoding="utf-8")
    (EXTENSION_DIR / "allowlist_top5k.json").write_text(json.dumps(top5k), encoding="utf-8")
    (models_dir / "top500_brands.json").write_text(json.dumps(brands), encoding="utf-8")

    return {"top5k_count": len(top5k), "top500_brands_count": len(brands), "top20k": top20k}


def train_domain_model(datasets_dir: Path, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    models_dir.mkdir(parents=True, exist_ok=True)
    top1m_info = export_top1m_artifacts(datasets_dir, models_dir)

    raw = pd.read_csv(resolve_dataset_file(datasets_dir, "dnsspoofing.csv"))
    raw_rows = int(len(raw))
    raw["domain"] = raw["domain"].astype(str).str.strip().str.lower()
    raw["class"] = raw["class"].astype(int)

    samples = {
        str(c): raw[raw["class"] == c]["domain"].head(5).tolist()
        for c in (0, 1, 2)
    }

    df = raw.drop_duplicates(subset=["domain"], keep="first").reset_index(drop=True)
    deduped_rows = int(len(df))
    df["group_key"] = df["domain"].map(registrable_domain)
    df["domain_nosuffix"] = df["domain"].map(_strip_suffix)

    # Leakage-guarded split by registered domain (70 / 15 / 15 approx via two GroupShuffleSplits)
    gss1 = GroupShuffleSplit(n_splits=1, test_size=0.30, random_state=RANDOM_STATE)
    tr_idx, tmp_idx = next(gss1.split(df["domain"], df["class"], groups=df["group_key"]))
    tmp_df = df.iloc[tmp_idx].reset_index(drop=True)
    gss2 = GroupShuffleSplit(n_splits=1, test_size=0.50, random_state=RANDOM_STATE)
    va_rel, te_rel = next(gss2.split(tmp_df["domain"], tmp_df["class"], groups=tmp_df["group_key"]))
    va_idx = tmp_idx[va_rel]
    te_idx = tmp_idx[te_rel]

    train_groups = set(df.iloc[tr_idx]["group_key"])
    test_groups = set(df.iloc[te_idx]["group_key"])
    group_overlap = len(train_groups & test_groups)

    # 1. With-suffix model (runtime model)
    model_with = _build_domain_pipeline()
    model_with.fit(df.iloc[tr_idx]["domain"], df.iloc[tr_idx]["class"])
    pred_with = model_with.predict(df.iloc[te_idx]["domain"])
    metrics_with = multiclass_metrics(df.iloc[te_idx]["class"], pred_with, labels=[0, 1, 2])

    # 2. Without-suffix model (leakage audit)
    model_nosuf = _build_domain_pipeline()
    model_nosuf.fit(df.iloc[tr_idx]["domain_nosuffix"], df.iloc[tr_idx]["class"])
    pred_nosuf = model_nosuf.predict(df.iloc[te_idx]["domain_nosuffix"])
    metrics_nosuf = multiclass_metrics(df.iloc[te_idx]["class"], pred_nosuf, labels=[0, 1, 2])

    # 3. Popular-domain sanity set: 20,000 top-1m.csv domains
    top20k = top1m_info["top20k"]
    top_preds = model_with.predict(top20k)
    flagged_gen = int((top_preds == 1).sum())
    flagged_tun = int((top_preds == 2).sum())
    flagged_any = flagged_gen + flagged_tun

    joblib.dump(model_with, models_dir / "domain_model.joblib")

    return {
        "raw_rows": raw_rows,
        "deduped_rows": deduped_rows,
        "class_counts": df["class"].value_counts().to_dict(),
        "class_names": CLASS_NAMES,
        "samples_per_class": samples,
        "split_sizes": {"train": len(tr_idx), "val": len(va_idx), "test": len(te_idx)},
        "group_overlap_count": group_overlap,
        "caveat": (
            "dnsspoofing.csv contains domain names only (0=normal, 1=generated/DGA, 2=tunneling), "
            "NOT DNS spoofing responses. Split via GroupShuffleSplit on registrable domain to prevent "
            "tunneling suffix leakage (e.g. securitytesting.online)."
        ),
        "test_with_suffix": metrics_with,
        "test_without_suffix": metrics_nosuf,
        "top20k_sanity_set": {
            "total": len(top20k),
            "flagged_generated_class1": flagged_gen,
            "flagged_tunneling_class2": flagged_tun,
            "flagged_total": flagged_any,
            "false_positive_rate": round(flagged_any / len(top20k), 4),
        },
        "top1m_exports": {
            "allowlist_top5k": top1m_info["top5k_count"],
            "top500_brands": top1m_info["top500_brands_count"],
        },
    }


if __name__ == "__main__":
    from ml.training.common import resolve_datasets_dir
    print(json.dumps(train_domain_model(resolve_datasets_dir()), indent=2))
