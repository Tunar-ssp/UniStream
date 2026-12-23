"""
UniStream — WebSocket Endpoint
Handles the /ws WebSocket lifecycle: handshake, registration,
message loop, and disconnect cleanup.
"""

import json
import logging
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

from . import state, config
from .routing import _broadcast, request_offer, route_message, set_presenter
from .security import is_valid_client_id

logger = logging.getLogger("unistream")


async def ws_endpoint(websocket: WebSocket) -> None:
    global _  # noqa: keep clean

    await websocket.accept()

    # ── Wait for hello ───────────────────────────────────────────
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

    role = msg.get("type")  # "streamer" or "viewer"
    if role not in {"streamer", "viewer"}:
        logger.warning("Invalid hello type=%r; closing connection", role)
        await websocket.close(code=1002)
        return

    # ── Register peer ────────────────────────────────────────────
    reconnected = False
    async with state.lock:
        if role == "streamer":
            peer_id = "teacher"
            state.peer_roles[peer_id] = "teacher"
            if state.current_presenter is None:
                state.current_presenter = peer_id
        else:
            client_role = msg.get("role", "student")
            client_id = msg.get("client_id")

            # Validate client_id
            if isinstance(client_id, str) and client_id:
                if not is_valid_client_id(client_id):
                    client_id = None

            existing = None
            if isinstance(client_id, str) and client_id:
                existing = state.client_id_to_peer_id.get(client_id)

            if existing and existing in state.peer_roles:
                peer_id = existing
                reconnected = True
            else:
                state.peer_counter += 1
                if client_role == "teacher":
                    peer_id = f"teacher_ui-{state.peer_counter}"
                    state.peer_roles[peer_id] = "teacher"
                else:
                    client_ip = (
                        websocket.client.host.replace(".", "-")
                        if websocket.client
                        else "unknown"
                    )
                    peer_id = f"student-{client_ip}-{state.peer_counter}"
                    state.peer_roles[peer_id] = "student"

                if isinstance(client_id, str) and client_id:
                    state.client_id_to_peer_id[client_id] = peer_id
                    state.peer_id_to_client_id[peer_id] = client_id

        old_ws = state.peers.get(peer_id)
        state.peers[peer_id] = websocket

    # Close stale socket
    if old_ws and old_ws is not websocket:
        try:
            await old_ws.close(code=1012)
        except Exception:
            pass

    if reconnected:
        logger.info("Peer reconnected: %s (Role: %s)", peer_id, role)
    else:
        logger.info("Peer connected: %s (Role: %s)", peer_id, role)

    # ── Welcome message ──────────────────────────────────────────
    await websocket.send_text(json.dumps({
        "type": "welcome",
        "peer_id": peer_id,
        "presenter": state.current_presenter,
        "role": state.peer_roles.get(peer_id),
        "peers": state.peer_roles,
    }))

    # Broadcast join (new peers only)
    if not reconnected:
        await _broadcast({
            "type": "peer_joined",
            "peer_id": peer_id,
            "role": state.peer_roles[peer_id],
        }, exclude=peer_id)

    if role == "streamer":
        # Viewers may have opened the page before the streamer was running.
        if state.current_presenter == "teacher":
            await set_presenter("teacher")
    else:
        # Also on reconnect: a refreshed page has lost its video connection.
        await request_offer(peer_id)

    # ── Main message loop ────────────────────────────────────────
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

            if len(raw) > config.MAX_MESSAGE_LEN:
                logger.info("Message too large from %s; ignoring", peer_id)
                continue

            try:
                msg = json.loads(raw)
            except Exception:
                logger.info("Bad JSON from %s; ignoring", peer_id)
                continue

            await route_message(msg, peer_id)

    except WebSocketDisconnect:
        removed = False
        was_presenter = False
        async with state.lock:
            if state.peers.get(peer_id) is websocket:
                state.peers.pop(peer_id, None)
                state.peer_roles.pop(peer_id, None)
                cid = state.peer_id_to_client_id.pop(peer_id, None)
                if cid:
                    state.client_id_to_peer_id.pop(cid, None)
                removed = True
                if state.current_presenter == peer_id:
                    was_presenter = True
                    state.current_presenter = (
                        "teacher" if "teacher" in state.peers else None
                    )

        if removed:
            logger.info("Peer disconnected: %s", peer_id)
        else:
            logger.info("Stale socket closed: %s", peer_id)

        if removed:
            await _broadcast({
                "type": "peer_left",
                "peer_id": peer_id,
                "new_presenter": state.current_presenter,
            })
            if peer_id != "teacher" and "teacher" in state.peers:
                await state.peers["teacher"].send_text(json.dumps({
                    "type": "viewer-left",
                    "viewerId": peer_id,
                }))
            if was_presenter:
                await set_presenter(state.current_presenter)
