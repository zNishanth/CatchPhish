"""
Run the full CatchPhish training & evaluation pipeline:
  python -m ml.training.train_all
Writes:
  - backend/ml/models/*.joblib
  - backend/ml/models/hybrid_ensemble.joblib
  - backend/ml/models/metrics.json
  - extension/model_url.json, extension/allowlist_top5k.json
  - frontend/src/lib/model_url.json, frontend/src/lib/metrics_snapshot.json
  - backend/ml/data/processed/* (teacher datasets, inventory, dictionary, comparison, dataset card)
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict

import joblib

from ml.training.build_processed_datasets import generate_processed_artifacts
from ml.training.common import (
    FRONTEND_LIB_DIR,
    MODELS_DIR,
    RANDOM_STATE,
    resolve_datasets_dir,
)
from ml.training.train_domain import train_domain_model
from ml.training.train_quishing import resolve_quishing_zip, train_quishing_models
from ml.training.train_scam_call import train_scam_call_models
from ml.training.train_smishing import train_smishing_model
from ml.training.train_website import train_website_models
from ml.training.validate_email import validate_email_dataset

COVERAGE_MATRIX = [
    {"vector": "url", "real_data": "Yes (Phishing_Legitimate_full.csv)", "approach": "Model A (26 URL) + Model B (48 deep) + Rules", "ml_trained": True},
    {"vector": "smishing", "real_data": "Yes (Dataset_5971.csv)", "approach": "Calibrated TF-IDF Linear + Rules + Call-Scam signal", "ml_trained": True},
    {"vector": "vishing_signal", "real_data": "Synthetic/LLM (Hinglish + English)", "approach": "Secondary 'scam call script pattern' signal", "ml_trained": True},
    {"vector": "pharming", "real_data": "Partial (dnsspoofing.csv + top-1m.csv)", "approach": "Generated/tunneling domain model + Homograph/Punycode/Deep DNS rules", "ml_trained": True},
    {"vector": "quishing", "real_data": "Yes (Kaggle ikhwanulahsan/qr-code-quishing-200k)", "approach": "Decoded-URL ML + QR Image (263-feat) ML + Rules", "ml_trained": True},
    {"vector": "email", "real_data": "Tiny (200 emails)", "approach": "Rules primary + Tiny TF-IDF secondary signal", "ml_trained": False},
    {"vector": "bec", "real_data": "Tiny (2 rows in 200 emails)", "approach": "Rules primary + Email TF-IDF secondary", "ml_trained": False},
    {"vector": "clone", "real_data": "Tiny (200 emails)", "approach": "Rules primary", "ml_trained": False},
    {"vector": "bulk", "real_data": "Tiny (200 emails)", "approach": "Rules primary", "ml_trained": False},
    {"vector": "whaling", "real_data": "None", "approach": "Rules only (synthetic tests)", "ml_trained": False},
    {"vector": "oauth", "real_data": "None", "approach": "Rules only (synthetic tests)", "ml_trained": False},
    {"vector": "angler", "real_data": "None", "approach": "Rules only (synthetic tests)", "ml_trained": False},
]


def train_all(datasets_dir: Path | None = None, models_dir: Path = MODELS_DIR) -> Dict[str, Any]:
    ds_dir = datasets_dir or resolve_datasets_dir()
    models_dir.mkdir(parents=True, exist_ok=True)

    print("[1/6] Training Website Phishing Models (Model A 26 + Model B 48)...")
    website_res = train_website_models(ds_dir, models_dir)

    print("[2/6] Training Smishing Model (Dataset_5971.csv)...")
    smishing_res = train_smishing_model(ds_dir, models_dir)

    print("[3/6] Training Scam-Call Text Models (Hinglish + English + Cross-set)...")
    scam_call_res = train_scam_call_models(ds_dir, models_dir)

    print("[4/6] Training Domain Model (dnsspoofing.csv + top-1m.csv)...")
    domain_res = train_domain_model(ds_dir, models_dir)

    print("[5/7] Validating Email Rules & Tiny TF-IDF (200 emails)...")
    email_res = validate_email_dataset(ds_dir, models_dir)

    print("[6/7] Training Quishing Models (Kaggle qr-code-quishing-200k)...")
    quishing_res: Dict[str, Any] = {}
    try:
        resolve_quishing_zip()
        quishing_res = train_quishing_models(models_dir)
    except FileNotFoundError as exc:
        quishing_res = {"skipped": str(exc)}

    metrics: Dict[str, Any] = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "random_state": RANDOM_STATE,
        "model_a": website_res["model_a"],
        "model_b": website_res["model_b"],
        "smishing": smishing_res,
        "scam_call": scam_call_res,
        "domain": domain_res,
        "email": email_res,
        "quishing": quishing_res,
        "coverage_matrix": COVERAGE_MATRIX,
    }

    print("[7/7] Exporting Teacher Processed Datasets & Hybrid Ensemble Bundle...")
    processed_paths = generate_processed_artifacts(ds_dir, metrics)
    metrics["processed_artifacts"] = processed_paths

    # Save hybrid_ensemble.joblib pointing to/bundling all trained artifacts
    bundle = {
        "version": 2,
        "random_state": RANDOM_STATE,
        "model_a_url": joblib.load(models_dir / "model_a_url.joblib"),
        "model_a_browser": joblib.load(models_dir / "model_a_browser.joblib"),
        "model_b_full": joblib.load(models_dir / "model_b_full.joblib"),
        "smishing": joblib.load(models_dir / "smishing_model.joblib"),
        "scam_call": joblib.load(models_dir / "scam_call_model.joblib"),
        "domain": joblib.load(models_dir / "domain_model.joblib"),
        "email_secondary": joblib.load(models_dir / "email_tfidf_secondary.joblib"),
    }
    if (models_dir / "quishing_payload_model.joblib").exists():
        bundle["quishing_payload"] = joblib.load(models_dir / "quishing_payload_model.joblib")
    if (models_dir / "quishing_image_model.joblib").exists():
        bundle["quishing_image"] = joblib.load(models_dir / "quishing_image_model.joblib")
    joblib.dump(bundle, models_dir / "hybrid_ensemble.joblib")

    metrics_json = json.dumps(metrics, indent=2)
    (models_dir / "metrics.json").write_text(metrics_json, encoding="utf-8")
    FRONTEND_LIB_DIR.mkdir(parents=True, exist_ok=True)
    (FRONTEND_LIB_DIR / "metrics_snapshot.json").write_text(metrics_json, encoding="utf-8")

    return metrics


def _print_summary(m: Dict[str, Any]) -> None:
    print("\n=== CATCHPHISH TRAINING SUMMARY ===")
    ma = m["model_a"]["test_metrics"]
    mb = m["model_b"]["test_metrics"]
    print(f"Model A (26 URL, {m['model_a']['winner_name']}): Acc={ma['accuracy']} F1={ma['f1']} ROC-AUC={ma['roc_auc']} PR-AUC={ma['pr_auc']} (n={ma['support']})")
    ba = m["model_a"]["browser_export_test_metrics"]
    print(f"Model A Browser Export ({m['model_a']['browser_export_type']}): Acc={ba['accuracy']} F1={ba['f1']} ROC-AUC={ba['roc_auc']}")
    print(f"Model B (48 Full, {m['model_b']['winner_name']}): Acc={mb['accuracy']} F1={mb['f1']} ROC-AUC={mb['roc_auc']} PR-AUC={mb['pr_auc']} (n={mb['support']})")
    sm = m["smishing"]["test_metrics"]
    print(f"Smishing (Dataset_5971, deduped={m['smishing']['deduped_rows']}): Acc={sm['accuracy']} MacroF1={sm['macro_f1']} SmishingRecall={sm['per_class']['smishing']['recall']} SmishingF1={sm['per_class']['smishing']['f1-score']}")
    sc = m["scam_call"]
    print(f"Scam-Call Hinglish: Acc={sc['hinglish']['test_metrics']['accuracy']} F1={sc['hinglish']['test_metrics']['f1']}")
    print(f"Scam-Call English : Acc={sc['english_conversations']['test_metrics']['accuracy']} F1={sc['english_conversations']['test_metrics']['f1']}")
    print(f"Cross-set H->E F1={sc['cross_set_transfer']['train_hinglish_test_english']['f1']}, E->H F1={sc['cross_set_transfer']['train_english_test_hinglish']['f1']}")
    dm = m["domain"]
    print(f"Domain (with suffix): Acc={dm['test_with_suffix']['accuracy']} MacroF1={dm['test_with_suffix']['macro_f1']} | Top20k FPR={dm['top20k_sanity_set']['false_positive_rate']}")
    print(f"Domain (no suffix)  : Acc={dm['test_without_suffix']['accuracy']} MacroF1={dm['test_without_suffix']['macro_f1']} | GroupOverlap={dm['group_overlap_count']}")
    em = m["email"]
    print(f"Email Rules (n={em['rows']}): Acc={em['rule_validation']['accuracy']} Prec={em['rule_validation']['precision']} Rec={em['rule_validation']['recall']} F1={em['rule_validation']['f1']}")
    qm = m.get("quishing", {})
    if "payload_model" in qm:
        qp = qm["payload_model"]["test_metrics"]
        qi = qm["image_model"]["test_metrics"]
        print(f"Quishing Payload (n={qp['support']}, overlap={qm['group_overlap_count']}): Acc={qp['accuracy']} F1={qp['f1']} ROC-AUC={qp['roc_auc']}")
        print(f"Quishing Image   (n={qi['support']}, 263 feats): Acc={qi['accuracy']} F1={qi['f1']} ROC-AUC={qi['roc_auc']}")


if __name__ == "__main__":
    summary = train_all()
    _print_summary(summary)
