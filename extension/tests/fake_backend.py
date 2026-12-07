"""
Stand-in for the Django API, for testing the extension WITHOUT Django installed.
It reuses the real backend/ml/scanner.py and mirrors the JSON contract of api/views.py ScanView.
Run:  python extension/tests/fake_backend.py     (listens on 127.0.0.1:8000)
"""
import json, os, sys
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "..", "backend"))
from ml.scanner import check_sender, scan_many  # noqa: E402

STATS = {"scan_calls": 0, "links_scored": 0}

class H(BaseHTTPRequestHandler):
    def _send(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):  # quiet
        pass

    def do_GET(self):
        if self.path == "/api/health/": return self._send(200, {"status": "ok"})
        if self.path == "/_stats": return self._send(200, STATS)
        self._send(404, {})

    def do_POST(self):
        n = int(self.headers.get("Content-Length", 0))
        data = json.loads(self.rfile.read(n) or b"{}")
        if self.path == "/api/scan/":
            STATS["scan_calls"] += 1
            links = data.get("links", [])
            STATS["links_scored"] += len(links)
            results = [scan_many([{"url": l["url"], "text": l.get("text", "")}])[0] for l in links]
            s = data.get("sender")
            return self._send(200, {"results": results, "sender": check_sender(s["name"], s["email"]) if s else None})
        if self.path == "/api/report/": return self._send(401, {"detail": "Authentication credentials were not provided."})
        if self.path == "/api/detect/": return self._send(200, {"verdict": "Unknown", "confidence": 0, "features": {}, "error": "no model"})
        self._send(404, {})

if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", 8000), H).serve_forever()
