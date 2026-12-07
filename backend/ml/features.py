"""
Shared URL & Page Feature Extractor for CatchPhish (Model A: 26 URL features, Model B: 48 features).

Model A (URL-lexical, 26 features) uses ZERO network I/O and zero third-party imports so it can
be mirrored 1:1 in JavaScript/TypeScript (`frontend/src/lib/urlFeatures.ts` and `extension/url_scorer.js`).
Model B (48 features) appends 22 page/DOM features computed safely via `ml.safe_fetch.safe_get`.

Feature definitions and design choices (including ambiguous dataset columns) are documented in
`backend/ml/data/FEATURE_DEFINITIONS.md`.
"""
from __future__ import annotations

import ipaddress
import math
import re
from collections import Counter
from typing import Dict, List, Optional
from urllib.parse import urlparse

URL_FEATURE_NAMES: List[str] = [
    "NumDots",
    "SubdomainLevel",
    "PathLevel",
    "UrlLength",
    "NumDash",
    "NumDashInHostname",
    "AtSymbol",
    "TildeSymbol",
    "NumUnderscore",
    "NumPercent",
    "NumQueryComponents",
    "NumAmpersand",
    "NumHash",
    "NumNumericChars",
    "NoHttps",
    "RandomString",
    "IpAddress",
    "DomainInSubdomains",
    "DomainInPaths",
    "HttpsInHostname",
    "HostnameLength",
    "PathLength",
    "QueryLength",
    "DoubleSlashInPath",
    "NumSensitiveWords",
    "EmbeddedBrandName",
]

PAGE_FEATURE_NAMES: List[str] = [
    "PctExtHyperlinks",
    "PctExtResourceUrls",
    "ExtFavicon",
    "InsecureForms",
    "RelativeFormAction",
    "ExtFormAction",
    "AbnormalFormAction",
    "PctNullSelfRedirectHyperlinks",
    "FrequentDomainNameMismatch",
    "FakeLinkInStatusBar",
    "RightClickDisabled",
    "PopUpWindow",
    "SubmitInfoToEmail",
    "IframeOrFrame",
    "MissingTitle",
    "ImagesOnlyInForm",
    "SubdomainLevelRT",
    "UrlLengthRT",
    "PctExtResourceUrlsRT",
    "AbnormalExtFormActionR",
    "ExtMetaScriptLinkRT",
    "PctExtNullSelfRedirectHyperlinksRT",
]

ALL_48_FEATURE_NAMES: List[str] = URL_FEATURE_NAMES + PAGE_FEATURE_NAMES

TWO_LABEL_SUFFIXES = {
    "co.uk", "org.uk", "ac.uk", "gov.uk", "co.in", "org.in", "net.in",
    "gov.in", "ac.in", "res.in", "co.jp", "com.au", "net.au", "org.au",
    "com.br", "com.cn", "co.nz", "co.za", "com.sg", "com.mx", "com.tr",
    "co.kr", "bank.in",
}

TLD_TOKENS = {
    "com", "net", "org", "info", "biz", "co", "in", "uk", "edu", "gov",
    "ru", "de", "xyz", "top", "tk", "ml", "ga", "cf", "gq",
}

SENSITIVE_WORDS = [
    "secure", "account", "webscr", "login", "ebayisapi", "signin",
    "banking", "confirm", "verify", "update", "password", "kyc", "otp",
    "wallet", "suspend", "paypal",
]

