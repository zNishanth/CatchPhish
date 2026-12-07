"""
Multi-Vector Threat Analyzer (`analyze_vector`) combining ML models and deterministic rules.

Honest coverage guarantees:
  - `url`: Model A (26 URL features) + rules; + Model B (48 features via safe_fetch) when deep=True
  - `smishing`: Calibrated TF-IDF Smishing model + rules + secondary "scam call script pattern" signal
  - `pharming`: Domain-lexical/char model ("machine-generated domain pattern") + homograph/punycode/lookalike rules + deep DNS/TLS check
  - `email`, `bec`, `clone`, `bulk`: Deterministic rules primary (validated on 200 emails) + tiny TF-IDF secondary signal
  - `whaling`, `oauth`, `quishing`, `angler`: Rules only (zero ML claims)
"""
from __future__ import annotations

import re
import socket
import ssl
from datetime import datetime, timezone
from typing import Any, Dict, List
from urllib.parse import parse_qs, urlparse

from ml.dynamic_model import get_model_manager
from ml.features import registrable_domain
from ml.safe_fetch import safe_get
from ml.scanner import BRANDS, SHORTENERS, SUSPICIOUS_TLDS, check_sender, normalize_url, scan_url
from ml.training.validate_email import evaluate_email_rules

ALL_VECTORS = [
    "auto",
    "url",
    "smishing",
    "pharming",
    "email",
    "bec",
    "clone",
    "bulk",
    "whaling",
    "oauth",
    "quishing",
    "angler",
]

_URL_IN_TEXT_RE = re.compile(r"https?://[^\s<>\"')]+", re.I)
_SMS_LURE_RE = re.compile(
    r"\b(otp|kyc|fastag|upi|pan\s*card|aadhaar|prize|lottery|reward|courier|customs|parcel|blocked|suspended|refund|claim|digital\s*arrest)\b",
    re.I,
)
_EXEC_ROLE_RE = re.compile(r"\b(ceo|cfo|cto|founder|managing director|chairman|president|vp finance|board)\b", re.I)
_WHALING_LURE_RE = re.compile(r"\b(wire|swift|iban|gift\s*card|w-2|tax\s*forms|payroll|confidential|acquisition|urgent\s*transfer|do\s*not\s*discuss)\b", re.I)
_ANGLER_LURE_RE = re.compile(r"\b(dm\s*us|ticket\s*#|support\s*desk|seed\s*phrase|recovery\s*phrase|metamask|anydesk|teamviewer|validate\s*wallet|verify\s*account)\b", re.I)
_OAUTH_SENSITIVE_SCOPES = {"mail.read", "mail.send", "offline_access", "files.readwrite.all", "full_access", "admin", "write:org"}


def _verdict_from_score(score: int, allowlisted: bool = False) -> tuple[str, str]:
    if allowlisted and score < 30:
        return "safe", "SAFE"
    if score >= 60:
        return "dangerous", "HIGH"
    if score >= 30:
        return "suspicious", "MEDIUM"
    return "low", "LOW"


def _infer_vector(payload: Dict[str, Any]) -> str:
    url = str(payload.get("url") or "").strip()
    text = str(payload.get("text") or "").strip()
    subject = str(payload.get("subject") or "").strip()
    sender_email = str(payload.get("sender_email") or "").strip()
    domain = str(payload.get("domain") or "").strip()
    image_b64 = str(payload.get("image_base64") or "").strip()

    if image_b64:
        return "quishing"
    if domain and not url and not text:
        return "pharming"
    if url:
        low_u = url.lower()
        if "client_id=" in low_u and ("redirect_uri=" in low_u or "scope=" in low_u or "authorize" in low_u):
            return "oauth"
        return "url"
    if subject or sender_email:
        return "email"
    if text:
        low = text.lower()
        if "qr" in low and _URL_IN_TEXT_RE.search(text):
            return "quishing"
        if "@" in text and ("support" in low or "ticket" in low or "seed phrase" in low):
            return "angler"
        return "smishing"
    return "url"


