"""
UniStream — Security Helpers
IP checks, auth, response headers.
"""

import re
import socket
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request
from starlette.responses import Response

from . import config

# ── Allowed client_id pattern ────────────────────────────────────────
_CLIENT_ID_RE = re.compile(r"^[a-zA-Z0-9_\-]{1,128}$")


def is_valid_client_id(client_id: str) -> bool:
    return bool(_CLIENT_ID_RE.match(client_id))


# ── Local-IP detection ───────────────────────────────────────────────
def get_local_ips() -> set[str]:
    ips: set[str] = {"127.0.0.1", "::1"}
    try:
        hostname = socket.gethostname()
        for info in socket.getaddrinfo(hostname, None):
            ip = info[4][0]
            if ip:
                ips.add(ip)
    except Exception:
        pass
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        try:
            s.connect(("8.8.8.8", 80))
            ips.add(s.getsockname()[0])
        finally:
            s.close()
    except Exception:
        pass
    return ips


def lan_ip() -> str:
    """This computer's address on the local network. No packet is sent."""
    for probe in ("192.168.0.1", "10.0.0.1", "172.16.0.1", "8.8.8.8"):
        try:
            with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
                s.connect((probe, 80))
                ip = s.getsockname()[0]
                if not ip.startswith("127."):
                    return ip
        except OSError:
            continue
    return "127.0.0.1"


def is_local_request(req: Request) -> bool:
    try:
        client_host = req.client.host if req.client else ""
    except Exception:
        client_host = ""
    if not client_host:
        return False
    return client_host in get_local_ips()


def check_shutdown_auth(req: Request) -> bool:
    """Return True when the caller is authorised to shut down the server."""
    if is_local_request(req):
        return True
    supplied = req.headers.get("x-unistream-shutdown-key", "")
    if config.SHUTDOWN_KEY and supplied and supplied == config.SHUTDOWN_KEY:
        return True
    return False


# ── Security-headers middleware ──────────────────────────────────────
class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        response: Response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "SAMEORIGIN"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        return response
