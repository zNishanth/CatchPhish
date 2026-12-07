"""
SSRF-safe HTTP GET for the optional 'deep scan'.

The original code called requests.get(<user URL>) directly, which let anyone make the
server hit localhost, cloud metadata (169.254.169.254) or your LAN. This module:
  * allows only http/https on ports 80/443
  * resolves the host and rejects private / loopback / link-local / reserved IPs
  * follows redirects manually (max 3), re-validating every hop
  * caps response size and time
Residual risk: DNS-rebinding between check and connect. For production, run deep scans
in an isolated worker/network with no access to internal services.
"""
import ipaddress
import socket
from typing import Optional
from urllib.parse import urljoin, urlparse

import requests

MAX_BYTES = 1_000_000
ALLOWED_PORTS = {None, 80, 443}


class UnsafeURL(Exception):
    pass


def assert_public_url(url: str) -> None:
    p = urlparse(url)
    if p.scheme not in ("http", "https") or not p.hostname:
        raise UnsafeURL("Only http/https URLs are allowed")
    if p.port not in ALLOWED_PORTS:
        raise UnsafeURL("Port not allowed")
    try:
        infos = socket.getaddrinfo(p.hostname, p.port or (443 if p.scheme == "https" else 80),
                                   proto=socket.IPPROTO_TCP)
    except socket.gaierror as exc:
        raise UnsafeURL(f"DNS lookup failed: {exc}") from exc
    for info in infos:
        ip = ipaddress.ip_address(info[4][0].split("%")[0])
        if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
            ip = ip.ipv4_mapped                      # ::ffff:127.0.0.1 must not slip through
        # is_global is an allow-list (public internet only); it also rejects CGNAT 100.64/10 etc.
        if not ip.is_global or ip.is_multicast:
            raise UnsafeURL("URL resolves to a non-public address")


def safe_get(url: str, timeout: float = 5.0, max_redirects: int = 3) -> Optional[requests.Response]:
    """Return a Response (with .history list of hops) or None if blocked/failed."""
    history = []
    current = url
    try:
        for _ in range(max_redirects + 1):
            assert_public_url(current)
            r = requests.get(current, timeout=timeout, allow_redirects=False, stream=True,
                             headers={"User-Agent": "catchPhish-scanner/1.0"})
            if r.is_redirect or r.is_permanent_redirect:
                nxt = r.headers.get("Location")
                r.close()
                if not nxt:
                    return None
                history.append(r)
                current = urljoin(current, nxt)
                continue
            body = r.raw.read(MAX_BYTES, decode_content=True)
            r._content = body
            r._content_consumed = True
            r.history = history
            return r
    except (UnsafeURL, requests.RequestException, ValueError, OSError):
        return None
    return None
