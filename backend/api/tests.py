"""Run:  python manage.py test      (from backend/, venv active)"""
import json
import tempfile
import types
from io import StringIO
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from django.core.cache import cache
from django.core.management import call_command
from django.test import SimpleTestCase, TestCase, override_settings
from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase
from rest_framework.throttling import SimpleRateThrottle

from . import views
from .models import ReportedURL

User = get_user_model()


class ApiTests(APITestCase):
    def setUp(self):
        cache.clear()   # LocMemCache is process-wide: throttle counters + scan cache must not leak between tests
        self.user = User.objects.create_user(email="a@example.com", username="a", password="S3cure-pass-123")

    def test_health(self):
        r = self.client.get("/api/health/")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["status"], "ok")

    def test_scan_flags_phishing_keeps_order_and_checks_sender(self):
        payload = {
            "links": [
                {"url": "https://github.com/anthropics"},
                {"url": "http://sbi-kyc-update.top/verify-account"},
            ],
            "sender": {"name": "PayPal Support", "email": "help@secure-mail.tk"},
        }
        r = self.client.post("/api/scan/", payload, format="json")
        self.assertEqual(r.status_code, 200)
        data = r.json()
        self.assertEqual([x["verdict"] for x in data["results"]], ["safe", "dangerous"])
        self.assertEqual(data["sender"]["verdict"], "dangerous")

    def test_scan_rejects_more_than_60_links(self):
        links = [{"url": f"https://site{i}.example.org"} for i in range(61)]
        self.assertEqual(self.client.post("/api/scan/", {"links": links}, format="json").status_code, 400)

    def test_scan_uses_community_reports(self):
        ReportedURL.objects.create(url="https://example.org/evil", user=None, confirmed=True)
        r = self.client.post("/api/scan/", {"links": [{"url": "https://example.org/evil"}]}, format="json")
        self.assertEqual(r.json()["results"][0]["verdict"], "dangerous")

    def test_scan_non_web_links_are_unknown_not_errors(self):
        r = self.client.post("/api/scan/", {"links": [{"url": "mailto:a@b.com"}]}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["results"][0]["verdict"], "unknown")

    def test_report_requires_auth_and_is_idempotent(self):
        url = {"url": "https://evil.example.org/x"}
        self.assertEqual(self.client.post("/api/report/", url, format="json").status_code, 401)
        self.client.force_authenticate(self.user)
        self.assertEqual(self.client.post("/api/report/", url, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/report/", url, format="json").status_code, 200)

    def test_two_users_same_url_does_not_break_report(self):
        other = User.objects.create_user(email="b@example.com", username="b", password="S3cure-pass-123")
        url = {"url": "https://evil.example.org/y"}
        for u in (self.user, other):
            self.client.force_authenticate(u)
            self.assertIn(self.client.post("/api/report/", url, format="json").status_code, (200, 201))
        self.assertEqual(ReportedURL.objects.filter(url=url["url"]).count(), 2)

    def test_chain_report_requires_prior_report(self):
        self.client.force_authenticate(self.user)
        r = self.client.post("/api/chain-report/", {"url": "https://never-reported.example.org"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_signup_enforces_password_rules(self):
        r = self.client.post("/api/signup/", {"email": "c@example.com", "username": "c", "password": "123"}, format="json")
        self.assertEqual(r.status_code, 400)

    @patch("ml.predictor._load_model", side_effect=FileNotFoundError("no model"))
    def test_detect_without_model_returns_unknown_not_500(self, _mock):
        r = self.client.post("/api/detect/", {"url": "https://example.org"}, format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["verdict"], "Unknown")


class ScanBehaviourTests(APITestCase):
    def setUp(self):
        cache.clear()

    def test_results_are_one_to_one_with_input_even_with_duplicates(self):
        links = [{"url": "https://github.com/a"}, {"url": "https://github.com/a"}, {"url": "mailto:x@y.z"}]
        r = self.client.post("/api/scan/", {"links": links}, format="json")
        self.assertEqual(len(r.json()["results"]), 3)

    def test_scan_needs_no_network(self):
        with patch("socket.getaddrinfo", side_effect=AssertionError("DNS used by /api/scan/")), \
             patch("socket.create_connection", side_effect=AssertionError("socket used by /api/scan/")):
            r = self.client.post("/api/scan/", {"links": [{"url": "https://evil-site.xyz", "text": "www.hdfcbank.com"}]},
                                 format="json")
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["results"][0]["verdict"], "dangerous")   # acceptance scenario

    def test_identical_request_is_served_from_cache(self):
        body = {"links": [{"url": "https://evil-site.xyz", "text": ""}]}
        with patch.object(views, "scan_many", wraps=views.scan_many) as spy:
            self.client.post("/api/scan/", body, format="json")
            self.client.post("/api/scan/", body, format="json")
        self.assertEqual(spy.call_count, 1)

    def test_unconfirmed_report_does_not_flag_links_for_everyone(self):
        ReportedURL.objects.create(url="https://example.org/maybe", user=None, confirmed=False)
        r = self.client.post("/api/scan/", {"links": [{"url": "https://example.org/maybe"}]}, format="json")
        self.assertNotEqual(r.json()["results"][0]["verdict"], "dangerous")

    def test_missing_url_field_is_400(self):
        self.assertEqual(self.client.post("/api/scan/", {"links": [{"text": "x"}]}, format="json").status_code, 400)

    def test_scan_is_rate_limited(self):
        with patch.dict(SimpleRateThrottle.THROTTLE_RATES, {"scan": "2/min"}):
            codes = [self.client.post("/api/scan/", {"links": []}, format="json").status_code for _ in range(3)]
        self.assertEqual(codes, [200, 200, 429])


class AuthThrottleTests(APITestCase):
    def setUp(self):
        cache.clear()

    def test_login_is_rate_limited(self):
        with patch.dict(SimpleRateThrottle.THROTTLE_RATES, {"auth": "2/min"}):
            codes = [self.client.post("/api/token/", {"email": "x@y.z", "password": "nope"}, format="json").status_code
                     for _ in range(3)]
        self.assertEqual(codes[-1], 429)

    def test_signup_accepts_a_strong_password(self):
        r = self.client.post("/api/signup/", {"email": "ok@example.com", "username": "ok",
                                              "password": "S3cure-pass-123"}, format="json")
        self.assertEqual(r.status_code, 201)


class DetectRegressionTests(APITestCase):
    def setUp(self):
        cache.clear()

    def test_duplicate_reports_do_not_crash_deep_scan(self):
        # original: get_or_create(url=...) -> MultipleObjectsReturned -> HTTP 500
        u = "https://evil.example.org/dup"
        ReportedURL.objects.create(url=u, user=None)
        ReportedURL.objects.create(url=u, user=None)
        fake = {"verdict": "Phishing", "confidence": 0.97, "phishing_probability": 0.97, "features": {}}
        with patch("ml.predictor.predict", return_value=fake):
            r = self.client.post("/api/detect/", {"url": u}, format="json")
        self.assertEqual(r.status_code, 200)

    def test_deep_scan_is_rate_limited(self):
        fake = {"verdict": "Legitimate", "confidence": 0.9, "features": {}}
        with patch("ml.predictor.predict", return_value=fake), patch.dict(SimpleRateThrottle.THROTTLE_RATES, {"deep": "1/min"}):
            codes = [self.client.post("/api/detect/", {"url": "https://example.org"}, format="json").status_code
                     for _ in range(2)]
        self.assertEqual(codes, [200, 429])


class ChainReportTests(APITestCase):
    URL = "https://evil.example.org/chain"

    def setUp(self):
        cache.clear()
        self.a = User.objects.create_user(email="a@example.com", username="a", password="S3cure-pass-123")
        self.b = User.objects.create_user(email="b@example.com", username="b", password="S3cure-pass-123")

    def _report(self, user):
        self.client.force_authenticate(user)
        self.client.post("/api/report/", {"url": self.URL}, format="json")

    def test_single_reporter_cannot_self_confirm(self):
        self._report(self.a)
        with patch("api.views._submit_to_chain") as chain:
            r = self.client.post("/api/chain-report/", {"url": self.URL}, format="json")
        self.assertEqual(r.status_code, 400)
        chain.assert_not_called()                       # no gas spent, nothing confirmed
        self.assertFalse(ReportedURL.objects.filter(url=self.URL, confirmed=True).exists())

    def test_two_reporters_confirm_and_it_is_idempotent(self):
        self._report(self.a)
        self._report(self.b)
        self._report(User.objects.create_user("c@x.com", "c", password="Password123!"))
        with patch("api.views._submit_to_chain", return_value=("0xhash", "0xtx", False)):
            r1 = self.client.post("/api/chain-report/", {"url": self.URL}, format="json")
        self.assertEqual(r1.status_code, 200)
        self.assertTrue(ReportedURL.objects.filter(url=self.URL, confirmed=True, chain_tx_hash="0xtx").exists())
        # second call: contract says "already reported" -> 200, tx hash must NOT be wiped
        with patch("api.views._submit_to_chain", return_value=("0xhash", None, True)):
            r2 = self.client.post("/api/chain-report/", {"url": self.URL}, format="json")
        self.assertEqual(r2.status_code, 200)
        self.assertTrue(r2.json()["already_on_chain"])
        self.assertTrue(ReportedURL.objects.filter(url=self.URL, chain_tx_hash="0xtx").exists())

    def test_confirmed_report_flags_the_link_in_scan(self):
        self._report(self.a)
        self._report(self.b)
        self._report(User.objects.create_user("c@x.com", "c", password="Password123!"))
        with patch("api.views._submit_to_chain", return_value=("0xhash", "0xtx", False)):
            self.client.post("/api/chain-report/", {"url": self.URL}, format="json")
        r = self.client.post("/api/scan/", {"links": [{"url": self.URL}]}, format="json")
        self.assertEqual(r.json()["results"][0]["verdict"], "dangerous")

    def test_chain_failure_is_503_not_500(self):
        self._report(self.a)
        self._report(self.b)
        self._report(User.objects.create_user("c@x.com", "c", password="Password123!"))
        with patch("api.views._submit_to_chain", side_effect=ConnectionError("node down")):
            r = self.client.post("/api/chain-report/", {"url": self.URL}, format="json")
        self.assertEqual(r.status_code, 503)

    def test_chain_report_is_rate_limited(self):
        with patch.dict(SimpleRateThrottle.THROTTLE_RATES, {"chain": "1/min"}):
            self.client.force_authenticate(self.a)
            codes = [self.client.post("/api/chain-report/", {"url": self.URL}, format="json").status_code
                     for _ in range(2)]
        self.assertEqual(codes[-1], 429)


def _fake_web3_module(signed):
    """Stand-in for `web3` so the hashing / raw-tx logic is testable without the package or a node."""
    W = MagicMock(name="Web3")
    W.keccak.return_value = b"\x01" * 32
    W.to_hex.side_effect = lambda b: "0x" + bytes(b).hex()
    W.to_checksum_address.side_effect = lambda a: a
    w3 = W.return_value
    w3.is_connected.return_value = True
    w3.to_hex.side_effect = lambda b: "0x" + bytes(b).hex()
    w3.eth.account.from_key.return_value = SimpleNamespace(address="0xAcc")
    w3.eth.contract.return_value.functions.hasReported.return_value.call.return_value = False
    w3.eth.get_transaction_count.return_value = 0
    w3.eth.gas_price = 1
    w3.eth.account.sign_transaction.return_value = signed
    w3.eth.send_raw_transaction.return_value = b"\x02" * 32
    mod = types.ModuleType("web3")
    mod.Web3 = W
    return mod, W, w3


class SubmitToChainTests(SimpleTestCase):
    def _run(self, signed):
        abi = Path(tempfile.mkdtemp()) / "PhishRegistry.json"
        abi.write_text(json.dumps({"abi": []}))
        mod, W, w3 = _fake_web3_module(signed)
        with patch.dict("sys.modules", {"web3": mod}), \
             override_settings(CONTRACT_ADDRESS="0xabc", OWNER_PRIVATE_KEY="0x1", CONTRACT_ABI_PATH=str(abi)):
            out = views._submit_to_chain("https://evil.example.org/x")
        return out, W, w3

    def test_url_is_hashed_with_keccak_not_sha256(self):
        _, W, _ = self._run(SimpleNamespace(raw_transaction=b"RAW"))
        W.keccak.assert_called_once_with(text="https://evil.example.org/x")

    def test_works_with_web3_v7_raw_transaction(self):
        (url_hash, tx_hash, already), _, w3 = self._run(SimpleNamespace(raw_transaction=b"RAW7"))
        w3.eth.send_raw_transaction.assert_called_once_with(b"RAW7")
        self.assertFalse(already)
        self.assertTrue(tx_hash.startswith("0x"))

    def test_works_with_web3_v6_rawTransaction(self):
        _, _, w3 = self._run(SimpleNamespace(rawTransaction=b"RAW6"))
        w3.eth.send_raw_transaction.assert_called_once_with(b"RAW6")


class MigrationTests(TestCase):   # TestCase (not Simple): makemigrations --check reads the DB
    def test_initial_migration_is_shipped(self):
        self.assertTrue((Path(__file__).parent / "migrations" / "0001_initial.py").exists())

    def test_models_and_migrations_are_in_sync(self):
        out = StringIO()
        try:
            call_command("makemigrations", "api", "--check", "--dry-run", stdout=out, stderr=out)
        except SystemExit:
            self.fail("api/migrations is out of date with api/models.py -> run `python manage.py makemigrations api`.\n"
                      + out.getvalue())


class SettingsInDjangoTests(SimpleTestCase):
    def test_not_wide_open(self):
        from django.conf import settings
        self.assertNotIn("*", settings.ALLOWED_HOSTS)
        self.assertFalse(getattr(settings, "CORS_ALLOW_ALL_ORIGINS", False))


class MultiVectorApiTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.user = User.objects.create_user(email="mv@example.com", username="mv", password="S3cure-pass-123")

    def test_analyze_url_and_populates_feed(self):
        r = self.client.post("/api/analyze/", {"vector": "url", "url": "http://sbi-kyc-update.top/verify-account"}, format="json")
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertEqual(d["vector"], "url")
        self.assertIn(d["verdict"], ("suspicious", "dangerous"))
        feed = self.client.get("/api/feed/")
        self.assertEqual(feed.status_code, 200)
        self.assertGreaterEqual(feed.json()["count"], 1)

    def test_analyze_requires_input(self):
        r = self.client.post("/api/analyze/", {"vector": "url"}, format="json")
        self.assertEqual(r.status_code, 400)

    def test_models_hub_and_blocklist(self):
        ReportedURL.objects.create(url="https://confirmed-bad.xyz/login", confirmed=True)
        m = self.client.get("/api/models/")
        self.assertEqual(m.status_code, 200)
        self.assertIn("metrics", m.json())
        b = self.client.get("/api/blocklist/")
        self.assertEqual(b.status_code, 200)
        self.assertIn("https://confirmed-bad.xyz/login", b.json()["urls"])

    def test_feed_stream_sse_snapshot(self):
        r = self.client.get("/api/feed/stream/?once=1")
        self.assertEqual(r.status_code, 200)
        body = b"".join(r.streaming_content).decode("utf-8")
        self.assertIn("event: snapshot", body)

    def test_retrain_requires_auth(self):
        r = self.client.post("/api/models/retrain/", {"samples": [{"vector": "url", "input": "https://evil.tk/login", "label": 1}]}, format="json")
        self.assertEqual(r.status_code, 401)
        self.client.force_authenticate(self.user)
        r2 = self.client.post("/api/models/retrain/", {"samples": [{"vector": "url", "input": "https://evil.tk/login", "label": 1}]}, format="json")
        self.assertEqual(r2.status_code, 200)
        self.assertIn("swapped", r2.json())

    def test_analyze_quishing_qr_image(self):
        import base64, zipfile
        from pathlib import Path
        qzip = Path(__file__).resolve().parents[2] / "datasets_raw" / "quishing" / "qr-code-quishing-200k.zip"
        if not qzip.exists():
            self.skipTest("qr-code-quishing-200k.zip not present")
        with zipfile.ZipFile(qzip) as zf:
            b64 = base64.b64encode(zf.read("qr_code_subset/malicious/malicious_000005.png")).decode("ascii")
        r = self.client.post("/api/analyze/", {"vector": "auto", "image_base64": b64}, format="json")
        self.assertEqual(r.status_code, 200)
        d = r.json()
        self.assertEqual(d["vector"], "quishing")
        self.assertIn(d["verdict"], ("suspicious", "dangerous"))


class ReasonCodeShapeTests(APITestCase):
    def test_score_to_verdict_boundaries(self):
        from ml.reason_codes import score_to_verdict

        self.assertEqual(score_to_verdict(0), "safe")
        self.assertEqual(score_to_verdict(39), "safe")
        self.assertEqual(score_to_verdict(40), "suspicious")
        self.assertEqual(score_to_verdict(80), "suspicious")
        self.assertEqual(score_to_verdict(81), "dangerous")
        self.assertEqual(score_to_verdict(100), "dangerous")

    def test_scan_returns_structured_reasons(self):
        r = self.client.post(
            "/api/scan/",
            {"page_url": "http://user@xn--pple-43d.com/login", "context": "navigation"},
            format="json",
        )
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("risk_score", body)
        self.assertIn("verdict", body)
        self.assertIn("reasons", body)
        self.assertIsInstance(body["reasons"], list)
        codes = {item["code"] for item in body["reasons"]}
        self.assertIn("NO_HTTPS", codes)
        self.assertIn("AT_SYMBOL_IN_URL", codes)
        self.assertIn("PUNYCODE_HOMOGRAPH", codes)
        for item in body["reasons"]:
            self.assertIn("code", item)
            self.assertIn("severity", item)
            self.assertIn("points", item)
            self.assertIn("params", item)


class ChainCheckAndAnalyzeTests(APITestCase):
    def test_chain_check_graceful_when_unconfigured(self):
        r = self.client.get("/api/chain-check/?url=https://evil.example.com")
        self.assertEqual(r.status_code, 200)
        body = r.json()
        self.assertIn("registered", body)
        self.assertFalse(body["registered"])

    def test_analyze_supports_url_and_sms(self):
        for payload in [
            {"vector": "url", "input": "http://192.168.1.50/login"},
            {"vector": "sms", "input": "URGENT: Your bank KYC is suspended. Click http://kyc-update.tk"},
        ]:
            r = self.client.post("/api/analyze/", payload, format="json")
            self.assertEqual(r.status_code, 200)
            self.assertIn("verdict", r.json())