def _analyze_url_vector(payload: Dict[str, Any], deep: bool) -> Dict[str, Any]:
    mgr = get_model_manager()
    raw_url = str(payload.get("url") or payload.get("text") or "").strip()
    link_text = str(payload.get("link_text") or "").strip()
    known_bad = bool(payload.get("known_bad", False))

    rule_res = scan_url(raw_url, link_text=link_text, known_bad=known_bad)
    if rule_res["verdict"] == "unknown":
        return {
            "verdict": "unknown",
            "score": 0,
            "risk_level": "LOW",
            "confidence": 0.0,
            "reasons": rule_res["reasons"],
            "signals": [{"name": "url_validation", "score": 0, "source": "rule", "detail": rule_res["reasons"][0]}],
            "coverage": {"ml_backed": True, "data_note": "Trained on Phishing_Legitimate_full.csv (10k rows)"},
        }

    resolved = rule_res.get("resolved_url", raw_url)
    host = (urlparse(resolved).hostname or "").lower()
    allowlisted = mgr.is_allowlisted_domain(host) or rule_res["verdict"] == "safe"

    fast_ml = mgr.score_url_fast(resolved)
    p_fast = fast_ml.get("phishing_probability", 0.0) if fast_ml.get("available") else 0.0

    signals = [
        {"name": "rule_scanner", "score": rule_res["score"], "source": "rule", "detail": "; ".join(rule_res["reasons"][:3])},
    ]
    if allowlisted:
        signals.append({"name": "top5k_allowlist", "score": 0.0, "source": "allowlist", "detail": f"Registrable domain '{registrable_domain(host)}' is in Tranco top-5k allowlist"})
    if fast_ml.get("available"):
        signals.append({"name": "model_a_url_26", "score": round(p_fast * 100, 1), "source": "ml", "detail": f"Model A (26 URL features) phishing probability: {p_fast:.1%}"})

    # Combine rule score + ML probability while guarding allowlisted domains against HTTPS distribution shift
    ml_points = int(round(p_fast * 70)) if not allowlisted else 0
    combined_score = min(100, max(rule_res["score"], ml_points) if rule_res["score"] > 0 else ml_points)
    if allowlisted and rule_res["score"] < 40 and not known_bad:
        combined_score = min(rule_res["score"], 10)

    reasons = list(rule_res["reasons"])
    if fast_ml.get("available") and p_fast >= 0.65 and not allowlisted:
        reasons.append(f"URL-lexical Model A flagged high phishing probability ({p_fast:.0%})")

    deep_used = False
    if deep:
        resp = safe_get(resolved, timeout=5.0)
        html = resp.text if resp is not None else None
        deep_ml = mgr.score_url_deep(resolved, html_text=html, fetch_ok=(resp is not None))
        deep_used = True
        if deep_ml.get("available"):
            p_deep = deep_ml["phishing_probability"]
            signals.append({
                "name": "model_b_deep_48",
                "score": round(p_deep * 100, 1),
                "source": "ml",
                "detail": f"Model B (48 features, page fetch={'ok' if resp is not None else 'blocked/unavailable'}) prob: {p_deep:.1%}",
            })
            if not allowlisted:
                combined_score = min(100, max(combined_score, int(round(p_deep * 85))))
                if p_deep >= 0.65:
                    reasons.append(f"Deep 48-feature Model B flagged phishing probability ({p_deep:.0%})")

    verdict, risk = _verdict_from_score(combined_score, allowlisted=allowlisted)
    conf = max(p_fast, combined_score / 100.0) if verdict in ("dangerous", "suspicious") else max(1.0 - p_fast, 1.0 - combined_score / 100.0)
    return {
        "verdict": verdict,
        "score": int(combined_score),
        "risk_level": risk,
        "confidence": round(min(0.99, max(0.5, conf)), 4),
        "reasons": list(dict.fromkeys(reasons)),
        "signals": signals,
        "deep_used": deep_used,
        "coverage": {"ml_backed": True, "data_note": "Trained on Phishing_Legitimate_full.csv (Model A: 26 URL features; Model B: 48 features)"},
    }


