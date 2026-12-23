#!/usr/bin/env python3
"""DroneRescue v0.3.0 - YOLOv5s RKNN HTTP sidecar for board A (search).

Listens on 127.0.0.1:19091 only (loopback). Wraps the vendor CLI
`/vendor/bin/rknn_yolov5_demo` without modifying anything under /vendor.

    GET  /health
    POST /detect  {"image_base64": "<JPEG/PNG base64>", "threshold": 0.25?}

The vendor demo prints every detection as `label @ (x1 y1 x2 y2) score` in
*original input image* pixel coordinates (verified on resized test images:
320x320, 640x360 and 480x640 inputs scale the boxes back to the source image).
Only the COCO `person` class is returned; COCO has no fire/smoke class.

Stdlib only; Python 3.12 (board image /sys_prod/robot/out/bin/python3).
"""
import argparse
import base64
import json
import os
import re
import struct
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

DEMO = "/vendor/bin/rknn_yolov5_demo"
MODEL = "/vendor/etc/models/yolov5s-640-640.rknn"
PROVIDER = "yolov5s-rknn"
MODEL_NAME = "yolov5s-640-640.rknn"
DEFAULT_THRESHOLD = 0.25
MAX_BODY = 24 * 1024 * 1024
DETECT_TIMEOUT_S = 60
LOOP_COUNT = "1"

DETECT_LOCK = threading.Lock()

# `person @ (209 242 285 509) 0.883214` - labels from the COCO list may contain spaces.
DET_RE = re.compile(r"^\s*(.+?)\s+@\s+\((\d+)\s+(\d+)\s+(\d+)\s+(\d+)\)\s+([0-9]*\.?[0-9]+)\s*$")
RUN_RE = re.compile(r"Run success,cost\s+(\d+)\s+us")
AVG_RE = re.compile(r"average run\s+([0-9.]+)\s+ms")


