"""
UniStream — Signaling Server
Minimal FastAPI WebSocket signaling for WebRTC screen sharing.
"""

import asyncio
import json
import logging
from pathlib import Path
from typing import Any

from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse
from fastapi.staticfiles import StaticFiles

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")
logger = logging.getLogger("unistream")

app = FastAPI(title="UniStream Signaling")

# Mount static files for CSS/JS
STATIC_DIR = Path(__file__).parent / "static"
app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")

# State
peers: dict[str, WebSocket] = {}
peer_roles: dict[str, str] = {}
peer_counter = 0

client_id_to_peer_id: dict[str, str] = {}
peer_id_to_client_id: dict[str, str] = {}

current_presenter: str | None = None

lock = asyncio.Lock()


def _reset_state_for_tests() -> None:
    global peer_counter, current_presenter
    peers.clear()
    peer_roles.clear()
    client_id_to_peer_id.clear()
    peer_id_to_client_id.clear()
    peer_counter = 0
    current_presenter = None


@app.get("/")
async def index():
    html = (STATIC_DIR / "index.html").read_text()
    return HTMLResponse(html)


@app.websocket("/ws")
async def ws_endpoint(websocket: WebSocket):
    global peer_counter, current_presenter

    await websocket.accept()

    # Wait for hello
    try:
        raw = await websocket.receive_text()
    except Exception:
        await websocket.close(code=1002)
        return

    try:
        msg: dict[str, Any] = json.loads(raw)
    except Exception:
        logger.warning("Invalid JSON in hello; closing connection")
        await websocket.close(code=1002)
        return

    role = msg.get("type")  # "streamer" (teacher C++) or "viewer" (student Web)
    if role not in {"streamer", "viewer"}:
        logger.warning("Invalid hello type=%r; closing connection", role)
        await websocket.close(code=1002)
        return

    reconnected = False
    async with lock:
        if role == "streamer":
            peer_id = "teacher"
            peer_roles[peer_id] = "teacher"
            if current_presenter is None:
                current_presenter = peer_id
        else:
            client_role = msg.get("role", "student")
            client_id = msg.get("client_id")

            if isinstance(client_id, str) and client_id:
                existing = client_id_to_peer_id.get(client_id)
            else:
                existing = None

            if existing and existing in peer_roles:
                peer_id = existing
                reconnected = True
            else:
                peer_counter += 1
                if client_role == "teacher":
                    peer_id = f"teacher_ui-{peer_counter}"
                    peer_roles[peer_id] = "teacher"
                else:
                    client_ip = websocket.client.host.replace(".", "-") if websocket.client else "unknown"
                    peer_id = f"student-{client_ip}-{peer_counter}"
                    peer_roles[peer_id] = "student"

                if isinstance(client_id, str) and client_id:
                    client_id_to_peer_id[client_id] = peer_id
                    peer_id_to_client_id[peer_id] = client_id

        old_ws = peers.get(peer_id)
        peers[peer_id] = websocket

    if old_ws and old_ws is not websocket:
        try:
            await old_ws.close(code=1012)
        except Exception:
            pass

    if reconnected:
        logger.info("Peer reconnected: %s (Role: %s)", peer_id, role)
    else:
        logger.info("Peer connected: %s (Role: %s)", peer_id, role)

    # Tell the new peer who they are and who the presenter is
    await websocket.send_text(json.dumps({
        "type": "welcome",
        "peer_id": peer_id,
        "presenter": current_presenter,
        "role": peer_roles.get(peer_id),
        "peers": peer_roles,
    }))

    # Broadcast join only for new peers; reconnect should not create a duplicate participant.
    if not reconnected:
        await _broadcast({
            "type": "peer_joined",
            "peer_id": peer_id,
            "role": peer_roles[peer_id]
        }, exclude=peer_id)

    # Note: For the C++ streamer legacy compatibility, if a student joins,
    # we simulate the old "viewer-joined" message to the teacher
    if (not reconnected) and role == "viewer" and "teacher" in peers:
        await peers["teacher"].send_text(json.dumps({
            "type": "viewer-joined",
            "viewerId": peer_id,
        }))

    try:
        while True:
            try:
                raw = await websocket.receive_text()
            except WebSocketDisconnect:
                raise
            except Exception:
                logger.info("Receive error from %s; closing", peer_id)
                await websocket.close(code=1011)
                return

            try:
                msg = json.loads(raw)
            except Exception:
                logger.info("Bad JSON from %s; ignoring", peer_id)
                continue

            msg_type = msg.get("type")
            target = msg.get("target")

            # Route 1-to-1 WebRTC signaling (offer, answer, ice, datachannel msgs if fallback)
            if isinstance(target, str) and target in peers:
                # Add source to the message
                out_msg = dict(msg)
                out_msg["source"] = peer_id
                try:
                    await peers[target].send_text(json.dumps(out_msg))
                except Exception:
                    logger.info("Failed to route %s -> %s (%s)", peer_id, target, msg_type)
                # logger.debug(f"{peer_id} -> {target}: {msg_type}")
                
            elif msg_type == "make_presenter":
                if peer_roles.get(peer_id) == "teacher":
                    new_pres = msg.get("peer_id")
                    if isinstance(new_pres, str) and (new_pres in peers or new_pres == "teacher"):
                        async with lock:
                            current_presenter = new_pres
                        logger.info(f"Presenter changed to: {new_pres}")
                        await _broadcast({
                            "type": "presenter_changed",
                            "presenter": new_pres
                        })

            elif msg_type == "request_share":
                teacher_ui_id = None
                for pid, role_name in peer_roles.items():
                    if role_name == "teacher" and pid != "teacher":
                        teacher_ui_id = pid
                        break

                if teacher_ui_id and teacher_ui_id in peers:
                    await peers[teacher_ui_id].send_text(json.dumps({
                        "type": "request_share",
                        "source": peer_id
                    }))
            
            elif msg_type in ["grant_share", "deny_share", "stop_share"]:
                if peer_roles.get(peer_id) == "teacher" and isinstance(target, str) and target in peers:
                    await peers[target].send_text(json.dumps({
                        "type": msg_type,
                        "mode": msg.get("mode")
                    }))
                        
            elif msg_type == "chat_broadcast":
                await _broadcast({
                    "type": "chat",
                    "source": peer_id,
                    "text": msg.get("text"),
                    "name": msg.get("name", peer_id)
                }, exclude=peer_id)

            elif msg_type == "set_resolution":
                if isinstance(target, str) and target in peers:
                    logger.info(f"Setting resolution for {target} to {msg.get('res')}")
                    await peers[target].send_text(json.dumps({
                        "type": "set_resolution",
                        "res": msg.get("res")
                    }))

    except WebSocketDisconnect:
        removed = False
        async with lock:
            # Only remove if this websocket is still the active one for the peer.
            if peers.get(peer_id) is websocket:
                peers.pop(peer_id, None)
                peer_roles.pop(peer_id, None)
                cid = peer_id_to_client_id.pop(peer_id, None)
                if cid:
                    client_id_to_peer_id.pop(cid, None)

                removed = True

                if current_presenter == peer_id:
                    current_presenter = "teacher" if "teacher" in peers else None

        if removed:
            logger.info("Peer disconnected: %s", peer_id)
        else:
            logger.info("Stale socket closed: %s", peer_id)

        if removed:
            await _broadcast({
                "type": "peer_left",
                "peer_id": peer_id,
                "new_presenter": current_presenter
            })

            if peer_id != "teacher" and "teacher" in peers:
                await peers["teacher"].send_text(json.dumps({
                    "type": "viewer-left",
                    "viewerId": peer_id,
                }))


async def _broadcast(msg_dict: dict, exclude: str = None):
    txt = json.dumps(msg_dict)
    for pid, ws in list(peers.items()):
        if pid != exclude:
            try:
                await ws.send_text(txt)
            except Exception:
                pass


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8080, log_level="info")