def _analyze_smishing_vector(payload: Dict[str, Any]) -> Dict[str, Any]:
    mgr = get_model_manager()
    text = str(payload.get("text") or "").strip()
    reasons: List[str] = []
    signals: List[Dict[str, Any]] = []
    rule_score = 0

    lures = _SMS_LURE_RE.findall(text)
    if lures:
        rule_score += min(35, 15 * len(set(l.lower() for l in lures)))
        reasons.append("Urgency/banking/OTP lure keywords: " + ", ".join(sorted(set(l.lower() for l in lures))[:4]))

    urls = _URL_IN_TEXT_RE.findall(text)
    for u in urls[:5]:
        ur = scan_url(u)
        if ur["verdict"] == "dangerous":
            rule_score += 45
            reasons.extend(ur["reasons"][:2])
        elif ur["verdict"] == "suspicious":
            rule_score += 25
            reasons.extend(ur["reasons"][:2])
        else:
            host = (urlparse(u).hostname or "").lower()
            if registrable_domain(host) in SHORTENERS:
                rule_score += 25
                reasons.append("SMS contains URL shortener")

    if rule_score > 0:
        signals.append({"name": "smishing_rules", "score": min(100, rule_score), "source": "rule", "detail": "; ".join(reasons[:3])})

    sms_ml = mgr.score_smishing(text)
    call_ml = mgr.score_scam_call(text)
    ml_points = 0
    if sms_ml.get("available"):
        p_smish = sms_ml["smishing_prob"]
        signals.append({
            "name": "smishing_classifier",
            "score": round(p_smish * 100, 1),
            "source": "ml",
            "detail": f"Dataset_5971 model predicted '{sms_ml['predicted_class']}' (smishing prob: {p_smish:.1%})",
        })
        if p_smish >= 0.5:
            ml_points = max(ml_points, int(round(p_smish * 80)))
            reasons.append(f"Smishing text classifier flagged message ({p_smish:.0%})")
        elif sms_ml["predicted_class"] == "spam":
            ml_points = max(ml_points, 35)
            reasons.append("SMS classifier indicates commercial spam pattern")

    if call_ml.get("available"):
        p_call = call_ml["scam_prob"]
        signals.append({
            "name": "scam_call_script_pattern",
            "score": round(p_call * 100, 1),
            "source": "ml",
            "detail": f"Scam call script pattern (synthetic Hinglish+English model): {p_call:.1%}",
        })
        # Secondary signal only: require high confidence AND either non-ham SMS score or scam-call context
        has_call_context = bool(re.search(r"\b(police|cbi|arrest|kyc|aadhaar|otp|bank|parcel|customs|lottery|account|verify|transfer|upi|block|suspend|sir|madam|refund)\b", text, re.I))
        if (p_call >= 0.82 and (sms_ml.get("smishing_prob", 0.0) >= 0.10 or rule_score > 0 or has_call_context)) or (p_call >= 0.75 and sms_ml.get("smishing_prob", 0.0) >= 0.15 and rule_score > 0):
            ml_points = max(ml_points, int(round(p_call * 65)))
            reasons.append(f"Matches scam call script pattern ({p_call:.0%}, synthetic signal)")

    score = min(100, max(rule_score, ml_points) + (15 if rule_score >= 25 and ml_points >= 40 else 0))
    verdict, risk = _verdict_from_score(score)
    if not reasons:
        reasons = ["No smishing or scam-script indicators detected"]
    return {
        "verdict": verdict,
        "score": int(score),
        "risk_level": risk,
        "confidence": round(max(score / 100.0, 1.0 - score / 100.0), 4),
        "reasons": list(dict.fromkeys(reasons)),
        "signals": signals,
        "coverage": {
            "ml_backed": True,
            "data_note": "Smishing model trained on Dataset_5971.csv; 'scam call script pattern' is a synthetic/LLM secondary signal.",
        },
    }


