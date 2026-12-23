"""
UniStream — FastAPI Application
Defines the app instance, REST endpoints, and mounts static files.
"""

import asyncio
import json
import logging
import os

from fastapi import FastAPI, HTTPException, Request, WebSocket
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

from . import config, state
from .security import SecurityHeadersMiddleware, check_shutdown_auth, lan_ip
from .ws import ws_endpoint

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
)
logger = logging.getLogger("unistream")

# ── App ──────────────────────────────────────────────────────────────
app = FastAPI(title="UniStream Signaling")
app.add_middleware(SecurityHeadersMiddleware)

# Mount static files
app.mount("/static", StaticFiles(directory=config.STATIC_DIR), name="static")


# ── Routes ───────────────────────────────────────────────────────────
@app.get("/")
async def index():
    html = (config.STATIC_DIR / "index.html").read_text(encoding="utf-8")
    return HTMLResponse(html)


@app.get("/info")
async def info(req: Request):
    """Address students should open. Used by the teacher's page."""
    return {"student_url": f"http://{lan_ip()}:{req.url.port or 80}"}


@app.post("/shutdown")
async def shutdown(req: Request):
    if not config.ENABLE_SHUTDOWN:
        raise HTTPException(status_code=404, detail="Not found")
    if not check_shutdown_auth(req):
        raise HTTPException(status_code=403, detail="Forbidden")

    loop = asyncio.get_running_loop()
    loop.call_later(1.5, lambda: os._exit(0))
    return {"ok": True}


@app.post("/shutdown_all")
async def shutdown_all(req: Request):
    if not config.ENABLE_SHUTDOWN:
        raise HTTPException(status_code=404, detail="Not found")
    if not check_shutdown_auth(req):
        raise HTTPException(status_code=403, detail="Forbidden")

    ws = state.peers.get("teacher")
    if ws is not None:
        try:
            await ws.send_text(json.dumps({"type": "shutdown"}))
        except Exception:
            pass

    loop = asyncio.get_running_loop()
    loop.call_later(1.5, lambda: os._exit(0))
    return {"ok": True}


# ── WebSocket ────────────────────────────────────────────────────────
@app.websocket("/ws")
async def ws_route(websocket: WebSocket):
    await ws_endpoint(websocket)


# ── Backwards-compat helpers for tests ───────────────────────────────
def _reset_state_for_tests() -> None:
    state.reset_for_tests()
