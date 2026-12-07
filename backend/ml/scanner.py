"""
Fast link scanner — the REAL-TIME path used by the Gmail extension.

Design rules
------------
* Zero network I/O. Everything is computed from the URL string (+ the visible
  link text the email shows), so a batch of links is scored in a few ms.
* Zero third-party imports, so it can be unit-tested without Django.
* Conservative: it only says "dangerous" when several independent signals agree,
  because a false alarm on a legitimate email is more damaging than a miss.

Verdicts: "safe" (known-good domain, nothing odd) | "low" (no signals) |
          "suspicious" | "dangerous"
"""
from __future__ import annotations

import ipaddress
import os
import re
from typing import Iterable, Optional
from urllib.parse import parse_qs, unquote, urlparse

# ─── Known-good registrable domains (extend freely) ──────────────────────────
ALLOWLIST = {
    "google.com", "gmail.com", "googleusercontent.com", "gstatic.com", "youtube.com",
    "microsoft.com", "live.com", "office.com", "outlook.com", "microsoftonline.com",
    "apple.com", "icloud.com", "amazon.com", "amazon.in", "aws.amazon.com",
    "github.com", "gitlab.com", "linkedin.com", "twitter.com", "x.com",
    "facebook.com", "instagram.com", "whatsapp.com", "zoom.us", "slack.com",
    "dropbox.com", "notion.so", "atlassian.com", "paypal.com", "stripe.com",
    "netflix.com", "spotify.com", "wikipedia.org", "medium.com", "stackoverflow.com",
    "flipkart.com", "paytm.com", "phonepe.com", "irctc.co.in", "incometax.gov.in",
    "sbi.co.in", "onlinesbi.sbi", "hdfcbank.com", "icicibank.com", "axisbank.com",
    "anthropic.com", "claude.ai", "openai.com",
}

# Brand keyword -> registrable domains that legitimately own it.
BRANDS = {
    "paypal": {"paypal.com", "paypal.me", "paypalobjects.com"},
    "google": {"google.com", "gmail.com", "googlemail.com", "googleusercontent.com", "googleapis.com",
               "gstatic.com", "youtube.com", "youtu.be"},
    "gmail": {"google.com", "gmail.com"},
    "microsoft": {"microsoft.com", "live.com", "office.com", "microsoftonline.com", "outlook.com"},
    "outlook": {"outlook.com", "live.com", "office.com", "microsoft.com"},
    "office365": {"office.com", "microsoft.com", "microsoftonline.com"},
    "apple": {"apple.com", "icloud.com"},
    "icloud": {"icloud.com", "apple.com"},
    "amazon": {"amazon.com", "amazon.in", "amazonaws.com"},
    "netflix": {"netflix.com"},
    "facebook": {"facebook.com", "fb.com", "fb.me", "facebookmail.com", "meta.com", "messenger.com"},
    "instagram": {"instagram.com"},
    "whatsapp": {"whatsapp.com"},
    "linkedin": {"linkedin.com"},
    "dropbox": {"dropbox.com"},
    "docusign": {"docusign.com", "docusign.net"},
    "paytm": {"paytm.com", "paytmbank.com"},
    "phonepe": {"phonepe.com"},
    "irctc": {"irctc.co.in"},
    "incometax": {"incometax.gov.in"},
    "sbi": {"sbi.co.in", "onlinesbi.sbi"},
    "hdfc": {"hdfcbank.com", "hdfcbank.net"},
    "icici": {"icicibank.com", "icicibank.co.in"},
    "axisbank": {"axisbank.com"},
}

SHORTENERS = {
    "bit.ly", "tinyurl.com", "t.co", "goo.gl", "ow.ly", "is.gd", "buff.ly", "cutt.ly",
    "rebrand.ly", "rb.gy", "shorturl.at", "tiny.cc", "lnkd.in", "bit.do", "adf.ly", "v.gd",
}

SUSPICIOUS_TLDS = {
    "tk", "ml", "ga", "cf", "gq", "top", "xyz", "click", "country", "zip", "mov",
    "work", "loan", "men", "icu", "monster", "support", "cam", "rest", "buzz",
}

