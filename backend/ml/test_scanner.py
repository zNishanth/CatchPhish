"""Run:  python -m unittest ml.test_scanner -v   (from the backend/ folder)"""
import unittest
from ml.scanner import scan_url, scan_many, registrable_domain, unwrap_redirect, check_sender


class ScannerTests(unittest.TestCase):
    def v(self, url, text="", **kw):
        return scan_url(url, text, **kw)["verdict"]

    # ---- should be safe / quiet ----
    def test_allowlisted_domain_is_safe(self):
        self.assertEqual(self.v("https://accounts.google.com/signin/v2"), "safe")
        self.assertEqual(self.v("https://github.com/anthropics/x"), "safe")
        self.assertEqual(self.v("https://www.irctc.co.in/nget/train-search"), "safe")

    def test_unknown_clean_site_is_low_not_dangerous(self):
        self.assertEqual(self.v("https://myblog.example.org/post/1"), "low")

    # ---- should be flagged ----
    def test_brand_in_subdomain_trick(self):
        r = scan_url("https://paypal.com.account-verify.tk/login")
        self.assertEqual(r["verdict"], "dangerous", r)

    def test_user_info_trick(self):
        self.assertIn(self.v("https://paypal.com@evil-site.xyz/"), ("suspicious", "dangerous"))

    def test_ip_host_http(self):
        self.assertIn(self.v("http://192.168.4.9/login/verify"), ("suspicious", "dangerous"))

    def test_text_href_mismatch(self):
        r = scan_url("https://evil-site.xyz/a", link_text="https://www.hdfcbank.com/netbanking")
        self.assertIn(r["verdict"], ("suspicious", "dangerous"), r)
        self.assertTrue(any("link text" in x.lower() for x in r["reasons"]))

    def test_indian_bank_lookalike(self):
        self.assertEqual(self.v("http://sbi-kyc-update.top/verify-account"), "dangerous")

    def test_known_bad_overrides_allowlist(self):
        self.assertEqual(self.v("https://github.com/x", known_bad=True), "dangerous")

    def test_allowlist_cannot_be_spoofed_by_suffix(self):
        self.assertNotEqual(self.v("https://google.com.evil.tk/x"), "safe")
        self.assertEqual(registrable_domain("google.com.evil.tk"), "evil.tk")

    # ---- acceptance scenario from the spec ----
    def test_acceptance_text_hdfc_href_evil_xyz_is_dangerous(self):
        # text says hdfcbank.com, link goes to evil-site.xyz (no path): must be RED (dangerous)
        r = scan_url("https://evil-site.xyz", link_text="www.hdfcbank.com")
        self.assertEqual(r["verdict"], "dangerous", r)

    # ---- false-alarm regressions (a false alarm is worse than a miss) ----
    def test_brand_substring_in_unrelated_word_is_quiet(self):
        self.assertEqual(self.v("https://applewood.org/menu"), "low")
        self.assertIsNone(check_sender("Applebee's", "news@applebees.com"))

    def test_country_sites_and_alternate_domains_are_quiet(self):
        for u in ("https://www.google.co.in/search?q=x", "https://paypal.me/someone",
                  "https://www.amazon.co.uk/dp/1", "https://hdfc.bank.in/netbanking"):
            self.assertEqual(self.v(u), "low", u)

    def test_esp_tracking_link_with_brand_text_is_not_flagged(self):
        self.assertEqual(self.v("https://click.sendgrid.net/ls/click?upn=abc", "www.hdfcbank.com"), "low")

    def test_file_name_link_text_is_not_a_claimed_domain(self):
        self.assertEqual(self.v("https://files.example.com/invoice/123", "Invoice.pdf"), "low")

    def test_look_alikes_with_glued_words_still_caught(self):
        self.assertEqual(self.v("http://appleid-verify.tk/login"), "dangerous")
        self.assertEqual(self.v("https://hdfcbank-offers.com/x", "www.hdfcbank.com"), "dangerous")

    def test_unknown_text_mismatch_alone_is_not_flagged(self):
        self.assertEqual(self.v("https://tracker.example.net/r/1", "www.some-shop.com"), "low")

    # ---- helpers ----
    def test_google_redirect_unwrap(self):
        u = "https://www.google.com/url?q=https%3A%2F%2Fevil-site.xyz%2Fx&sa=D"
        self.assertEqual(unwrap_redirect(u), "https://evil-site.xyz/x")

    def test_two_label_suffix(self):
        self.assertEqual(registrable_domain("mail.example.co.in"), "example.co.in")

    def test_bad_input_never_crashes(self):
        for bad in ["", "javascript:alert(1)", "mailto:a@b.c", "http://", "ht!tp://x", "a" * 5000, "https://[::1"]:
            self.assertEqual(scan_url(bad)["verdict"], "unknown", bad[:30])

    def test_scan_many_dedup_and_limit(self):
        items = [{"url": "https://a.org"}] * 5 + [{"url": f"https://s{i}.org"} for i in range(100)]
        out = scan_many(items, limit=60)
        self.assertLessEqual(len(out), 60)
        self.assertEqual(sum(1 for r in out if r["url"] == "https://a.org"), 1)


class SenderTests(unittest.TestCase):
    def test_display_name_spoof_is_dangerous(self):
        self.assertEqual(check_sender("PayPal Support", "help@secure-mail.tk")["verdict"], "dangerous")

    def test_real_brand_senders_are_quiet(self):
        for n, e in [("PayPal", "service@paypal.com"), ("HDFC Bank Alerts", "alerts@hdfcbank.net"),
                     ("Amazon.in", "no-reply@amazon.in"), ("Facebook", "notification@facebookmail.com"),
                     ("Rahul Sharma", "rahul@gmail.com")]:
            self.assertIsNone(check_sender(n, e), (n, e))

    def test_name_containing_other_email(self):
        self.assertIsNotNone(check_sender("support@paypal.com", "x@evil.xyz"))

    def test_garbage_sender(self):
        self.assertIsNone(check_sender("", ""))
        self.assertIsNone(check_sender("x", "not-an-email"))


if __name__ == "__main__":
    unittest.main()