def image_size(raw):
    """Return (width, height) for PNG/JPEG bytes, or (None, None)."""
    try:
        if raw[:8] == b"\x89PNG\r\n\x1a\n" and len(raw) >= 24:
            w, h = struct.unpack(">II", raw[16:24])
            return int(w), int(h)
        if raw[:2] == b"\xff\xd8":
            i = 2
            n = len(raw)
            while i + 9 < n:
                if raw[i] != 0xFF:
                    i += 1
                    continue
                marker = raw[i + 1]
                if marker in (0xD8, 0xD9) or 0xD0 <= marker <= 0xD7:
                    i += 2
                    continue
                seglen = struct.unpack(">H", raw[i + 2:i + 4])[0]
                if marker in (0xC0, 0xC1, 0xC2, 0xC3, 0xC5, 0xC6, 0xC7, 0xC9, 0xCA, 0xCB, 0xCD, 0xCE, 0xCF):
                    h, w = struct.unpack(">HH", raw[i + 5:i + 9])
                    return int(w), int(h)
                if seglen < 2:
                    break
                i += 2 + seglen
    except Exception:
        pass
    return None, None


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("HTTP " + (fmt % args) + "\n")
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
            ready = os.path.isfile(DEMO) and os.path.isfile(MODEL)
            self.send_json({
                "ok": ready,
                "ready": ready,
                "provider": PROVIDER,
                "model": MODEL_NAME,
                "busy": DETECT_LOCK.locked(),
                "port": PORT,
                "pid": os.getpid(),
            })
        else:
            self.send_json({"ok": False, "error": "not found"}, 404)

    def do_POST(self):
        if self.path.split("?", 1)[0] != "/detect":
            self.send_json({"ok": False, "error": "not found"}, 404)
            return
        try:
            try:
                length = int(self.headers.get("Content-Length", "0") or "0")
            except ValueError:
                length = 0
            if length <= 0 or length > MAX_BODY:
                self.send_json({"ok": False, "error": "invalid content length"}, 400)
                return
            try:
                req = json.loads(self.rfile.read(length).decode("utf-8"))
            except (UnicodeDecodeError, ValueError):
                self.send_json({"ok": False, "error": "request body is not valid JSON"}, 400)
                return
            if not isinstance(req, dict):
                self.send_json({"ok": False, "error": "request body must be a JSON object"}, 400)
                return
            encoded = req.get("image_base64")
            if not isinstance(encoded, str) or not encoded:
                self.send_json({"ok": False, "error": "missing image_base64"}, 400)
                return
            threshold = req.get("threshold", DEFAULT_THRESHOLD)
            if isinstance(threshold, bool):
                self.send_json({"ok": False, "error": "invalid threshold"}, 400)
                return
            try:
                threshold = float(threshold)
            except (TypeError, ValueError):
                self.send_json({"ok": False, "error": "invalid threshold"}, 400)
                return
            if not (0.0 <= threshold <= 1.0):
                self.send_json({"ok": False, "error": "threshold must be within [0, 1]"}, 400)
                return
            try:
                raw = base64.b64decode(re.sub(r"\s+", "", encoded), validate=True)
            except Exception:
                self.send_json({"ok": False, "error": "invalid image_base64"}, 400)
                return
            if not raw:
                self.send_json({"ok": False, "error": "invalid image_base64"}, 400)
                return
            is_png = raw[:8] == b"\x89PNG\r\n\x1a\n"
            is_jpg = raw[:2] == b"\xff\xd8"
            if not (is_png or is_jpg):
                self.send_json({"ok": False, "error": "unsupported image format; expected JPEG or PNG"}, 400)
                return
            if not DETECT_LOCK.acquire(blocking=False):
                self.send_json({"ok": False, "error": "busy; a detection request is already running"}, 429)
                return
            try:
                result = self.run_demo(raw, is_png, threshold)
                self.send_json(result)
            finally:
                DETECT_LOCK.release()
        except Exception as exc:  # keep one bad request from killing the server
            sys.stderr.write("DETECT_ERROR %s: %s\n" % (type(exc).__name__, exc))
            sys.stderr.flush()
            try:
                self.send_json({"ok": False, "error": "%s: %s" % (type(exc).__name__, exc)}, 500)
            except Exception:
                pass

    def run_demo(self, raw, is_png, threshold):
        started = time.perf_counter()
        base_dir = os.path.dirname(os.path.abspath(__file__))
        tmp_dir = os.path.join(base_dir, "tmp")
        os.makedirs(tmp_dir, exist_ok=True)
        suffix = ".png" if is_png else ".jpg"
        img_path = os.path.join(tmp_dir, "input_%d_%d%s" % (os.getpid(), threading.get_ident(), suffix))
        width, height = image_size(raw)
        try:
            with open(img_path, "wb") as f:
                f.write(raw)
            cmd = [DEMO, MODEL, img_path, LOOP_COUNT]
            try:
                proc = subprocess.run(
                    cmd,
                    stdout=subprocess.PIPE,
                    stderr=subprocess.STDOUT,
                    stdin=subprocess.DEVNULL,
                    timeout=DETECT_TIMEOUT_S,
                )
            except subprocess.TimeoutExpired:
                raise RuntimeError("rknn_yolov5_demo timed out after %ss" % DETECT_TIMEOUT_S)
            output = proc.stdout.decode("utf-8", "replace") if proc.stdout else ""
            if proc.returncode != 0:
                tail = " | ".join(line.strip() for line in output.splitlines()[-4:] if line.strip())
                raise RuntimeError("rknn_yolov5_demo exited rc=%s: %s" % (proc.returncode, tail[:500]))
            if "Run success" not in output:
                tail = " | ".join(line.strip() for line in output.splitlines()[-4:] if line.strip())
                raise RuntimeError("rknn_yolov5_demo produced no Run success marker: %s" % tail[:500])
            detections = []
            for line in output.splitlines():
                m = DET_RE.match(line)
                if not m:
                    continue
                label = m.group(1).strip()
                if label != "person":
                    continue
                score = float(m.group(6))
                if score < threshold:
                    continue
                detections.append({
                    "label": "person",
                    "score": score,
                    "box_xyxy": [int(m.group(2)), int(m.group(3)), int(m.group(4)), int(m.group(5))],
                })
            detections.sort(key=lambda d: d["score"], reverse=True)
            run_us = RUN_RE.findall(output)
            avg = AVG_RE.search(output)
            elapsed_ms = (time.perf_counter() - started) * 1000.0
            sys.stderr.write(
                "DETECT ok elapsed_ms=%.1f detections=%d threshold=%s size=%sx%s\n"
                % (elapsed_ms, len(detections), threshold, width, height)
            )
            sys.stderr.flush()
            return {
                "ok": True,
                "provider": PROVIDER,
                "model": MODEL_NAME,
                "elapsed_ms": round(elapsed_ms, 2),
                "image_width": width,
                "image_height": height,
                "detections": detections,
                "demo_run_ms": round(int(run_us[-1]) / 1000.0, 3) if run_us else None,
                "demo_avg_run_ms": round(float(avg.group(1)), 3) if avg else None,
                "box_space": "input_image_pixels_xyxy",
            }
        finally:
            try:
                os.remove(img_path)
            except OSError:
                pass


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


PORT = 19091


def main():
    global PORT
    ap = argparse.ArgumentParser()
    ap.add_argument("--host", default="127.0.0.1")
    ap.add_argument("--port", type=int, default=19091)
    args = ap.parse_args()
    PORT = args.port
    srv = Server((args.host, PORT), Handler)
    sys.stderr.write("YOLO_SERVICE_LISTEN http://%s:%d provider=%s model=%s\n" % (args.host, PORT, PROVIDER, MODEL))
    sys.stderr.flush()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        srv.server_close()


if __name__ == "__main__":
    main()