# Public suffixes with two labels (so example.co.in -> registrable "example.co.in").
TWO_LABEL_SUFFIXES = {
    "co.uk", "org.uk", "ac.uk", "gov.uk", "co.in", "org.in", "net.in", "gov.in", "ac.in",
    "res.in", "co.jp", "com.au", "net.au", "org.au", "com.br", "com.cn", "co.nz",
    "co.za", "com.sg", "com.mx", "com.tr", "co.kr", "bank.in",
}

KEYWORDS = (
    "login", "signin", "sign-in", "verify", "verification", "secure", "account",
    "update", "confirm", "password", "wallet", "suspend", "unlock", "billing",
    "invoice", "kyc", "otp",
)

_GOOGLE_REDIRECT_HOSTS = {"www.google.com", "google.com", "www.google.co.in"}


# Registrable domains whose links are click-trackers of email-service providers. Legit mail often
# shows "www.brand.com" as text while the href is an ESP tracker, so a mismatch there is weak.
TRACKERS = {
    "sendgrid.net", "list-manage.com", "mailchimp.com", "mandrillapp.com", "mailgun.org",
    "amazonses.com", "sparkpostmail.com", "hubspotlinks.com", "cmail19.com", "createsend.com",
}

# File names look like domains ("invoice.pdf"); never treat them as a claimed destination.
FILE_EXTS = {
    "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "png", "jpg", "jpeg", "gif",
    "html", "htm", "php", "exe", "mp4", "mp3", "json", "xml", "js", "css", "rtf", "svg",
}

# Brands whose country sites (google.co.in, amazon.co.uk ...) are legitimately theirs.
GLOBAL_CC_BRANDS = {"google", "amazon", "microsoft", "apple", "paypal", "facebook", "netflix",
                    "linkedin", "instagram", "whatsapp", "dropbox"}
CC_SUFFIXES = {"in", "co.in", "uk", "co.uk", "de", "fr", "ca", "au", "com.au", "jp", "co.jp",
               "br", "com.br", "it", "es", "nl", "sg", "com.sg", "mx", "com.mx"}

# Words that commonly glue onto a brand in look-alike names ("hdfcbank", "appleid", "paypalsupport").
BRAND_GLUE = {"bank", "support", "secure", "login", "id", "care", "help", "pay", "online", "verify",
              "service", "services", "alert", "alerts", "kyc", "update", "account", "web", "app", "mail"}

# Operator-extensible: CATCHPHISH_TRUSTED_DOMAINS=example.com,mycompany.in (loaded from backend/.env).
EXTRA_TRUSTED = {d.strip().lower() for d in os.environ.get("CATCHPHISH_TRUSTED_DOMAINS", "").split(",") if d.strip()}

TRUSTED = ALLOWLIST | {d for owners in BRANDS.values() for d in owners}
_TOKEN_SPLIT = re.compile(r"[^a-z0-9]+")


def _tokens(text: str) -> list:
    return [t for t in _TOKEN_SPLIT.split(text.lower()) if t]


def _brand_in(tokens: list, brand: str) -> bool:
    """
    Whole-token brand match. Plain substring matching flagged applewood.org (apple),
    so short brands must equal a token or be a token glued to a BRAND_GLUE word
    ("appleid", "securepaypal"); only long brands (>=6 chars) may appear inside a token.
    """
    for t in tokens:
        if t == brand:
            return True
        if len(brand) >= 6 and brand in t:
            return True
        if t.startswith(brand) and t[len(brand):] in BRAND_GLUE:
            return True
        if t.endswith(brand) and t[:-len(brand)] in BRAND_GLUE:
            return True
    return False


def _owns(brand: str, owners: set, reg: str) -> bool:
    """Is `reg` (a registrable domain) a legitimate home of this brand?"""
    if reg in owners or reg in EXTRA_TRUSTED or reg.endswith(".bank.in"):  # .bank.in = banks only
        return True
    if brand in GLOBAL_CC_BRANDS:
        label, _, suffix = reg.partition(".")
        if suffix in CC_SUFFIXES and label in {o.split(".")[0] for o in owners}:
            return True
    return False


