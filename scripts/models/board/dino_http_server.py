#!/usr/bin/env python3
"""DroneRescue v0.3.0 - GroundingDINO HTTP sidecar for board B (scout).

Derived from simfire's `scripts/dino_http_server.py`
(sha256 6d86f5f195201a28b242d8175444e46580824da1d3388a1a35e1e5b1673f8ca2), which was
verified on board D.  It is a thin wrapper around the unmodified
`grounding_dino_infer/engine.py::Detector` (tcim_lite + XH2A NPU).

Changes for the B deployment (port 8083 stays the same):
  * board label / transport string are board-B specific (it is NOT running on D);
  * success responses carry `"ok": true`, errors carry `"ok": false`;
  * `ThreadingHTTPServer` + a non-blocking single-flight lock: a second
    concurrent /detect gets HTTP 429 `{"ok": false, "error": "busy; ..."}`
    instead of queueing, while /health stays responsive;
  * /health reports ok/ready/provider/board/busy/load_s/pid/port.

NOT changed: engine/pipeline code, prompt handling, threshold handling, raw
detections (no NMS, no flame-pixel-filter, no label rewriting).
"""
import argparse
import json
import os
import sys
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DETECT_LOCK = threading.Lock()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=8083)
    ap.add_argument("--service-dir", required=True)
    ap.add_argument("--model", required=True)
    ap.add_argument("--tokenizer", required=True)
    ap.add_argument("--device", type=int, default=0)
    ap.add_argument("--board", default="B (XH2A NPU)")
    args = ap.parse_args()

    # Do not modify the course source directory: disable bytecode writes.
    os.environ["PYTHONDONTWRITEBYTECODE"] = "1"
    sys.dont_write_bytecode = True
    sys.path.insert(0, os.path.abspath(args.service_dir))
    from engine import Detector

    sys.stderr.write("SIMFIRE_DINO_LOADING provider=grounding_dino_tiny_360p_xh2_board_B\n")
    sys.stderr.flush()
    t0 = time.time()
    det = Detector(args.model, args.tokenizer, args.device)
    load_s = time.time() - t0
    sys.stderr.write("SIMFIRE_DINO_READY load_s=%.2f\n" % load_s)
    sys.stderr.flush()
    provider = "ohos-xh2a-tcim-lite"
    board = args.board
    transport = "http_on_board_B_tcim_lite"

    class Handler(BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, fmt, *a):
            sys.stderr.write("HTTP " + (fmt % a) + "\n")
            sys.stderr.flush()

        def send_json(self, obj, code=200):
            body = json.dumps(obj, ensure_ascii=False, allow_nan=False).encode("utf-8")
            try:
                self.send_response(code)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(body)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def do_GET(self):
            if self.path.split("?", 1)[0] == "/health":
                self.send_json({
                    "ok": True,
                    "ready": True,
                    "provider": provider,
                    "board": board,
                    "transport": transport,
                    "busy": DETECT_LOCK.locked(),
                    "load_s": round(load_s, 2),
                    "pid": os.getpid(),
                    "port": args.port,
                })
            else:
                self.send_json({"ok": False, "error": "not found"}, 404)

        def do_POST(self):
            if self.path.split("?", 1)[0] != "/detect":
                self.send_json({"ok": False, "error": "not found"}, 404)
                return
            try:
                try:
                    n = int(self.headers.get("Content-Length", "0"))
                except (TypeError, ValueError):
                    n = 0
                if n <= 0 or n > 16 * 1024 * 1024:
                    self.send_json({"ok": False, "error": "invalid content length"}, 400)
                    return
                try:
                    req = json.loads(self.rfile.read(n).decode("utf-8"))
                except (UnicodeDecodeError, ValueError):
                    self.send_json({"ok": False, "error": "request body is not valid JSON"}, 400)
                    return
                if not isinstance(req, dict):
                    self.send_json({"ok": False, "error": "request body must be a JSON object"}, 400)
                    return
                encoded = req.get("image_base64")
                prompt = req.get("prompt")
                threshold = req.get("threshold", 0.35)
                if not isinstance(prompt, str) or not prompt.strip() or len(prompt) > 4096:
                    self.send_json({"ok": False, "error": "invalid prompt"}, 400)
                    return
                if not isinstance(encoded, str) or not encoded:
                    self.send_json({"ok": False, "error": "missing image_base64"}, 400)
                    return
                if isinstance(threshold, bool):
                    self.send_json({"ok": False, "error": "invalid threshold"}, 400)
                    return
                try:
                    threshold = float(threshold)
                except (TypeError, ValueError):
                    self.send_json({"ok": False, "error": "invalid threshold"}, 400)
                    return
                if not (0 <= threshold <= 1):
                    self.send_json({"ok": False, "error": "invalid threshold"}, 400)
                    return
                if not DETECT_LOCK.acquire(blocking=False):
                    self.send_json({"ok": False, "error": "busy; model request already running"}, 429)
                    return
                try:
                    timings = {}
                    result = det.detect(encoded, prompt, threshold, timings)
                    result["ok"] = True
                    result["provider"] = provider
                    result["board"] = board
                    result["timings"] = timings
                    self.send_json(result)
                finally:
                    DETECT_LOCK.release()
            except Exception as e:
                sys.stderr.write("DETECT_ERROR %s: %s\n%s\n" % (type(e).__name__, e, traceback.format_exc()))
                sys.stderr.flush()
                self.send_json({"ok": False, "error": type(e).__name__ + ": " + str(e)}, 500)

    class Server(ThreadingHTTPServer):
        daemon_threads = True
        allow_reuse_address = True

    srv = Server((args.host, args.port), Handler)
    sys.stderr.write("SIMFIRE_DINO_LISTEN http://%s:%d\n" % (args.host, args.port))
    sys.stderr.flush()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
