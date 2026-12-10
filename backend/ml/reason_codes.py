"""
Machine-readable reason codes and 0-100 risk_score / verdict mapping for CatchPhish.
Backend returns only structured {code, severity, points, params}; the extension
translates codes into the user's selected language.
"""
from __future__ import annotations

import re
from typing import Any, Dict, List


def score_to_verdict(risk_score: int) -> str:
    """Map 0-100 risk_score to safe (0-39), suspicious (40-80), or dangerous (>80)."""
    s = max(0, min(100, int(risk_score)))
    if s <= 39:
        return "safe"
    if s <= 80:
        return "suspicious"
    return "dangerous"


def _reason(code: str, severity: str, points: int, params: Dict[str, Any] | None = None) -> Dict[str, Any]:
    return {
        "code": code,
        "severity": severity,
        "points": int(points),
        "params": params or {},
    }


def map_raw_reasons(raw_reasons: List[str], url: str = "", score: int = 0) -> List[Dict[str, Any]]:
    """Convert legacy/heuristic reason strings into structured {code, severity, points, params}."""
    out: List[Dict[str, Any]] = []
    seen = set()

    def add(code: str, severity: str, points: int, params: Dict[str, Any] | None = None) -> None:
        if code not in seen:
            seen.add(code)
            out.append(_reason(code, severity, points, params))

    for r in raw_reasons or []:
        rl = str(r).lower()
        if "blocklist" in rl or "community" in rl or "reported" in rl:
            add("COMMUNITY_REPORTED", "high", 45)
        elif "ip" in rl and ("host" in rl or "address" in rl or "literal" in rl):
            add("IP_LITERAL_HOST", "high", 25)
        elif "punycode" in rl or "homograph" in rl or "xn--" in rl:
            add("PUNYCODE_HOMOGRAPH", "high", 30)
        elif "brand" in rl or "impersonat" in rl or "lookalike" in rl or "mismatch" in rl:
            add("BRAND_IMPERSONATION", "high", 30)
        elif "typosquat" in rl:
            add("TYPOSQUATTING", "high", 25)
        elif "tld" in rl:
            add("SUSPICIOUS_TLD", "med", 15)
        elif "shortener" in rl or "shortened" in rl:
            add("URL_SHORTENER", "med", 15)
        elif "subdomain" in rl:
            add("EXCESSIVE_SUBDOMAINS", "med", 15)
        elif "entropy" in rl or "dga" in rl:
            add("HIGH_ENTROPY_DOMAIN_DGA", "med", 20)
        elif "https" in rl or "http://" in rl or "insecure" in rl:
            add("NO_HTTPS", "low", 10)
        elif "tls" in rl or "ssl" in rl or "cert" in rl:
            add("INVALID_TLS", "high", 25)
        elif "whois" in rl or "age" in rl or "new domain" in rl:
            m = re.search(r"(\d+)\s*day", rl)
            params = {"domainAgeDays": int(m.group(1))} if m else {}
            add("NEW_DOMAIN_AGE", "high", 25, params)
        elif "redirect" in rl:
            add("REDIRECT_CHAIN", "med", 15)
        elif "@" in rl or "at_symbol" in rl:
            add("AT_SYMBOL_IN_URL", "med", 15)
        elif "apk" in rl:
            add("APK_DOWNLOAD", "high", 35)
        elif "long" in rl or "obfuscat" in rl or "encoded" in rl:
            add("LONG_OBFUSCATED_URL", "med", 15)
        elif "login" in rl or "form" in rl:
            add("LOGIN_FORM_ON_MISMATCHED_DOMAIN", "high", 25)

    # URL-level fallback checks if no structured reasons were extracted yet
    ul = (url or "").lower()
    if ul.startswith("http://"):
        add("NO_HTTPS", "low", 10)
    if "@" in ul:
        add("AT_SYMBOL_IN_URL", "med", 15)
    if "xn--" in ul:
        add("PUNYCODE_HOMOGRAPH", "high", 30)
    if len(ul) > 120:
        add("LONG_OBFUSCATED_URL", "med", 15)
    if score >= 40 and not out:
        add("ML_PHISHING_SIGNAL", "high" if score > 80 else "med", int(score))

    return out