# ─── URL helpers ──────────────────────────────────────────────────────────────

def normalize_url(raw: str) -> Optional[str]:
    """Return an http(s) URL or None. Adds https:// to bare 'www.x.com'."""
    if not raw:
        return None
    raw = raw.strip()
    if len(raw) > 2048:
        return None
    if re.match(r"^www\.", raw, re.I):
        raw = "https://" + raw
    try:
        p = urlparse(raw)
    except ValueError:
        return None
    if p.scheme.lower() not in ("http", "https") or not p.hostname:
        return None
    return raw


def unwrap_redirect(url: str) -> str:
    """Gmail/Google wrap links as google.com/url?q=<real>. Evaluate the real target."""
    try:
        p = urlparse(url)
        if (p.hostname or "").lower() in _GOOGLE_REDIRECT_HOSTS and p.path == "/url":
            q = parse_qs(p.query)
            target = (q.get("q") or q.get("url") or [None])[0]
            if target:
                inner = normalize_url(unquote(target))
                if inner:
                    return inner
    except ValueError:
        pass
    return url


def registrable_domain(host: str) -> str:
    host = host.lower().strip(".")
    labels = host.split(".")
    if len(labels) <= 2:
        return host
    if ".".join(labels[-2:]) in TWO_LABEL_SUFFIXES and len(labels) >= 3:
        return ".".join(labels[-3:])
    return ".".join(labels[-2:])


def _is_ip(host: str) -> bool:
    try:
        ipaddress.ip_address(host.strip("[]"))
        return True
    except ValueError:
        return False


def _text_domain(text: str) -> Optional[str]:
    """If the visible link text itself looks like a URL/domain, return its registrable domain."""
    if not text:
        return None
    t = text.strip()
    m = re.match(r"^(?:https?://)?((?:[a-z0-9-]+\.)+[a-z]{2,})(?:[/:?#]|$)", t, re.I)
    if not m:
        return None
    if m.group(1).rsplit(".", 1)[-1].lower() in FILE_EXTS:
        return None
    return registrable_domain(m.group(1).lower())


# ─── Scoring ──────────────────────────────────────────────────────────────────

