"""
UniStream — Server entry point.
Run with:  python -m server
"""

import argparse
import uvicorn

from .api import app  # noqa: F401 — needed by uvicorn
from . import config


def main() -> None:
    parser = argparse.ArgumentParser(description="UniStream Signaling Server")
    parser.add_argument("--host", default=config.HOST)
    parser.add_argument("--port", type=int, default=config.PORT)
    parser.add_argument("--log-level", default=config.LOG_LEVEL)
    args = parser.parse_args()

    uvicorn.run(app, host=args.host, port=args.port, log_level=args.log_level)


if __name__ == "__main__":
    main()
