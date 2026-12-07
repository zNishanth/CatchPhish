"""SSRF regression tests (pure Python, no network: DNS and requests are mocked)."""
import socket
import unittest
from unittest.mock import MagicMock, patch

from ml import safe_fetch
from ml.safe_fetch import UnsafeURL, assert_public_url, safe_get


def fake_dns(mapping):
    def _gai(host, port, *a, **k):
        ip = mapping.get(host, host)
        fam = socket.AF_INET6 if ":" in ip else socket.AF_INET
        return [(fam, socket.SOCK_STREAM, 6, "", (ip, port))]
    return _gai


class AssertPublicUrlTests(unittest.TestCase):
    def test_blocks_internal_targets(self):
        for u in ("http://127.0.0.1/", "http://localhost/", "http://169.254.169.254/latest/meta-data/",
                  "http://10.0.0.5/", "http://192.168.1.1/", "http://100.64.0.1/", "http://[::1]/",
                  "http://[::ffff:127.0.0.1]/", "http://0.0.0.0/"):
            with self.subTest(u=u), self.assertRaises(UnsafeURL):
                assert_public_url(u)

    def test_blocks_hostname_that_resolves_to_private_ip(self):
        with patch.object(safe_fetch.socket, "getaddrinfo", fake_dns({"evil.example": "10.1.2.3"})):
            with self.assertRaises(UnsafeURL):
                assert_public_url("https://evil.example/")

    def test_blocks_odd_ports_and_schemes(self):
        with patch.object(safe_fetch.socket, "getaddrinfo", fake_dns({"ok.example": "93.184.216.34"})):
            for u in ("http://ok.example:8080/", "https://ok.example:22/", "ftp://ok.example/", "file:///etc/passwd"):
                with self.subTest(u=u), self.assertRaises(UnsafeURL):
                    assert_public_url(u)

    def test_allows_public_host_on_80_443(self):
        with patch.object(safe_fetch.socket, "getaddrinfo", fake_dns({"ok.example": "93.184.216.34"})):
            assert_public_url("http://ok.example/")
            assert_public_url("https://ok.example:443/x")


class SafeGetRedirectTests(unittest.TestCase):
    def test_redirect_to_internal_address_is_revalidated_and_blocked(self):
        redirect = MagicMock(is_redirect=True, is_permanent_redirect=False,
                             headers={"Location": "http://169.254.169.254/latest/meta-data/"})
        with patch.object(safe_fetch.socket, "getaddrinfo", fake_dns({"ok.example": "93.184.216.34"})), \
             patch.object(safe_fetch.requests, "get", return_value=redirect) as get:
            self.assertIsNone(safe_get("https://ok.example/start"))
            self.assertEqual(get.call_count, 1)      # the metadata hop was never requested
            self.assertFalse(get.call_args.kwargs["allow_redirects"])

    def test_redirect_loop_is_capped(self):
        redirect = MagicMock(is_redirect=True, is_permanent_redirect=False, headers={"Location": "/again"})
        with patch.object(safe_fetch.socket, "getaddrinfo", fake_dns({"ok.example": "93.184.216.34"})), \
             patch.object(safe_fetch.requests, "get", return_value=redirect) as get:
            self.assertIsNone(safe_get("https://ok.example/start", max_redirects=3))
            self.assertEqual(get.call_count, 4)


if __name__ == "__main__":
    unittest.main()