BRAND_OWNERS: Dict[str, set] = {
    "paypal": {"paypal.com", "paypal.me", "paypalobjects.com"},
    "google": {"google.com", "gmail.com", "googlemail.com", "googleusercontent.com", "googleapis.com", "gstatic.com", "youtube.com", "youtu.be", "google.co.in"},
    "microsoft": {"microsoft.com", "live.com", "office.com", "microsoftonline.com", "outlook.com"},
    "apple": {"apple.com", "icloud.com"},
    "amazon": {"amazon.com", "amazon.in", "amazon.co.uk", "amazonaws.com"},
    "netflix": {"netflix.com"},
    "facebook": {"facebook.com", "fb.com", "fb.me", "meta.com", "messenger.com"},
    "instagram": {"instagram.com"},
    "whatsapp": {"whatsapp.com"},
    "linkedin": {"linkedin.com"},
    "dropbox": {"dropbox.com"},
    "docusign": {"docusign.com", "docusign.net"},
    "chase": {"chase.com"},
    "wellsfargo": {"wellsfargo.com"},
    "citibank": {"citibank.com", "citi.com"},
    "bankofamerica": {"bankofamerica.com"},
    "hdfc": {"hdfcbank.com", "hdfcbank.net"},
    "icici": {"icicibank.com", "icicibank.co.in"},
    "sbi": {"sbi.co.in", "onlinesbi.sbi"},
    "axisbank": {"axisbank.com"},
    "paytm": {"paytm.com", "paytmbank.com"},
    "phonepe": {"phonepe.com"},
    "ebay": {"ebay.com", "ebay.co.uk", "ebay.in"},
    "adobe": {"adobe.com"},
    "yahoo": {"yahoo.com"},
}

_TOKEN_RE = re.compile(r"[a-zA-Z0-9]+")
_DOMAIN_IN_PATH_RE = re.compile(
    r"(?:^|[/?&=._-])([a-z0-9-]{2,}\.(?:com|net|org|info|biz|co|in|uk|ru|de|xyz|top|tk|ml|ga|cf|gq|html|htm|php))(?:$|[/?&#])",
    re.IGNORECASE,
)
_HEX_IP_RE = re.compile(r"^(?:0x[0-9a-f]+|\d{8,10})$", re.IGNORECASE)
_CONSONANT_RUN_RE = re.compile(r"[bcdfghjklmnpqrstvwxyz]{5,}", re.IGNORECASE)


def normalize_url_for_features(raw: str) -> str:
    s = (raw or "").strip()
    if not s:
        return ""
    if "://" not in s:
        s = "https://" + s
    return s


def _strip_port(netloc: str) -> str:
    host = netloc.split("@")[-1].lower()
    if host.startswith("["):
        end = host.find("]")
        return host[1:end] if end != -1 else host
    if ":" in host:
        host = host.split(":", 1)[0]
    return host.rstrip(".")


def _is_ip_host(hostname: str) -> int:
    if not hostname:
        return 0
    try:
        ipaddress.ip_address(hostname)
        return 1
    except ValueError:
        pass
    if _HEX_IP_RE.match(hostname):
        return 1
    # Check 0x58.0xcc.0xca.0x62 style hex dotted quads
    parts = hostname.split(".")
    if len(parts) == 4 and all(re.match(r"^(?:0x[0-9a-f]+|\d+)$", p, re.IGNORECASE) for p in parts):
        return 1
    return 0


def registrable_domain(hostname: str) -> str:
    if not hostname or _is_ip_host(hostname):
        return hostname
    labels = [p for p in hostname.split(".") if p]
    if len(labels) <= 2:
        return ".".join(labels)
    last_two = ".".join(labels[-2:])
    if last_two in TWO_LABEL_SUFFIXES and len(labels) >= 3:
        return ".".join(labels[-3:])
    return last_two


def _shannon_entropy(s: str) -> float:
    if not s:
        return 0.0
    counts = Counter(s)
    n = len(s)
    return -sum((c / n) * math.log2(c / n) for c in counts.values())


def _is_random_token(tok: str) -> bool:
    if len(tok) < 8:
        return False
    low = tok.lower()
    if _shannon_entropy(low) >= 3.4:
        return True
    if _CONSONANT_RUN_RE.search(low):
        return True
    transitions = sum(
        1 for i in range(1, len(low))
        if low[i].isdigit() != low[i - 1].isdigit()
    )
    return transitions >= 4


