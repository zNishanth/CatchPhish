"""
Dynamic ML Model Manager (Section 3.6) for CatchPhish.

- `get_model_manager()` returns a singleton that loads the trained models from
  `backend/ml/models/hybrid_ensemble.joblib` (and per-model files + metrics.json).
- If models are not yet on disk, `bootstrap()` builds lightweight models from a
  deterministic subsample of the supplied CSVs in under 5 seconds so Django never crashes.
- `retrain(feedback_samples)` accepts labeled feedback samples and ONLY swaps in a
  new model if held-out validation F1 does not drop.
"""
from __future__ import annotations

import json
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import joblib
import numpy as np
import pandas as pd
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import f1_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline

from ml.features import (
    ALL_48_FEATURE_NAMES,
    URL_FEATURE_NAMES,
    extract_full_48_features,
    extract_url_vector,
    registrable_domain,
)
from ml.training.common import (
    MODELS_DIR,
    RANDOM_STATE,
    resolve_dataset_file,
    resolve_datasets_dir,
)

_LOCK = threading.Lock()
_MANAGER: Optional["ModelManager"] = None


class ModelManager:
    def __init__(self, models_dir: Path = MODELS_DIR) -> None:
        self.models_dir = Path(models_dir)
        self.bundle: Dict[str, Any] = {}
        self.metrics: Dict[str, Any] = {}
        self.allowlist_top5k: set[str] = set()
        self.top500_brands: List[str] = []
        self.bootstrapped: bool = False
        self._load_or_bootstrap()

    def _load_or_bootstrap(self) -> None:
        bundle_path = self.models_dir / "hybrid_ensemble.joblib"
        metrics_path = self.models_dir / "metrics.json"
        allow_path = self.models_dir / "allowlist_top5k.json"
        brands_path = self.models_dir / "top500_brands.json"

        if allow_path.exists():
            self.allowlist_top5k = set(json.loads(allow_path.read_text(encoding="utf-8")))
        if brands_path.exists():
            self.top500_brands = list(json.loads(brands_path.read_text(encoding="utf-8")))
        if metrics_path.exists():
            self.metrics = json.loads(metrics_path.read_text(encoding="utf-8"))

        if bundle_path.exists():
            self.bundle = joblib.load(bundle_path)
            self.bootstrapped = False
            return

        self.bootstrap()

    def bootstrap(self, max_rows: int = 1200) -> Dict[str, Any]:
        """Deterministic <5s subsample bootstrap from supplied CSVs if full training hasn't run."""
        t0 = time.perf_counter()
        self.models_dir.mkdir(parents=True, exist_ok=True)
        try:
            ds_dir = resolve_datasets_dir()
        except FileNotFoundError:
            self.bundle = {}
            self.bootstrapped = True
            return {"status": "no_datasets", "seconds": round(time.perf_counter() - t0, 3)}

        # Website Model A + B subsample
        df_web = pd.read_csv(resolve_dataset_file(ds_dir, "Phishing_Legitimate_full.csv")).sample(
            n=min(max_rows, 10000), random_state=RANDOM_STATE
        )
        m_a = LogisticRegression(max_iter=500, random_state=RANDOM_STATE).fit(
            df_web[URL_FEATURE_NAMES], df_web["CLASS_LABEL"]
        )
        m_b = LogisticRegression(max_iter=500, random_state=RANDOM_STATE).fit(
            df_web[ALL_48_FEATURE_NAMES], df_web["CLASS_LABEL"]
        )

        # Smishing subsample
        df_sms = pd.read_csv(resolve_dataset_file(ds_dir, "Dataset_5971.csv"))
        df_sms["label_norm"] = df_sms["LABEL"].astype(str).str.strip().str.lower()
        df_sms = df_sms.drop_duplicates(subset=["TEXT"]).sample(
            n=min(max_rows, len(df_sms)), random_state=RANDOM_STATE
        )
        m_sms = Pipeline([
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), max_features=3000)),
            ("clf", LogisticRegression(max_iter=400, class_weight="balanced", random_state=RANDOM_STATE)),
        ]).fit(df_sms["TEXT"].astype(str), df_sms["label_norm"])

        # Scam call subsample
        df_hing = pd.read_csv(resolve_dataset_file(ds_dir, "India_Cyber_Scam_Hinglish_Dataset.csv")).sample(
            n=min(max_rows, 10000), random_state=RANDOM_STATE
        )
        m_call = Pipeline([
            ("tfidf", TfidfVectorizer(ngram_range=(1, 2), max_features=3000)),
            ("clf", LogisticRegression(max_iter=400, random_state=RANDOM_STATE)),
        ]).fit(df_hing["text"].astype(str), df_hing["label"].astype(int))

        # Domain subsample
        df_dom = pd.read_csv(resolve_dataset_file(ds_dir, "dnsspoofing.csv"), nrows=50000).sample(
            n=min(max_rows, 50000), random_state=RANDOM_STATE
        )
        m_dom = Pipeline([
            ("tfidf", TfidfVectorizer(analyzer="char_wb", ngram_range=(2, 3), max_features=2000)),
            ("clf", LogisticRegression(max_iter=400, class_weight="balanced", random_state=RANDOM_STATE)),
        ]).fit(df_dom["domain"].astype(str).str.lower(), df_dom["class"].astype(int))

        self.bundle = {
            "version": 1,
            "bootstrapped": True,
            "model_a_url": m_a,
            "model_a_browser": m_a,
            "model_b_full": m_b,
            "smishing": m_sms,
            "scam_call": m_call,
            "domain": m_dom,
        }
        self.bootstrapped = True
        return {"status": "bootstrapped", "seconds": round(time.perf_counter() - t0, 3)}

    def is_allowlisted_domain(self, host: str) -> bool:
        h = (host or "").strip().lower()
        if not h:
            return False
        reg = registrable_domain(h)
        return h in self.allowlist_top5k or reg in self.allowlist_top5k

    def score_url_fast(self, url: str) -> Dict[str, Any]:
        model = self.bundle.get("model_a_browser") or self.bundle.get("model_a_url")
        if model is None:
            return {"available": False, "phishing_probability": 0.0}
        vec = extract_url_vector(url)
        X = pd.DataFrame([vec], columns=URL_FEATURE_NAMES)
        proba = model.predict_proba(X)[0]
        classes = list(model.classes_)
        p_phish = float(proba[classes.index(1)]) if 1 in classes else float(proba[-1])
        return {
            "available": True,
            "phishing_probability": round(p_phish, 4),
            "features": dict(zip(URL_FEATURE_NAMES, vec)),
        }

    def score_url_deep(self, url: str, html_text: Optional[str], fetch_ok: bool) -> Dict[str, Any]:
        model = self.bundle.get("model_b_full")
        if model is None:
            return {"available": False, "phishing_probability": 0.0, "features": {}}
        feats = extract_full_48_features(url, html_text=html_text, fetch_ok=fetch_ok)
        X = pd.DataFrame([[feats[c] for c in ALL_48_FEATURE_NAMES]], columns=ALL_48_FEATURE_NAMES)
        proba = model.predict_proba(X)[0]
        classes = list(model.classes_)
        p_phish = float(proba[classes.index(1)]) if 1 in classes else float(proba[-1])
        return {
            "available": True,
            "phishing_probability": round(p_phish, 4),
            "features": feats,
        }

    def score_smishing(self, text: str) -> Dict[str, Any]:
        model = self.bundle.get("smishing")
        if model is None:
            return {"available": False, "predicted_class": "unknown", "smishing_prob": 0.0}
        proba = model.predict_proba([text])[0]
        classes = [str(c) for c in model.classes_]
        probs = {c: round(float(p), 4) for c, p in zip(classes, proba)}
        pred = classes[int(np.argmax(proba))]
        return {
            "available": True,
            "predicted_class": pred,
            "probs": probs,
            "smishing_prob": probs.get("smishing", 0.0),
        }

    def score_scam_call(self, text: str) -> Dict[str, Any]:
        model = self.bundle.get("scam_call")
        if model is None:
            return {"available": False, "scam_prob": 0.0}
        proba = model.predict_proba([text])[0]
        classes = list(model.classes_)
        p_scam = float(proba[classes.index(1)]) if 1 in classes else float(proba[-1])
        return {"available": True, "scam_prob": round(p_scam, 4)}

    def score_domain(self, domain: str) -> Dict[str, Any]:
        model = self.bundle.get("domain")
        if model is None:
            return {"available": False, "predicted_class": 0, "class_name": "normal", "suspicious_prob": 0.0}
        d = (domain or "").strip().lower().rstrip(".")
        proba = model.predict_proba([d])[0]
        classes = [int(c) for c in model.classes_]
        probs = {c: round(float(p), 4) for c, p in zip(classes, proba)}
        pred = classes[int(np.argmax(proba))]
        names = {0: "normal", 1: "generated_dga", 2: "tunneling"}
        susp_prob = round(probs.get(1, 0.0) + probs.get(2, 0.0), 4)
        return {
            "available": True,
            "predicted_class": pred,
            "class_name": names.get(pred, "unknown"),
            "probs": probs,
            "suspicious_prob": susp_prob,
        }

    def score_email_secondary(self, text: str) -> Dict[str, Any]:
        model = self.bundle.get("email_secondary")
        if model is None:
            return {"available": False, "phishing_prob": 0.0}
        proba = model.predict_proba([text])[0]
        classes = list(model.classes_)
        p_phish = float(proba[classes.index(1)]) if 1 in classes else float(proba[-1])
        return {"available": True, "phishing_probability": round(p_phish, 4)}

    def score_quishing_payload(self, text: str) -> Dict[str, Any]:
        model = self.bundle.get("quishing_payload")
        if model is None:
            return {"available": False, "phishing_prob": 0.0}
        proba = model.predict_proba([text])[0]
        classes = list(model.classes_)
        p_phish = float(proba[classes.index(1)]) if 1 in classes else float(proba[-1])
        return {"available": True, "phishing_prob": round(p_phish, 4)}

    def score_quishing_image(self, image_bytes: bytes) -> Dict[str, Any]:
        import io
        from PIL import Image
        from ml.training.train_quishing import extract_qr_image_features
        im = Image.open(io.BytesIO(image_bytes))
        decoded = ""
        try:
            import zxingcpp
            res = zxingcpp.read_barcodes(im.convert("L"))
            if res:
                decoded = res[0].text.strip()
        except Exception:
            pass
        img_model = self.bundle.get("quishing_image")
        p_img = 0.0
        img_avail = img_model is not None
        if img_avail:
            fvec = extract_qr_image_features(im).reshape(1, -1)
            proba = img_model.predict_proba(fvec)[0]
            classes = list(img_model.classes_)
            p_img = float(proba[classes.index(1)]) if 1 in classes else float(proba[-1])
        return {
            "available": img_avail,
            "decoded_text": decoded,
            "image_phish_prob": round(p_img, 4),
        }

    def retrain(self, feedback_samples: List[Dict[str, Any]]) -> Dict[str, Any]:
        """
        Accept labeled feedback samples:
          [{"vector": "url"|"smishing", "input": "...", "label": 1|0|"smishing"|"ham"|"spam"}, ...]
        Only swaps in the updated model if validation F1 does not drop.
        """
        if not feedback_samples:
            return {"swapped": False, "reason": "No feedback samples provided."}

        ds_dir = resolve_datasets_dir()
        url_fb = [s for s in feedback_samples if s.get("vector") == "url"]
        sms_fb = [s for s in feedback_samples if s.get("vector") == "smishing"]
        results: Dict[str, Any] = {}

        if url_fb:
            df = pd.read_csv(resolve_dataset_file(ds_dir, "Phishing_Legitimate_full.csv"))
            X = df[URL_FEATURE_NAMES].copy()
            y = df["CLASS_LABEL"].astype(int).copy()
            X_tr, X_val, y_tr, y_val = train_test_split(
                X, y, test_size=0.20, stratify=y, random_state=RANDOM_STATE
            )
            cur = self.bundle.get("model_a_browser") or self.bundle.get("model_a_url")
            prev_f1 = float(f1_score(y_val, cur.predict(X_val), zero_division=0)) if cur is not None else 0.0

            fb_X = pd.DataFrame([extract_url_vector(str(s["input"])) for s in url_fb], columns=URL_FEATURE_NAMES)
            fb_y = pd.Series([1 if int(s["label"]) == 1 else 0 for s in url_fb])
            cand = LogisticRegression(max_iter=1000, random_state=RANDOM_STATE)
            if cur is not None and hasattr(cur, "get_params"):
                from sklearn.base import clone
                cand = clone(cur)
            cand.fit(pd.concat([X_tr, fb_X], ignore_index=True), pd.concat([y_tr, fb_y], ignore_index=True))
            new_f1 = float(f1_score(y_val, cand.predict(X_val), zero_division=0))
            swapped = new_f1 >= prev_f1 - 1e-6
            if swapped:
                self.bundle["model_a_browser"] = cand
                joblib.dump(cand, self.models_dir / "model_a_browser.joblib")
                joblib.dump(self.bundle, self.models_dir / "hybrid_ensemble.joblib")
            results["url"] = {"prev_val_f1": round(prev_f1, 4), "new_val_f1": round(new_f1, 4), "swapped": swapped}

        if sms_fb:
            raw = pd.read_csv(resolve_dataset_file(ds_dir, "Dataset_5971.csv"))
            raw["label_norm"] = raw["LABEL"].astype(str).str.strip().str.lower()
            raw = raw.drop_duplicates(subset=["TEXT"], keep="first")
            X_tr, X_val, y_tr, y_val = train_test_split(
                raw["TEXT"].astype(str), raw["label_norm"], test_size=0.20, stratify=raw["label_norm"], random_state=RANDOM_STATE
            )
            cur = self.bundle.get("smishing")
            prev_f1 = float(f1_score(y_val, cur.predict(X_val), average="macro", zero_division=0)) if cur is not None else 0.0
            fb_texts = pd.Series([str(s["input"]) for s in sms_fb])
            fb_labels = pd.Series([str(s["label"]).strip().lower() for s in sms_fb])
            from sklearn.base import clone
            cand = clone(cur) if cur is not None else Pipeline([
                ("tfidf", TfidfVectorizer(ngram_range=(1, 2), max_features=8000)),
                ("clf", LogisticRegression(max_iter=800, class_weight="balanced", random_state=RANDOM_STATE)),
            ])
            cand.fit(pd.concat([X_tr, fb_texts], ignore_index=True), pd.concat([y_tr, fb_labels], ignore_index=True))
            new_f1 = float(f1_score(y_val, cand.predict(X_val), average="macro", zero_division=0))
            swapped = new_f1 >= prev_f1 - 1e-6
            if swapped:
                self.bundle["smishing"] = cand
                joblib.dump(cand, self.models_dir / "smishing_model.joblib")
                joblib.dump(self.bundle, self.models_dir / "hybrid_ensemble.joblib")
            results["smishing"] = {"prev_val_f1": round(prev_f1, 4), "new_val_f1": round(new_f1, 4), "swapped": swapped}

        if not results:
            return {"swapped": False, "reason": "Supported feedback vectors: 'url', 'smishing'."}
        any_swapped = any(v["swapped"] for v in results.values())
        return {"swapped": any_swapped, "results": results}


def get_model_manager() -> ModelManager:
    global _MANAGER
    with _LOCK:
        if _MANAGER is None:
            _MANAGER = ModelManager()
        return _MANAGER
