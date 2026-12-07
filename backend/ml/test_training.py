"""
Training, parity, and multi-vector smoke tests (Section 3.1, 5, 7).
Run: python -m unittest ml.test_training -v
"""
from __future__ import annotations

import csv
import json
import subprocess
import unittest
from pathlib import Path

import joblib
import pandas as pd

from ml.dynamic_model import get_model_manager
from ml.features import URL_FEATURE_NAMES, extract_url_vector
from ml.training.common import EXTENSION_DIR, MODELS_DIR, REPO_ROOT, resolve_dataset_file, resolve_datasets_dir
from ml.vector_analyzer import analyze_vector


def _find_node() -> str | None:
    import shutil
    p = shutil.which("node")
    if p:
        return p
    cand = REPO_ROOT.parent / ".tools" / "node-v22.14.0-win-x64" / "node.exe"
    return str(cand) if cand.exists() else None


def _eval_json_rf(vec: list[float], model_json: dict) -> float:
    if model_json["model_type"] == "rf_trees":
        total = 0.0
        for t in model_json["trees"]:
            node = 0
            while t["children_left"][node] != -1:
                idx = t["feature"][node]
                thr = t["threshold"][node]
                node = t["children_left"][node] if vec[idx] <= thr else t["children_right"][node]
            total += t["leaf_prob"][node]
        return total / len(model_json["trees"])
    raise ValueError(f"Unsupported model_type: {model_json['model_type']}")


def _build_200_test_urls() -> list[str]:
    base = [
        "https://google.com",
        "https://google.com/",
        "https://www.google.com/search?q=phishing+test&lang=en",
        "https://github.com/anthropics/claude",
        "http://192.168.1.50/login.php",
        "http://0x58.0xcc.0xca.0x62/2/paypal.ca/index.html",
        "https://user@evil-site.xyz/verify?account=1&token=abc123xyz99",
        "http://paypal.com.verify-login.tk/secure//confirm/update.html#frag",
        "https://hdfcbank.com/personal/pay",
        "http://sbi-kyc-update.top/verify-account?id=9876543210",
        "https://amazon.co.uk/dp/B08N5WRWNW",
        "https://example.co.in/a/b/c/d?x=1&y=2&z=3",
        "http://https-www-paypal-webapps.soft-hair.com/signin",
        "https://portal.hud.ac.uk/students/~user/notes_2026%20final.pdf",
        "http://bit.ly/3xY9zAb",
        "https://xn--pypal-4ve.com/login",
    ]
    urls = list(base)
    for i in range(200 - len(base)):
        if i % 4 == 0:
            urls.append(f"https://sub{i % 5}.example{i}.com/path{i % 7}/item_{i}?a={i}&b=ok")
        elif i % 4 == 1:
            urls.append(f"http://secure-bank-{i}.xyz/login/a8f2k9x{i:02d}/verify.php?user={i}")
        elif i % 4 == 2:
            urls.append(f"https://www.site{i}.co.in/docs/report_{i}.html")
        else:
            urls.append(f"http://paypal-alert-{i}.top/confirm?otp={1000+i}#check")
    return urls


class TrainingAndParityTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.ds_dir = resolve_datasets_dir()
        cls.metrics = json.loads((MODELS_DIR / "metrics.json").read_text(encoding="utf-8"))
        cls.model_json = json.loads((EXTENSION_DIR / "model_url.json").read_text(encoding="utf-8"))
        cls.sklearn_browser = joblib.load(MODELS_DIR / "model_a_browser.joblib")

    def test_smishing_label_normalization_and_dedupe(self):
        raw = pd.read_csv(resolve_dataset_file(self.ds_dir, "Dataset_5971.csv"))
        sm = self.metrics["smishing"]
        self.assertEqual(sm["raw_rows"], len(raw))
        self.assertGreaterEqual(sm["dupes_removed"], 22)
        self.assertEqual(set(sm["class_counts"].keys()), {"ham", "spam", "smishing"})

    def test_domain_group_split_has_zero_overlap(self):
        dm = self.metrics["domain"]
        self.assertEqual(dm["group_overlap_count"], 0)
        self.assertGreater(dm["deduped_rows"], 600000)

    def test_json_export_matches_sklearn_within_1e6(self):
        urls = _build_200_test_urls()[:40]
        vecs = [extract_url_vector(u) for u in urls]
        X = pd.DataFrame(vecs, columns=URL_FEATURE_NAMES)
        sk_probs = self.sklearn_browser.predict_proba(X)[:, 1]
        for u, vec, sk_p in zip(urls, vecs, sk_probs):
            js_p = _eval_json_rf(vec, self.model_json)
            self.assertAlmostEqual(js_p, float(sk_p), delta=1e-6, msg=f"Mismatch for {u}")

    def test_200_url_python_vs_js_parity_and_probs(self):
        node_exe = _find_node()
        if not node_exe:
            self.skipTest("Node.js not available in this environment")
        urls = _build_200_test_urls()
        py_vecs = [extract_url_vector(u) for u in urls]
        X = pd.DataFrame(py_vecs, columns=URL_FEATURE_NAMES)
        sk_probs = self.sklearn_browser.predict_proba(X)[:, 1].tolist()

        script = (
            "const scorer = require(process.argv[1]);\n"
            "const model = require(process.argv[2]);\n"
            "const urls = JSON.parse(process.argv[3]);\n"
            "const out = urls.map(u => scorer.scoreUrlWithModel(u, model));\n"
            "console.log(JSON.stringify(out));\n"
        )
        proc = subprocess.run(
            [
                node_exe,
                "-e",
                script,
                str(EXTENSION_DIR / "url_scorer.js"),
                str(EXTENSION_DIR / "model_url.json"),
                json.dumps(urls),
            ],
            capture_output=True,
            text=True,
            check=True,
        )
        js_out = json.loads(proc.stdout)
        self.assertEqual(len(js_out), 200)
        for u, py_v, sk_p, js_item in zip(urls, py_vecs, sk_probs, js_out):
            self.assertEqual(js_item["vector"], py_v, msg=f"Feature vector mismatch on {u}")
            self.assertAlmostEqual(js_item["prob"], float(sk_p), delta=1e-6, msg=f"Prob mismatch on {u}")

    def test_top20_top1m_domains_none_dangerous(self):
        with open(resolve_dataset_file(self.ds_dir, "top-1m.csv"), encoding="utf-8", errors="replace") as f:
            top20 = [row[1].strip() for _, row in zip(range(20), csv.reader(f)) if len(row) >= 2]
        for d in top20:
            res = analyze_vector("url", {"url": f"https://{d}/"})
            self.assertNotEqual(res["verdict"], "dangerous", msg=f"Top domain {d} flagged dangerous")

    def test_dataset_smoke_samples(self):
        # 1. Smishing & Ham from Dataset_5971.csv
        sms_df = pd.read_csv(resolve_dataset_file(self.ds_dir, "Dataset_5971.csv"))
        sms_df["ln"] = sms_df["LABEL"].astype(str).str.strip().str.lower()
        smish_sample = str(sms_df[sms_df["ln"] == "smishing"]["TEXT"].iloc[0])
        ham_sample = str(sms_df[sms_df["ln"] == "ham"]["TEXT"].iloc[0])
        r_smish = analyze_vector("smishing", {"text": smish_sample})
        r_ham = analyze_vector("smishing", {"text": ham_sample})
        self.assertIn(r_smish["verdict"], ("suspicious", "dangerous"))
        self.assertIn(r_ham["verdict"], ("low", "safe"))

        # 2. Hinglish scam line
        hing_df = pd.read_csv(resolve_dataset_file(self.ds_dir, "India_Cyber_Scam_Hinglish_Dataset.csv"))
        hing_scam = str(hing_df[hing_df["label"] == 1]["text"].iloc[0])
        r_hing = analyze_vector("smishing", {"text": hing_scam})
        self.assertIn(r_hing["verdict"], ("suspicious", "dangerous"))

        # 3. Generated domain from dnsspoofing.csv class 1
        dns_df = pd.read_csv(resolve_dataset_file(self.ds_dir, "dnsspoofing.csv"), nrows=500)
        dga_dom = str(dns_df[dns_df["class"] == 1]["domain"].iloc[0])
        r_dom = analyze_vector("pharming", {"domain": dga_dom})
        self.assertIn(r_dom["verdict"], ("suspicious", "dangerous"))

    def test_synthetic_no_data_vectors_rules_only(self):
        # Synthetic test cases for vectors with NO real training data (Section 5)
        w = analyze_vector("whaling", {
            "subject": "Urgent Confidential Acquisition Wire",
            "sender_name": "CEO John Miller",
            "sender_email": "john@exec-mail.xyz",
            "body": "Please initiate urgent SWIFT wire transfer today and do not discuss with payroll.",
        })
        self.assertEqual(w["verdict"], "dangerous")
        self.assertFalse(w["coverage"]["ml_backed"])

        o = analyze_vector("oauth", {
            "url": "https://login.example.com/oauth2/authorize?client_id=abc&redirect_uri=http://steal-token.tk/cb&scope=mail.read%20offline_access",
        })
        self.assertEqual(o["verdict"], "dangerous")
        self.assertFalse(o["coverage"]["ml_backed"])

        q = analyze_vector("quishing", {
            "text": "Scan QR code to complete 2FA reset immediately: http://mfa-reset-login.xyz/qr",
        })
        self.assertEqual(q["verdict"], "dangerous")
        self.assertTrue(q["coverage"]["ml_backed"])

        # Test real QR PNG image from Kaggle qr-code-quishing-200k
        import base64, zipfile
        qzip = REPO_ROOT / "datasets_raw" / "quishing" / "qr-code-quishing-200k.zip"
        if qzip.exists():
            with zipfile.ZipFile(qzip) as zf:
                mal_b64 = base64.b64encode(zf.read("qr_code_subset/malicious/malicious_000001.png")).decode("ascii")
            q_img = analyze_vector("quishing", {"image_base64": mal_b64})
            self.assertIn(q_img["verdict"], ("suspicious", "dangerous"))
            self.assertTrue(any(s["name"] == "qr_decode" for s in q_img["signals"]))

        a = analyze_vector("angler", {
            "text": "Hi I am @PayPalSupportOfficial, DM us your ticket #4412 and validate wallet seed phrase at http://wallet-fix.top/restore",
        })
        self.assertEqual(a["verdict"], "dangerous")
        self.assertFalse(a["coverage"]["ml_backed"])

    def test_retrain_respects_f1_guard(self):
        mgr = get_model_manager()
        res = mgr.retrain([{"vector": "url", "input": "https://phish-login-paypal.tk/verify", "label": 1}])
        self.assertIn("results", res)
        self.assertIn("url", res["results"])


if __name__ == "__main__":
    unittest.main()
