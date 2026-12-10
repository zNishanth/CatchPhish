"""
Django REST Framework Views — catchPhish.

  GET  /api/health/        – liveness check (extension "Test connection")
  POST /api/scan/          – FAST link scan (no network, ~ms). Used by the Gmail extension.
  POST /api/detect/        – DEEP scan: ML model + whois + page fetch (slow, rate-limited)
  POST /api/report/        – Community report (auth)
  POST /api/chain-report/  – Record a reported URL's hash on-chain (auth)
  POST /api/signup/, GET /api/stats/
"""
import json
import logging
import threading
import time
from collections import deque
from datetime import datetime, timezone

from django.conf import settings
from django.core.cache import cache
from django.http import StreamingHttpResponse
from rest_framework import generics, pagination, status
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.throttling import ScopedRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView, TokenRefreshView

from ml.dynamic_model import get_model_manager
from ml.reason_codes import map_raw_reasons, score_to_verdict
from ml.scanner import check_sender, scan_many
from ml.vector_analyzer import ALL_VECTORS, analyze_vector

from .models import ReportedURL
from .serializer import (
    ChainReportSerializer,
    ReportedURLSSerializer,
    ScanSerializer,
    SignupSerializer,
    URLSerializer,
)

logger = logging.getLogger(__name__)

SCAN_CACHE_SECONDS = 300

_FEED_LOCK = threading.Lock()
_FEED_EVENTS: deque = deque(maxlen=200)
_FEED_SEQ = 0


def _record_feed_event(event: dict) -> dict:
    global _FEED_SEQ
    with _FEED_LOCK:
        _FEED_SEQ += 1
        item = {
            "id": _FEED_SEQ,
            "timestamp": event.get("timestamp") or datetime.now(timezone.utc).isoformat(),
            **event,
        }
        _FEED_EVENTS.appendleft(item)
        return item


class HealthView(APIView):
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request):
        return Response({"status": "ok", "service": "catchphish"})


class ThrottledTokenObtainPairView(TokenObtainPairView):
    """Login, rate-limited (scope 'auth') so passwords cannot be brute-forced at full speed."""
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


class ThrottledTokenRefreshView(TokenRefreshView):
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"


class SignUPView(generics.CreateAPIView):
    serializer_class = SignupSerializer
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "auth"

    def post(self, request):
        data = self.serializer_class(data=request.data)
        if data.is_valid():
            data.save()
            return Response(status=status.HTTP_201_CREATED)
        return Response(data.errors, status=status.HTTP_400_BAD_REQUEST)