def scan_url(raw_url: str, link_text: str = "", known_bad: bool = False) -> dict:
    """
    Score one link.

    Returns: {url, verdict, score(0-100), reasons[list[str]]}
    """
    original = raw_url
    url = normalize_url(raw_url)
    if url is None:
        return {"url": original, "verdict": "unknown", "score": 0, "reasons": ["Not a web link"]}

    url = unwrap_redirect(url)
    p = urlparse(url)
    host = (p.hostname or "").lower()
    reg = registrable_domain(host) if not _is_ip(host) else host
    path_q = f"{p.path}?{p.query}".lower()

    score = 0
    reasons: list[str] = []

    def add(points: int, why: str) -> None:
        nonlocal score
        score += points
        reasons.append(why)

    if known_bad:
        add(100, "Reported as phishing by the community / on-chain registry")

    if _is_ip(host):
        add(40, "Link points to a raw IP address")
    if p.username is not None:
        add(35, "Link hides its real destination using '@' (user-info trick)")
    if "xn--" in host:
        add(30, "Look-alike (punycode) domain")
    if host in SHORTENERS or reg in SHORTENERS:
        add(15, "URL shortener hides the real destination")
    if p.scheme == "http":
        add(10, "Not encrypted (http)")
    tld = host.rsplit(".", 1)[-1] if "." in host else ""
    if tld in SUSPICIOUS_TLDS:
        add(15, f"Domain ends in '.{tld}', common in throwaway phishing sites")
    sub_labels = max(0, len(host.split(".")) - len(reg.split(".")))
    if sub_labels >= 3:
        add(10, "Unusually many subdomains")
    if host.count("-") >= 2:
        add(10, "Many hyphens in the domain")
    if re.search(r"%[0-9a-f]{2}", p.netloc, re.I) or re.search(r"(?:%[0-9a-f]{2}){4,}", url, re.I):
        add(10, "Heavily percent-encoded URL")
    if sum(c.isdigit() for c in host) >= 5 and not _is_ip(host):
        add(5, "Many digits in domain")
    if len(url) >= 120:
        add(5, "Very long URL")

    # Brand impersonation: brand name appears in the host but the registrable domain isn't the brand's.
    host_tokens = _tokens(host)
    for brand, owners in BRANDS.items():
        if _brand_in(host_tokens, brand) and not _owns(brand, owners, reg):
            add(35, f"Imitates '{brand}' but the real domain is {reg}")
            break

    # Credential-style keywords (weak signal, capped).
    hits = [k for k in KEYWORDS if k in host or k in path_q]
    if hits:
        add(min(15, 5 * len(hits)), "Credential/urgent keywords: " + ", ".join(hits[:3]))

    # Visible text says one site, link goes to another (classic phishing). Strong when the text
    # claims a well-known site; weak for unknown claims and for ESP click-trackers.
    td = _text_domain(link_text)
    if td and td != reg and not _is_ip(host):
        why = f"Link text shows {td} but it actually goes to {reg}"
        if reg in TRACKERS:
            add(15, why + " (email tracking link)")
        elif td in TRUSTED or td in EXTRA_TRUSTED:
            add(45, why)
        else:
            add(25, why)

    score = min(score, 100)

    allowlisted = (reg in ALLOWLIST or reg in EXTRA_TRUSTED) and p.username is None and not _is_ip(host)
    if allowlisted and score < 40 and not known_bad:
        return {"url": original, "resolved_url": url, "verdict": "safe", "score": min(score, 10),
                "reasons": ["Well-known domain"]}

    if score >= 60:
        verdict = "dangerous"
    elif score >= 30:
        verdict = "suspicious"
    else:
        verdict = "low"
        if not reasons:
            reasons = ["No risk signals found (unknown site — not verified safe)"]

    out = {"url": original, "resolved_url": url, "verdict": verdict, "score": score, "reasons": reasons}
    return out


def scan_many(items: Iterable[dict], known_bad_urls: Optional[set] = None, limit: int = 60) -> list[dict]:
    """items: [{url, text?}, ...]. Duplicate URLs are scored once per (url,text)."""
    known_bad_urls = known_bad_urls or set()
    results, seen = [], set()
    for it in list(items)[:limit]:
        url = str(it.get("url", ""))
        text = str(it.get("text", ""))[:300]
        key = (url, text)
        if key in seen:
            continue
        seen.add(key)
        results.append(scan_url(url, text, known_bad=url in known_bad_urls))
    return results


def check_sender(name: str, email: str) -> Optional[dict]:
    """
    Display-name spoofing: 'PayPal Support <help@secure-mail.tk>'. Returns a result dict only
    when something is off (else None), so the UI stays quiet for normal mail.
    """
    email = (email or "").strip().lower()
    name = (name or "").strip()
    if "@" not in email:
        return None
    domain = email.rsplit("@", 1)[1]
    reg = registrable_domain(domain)
    score, reasons = 0, []

    name_tokens = _tokens(name)
    for brand, owners in BRANDS.items():
        if _brand_in(name_tokens, brand) and not _owns(brand, owners, reg):
            score += 50
            reasons.append(f"Sender name says '{brand}' but the email comes from {reg}")
            break

    m = re.search(r"[a-z0-9._%+-]+@([a-z0-9.-]+\.[a-z]{2,})", name.lower())
    if m and registrable_domain(m.group(1)) != reg:
        score += 40
        reasons.append("Sender name contains a different email address than the real sender")

    if domain.rsplit(".", 1)[-1] in SUSPICIOUS_TLDS:
        score += 15
        reasons.append(f"Sender domain {reg} uses a TLD common in throwaway phishing sites")
    if "xn--" in domain:
        score += 30
        reasons.append("Sender domain is a look-alike (punycode) domain")

    if not reasons:
        return None
    score = min(score, 100)
    return {"verdict": "dangerous" if score >= 60 else "suspicious" if score >= 30 else "low",
            "score": score, "reasons": reasons}
