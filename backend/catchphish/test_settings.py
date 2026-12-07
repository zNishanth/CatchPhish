"""Settings regression tests that need no Django: settings.py is plain Python."""
import importlib.util
import os
import shutil
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SETTINGS = Path(__file__).resolve().parent / "settings.py"


def load_settings_from(env_text, extra_env=None):
    """Copy settings.py next to a temp backend/.env and import it, so BASE_DIR points there."""
    root = Path(tempfile.mkdtemp())
    (root / "catchphish").mkdir()
    shutil.copy(SETTINGS, root / "catchphish" / "settings.py")
    (root / ".env").write_text(env_text)
    env = {k: v for k, v in os.environ.items()
           if k not in ("DJANGO_SECRET_KEY", "DEBUG", "ALLOWED_HOSTS", "CORS_ALLOWED_ORIGINS",
                        "REPORT_CONFIRM_THRESHOLD", "BLOCKCHAIN_RPC_URL")}
    env.update(extra_env or {})
    with patch.dict(os.environ, env, clear=True):
        spec = importlib.util.spec_from_file_location("tmp_settings", root / "catchphish" / "settings.py")
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
    return mod


class SettingsTests(unittest.TestCase):
    def test_dotenv_is_actually_loaded(self):
        m = load_settings_from("DJANGO_SECRET_KEY=from-dotenv-file\nBLOCKCHAIN_RPC_URL=http://node.test:1\n"
                               "REPORT_CONFIRM_THRESHOLD=5\n")
        self.assertEqual(m.SECRET_KEY, "from-dotenv-file")
        self.assertEqual(m.BLOCKCHAIN_RPC_URL, "http://node.test:1")
        self.assertEqual(m.REPORT_CONFIRM_THRESHOLD, 5)

    def test_hosts_and_cors_are_restricted(self):
        m = load_settings_from("")
        self.assertNotIn("*", m.ALLOWED_HOSTS)
        self.assertFalse(getattr(m, "CORS_ALLOW_ALL_ORIGINS", False))
        self.assertNotIn("*", m.CORS_ALLOWED_ORIGINS)

    def test_throttle_rates_exist_for_every_scope_used(self):
        m = load_settings_from("")
        rates = m.REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]
        for scope in ("scan", "deep", "chain", "auth"):
            self.assertIn(scope, rates)

    def test_password_validators_configured(self):
        self.assertGreaterEqual(len(load_settings_from("").AUTH_PASSWORD_VALIDATORS), 3)

    def test_refuses_default_secret_when_debug_off(self):
        with self.assertRaises(RuntimeError):
            load_settings_from("DEBUG=False\n")


if __name__ == "__main__":
    unittest.main()
