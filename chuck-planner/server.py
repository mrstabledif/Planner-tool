#!/usr/bin/env python3
"""Minimal static file server for Chuck Planner.
Serves this script's own directory using an absolute path so it never
calls os.getcwd() (which the sandbox denies). Sends no-cache headers so
edits are always picked up on reload during development."""
import os, sys, functools
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 4137


class NoCacheHandler(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        super().end_headers()


Handler = functools.partial(NoCacheHandler, directory=ROOT)
httpd = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
print(f"Chuck Planner serving {ROOT} at http://127.0.0.1:{PORT}")
httpd.serve_forever()
