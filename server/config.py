"""
UniStream — Configuration
Centralised environment-based settings.
"""

import os
import sys
from pathlib import Path


# ── Paths ────────────────────────────────────────────────────────────
def _resolve_static_dir() -> Path:
    """Return the static directory – works both during development and
    when frozen by PyInstaller."""
    if getattr(sys, "frozen", False) and hasattr(sys, "_MEIPASS"):
        return Path(sys._MEIPASS) / "static"
    return Path(__file__).resolve().parent.parent / "static"


STATIC_DIR: Path = _resolve_static_dir()

# ── Network ──────────────────────────────────────────────────────────
HOST: str = os.getenv("UNISTREAM_HOST", "0.0.0.0")
PORT: int = int(os.getenv("UNISTREAM_PORT", "8080"))
LOG_LEVEL: str = os.getenv("UNISTREAM_LOG_LEVEL", "info")

# ── Shutdown ─────────────────────────────────────────────────────────
ENABLE_SHUTDOWN: bool = os.getenv("UNISTREAM_ENABLE_SHUTDOWN", "0") == "1"
SHUTDOWN_KEY: str = os.getenv("UNISTREAM_SHUTDOWN_KEY", "")

# ── Limits ───────────────────────────────────────────────────────────
MAX_CLIENT_ID_LEN: int = 128
MAX_MESSAGE_LEN: int = 65_536
MAX_CHAT_TEXT_LEN: int = 2_000