def extract_url_features(raw_url: str) -> Dict[str, float]:
    """
    Compute the 26 URL-derived features matching Phishing_Legitimate_full.csv.
    Must stay 100% identical to frontend/src/lib/urlFeatures.ts and extension/url_scorer.js.
    """
    url = normalize_url_for_features(raw_url)
    parsed = urlparse(url)
    scheme = (parsed.scheme or "").lower()
    hostname = _strip_port(parsed.netloc or "")
    path = parsed.path or ""
    query = parsed.query or ""

    is_ip = _is_ip_host(hostname)
    reg = registrable_domain(hostname)

    # Subdomain level: omit leading 'www.' when > 2 labels, subtract registered domain labels
    if is_ip or not hostname:
        subdomain_level = 0
        subdomain_labels: List[str] = []
    else:
        labels = [p for p in hostname.split(".") if p]
        if len(labels) > 2 and labels[0] == "www":
            labels = labels[1:]
        reg_labels = [p for p in registrable_domain(".".join(labels)).split(".") if p]
        subdomain_count = max(0, len(labels) - len(reg_labels))
        subdomain_level = subdomain_count
        subdomain_labels = labels[:subdomain_count]

    path_segments = [s for s in path.split("/") if s]
    query_parts = [q for q in query.split("&") if q] if query else []

    # RandomString: check alphanumeric tokens in hostname (excluding TLD), path, and query
    host_tokens = hostname.split(".")[:-1] if "." in hostname and not is_ip else [hostname]
    candidate_tokens = _TOKEN_RE.findall(" ".join(host_tokens) + " " + path + " " + query)
    random_string = 1 if any(_is_random_token(t) for t in candidate_tokens) else 0

    domain_in_subdomains = 1 if any(lbl in TLD_TOKENS for lbl in subdomain_labels) else 0
    path_and_query = path + ("?" + query if query else "")
    domain_in_paths = 1 if _DOMAIN_IN_PATH_RE.search(path_and_query) else 0

    low_url = url.lower()
    num_sensitive = sum(1 for w in SENSITIVE_WORDS if w in low_url)

    # EmbeddedBrandName: brand appears in subdomain labels or path, and reg domain is not official owner
    sub_and_path_tokens = set(_TOKEN_RE.findall(".".join(subdomain_labels) + " " + path.lower()))
    embedded_brand = 0
    for brand, owners in BRAND_OWNERS.items():
        if reg in owners:
            continue
        if brand in sub_and_path_tokens or any(
            brand in tok and len(brand) >= 5 for tok in sub_and_path_tokens
        ):
            embedded_brand = 1
            break

    return {
        "NumDots": float(url.count(".")),
        "SubdomainLevel": float(subdomain_level),
        "PathLevel": float(len(path_segments)),
        "UrlLength": float(len(url)),
        "NumDash": float(url.count("-")),
        "NumDashInHostname": float(hostname.count("-")),
        "AtSymbol": float(1 if "@" in url else 0),
        "TildeSymbol": float(1 if "~" in url else 0),
        "NumUnderscore": float(url.count("_")),
        "NumPercent": float(url.count("%")),
        "NumQueryComponents": float(len(query_parts)),
        "NumAmpersand": float(url.count("&")),
        "NumHash": float(1 if "#" in url else 0),
        "NumNumericChars": float(sum(1 for ch in url if "0" <= ch <= "9")),
        "NoHttps": float(0 if scheme == "https" else 1),
        "RandomString": float(random_string),
        "IpAddress": float(is_ip),
        "DomainInSubdomains": float(domain_in_subdomains),
        "DomainInPaths": float(domain_in_paths),
        "HttpsInHostname": float(1 if "https" in hostname else 0),
        "HostnameLength": float(len(hostname)),
        "PathLength": float(len(path)),
        "QueryLength": float(len(query)),
        "DoubleSlashInPath": float(1 if "//" in path else 0),
        "NumSensitiveWords": float(num_sensitive),
        "EmbeddedBrandName": float(embedded_brand),
    }