class ScanView(APIView):
    """
    FAST path for the Gmail extension.

    POST { "links": [ {"url": "...", "text": "visible link text"}, ... ],      (max 60)
           "sender": {"name": "PayPal Support", "email": "x@y.com"} }            (optional)
    -> { "results": [ {url, resolved_url, verdict, score, reasons[]}, ... ],     (1:1 with input order)
         "sender":  {verdict, score, reasons[]} | null }

    No network access is made while scoring. Community-confirmed bad URLs (DB) are applied
    on top, so a URL that people reported is flagged even if it looks clean lexically.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "scan"

    def post(self, request):
        ser = ScanSerializer(data=request.data)
        if not ser.is_valid():
            return Response(ser.errors, status=status.HTTP_400_BAD_REQUEST)

        items = list(ser.validated_data.get("links") or [])
        page_url = (ser.validated_data.get("page_url") or "").strip()
        urls = {i["url"] for i in items}
        if page_url:
            urls.add(page_url)

        # One indexed query for the whole batch.
        known_bad = set(
            ReportedURL.objects.filter(url__in=urls, confirmed=True).values_list("url", flat=True)
        ) if urls else set()

        results = []
        for item in items:
            key = "scan:" + json.dumps([item["url"], item["text"], item["url"] in known_bad])
            hit = cache.get(key)
            if hit is None:
                scored = scan_many([item], known_bad_urls=known_bad)
                hit = scored[0] if scored else None
                cache.set(key, hit, SCAN_CACHE_SECONDS)
            if hit:
                results.append(hit)
        sender = ser.validated_data.get("sender")
        sender_result = check_sender(sender["name"], sender["email"]) if sender else None
        for res in results[:5]:
            if res.get("verdict") in ("dangerous", "suspicious", "safe"):
                _record_feed_event({
                    "source": "extension_scan",
                    "vector": "url",
                    "target": res.get("resolved_url") or res.get("url", ""),
                    "verdict": res.get("verdict", "low"),
                    "score": res.get("score", 0),
                    "reasons": res.get("reasons", [])[:2],
                })
        payload = {"results": results, "sender": sender_result}
        top_score = max((r.get("score", 0) for r in results), default=0)
        top_reasons = results[0].get("reasons", []) if results else []
        top_url = results[0].get("url", "") if results else page_url
        if page_url:
            page_key = "scan:" + json.dumps([page_url, "", page_url in known_bad])
            page_hit = cache.get(page_key)
            if page_hit is None:
                scored_page = scan_many([{"url": page_url, "text": ""}], known_bad_urls=known_bad)
                page_hit = scored_page[0] if scored_page else {"verdict": "safe", "score": 0, "reasons": []}
                cache.set(page_key, page_hit, SCAN_CACHE_SECONDS)
            report_count = ReportedURL.objects.filter(url=page_url).count()
            onchain = ReportedURL.objects.filter(url=page_url, chain_tx_hash__isnull=False).exclude(chain_tx_hash="").exists()
            top_score = page_hit.get("score", top_score)
            top_reasons = page_hit.get("reasons", top_reasons)
            payload.update({
                "page_url": page_url,
                "page_verdict": score_to_verdict(top_score),
                "report_count": report_count,
                "onchain": onchain,
            })
        payload["risk_score"] = int(top_score)
        payload["verdict"] = score_to_verdict(top_score)
        payload["reasons"] = map_raw_reasons(top_reasons, url=top_url, score=top_score)
        return Response(payload)


class DetectView(generics.GenericAPIView):
    """
    DEEP scan: POST { "url": "https://example.com" }
    Runs the ML model with network-derived features (whois + page fetch, SSRF-guarded).
    Slow (several seconds) — rate-limited, never used for automatic inbox scanning.
    """
    serializer_class = URLSerializer
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "deep"

    def post(self, request):
        from ml.predictor import predict as ml_predict  # heavy import only when needed

        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        url = serializer.validated_data["url"]
        result = ml_predict(url)
        raw_conf = float(result.get("confidence", 0.0) or 0.0)
        risk_score = int(round(raw_conf * 100)) if result.get("verdict") == "Phishing" else int(round((1.0 - raw_conf) * 35))
        risk_score = max(0, min(100, risk_score))
        result["risk_score"] = risk_score
        result["verdict_level"] = score_to_verdict(risk_score)
        result["reasons"] = map_raw_reasons(result.get("reasons", []), url=url, score=risk_score)

        # Auto-flag very-high-confidence phishing (unconfirmed — needs community/owner confirmation).
        # BUGFIX: the original used get_or_create(url=url), which raises MultipleObjectsReturned
        # (HTTP 500) as soon as two users have reported the same URL.
        if (
            result.get("verdict") == "Phishing"
            and result.get("confidence", 0) >= 0.90
            and not ReportedURL.objects.filter(url=url).exists()
        ):
            ReportedURL.objects.create(url=url, confirmed=False)

        return Response(result, status=status.HTTP_200_OK)


class ReportView(generics.GenericAPIView):
    """Authenticated: community member reports a URL. POST { "url": "..." }"""
    serializer_class = URLSerializer
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        url = serializer.validated_data["url"]
        # Filter+exists instead of get_or_create: tolerant of any pre-existing duplicate rows.
        if ReportedURL.objects.filter(url=url, user=request.user).exists():
            return Response({"msg": "Already reported by you"}, status=status.HTTP_200_OK)
        ReportedURL.objects.create(url=url, user=request.user)
        reporters = (
            ReportedURL.objects.filter(url=url, user__isnull=False)
            .values("user")
            .distinct()
            .count()
        )
        confirmed = reporters >= settings.REPORT_CONFIRM_THRESHOLD
        tx_hash = None
        if confirmed:
            updates = {"confirmed": True}
            if getattr(settings, "CONTRACT_ADDRESS", ""):
                try:
                    _, tx_hash, _ = _submit_to_chain(url)
                    if tx_hash:
                        updates["chain_tx_hash"] = tx_hash
                except Exception as exc:  # noqa: BLE001
                    logger.warning("Auto chain-report skipped for %s: %s", url, exc)
            ReportedURL.objects.filter(url=url).update(**updates)
        return Response(
            {"msg": "Successfully reported", "confirmed": confirmed, "tx_hash": tx_hash},
            status=status.HTTP_201_CREATED,
        )


class ChainReportView(generics.GenericAPIView):
    """
    Authenticated: record the keccak256 hash of a REPORTED url on-chain.

    Hardening vs. the original:
      * URL must already be reported by >= REPORT_CONFIRM_THRESHOLD different users
        (no arbitrary tx spam, and no self-confirming a report to poison everyone's verdicts)
      * throttled to 10/hour per client (each call spends the owner wallet's gas)
      * idempotent: re-reporting the same URL returns the existing record instead of
        reverting with "Already reported" -> HTTP 503
      * keccak256 (matches the contract docs/tests; the original used sha256)
    """
    serializer_class = ChainReportSerializer
    permission_classes = [IsAuthenticated]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "chain"

    def post(self, request):
        serializer = self.serializer_class(data=request.data)
        if not serializer.is_valid():
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)

        url = serializer.validated_data["url"]
        reporters = (ReportedURL.objects.filter(url=url, user__isnull=False)
                     .values("user").distinct().count())
        if reporters == 0:
            return Response({"error": "Report this URL first (POST /api/report/)."},
                            status=status.HTTP_400_BAD_REQUEST)
        # "confirmed" makes /api/scan/ call this URL dangerous for every user, so a single
        # account must not be able to confirm its own report.
        needed = settings.REPORT_CONFIRM_THRESHOLD
        if reporters < needed and not request.user.is_superuser:
            return Response(
                {"error": f"A URL needs reports from {needed} different users before it can be "
                          f"recorded on-chain ({reporters} so far)."},
                status=status.HTTP_400_BAD_REQUEST)

        try:
            url_hash, tx_hash, already = _submit_to_chain(url)
        except Exception as exc:  # noqa: BLE001
            logger.error("Blockchain submission failed: %s", exc)
            return Response({"error": "Blockchain submission failed", "detail": str(exc)},
                            status=status.HTTP_503_SERVICE_UNAVAILABLE)

        updates = {"confirmed": True}
        if tx_hash:
            updates["chain_tx_hash"] = tx_hash
        ReportedURL.objects.filter(url=url).update(**updates)
        return Response({"url_hash": url_hash, "tx_hash": tx_hash, "already_on_chain": already})


class ChainCheckView(APIView):
    """
    GET /api/chain-check/?hash=<0x...> (or ?url=<url>)
    Queries PhishRegistry via web3.py. Gracefully returns registered=False, chain_online=False
    if the node is offline or not configured.
    """
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request):
        url_hash_hex = (request.query_params.get("hash") or "").strip()
        raw_url = (request.query_params.get("url") or "").strip()
        if not url_hash_hex and not raw_url:
            return Response({"error": "Provide hash or url query parameter."}, status=status.HTTP_400_BAD_REQUEST)

        try:
            from web3 import Web3
            rpc_url = settings.BLOCKCHAIN_RPC_URL
            contract_address = settings.CONTRACT_ADDRESS
            if not contract_address:
                return Response({"registered": False, "chain_online": False})
            w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 3}))
            if not w3.is_connected():
                return Response({"registered": False, "chain_online": False})
            with open(settings.CONTRACT_ABI_PATH) as f:
                abi = json.load(f)["abi"]
            contract = w3.eth.contract(address=Web3.to_checksum_address(contract_address), abi=abi)
            if not url_hash_hex and raw_url:
                url_hash_hex = Web3.to_hex(Web3.keccak(text=raw_url))
            url_hash_bytes = Web3.to_bytes(hexstr=url_hash_hex)
            rep = 0
            registered = False
            if hasattr(contract.functions, "reputationScore"):
                rep = int(contract.functions.reputationScore(url_hash_bytes).call())
                registered = rep > 0
            elif hasattr(contract.functions, "isPhishing"):
                registered = bool(contract.functions.isPhishing(url_hash_bytes).call())
            return Response({
                "hash": url_hash_hex,
                "registered": registered,
                "reputation": rep,
                "chain_online": True,
            })
        except Exception as exc:  # noqa: BLE001
            logger.debug("Chain check unavailable: %s", exc)
            return Response({"registered": False, "chain_online": False})


class StatsUserView(generics.ListAPIView):
    queryset = ReportedURL.objects.all().order_by("-reported_date")
    serializer_class = ReportedURLSSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = pagination.PageNumberPagination


# ─── Blockchain helper ────────────────────────────────────────────────────────

def _submit_to_chain(url: str):
    """
    Calls PhishRegistry.reportPhishing(keccak256(url)).
    Returns (url_hash_hex, tx_hash_hex_or_None, already_on_chain: bool).
    """
    from web3 import Web3

    rpc_url = settings.BLOCKCHAIN_RPC_URL
    contract_address = settings.CONTRACT_ADDRESS
    private_key = settings.OWNER_PRIVATE_KEY
    if not contract_address or not private_key:
        raise ValueError("CONTRACT_ADDRESS and OWNER_PRIVATE_KEY must be set in backend/.env")

    w3 = Web3(Web3.HTTPProvider(rpc_url, request_kwargs={"timeout": 10}))
    if not w3.is_connected():
        raise ConnectionError(f"Cannot connect to blockchain node at {rpc_url} (is `npm run node` running?)")

    with open(settings.CONTRACT_ABI_PATH) as f:
        abi = json.load(f)["abi"]
    contract = w3.eth.contract(address=Web3.to_checksum_address(contract_address), abi=abi)
    account = w3.eth.account.from_key(private_key)

    url_hash = Web3.keccak(text=url)          # bytes32
    url_hash_hex = Web3.to_hex(url_hash)

    if contract.functions.hasReported(url_hash, account.address).call():
        return url_hash_hex, None, True

    tx = contract.functions.reportPhishing(url_hash).build_transaction({
        "from": account.address,
        "nonce": w3.eth.get_transaction_count(account.address, "pending"),
        "gasPrice": w3.eth.gas_price,
    })  # gas is estimated by web3 (the original hard-coded 200k / 20 gwei)
    signed = w3.eth.account.sign_transaction(tx, private_key)
    # web3.py v6 exposes .rawTransaction, v7 renamed it .raw_transaction
    raw = getattr(signed, "raw_transaction", None) or signed.rawTransaction
    tx_hash = w3.eth.send_raw_transaction(raw)
    return url_hash_hex, w3.to_hex(tx_hash), False


class AnalyzeView(APIView):
    """
    POST /api/analyze/
    Multi-vector analyzer combining ML models + rules across url, smishing, pharming,
    email, bec, clone, bulk, whaling, oauth, quishing, angler, or auto.
    """
    permission_classes = [AllowAny]
    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "scan"

    def post(self, request):
        data = request.data if isinstance(request.data, dict) else {}
        vector = str(data.get("vector") or "auto").strip().lower()
        deep = bool(data.get("deep", False))
        payload = {
            "url": data.get("url", ""),
            "text": data.get("text", ""),
            "subject": data.get("subject", ""),
            "body": data.get("body", ""),
            "domain": data.get("domain", ""),
            "sender_name": data.get("sender_name", ""),
            "sender_email": data.get("sender_email", ""),
            "link_text": data.get("link_text", ""),
            "image_base64": data.get("image_base64", ""),
        }
        if not any(str(v).strip() for v in payload.values()):
            return Response(
                {"error": "Provide url, text, domain, QR image_base64, or email subject/body to analyze."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Check community confirmed bad URLs
        if payload["url"]:
            payload["known_bad"] = ReportedURL.objects.filter(url=payload["url"], confirmed=True).exists()

        result = analyze_vector(vector=vector, payload=payload, deep=deep)
        target = str(payload["url"] or payload["domain"] or payload["subject"] or payload["text"])[:140]
        _record_feed_event({
            "source": "workbench",
            "vector": result["vector"],
            "target": target,
            "verdict": result["verdict"],
            "score": result["score"],
            "reasons": result["reasons"][:2],
            "timestamp": result["timestamp"],
        })
        return Response(result, status=status.HTTP_200_OK)


class FeedView(APIView):
    """GET /api/feed/ — recent scan events for the Live Feed."""
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request):
        limit = min(100, max(1, int(request.query_params.get("limit", 40))))
        with _FEED_LOCK:
            events = list(_FEED_EVENTS)[:limit]
        return Response({"events": events, "count": len(events)})


class FeedStreamView(APIView):
    """GET /api/feed/stream/ — Server-Sent Events stream of live scan events."""
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request):
        once = request.query_params.get("once") == "1"

        def event_stream():
            last_id = 0
            with _FEED_LOCK:
                initial = list(_FEED_EVENTS)[:20]
            if initial:
                last_id = initial[0]["id"]
            yield f"event: snapshot\ndata: {json.dumps({'events': initial})}\n\n"
            if once:
                return
            # Stream incremental updates for up to 25 s per connection (EventSource reconnects automatically)
            for _ in range(25):
                time.sleep(1.0)
                with _FEED_LOCK:
                    newer = [ev for ev in _FEED_EVENTS if ev["id"] > last_id]
                if newer:
                    last_id = newer[0]["id"]
                    for ev in reversed(newer):
                        yield f"event: scan\ndata: {json.dumps(ev)}\n\n"
                else:
                    yield ": heartbeat\n\n"

        resp = StreamingHttpResponse(event_stream(), content_type="text/event-stream")
        resp["Cache-Control"] = "no-cache"
        resp["X-Accel-Buffering"] = "no"
        return resp


class ModelsHubView(APIView):
    """GET /api/models/ — Model Hub metrics, coverage matrix, and dataset caveats."""
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request):
        mgr = get_model_manager()
        return Response({
            "bootstrapped": mgr.bootstrapped,
            "vectors": ALL_VECTORS,
            "metrics": mgr.metrics,
        })


class RetrainView(APIView):
    """POST /api/models/retrain/ — Submit labeled feedback samples; swaps only if val F1 >= baseline."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        samples = request.data.get("samples", []) if isinstance(request.data, dict) else []
        if not isinstance(samples, list) or not samples:
            return Response({"error": "Provide a non-empty 'samples' list."}, status=status.HTTP_400_BAD_REQUEST)
        mgr = get_model_manager()
        res = mgr.retrain(samples)
        return Response(res, status=status.HTTP_200_OK)


class BlocklistView(APIView):
    """GET /api/blocklist/ — Confirmed community/on-chain phishing URLs & domains for extension fast tier."""
    permission_classes = [AllowAny]
    throttle_classes = []

    def get(self, request):
        from urllib.parse import urlparse

        qs = ReportedURL.objects.filter(confirmed=True).order_by("-reported_date")
        rows = list(qs.values("url", "reported_date")[:500])
        urls = [r["url"] for r in rows]
        domains = sorted({
            (urlparse(u).hostname or "").lower().lstrip(".")
            for u in urls
            if urlparse(u).hostname
        })
        updated_at = (
            rows[0]["reported_date"].isoformat()
            if rows and rows[0]["reported_date"]
            else datetime.now(timezone.utc).isoformat()
        )
        return Response({
            "urls": urls,
            "domains": domains,
            "count": len(urls),
            "updated_at": updated_at,
        })
