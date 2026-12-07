"""
ML predictor (DEEP scan). Loads the trained model once; exposes predict(url).

Model-agnostic: if the model was trained on a pandas DataFrame (as in the Colab notebook),
sklearn stores `feature_names_in_`. We extract all features and feed the model exactly the
columns it was trained on, in order. So you can retrain with fewer columns (e.g. dropping the
dead 'Web_Traffic') and nothing here needs to change.
"""
import logging
import os
import pickle
import warnings
from pathlib import Path

import numpy as np

from .feature_extraction import FEATURE_NAMES, extract_features_dict
from .features import ALL_48_FEATURE_NAMES, extract_full_48_features
from .safe_fetch import safe_get

logger = logging.getLogger(__name__)

MODEL_DIR = Path(__file__).parent / "models"
DEFAULT_MODEL_PATH = MODEL_DIR / "phishing_rf_model.pkl"
FALLBACK_MODEL_B_PATH = MODEL_DIR / "model_b_full.joblib"
_CACHED_MODEL = None


def _load_model():
    global _CACHED_MODEL
    if _CACHED_MODEL is not None:
        return _CACHED_MODEL

    env_path = os.getenv("PHISH_MODEL_PATH")
    if env_path:
        model_path = Path(env_path)
    elif DEFAULT_MODEL_PATH.exists():
        model_path = DEFAULT_MODEL_PATH
    elif FALLBACK_MODEL_B_PATH.exists():
        model_path = FALLBACK_MODEL_B_PATH
    else:
        model_path = DEFAULT_MODEL_PATH
    if not model_path.is_absolute():
        # .env paths are relative to backend/, not to whatever the cwd happens to be
        model_path = Path(__file__).resolve().parent.parent / model_path
    if not model_path.exists():
        raise FileNotFoundError(
            f"Model file not found at {model_path}. Run `python -m ml.training.train_all` or place the "
            ".pkl there. (Only pickles YOU trained — never load a .pkl from an untrusted source.)"
        )
    if model_path.suffix.lower() == ".joblib":
        from joblib import load as joblib_load
        _CACHED_MODEL = joblib_load(model_path)
    else:
        with open(model_path, "rb") as f:
            _CACHED_MODEL = pickle.load(f)  # noqa: S301 - trusted, self-trained artifact
    logger.info("Phishing model loaded from %s", model_path)
    return _CACHED_MODEL


def predict(url: str) -> dict:
    """
    Returns {"verdict": "Phishing"|"Legitimate"|"Unknown", "confidence": 0-1,
             "phishing_probability": 0-1, "features": {...}}
    """
    try:
        model = _load_model()
    except FileNotFoundError as e:
        logger.warning(str(e))
        return {"verdict": "Unknown", "confidence": 0.0, "features": {}, "error": str(e)}

    cols = list(getattr(model, "feature_names_in_", FEATURE_NAMES))
    if all(c in ALL_48_FEATURE_NAMES for c in cols) and any(c not in FEATURE_NAMES for c in cols):
        resp = safe_get(url, timeout=5.0)
        feats = extract_full_48_features(url, html_text=(resp.text if resp is not None else None), fetch_ok=(resp is not None))
    else:
        feats = extract_features_dict(url, network=True)
    missing = [c for c in cols if c not in feats]
    if missing:
        return {"verdict": "Unknown", "confidence": 0.0, "features": feats,
                "error": f"Model expects features this server cannot compute: {missing}"}

    X = np.array([[feats[c] for c in cols]])
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", UserWarning)  # ndarray vs trained-on-DataFrame names
        proba = model.predict_proba(X)[0]
    classes = list(model.classes_)
    # Label convention in the dataset: 1 = phishing, 0 = legitimate
    p_phish = float(proba[classes.index(1)]) if 1 in classes else 0.0
    verdict = "Phishing" if p_phish >= 0.5 else "Legitimate"
    return {
        "verdict": verdict,
        "confidence": round(p_phish if verdict == "Phishing" else 1 - p_phish, 4),
        "phishing_probability": round(p_phish, 4),
        "features": {c: feats[c] for c in cols},
    }
