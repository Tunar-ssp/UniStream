"""
UniStream — Shared In-Memory State
All mutable signaling state lives here so it can be imported and
reset cleanly in tests.
"""

import asyncio
from fastapi import WebSocket

# ── Peer tracking ────────────────────────────────────────────────────
peers: dict[str, WebSocket] = {}
peer_roles: dict[str, str] = {}
peer_counter: int = 0

client_id_to_peer_id: dict[str, str] = {}
peer_id_to_client_id: dict[str, str] = {}

current_presenter: str | None = None

lock = asyncio.Lock()


def reset_for_tests() -> None:
    """Reset all state — called between test cases."""
    global peer_counter, current_presenter
    peers.clear()
    peer_roles.clear()
    client_id_to_peer_id.clear()
    peer_id_to_client_id.clear()
    peer_counter = 0
    current_presenter = None
