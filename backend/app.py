from __future__ import annotations

import http.server
import json
import mimetypes
import os
import socketserver
import urllib.parse
import urllib.request

from backend.repositories import db
from backend.routes import api

PORT = 8765
REPO_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SPA_ROUTE_PREFIXES = ("/dashboard", "/projects/", "/accounts", "/reports", "/batch", "/history")

_BLOCKED_EXTENSIONS = (
    ".db",
    ".db-wal",
    ".db-shm",
    ".db-journal",
    ".py",
    ".pyc",
    ".pyo",
    ".env",
    ".sqlite",
    ".sqlite3",
)

_MIME_OVERRIDES = {
    ".js": "application/javascript; charset=utf-8",
    ".mjs": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".html": "text/html; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".ico": "image/x-icon",
}


def _guess_content_type(file_path: str) -> str:
    ext = os.path.splitext(file_path)[1].lower()
    if ext in _MIME_OVERRIDES:
        return _MIME_OVERRIDES[ext]
    guessed, _ = mimetypes.guess_type(file_path)
    return guessed or "application/octet-stream"


def resolve_http_get_target(repo_root: str, raw_path: str) -> tuple[int, str, str | None]:
    """
    Resolve a non-API GET path safely:
    - Blocks path traversal, dot-files (e.g. .env), and sensitive files (.db, .db-wal, .py) with 403.
    - Returns 404 JSON for /api/* paths if called directly.
    - Serves SPA clean URLs (/, /dashboard, /projects/*, /accounts, /reports, /batch, /history) -> index.html.
    - Serves existing static files inside repo_root with proper MIME types.
    """
    split = urllib.parse.urlsplit(raw_path or "/")
    req_path = urllib.parse.unquote(split.path or "/")

    if "\x00" in req_path or "\\" in req_path:
        return 403, "text/plain; charset=utf-8", None

    segments = [seg for seg in req_path.split("/") if seg != ""]
    if any(seg in (".", "..") or seg.startswith(".") for seg in segments):
        return 403, "text/plain; charset=utf-8", None

    lower_path = req_path.lower()
    if lower_path.endswith(_BLOCKED_EXTENSIONS) or ".db-" in lower_path:
        return 403, "text/plain; charset=utf-8", None

    if req_path == "/api" or req_path.startswith("/api/"):
        return 404, "application/json; charset=utf-8", None

    repo_root_real = os.path.realpath(repo_root)
    is_spa_route = (
        req_path == "/"
        or req_path == "/index.html"
        or any(req_path == prefix.rstrip("/") or req_path.startswith(prefix) for prefix in SPA_ROUTE_PREFIXES)
    )

    if is_spa_route:
        index_path = os.path.realpath(os.path.join(repo_root_real, "index.html"))
        if os.path.isfile(index_path):
            return 200, "text/html; charset=utf-8", index_path
        return 404, "text/plain; charset=utf-8", None

    rel_path = req_path.lstrip("/")
    if not rel_path:
        return 404, "text/plain; charset=utf-8", None

    candidate = os.path.realpath(os.path.join(repo_root_real, rel_path))
    try:
        inside_root = os.path.commonpath([repo_root_real, candidate]) == repo_root_real
    except ValueError:
        inside_root = False

    if not inside_root:
        return 403, "text/plain; charset=utf-8", None

    if os.path.isfile(candidate):
        return 200, _guess_content_type(candidate), candidate

    return 404, "text/plain; charset=utf-8", None


class RequestHandler(http.server.BaseHTTPRequestHandler):
    def end_headers(self) -> None:
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()

    def _send_bytes(self, status: int, headers: dict[str, str], body: bytes) -> None:
        self.send_response(status)
        for key, val in headers.items():
            if key.lower() == "content-length":
                continue
            self.send_header(key, val)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        api_res = api.handle_api_get(self.path)
        if api_res is not None:
            status, headers, payload = api_res
            self._send_bytes(status, headers, payload)
            return

        status, content_type, target_file = resolve_http_get_target(REPO_ROOT, self.path)
        if status == 200 and target_file:
            with open(target_file, "rb") as fh:
                content = fh.read()
            self._send_bytes(200, {"Content-Type": content_type}, content)
            return

        msg = "Forbidden" if status == 403 else "Not Found"
        self._send_bytes(status, {"Content-Type": content_type}, msg.encode("utf-8"))

    def do_POST(self) -> None:
        content_length = int(self.headers.get("Content-Length", 0) or 0)
        raw_body = self.rfile.read(content_length).decode("utf-8") if content_length > 0 else "{}"
        try:
            body = json.loads(raw_body)
        except Exception:
            body = {}

        api_res = api.handle_api_post(self.path, body)
        if api_res is not None:
            status, headers, payload = api_res
            trigger_shutdown = headers.pop("X-Trigger-Shutdown", None) == "1"
            self._send_bytes(status, headers, payload)
            if trigger_shutdown:
                self.wfile.flush()
                os._exit(0)
            return

        self._send_bytes(
            404,
            {"Content-Type": "application/json; charset=utf-8"},
            json.dumps({"ok": False, "error": "Not Found"}).encode("utf-8"),
        )


def run_server(port: int = PORT) -> None:
    os.chdir(REPO_ROOT)
    db.init_db()
    try:
        no_proxy_opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/shutdown", method="POST")
        no_proxy_opener.open(req, timeout=1)
    except Exception:
        pass
    socketserver.ThreadingTCPServer.allow_reuse_address = True
    socketserver.ThreadingTCPServer.daemon_threads = True
    with socketserver.ThreadingTCPServer(("", port), RequestHandler) as httpd:
        print(f"Serving Seline Ads Monitor & Report Studio (SQLite DB · Threaded) on http://localhost:{port}")
        httpd.serve_forever()