def extract_url_vector(raw_url: str) -> List[float]:
    feats = extract_url_features(raw_url)
    return [feats[name] for name in URL_FEATURE_NAMES]


def _rt_bucket_ratio(ratio: float, low_thr: float, high_thr: float) -> float:
    if ratio < low_thr:
        return 1.0
    if ratio <= high_thr:
        return 0.0
    return -1.0


def extract_full_48_features(raw_url: str, html_text: Optional[str] = None, fetch_ok: bool = False) -> Dict[str, float]:
    """
    Compute all 48 features (26 URL + 22 page-derived) for Model B (`deep=True`).
    If `html_text` is None and `fetch_ok` is False, page-derived features fall back to safe defaults.
    """
    feats = extract_url_features(raw_url)
    url = normalize_url_for_features(raw_url)
    hostname = _strip_port(urlparse(url).netloc or "")
    reg = registrable_domain(hostname)

    # RT transforms from URL features
    sub_lvl = feats["SubdomainLevel"]
    subdomain_rt = 1.0 if sub_lvl == 0 else (0.0 if sub_lvl == 1 else -1.0)
    ulen = feats["UrlLength"]
    url_len_rt = 1.0 if ulen < 54 else (0.0 if ulen <= 75 else -1.0)

    page_defaults: Dict[str, float] = {
        "PctExtHyperlinks": 0.0,
        "PctExtResourceUrls": 0.0,
        "ExtFavicon": 0.0,
        "InsecureForms": 0.0,
        "RelativeFormAction": 0.0,
        "ExtFormAction": 0.0,
        "AbnormalFormAction": 0.0,
        "PctNullSelfRedirectHyperlinks": 0.0,
        "FrequentDomainNameMismatch": 0.0,
        "FakeLinkInStatusBar": 0.0,
        "RightClickDisabled": 0.0,
        "PopUpWindow": 0.0,
        "SubmitInfoToEmail": 0.0,
        "IframeOrFrame": 0.0,
        "MissingTitle": 1.0 if not fetch_ok else 0.0,
        "ImagesOnlyInForm": 0.0,
        "SubdomainLevelRT": subdomain_rt,
        "UrlLengthRT": url_len_rt,
        "PctExtResourceUrlsRT": 1.0,
        "AbnormalExtFormActionR": 1.0,
        "ExtMetaScriptLinkRT": 1.0,
        "PctExtNullSelfRedirectHyperlinksRT": 1.0,
    }

    if html_text:
        try:
            from bs4 import BeautifulSoup
            soup = BeautifulSoup(html_text, "html.parser")

            anchors = soup.find_all("a", href=True)
            total_a = len(anchors)
            ext_a = 0
            null_a = 0
            ext_domains: Counter = Counter()
            for a in anchors:
                href = (a.get("href") or "").strip()
                low = href.lower()
                if low in ("", "#") or low.startswith("#") or "javascript:void" in low:
                    null_a += 1
                elif low.startswith("http://") or low.startswith("https://"):
                    ahost = _strip_port(urlparse(href).netloc or "")
                    areg = registrable_domain(ahost)
                    if areg and areg != reg:
                        ext_a += 1
                        ext_domains[areg] += 1

            pct_ext_a = ext_a / total_a if total_a else 0.0
            pct_null_a = null_a / total_a if total_a else 0.0

            res_tags = []
            for tag, attr in (("img", "src"), ("script", "src"), ("link", "href"), ("video", "src"), ("audio", "src")):
                for el in soup.find_all(tag):
                    val = el.get(attr)
                    if val:
                        res_tags.append(str(val).strip())
            ext_res = 0
            for rv in res_tags:
                if rv.lower().startswith(("http://", "https://")):
                    rreg = registrable_domain(_strip_port(urlparse(rv).netloc or ""))
                    if rreg and rreg != reg:
                        ext_res += 1
            pct_ext_res = ext_res / len(res_tags) if res_tags else 0.0

            ext_fav = 0.0
            for lk in soup.find_all("link", rel=True, href=True):
                rels = " ".join(lk.get("rel") or []).lower()
                if "icon" in rels:
                    fhref = str(lk.get("href") or "")
                    if fhref.lower().startswith(("http://", "https://")):
                        if registrable_domain(_strip_port(urlparse(fhref).netloc or "")) != reg:
                            ext_fav = 1.0

            forms = soup.find_all("form")
            insecure_forms = 0.0
            rel_form = 0.0
            ext_form = 0.0
            abn_form = 0.0
            submit_email = 0.0
            images_only_form = 0.0
            for fm in forms:
                action = (fm.get("action") or "").strip()
                low_act = action.lower()
                if low_act == "" or low_act in ("about:blank", "#", "javascript:void(0)"):
                    abn_form = 1.0
                elif low_act.startswith("mailto:"):
                    submit_email = 1.0
                    abn_form = 1.0
                elif low_act.startswith("http://"):
                    insecure_forms = 1.0
                    if registrable_domain(_strip_port(urlparse(action).netloc or "")) != reg:
                        ext_form = 1.0
                elif low_act.startswith("https://"):
                    if registrable_domain(_strip_port(urlparse(action).netloc or "")) != reg:
                        ext_form = 1.0
                else:
                    rel_form = 1.0
                if fm.find("img") and not fm.get_text(strip=True):
                    images_only_form = 1.0

            if "mailto:" in html_text.lower():
                submit_email = 1.0

            meta_links = soup.find_all(["meta", "script", "link"])
            ext_msl = 0
            tot_msl = 0
            for el in meta_links:
                val = el.get("src") or el.get("href") or ""
                if val:
                    tot_msl += 1
                    if str(val).lower().startswith(("http://", "https://")):
                        if registrable_domain(_strip_port(urlparse(str(val)).netloc or "")) != reg:
                            ext_msl += 1
            pct_msl = ext_msl / tot_msl if tot_msl else 0.0

            freq_mismatch = 1.0 if (ext_domains and ext_domains.most_common(1)[0][1] > (total_a - ext_a)) else 0.0
            title_tag = soup.find("title")
            missing_title = 0.0 if (title_tag and title_tag.get_text(strip=True)) else 1.0
            low_html = html_text.lower()

            page_defaults.update({
                "PctExtHyperlinks": round(pct_ext_a, 6),
                "PctExtResourceUrls": round(pct_ext_res, 6),
                "ExtFavicon": ext_fav,
                "InsecureForms": insecure_forms,
                "RelativeFormAction": rel_form,
                "ExtFormAction": ext_form,
                "AbnormalFormAction": abn_form,
                "PctNullSelfRedirectHyperlinks": round(pct_null_a, 6),
                "FrequentDomainNameMismatch": freq_mismatch,
                "FakeLinkInStatusBar": 1.0 if "onmouseover" in low_html else 0.0,
                "RightClickDisabled": 1.0 if ("event.button==2" in low_html.replace(" ", "") or "contextmenu" in low_html) else 0.0,
                "PopUpWindow": 1.0 if "window.open" in low_html else 0.0,
                "SubmitInfoToEmail": submit_email,
                "IframeOrFrame": 1.0 if (soup.find("iframe") or soup.find("frame")) else 0.0,
                "MissingTitle": missing_title,
                "ImagesOnlyInForm": images_only_form,
                "PctExtResourceUrlsRT": _rt_bucket_ratio(pct_ext_res, 0.22, 0.61),
                "AbnormalExtFormActionR": -1.0 if abn_form else (0.0 if ext_form else 1.0),
                "ExtMetaScriptLinkRT": _rt_bucket_ratio(pct_msl, 0.17, 0.81),
                "PctExtNullSelfRedirectHyperlinksRT": _rt_bucket_ratio(pct_null_a, 0.31, 0.67),
            })
        except Exception:
            pass

    feats.update(page_defaults)
    return feats
