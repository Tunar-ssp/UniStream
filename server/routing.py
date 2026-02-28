"""
UniStream — WebSocket Message Routing
Each signaling message type is handled by a dedicated async function.
"""

import json
import logging
from typing import Any

from . import state, config

logger = logging.getLogger("unistream")


async def _broadcast(msg_dict: dict, exclude: str | None = None) -> None:
    txt = json.dumps(msg_dict)
    for pid, ws in list(state.peers.items()):
        if pid != exclude:
            try:
                await ws.send_text(txt)
            except Exception:
                pass


async def route_message(msg: dict[str, Any], peer_id: str) -> None:
    """Dispatch a single parsed message from *peer_id*."""
    msg_type = msg.get("type")
    target = msg.get("target")

    # ── 1-to-1 WebRTC signaling (offer / answer / ice) ───────────
    if isinstance(target, str) and target in state.peers:
        out = dict(msg)
        out["source"] = peer_id
        try:
            await state.peers[target].send_text(json.dumps(out))
        except Exception:
            logger.info("Failed to route %s -> %s (%s)", peer_id, target, msg_type)
        return

    # ── Named message handlers ────────────────────────────────────
    handler = _HANDLERS.get(msg_type)
    if handler is not None:
        await handler(msg, peer_id)


# ── Handler: make_presenter ──────────────────────────────────────────
async def _handle_make_presenter(msg: dict, peer_id: str) -> None:
    if state.peer_roles.get(peer_id) != "teacher":
        return
    new_pres = msg.get("peer_id")
    if not isinstance(new_pres, str):
        return
    if new_pres not in state.peers and new_pres != "teacher":
        return
    async with state.lock:
        state.current_presenter = new_pres
    logger.info("Presenter changed to: %s", new_pres)
    await _broadcast({"type": "presenter_changed", "presenter": new_pres})


# ── Handler: request_share ───────────────────────────────────────────
async def _handle_request_share(msg: dict, peer_id: str) -> None:
    teacher_ui_id = None
    for pid, role_name in state.peer_roles.items():
        if role_name == "teacher" and pid != "teacher":
            teacher_ui_id = pid
            break

    if teacher_ui_id and teacher_ui_id in state.peers:
        await state.peers[teacher_ui_id].send_text(json.dumps({
            "type": "request_share",
            "source": peer_id,
        }))


# ── Handler: grant_share / deny_share / stop_share ───────────────────
async def _handle_share_decision(msg: dict, peer_id: str) -> None:
    msg_type = msg.get("type")
    target = msg.get("target")
    mode = msg.get("mode")

    if state.peer_roles.get(peer_id) != "teacher":
        return
    if not isinstance(target, str) or target not in state.peers:
        return

    if msg_type == "grant_share" and mode == "show_all":
        async with state.lock:
            state.current_presenter = target
        logger.info("Presenter changed to: %s", target)
        await _broadcast({"type": "presenter_changed", "presenter": target})

    await state.peers[target].send_text(json.dumps({
        "type": msg_type,
        "mode": mode,
    }))


# ── Handler: chat_broadcast ─────────────────────────────────────────
async def _handle_chat_broadcast(msg: dict, peer_id: str) -> None:
    text = msg.get("text", "")
    if isinstance(text, str):
        text = text[:config.MAX_CHAT_TEXT_LEN]
    else:
        text = ""
    name = msg.get("name", peer_id)
    if isinstance(name, str):
        name = name[:128]
    else:
        name = peer_id
    await _broadcast({
        "type": "chat",
        "source": peer_id,
        "text": text,
        "name": name,
    }, exclude=peer_id)


# ── Handler: set_resolution ──────────────────────────────────────────
async def _handle_set_resolution(msg: dict, peer_id: str) -> None:
    target = msg.get("target")
    if isinstance(target, str) and target in state.peers:
        logger.info("Setting resolution for %s to %s", target, msg.get("res"))
        await state.peers[target].send_text(json.dumps({
            "type": "set_resolution",
            "res": msg.get("res"),
        }))


# ── Handler: set_fps ─────────────────────────────────────────────────
async def _handle_set_fps(msg: dict, peer_id: str) -> None:
    target = msg.get("target")
    if not isinstance(target, str) or target not in state.peers:
        return

    fps_raw = msg.get("fps")
    try:
        fps = int(fps_raw)
    except Exception:
        logger.info("Ignoring invalid fps=%r for %s", fps_raw, target)
        return

    logger.info("Setting FPS for %s to %d", target, fps)
    await state.peers[target].send_text(json.dumps({
        "type": "set_fps",
        "fps": fps,
    }))


# ── Dispatch table ───────────────────────────────────────────────────
_HANDLERS = {
    "make_presenter": _handle_make_presenter,
    "request_share": _handle_request_share,
    "grant_share": _handle_share_decision,
    "deny_share": _handle_share_decision,
    "stop_share": _handle_share_decision,
    "chat_broadcast": _handle_chat_broadcast,
    "set_resolution": _handle_set_resolution,
    "set_fps": _handle_set_fps,
}
