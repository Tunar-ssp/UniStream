"""
UniStream — Signaling Server (backwards-compatibility shim).
The real implementation lives in the `server` package.
Run with:  python -m server   or   python server.py
"""

from server.api import app, _reset_state_for_tests  # noqa: F401

if __name__ == "__main__":
    from server.__main__ import main
    main()