def _analyze_pharming_vector(payload: Dict[str, Any], deep: bool) -> Dict[str, Any]:
    mgr = get_model_manager()
    raw = str(payload.get("domain") or payload.get("url") or payload.get("text") or "").strip()
    host = (urlparse(normalize_url(raw) or "").hostname or raw).lower().strip(".")
    reg = registrable_domain(host)
    allowlisted = mgr.is_allowlisted_domain(host)

    score = 0
    reasons: List[str] = []
    signals: List[Dict[str, Any]] = []

    if "xn--" in host:
        score += 45
        reasons.append("Internationalized punycode domain (xn--), possible IDN homograph")
    if any(ord(ch) > 127 for ch in host):
        score += 45
        reasons.append("Non-ASCII Unicode characters in domain (homograph risk)")
    tld = host.rsplit(".", 1)[-1] if "." in host else ""
    if tld in SUSPICIOUS_TLDS:
        score += 20
        reasons.append(f"Throwaway/high-abuse TLD '.{tld}'")
    if not allowlisted:
        for brand, owners in BRANDS.items():
            if brand in host and reg not in owners:
                score += 40
                reasons.append(f"Lookalike domain mentions '{brand}' outside official domains")
                break

    if allowlisted:
        signals.append({"name": "top5k_allowlist", "score": 0, "source": "allowlist", "detail": f"Domain '{reg}' is in Tranco top-5k allowlist"})

    dom_ml = mgr.score_domain(host)
    if dom_ml.get("available"):
        p_gen = dom_ml["suspicious_prob"]
        signals.append({
            "name": "machine_generated_domain_pattern",
            "score": round(p_gen * 100, 1),
            "source": "ml",
            "detail": f"Domain lexical model predicted '{dom_ml['class_name']}' (prob: {p_gen:.1%}) — detects generated/tunneling domains, NOT DNS spoofing answers",
        })
        if not allowlisted and dom_ml["predicted_class"] in (1, 2):
            pts = 65 if dom_ml["predicted_class"] == 2 else 55
            score = max(score, pts)
            reasons.append(f"Machine-generated domain pattern detected ({dom_ml['class_name']})")

    deep_used = False
    if deep and host:
        deep_used = True
        try:
            ips = sorted({info[4][0] for info in socket.getaddrinfo(host, 443, proto=socket.IPPROTO_TCP)})
            signals.append({"name": "deep_dns_resolver", "score": 0, "source": "rule", "detail": f"Resolved A/AAAA records: {', '.join(ips[:3])}"})
        except OSError as exc:
            score = min(100, score + 15)
            reasons.append(f"DNS resolution failed ({exc})")
            signals.append({"name": "deep_dns_resolver", "score": 15, "source": "rule", "detail": f"DNS lookup failed: {exc}"})
        try:
            ctx = ssl.create_default_context()
            with socket.create_connection((host, 443), timeout=3.0) as sock:
                with ctx.wrap_socket(sock, server_hostname=host) as ssock:
                    cert = ssock.getpeercert()
                    signals.append({"name": "deep_tls_cert", "score": 0, "source": "rule", "detail": f"Valid TLS certificate (subject: {cert.get('subject', ())[:1]})"})
        except Exception as exc:
            signals.append({"name": "deep_tls_cert", "score": 15, "source": "rule", "detail": f"TLS check did not validate: {exc}"})

    score = min(100, score)
    if allowlisted and score < 40:
        score = 0
    verdict, risk = _verdict_from_score(score, allowlisted=allowlisted)
    if not reasons:
        reasons = ["Domain passed lexical, homograph, and generated-pattern checks"]
    return {
        "verdict": verdict,
        "score": int(score),
        "risk_level": risk,
        "confidence": round(max(score / 100.0, 1.0 - score / 100.0), 4),
        "reasons": list(dict.fromkeys(reasons)),
        "signals": signals,
        "deep_used": deep_used,
        "coverage": {
            "ml_backed": True,
            "data_note": "Partial ML: dnsspoofing.csv detects machine-generated/tunneling domains, NOT spoofed DNS packets; combined with homograph/punycode/TLS rules.",
        },
    }


