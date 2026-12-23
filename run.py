#!/usr/bin/env -S uv run --script
# /// script
# requires-python = ">=3.11"
# dependencies = []
# ///
"""Development server: serve docs/ and open it in Chrome on the USB-connected Android phone."""
import argparse
import subprocess
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent


class Handler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


def adb(*args):
    subprocess.run(["adb", *args], check=True)


parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.ArgumentDefaultsHelpFormatter)
parser.add_argument("--port", type=int, default=8321, help="port on this machine and on the phone")
args = parser.parse_args()

server = ThreadingHTTPServer(("127.0.0.1", args.port), partial(Handler, directory=ROOT / "docs"))
# Web Bluetooth needs a secure origin; localhost on the phone counts as one.
adb("reverse", f"tcp:{args.port}", f"tcp:{args.port}")
adb("shell", "input", "keyevent", "KEYCODE_WAKEUP")
# The application_id extra makes Chrome reuse the app's tab instead of opening another one.
adb("shell", "am", "start", "--es", "com.android.browser.application_id", "polarh10-app", "-a", "android.intent.action.VIEW", "-d", f"http://localhost:{args.port}/",
    "-p", "com.android.chrome")
print(f"Serving on http://localhost:{args.port}/ (Ctrl+C to stop)", flush=True)
try:
    server.serve_forever()
except KeyboardInterrupt:
    pass
