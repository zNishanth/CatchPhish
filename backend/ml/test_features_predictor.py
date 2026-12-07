"""Regression tests for feature extraction + predictor (no network, no Django)."""
import os
import pickle
import sys
import tempfile
import time
import types
import unittest
from unittest.mock import patch

from ml import feature_extraction as fe
from ml import predictor


class FeatureExtractionTests(unittest.TestCase):
    def test_address_only_mode_does_no_network(self):
        with patch.object(fe, "safe_get", side_effect=AssertionError("network used")), \
             patch.object(fe, "_whois_with_timeout", side_effect=AssertionError("whois used")):
            f = fe.extract_features_dict("http://1.2.3.4/a@b", network=False)
        self.assertEqual(len(f), 8)
        self.assertEqual((f["Have_IP"], f["Have_At"]), (1, 1))

    def test_dead_alexa_feature_is_instant_and_offline(self):
        t = time.time()
        with patch("socket.create_connection", side_effect=AssertionError("network used")):
            self.assertEqual(fe.web_traffic("https://example.org"), 1)
        self.assertLess(time.time() - t, 0.5)           # used to block ~5 s on data.alexa.com

    def test_whois_has_a_hard_timeout(self):
        slow = types.ModuleType("whois")
        slow.whois = lambda host: time.sleep(1.5)
        with patch.dict(sys.modules, {"whois": slow}):
            t = time.time()
            with self.assertRaises(Exception):
                fe._whois_with_timeout("example.org", timeout=0.2)
        self.assertLess(time.time() - t, 1.0)

    def test_whois_failure_marks_dns_suspicious_but_does_not_crash(self):
        with patch.object(fe, "_whois_with_timeout", side_effect=TimeoutError()), \
             patch.object(fe, "safe_get", return_value=None):
            f = fe.extract_features_dict("https://example.org", network=True)
        self.assertEqual(f["DNS_Record"], 1)
        self.assertEqual(len(f), 16)


class PredictorColumnTests(unittest.TestCase):
    """Predictor must feed the model exactly model.feature_names_in_."""

    def _train(self, cols):
        import pandas as pd
        from sklearn.ensemble import RandomForestClassifier
        rows = [[i % 2] * len(cols) for i in range(40)]
        X = pd.DataFrame(rows, columns=cols)
        y = [i % 2 for i in range(40)]
        m = RandomForestClassifier(n_estimators=5, random_state=0).fit(X, y)
        path = os.path.join(tempfile.mkdtemp(), "m.pkl")
        with open(path, "wb") as f:
            pickle.dump(m, f)
        return path

    def _predict(self, path, feats):
        predictor._CACHED_MODEL = None
        with patch.dict(os.environ, {"PHISH_MODEL_PATH": path}), \
             patch.object(predictor, "extract_features_dict", return_value=feats):
            try:
                return predictor.predict("https://example.org")
            finally:
                predictor._CACHED_MODEL = None

    ALL = {n: 0 for n in fe.FEATURE_NAMES}

    def test_retrained_model_with_fewer_columns_needs_no_code_change(self):
        cols = ["Have_IP", "Have_At", "URL_Length", "Prefix_Suffix", "Domain_Age"]   # no Web_Traffic
        r = self._predict(self._train(cols), dict(self.ALL))
        self.assertIn(r["verdict"], ("Phishing", "Legitimate"))
        self.assertEqual(list(r["features"]), cols)

    def test_legacy_16_column_model_still_works(self):
        r = self._predict(self._train(fe.FEATURE_NAMES), dict(self.ALL))
        self.assertEqual(list(r["features"]), fe.FEATURE_NAMES)

    def test_model_needing_unknown_feature_degrades_to_unknown(self):
        r = self._predict(self._train(["Have_IP", "Some_Future_Feature"]), dict(self.ALL))
        self.assertEqual(r["verdict"], "Unknown")
        self.assertIn("Some_Future_Feature", r["error"])

    def test_missing_model_is_unknown_not_exception(self):
        r = self._predict("/nonexistent/model.pkl", dict(self.ALL))
        self.assertEqual(r["verdict"], "Unknown")


if __name__ == "__main__":
    unittest.main()