def _analyze_email_family(vector: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    mgr = get_model_manager()
    subject = str(payload.get("subject") or "").strip()
    body = str(payload.get("body") or payload.get("text") or "").strip()
    sender_name = str(payload.get("sender_name") or "").strip()
    sender_email = str(payload.get("sender_email") or "").strip()

    rule_res = evaluate_email_rules(subject, body, sender_email)
    score = rule_res["score"]
    reasons = list(rule_res["reasons"])
    signals = [{"name": f"{vector}_rules", "score": score, "source": "rule", "detail": "; ".join(reasons[:3]) or "No rule hits"}]

    if sender_email:
        s_res = check_sender(sender_name, sender_email)
        if s_res:
            score = min(100, max(score, s_res["score"]) + 20)
            reasons.extend(s_res["reasons"])
            signals.append({"name": "sender_spoof_check", "score": s_res["score"], "source": "rule", "detail": "; ".join(s_res["reasons"])})

    if vector == "bec" and (_EXEC_ROLE_RE.search(f"{subject} {body} {sender_name}") and _WHALING_LURE_RE.search(f"{subject} {body}")):
        score = min(100, max(score, 75))
        reasons.append("BEC pattern: executive authority + urgent payment/wire request")
    elif vector == "clone":
        # Check if multiple links mimic brand domains
        urls = _URL_IN_TEXT_RE.findall(body)
        if any(scan_url(u)["verdict"] in ("dangerous", "suspicious") for u in urls[:10]):
            score = min(100, max(score, 65))
            reasons.append("Cloned brand link mismatch detected")
    elif vector == "bulk":
        if re.search(r"\b(unsubscribe|winner|claim now|limited time|100% free|act now)\b", f"{subject} {body}", re.I):
            score = min(100, max(score, 45))
            reasons.append("Bulk phishing/spam campaign markers")

    sec_ml = mgr.score_email_secondary(f"{subject}\n{body}")
    if sec_ml.get("available"):
        p_e = sec_ml["phishing_prob"]
        signals.append({
            "name": "email_tfidf_secondary",
            "score": round(p_e * 100, 1),
            "source": "ml",
            "detail": f"Secondary TF-IDF signal (n=200 dataset, wide CI): {p_e:.1%}",
        })
        if p_e >= 0.70 and score > 0:
            score = min(100, max(score, int(round(p_e * 75))))

    verdict, risk = _verdict_from_score(score)
    if not reasons:
        reasons = ["No phishing or BEC indicators detected by rules"]
    return {
        "verdict": verdict,
        "score": int(score),
        "risk_level": risk,
        "confidence": round(max(score / 100.0, 1.0 - score / 100.0), 4),
        "reasons": list(dict.fromkeys(reasons)),
        "signals": signals,
        "coverage": {
            "ml_backed": False,
            "data_note": "Rules primary; validated on 200-email JSONL (only 2 BEC rows, wide error bars). Secondary TF-IDF is advisory only.",
        },
    }


def _analyze_rules_only_vector(vector: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    text = str(payload.get("text") or payload.get("body") or "").strip()
    url = str(payload.get("url") or "").strip()
    sender_name = str(payload.get("sender_name") or "").strip()
    sender_email = str(payload.get("sender_email") or "").strip()
    combined = f"{payload.get('subject', '')}\n{text}\n{url}".strip()

    score = 0
    reasons: List[str] = []

    if vector == "whaling":
        if _EXEC_ROLE_RE.search(f"{sender_name} {combined}"):
            score += 35
            reasons.append("Targets or impersonates C-suite/executive role")
        if _WHALING_LURE_RE.search(combined):
            score += 40
            reasons.append("High-value wire/payroll/tax/confidential transfer lure")
        if sender_email:
            s_res = check_sender(sender_name, sender_email)
            if s_res:
                score += 35
                reasons.extend(s_res["reasons"])
    elif vector == "oauth":
        target = url or (_URL_IN_TEXT_RE.search(text).group(0) if _URL_IN_TEXT_RE.search(text) else "")
        p = urlparse(normalize_url(target) or "")
        qs = parse_qs(p.query)
        redir = (qs.get("redirect_uri") or [""])[0]
        scopes = " ".join(qs.get("scope") or []).lower()
        if redir:
            rr = scan_url(redir)
            rhost = (urlparse(redir).hostname or "").lower()
            if rr["verdict"] in ("dangerous", "suspicious") or (rhost and rhost.rsplit(".", 1)[-1] in SUSPICIOUS_TLDS):
                score += 50
                reasons.append(f"OAuth redirect_uri points to risky destination ({rhost})")
        hit_scopes = [sc for sc in _OAUTH_SENSITIVE_SCOPES if sc in scopes or sc in combined.lower()]
        if hit_scopes:
            score += 35
            reasons.append("Requests sensitive OAuth scopes: " + ", ".join(sorted(hit_scopes)))
        if not target and re.search(r"\b(grant access|authorize app|consent|oauth)\b", combined, re.I):
            score += 30
            reasons.append("Third-party app OAuth consent prompt")
    elif vector == "angler":
        if _ANGLER_LURE_RE.search(combined):
            score += 45
            reasons.append("Fake customer-support/social-handle/wallet-recovery lure")
        urls = _URL_IN_TEXT_RE.findall(combined)
        for u in urls[:5]:
            ur = scan_url(u)
            if ur["verdict"] in ("dangerous", "suspicious"):
                score += 40
                reasons.extend(ur["reasons"])

    score = min(100, score)
    verdict, risk = _verdict_from_score(score)
    if not reasons:
        reasons = [f"No {vector} rule indicators matched"]
    return {
        "verdict": verdict,
        "score": int(score),
        "risk_level": risk,
        "confidence": round(max(score / 100.0, 1.0 - score / 100.0), 4),
        "reasons": list(dict.fromkeys(reasons)),
        "signals": [{"name": f"{vector}_rules_only", "score": score, "source": "rule", "detail": "; ".join(reasons[:3])}],
        "coverage": {
            "ml_backed": False,
            "data_note": f"Rules only: no real training data exists for '{vector}' in datasets.zip; verified with synthetic tests.",
        },
    }


def _analyze_quishing_vector(payload: Dict[str, Any]) -> Dict[str, Any]:
    import base64
    mgr = get_model_manager()
    text = str(payload.get("text") or payload.get("url") or "").strip()
    img_b64 = str(payload.get("image_base64") or "").strip()

    signals: List[Dict[str, Any]] = []
    reasons: List[str] = []
    score = 0
    decoded_payload = ""

    if img_b64:
        if "," in img_b64 and img_b64.startswith("data:"):
            img_b64 = img_b64.split(",", 1)[1]
        try:
            raw_bytes = base64.b64decode(img_b64)
            img_res = mgr.score_quishing_image(raw_bytes)
            if img_res.get("decoded_text"):
                decoded_payload = img_res["decoded_text"]
                text = (text + "\n" + decoded_payload).strip()
                signals.append({"name": "qr_decode", "score": 0, "source": "rule", "detail": f"Decoded QR payload: {decoded_payload[:120]}"})
            if img_res.get("available"):
                p_img = img_res["image_phish_prob"]
                signals.append({"name": "quishing_image_model", "score": round(p_img * 100, 1), "source": "ml", "detail": f"QR visual/structural model (263 features): {p_img:.1%}"})
                if p_img >= 0.60:
                    score = max(score, int(round(p_img * 70)))
                    reasons.append(f"QR visual structure matches malicious QR profile ({p_img:.0%})")
        except Exception as exc:
            reasons.append(f"Could not decode QR image: {exc}")

    urls = _URL_IN_TEXT_RE.findall(text)
    target_for_ml = decoded_payload or (urls[0] if urls else text)
    allowlisted = False
    for u in urls[:5]:
        ur = scan_url(u)
        if ur["verdict"] == "safe":
            allowlisted = True
        if ur["verdict"] in ("dangerous", "suspicious"):
            score = max(score, max(45, ur["score"]))
            reasons.extend(ur["reasons"])
        elif registrable_domain((urlparse(u).hostname or "").lower()) in SHORTENERS:
            score = max(score, 30)
            reasons.append("QR payload uses URL shortener")

    if re.search(r"\b(scan\s*qr|qr\s*code|2fa\s*reset|mfa\s*re-?enroll|parking\s*fine|upi\s*collect)\b", text, re.I):
        score = min(100, score + 35)
        reasons.append("Quishing pretext (QR-based 2FA/payment/credential lure)")

    if target_for_ml:
        host = (urlparse(normalize_url(target_for_ml) or "").hostname or "").lower()
        if mgr.is_allowlisted_domain(host):
            allowlisted = True
        ml_res = mgr.score_quishing_payload(target_for_ml)
        if ml_res.get("available"):
            p_ml = ml_res["phishing_prob"]
            signals.append({
                "name": "quishing_payload_model",
                "score": round(p_ml * 100, 1),
                "source": "ml",
                "detail": f"Kaggle qr-code-quishing-200k payload ML probability: {p_ml:.1%}",
            })
            if not allowlisted and p_ml >= 0.55:
                score = min(100, max(score, int(round(p_ml * 85))))
                reasons.append(f"Quishing payload ML flagged embedded URL/string ({p_ml:.0%})")

    score = min(100, score)
    if allowlisted and score < 40:
        score = min(score, 10)
    verdict, risk = _verdict_from_score(score, allowlisted=allowlisted)
    if not reasons:
        reasons = ["No quishing indicators found"]
    return {
        "verdict": verdict,
        "score": int(score),
        "risk_level": risk,
        "confidence": round(max(score / 100.0, 1.0 - score / 100.0), 4),
        "reasons": list(dict.fromkeys(reasons)),
        "signals": signals or [{"name": "quishing_rules", "score": score, "source": "rule", "detail": "; ".join(reasons[:3])}],
        "coverage": {
            "ml_backed": True,
            "data_note": "Trained on Kaggle ikhwanulahsan/qr-code-quishing-200k (20k stratified QR decode + image sample).",
        },
    }


def analyze_vector(vector: str = "auto", payload: Dict[str, Any] | None = None, deep: bool = False) -> Dict[str, Any]:
    payload = payload or {}
    req_vec = (vector or "auto").strip().lower()
    if req_vec not in ALL_VECTORS:
        req_vec = "auto"
    resolved = _infer_vector(payload) if req_vec == "auto" else req_vec

    if resolved == "url":
        res = _analyze_url_vector(payload, deep=deep)
    elif resolved == "smishing":
        res = _analyze_smishing_vector(payload)
    elif resolved == "pharming":
        res = _analyze_pharming_vector(payload, deep=deep)
    elif resolved == "quishing":
        res = _analyze_quishing_vector(payload)
    elif resolved in ("email", "bec", "clone", "bulk"):
        res = _analyze_email_family(resolved, payload)
    else:
        res = _analyze_rules_only_vector(resolved, payload)

    return {
        "vector": resolved,
        "requested_vector": req_vec,
        "verdict": res["verdict"],
        "score": res["score"],
        "risk_level": res["risk_level"],
        "confidence": res["confidence"],
        "reasons": res["reasons"],
        "signals": res["signals"],
        "coverage": res["coverage"],
        "deep_used": bool(res.get("deep_used", False)),
        "timestamp": datetime.now(timezone.utc).isoformat(),
    }
