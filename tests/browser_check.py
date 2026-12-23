"""End-to-end check: open the page like a student and wait for real video.

Needs a running server and streamer, plus `pip install playwright` and Chrome.
"""

import sys

from playwright.sync_api import sync_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8080/"

with sync_playwright() as p:
    page = p.chromium.launch(channel="chrome").new_page()
    page.goto(URL)
    page.wait_for_function("document.getElementById('video').videoWidth > 0", timeout=30_000)
    page.wait_for_timeout(5_000)
    size = page.evaluate("[UI.video.videoWidth, UI.video.videoHeight]")
    frames = page.evaluate("UI.video.getVideoPlaybackQuality().totalVideoFrames")
    page.screenshot(path="browser_check.png")

print(f"Received {size[0]}x{size[1]}, {frames} frames")
sys.exit(0 if frames > 10 else 1)
