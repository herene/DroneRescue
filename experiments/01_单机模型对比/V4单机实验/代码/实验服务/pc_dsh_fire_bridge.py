#!/usr/bin/env python3
"""V4 wildfire experiment PC bridge: image -> DSH headless -> person JSON."""

import json
import os
import re
import subprocess
import threading
import time
import uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
LOG_DIR = ROOT / "数据" / "bridge_logs"
IMAGE_DIR = ROOT / "数据" / "bridge_images"
RESULT_DIR = ROOT / "数据"
LOG_DIR.mkdir(parents=True, exist_ok=True)
IMAGE_DIR.mkdir(parents=True, exist_ok=True)
DSH_HOME = ROOT / "代码" / "实验服务" / "dsh_home_fire"
DSH_HOME.mkdir(parents=True, exist_ok=True)
DSH_EXE = r"D:\DSH\DeepSeek Harness.exe"
DSH_BIN = r"D:\DSH\resources\app.asar\dsh\node_modules\@deepseek-ai\dsh\lib\bin.js"
CREDENTIALS = Path(r"C:\Users\Jimmy-Liu\.dsh\.credentials.yaml")
HOST = "127.0.0.1"
PORT = 19002
lock = threading.Lock()


def load_api_key():
    text = CREDENTIALS.read_text(encoding="utf-8")
    match = re.search(r"(?m)^\s*DEEPSEEK_API_KEY:\s*(\S+)", text)
    if not match:
        raise RuntimeError("DEEPSEEK_API_KEY ref not found")
    return match.group(1)


API_KEY = load_api_key()


def run_dsh(prompt: str, timeout_s: float = 180):
    env = os.environ.copy()
    env["DEEPSEEK_API_KEY"] = API_KEY
    env["ELECTRON_RUN_AS_NODE"] = "1"
    env["DSH_HOME"] = str(DSH_HOME)
    cmd = [DSH_EXE, DSH_BIN, "--profile", "headless", prompt,
           "--permission-mode", "read-only", "--approval-policy", "never"]
    t = time.perf_counter()
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", env=env, timeout=timeout_s, cwd=str(ROOT))
        return {"ok": p.returncode == 0, "returncode": p.returncode,
                "text": p.stdout.strip(), "stderr_tail": p.stderr[-4000:],
                "elapsed_ms": round((time.perf_counter() - t) * 1000.0, 1),
                "timed_out": False}
    except subprocess.TimeoutExpired as exc:
        return {"ok": False, "returncode": -1, "text": "",
                "stderr_tail": ("timeout: " + str(exc))[-4000:],
                "elapsed_ms": round((time.perf_counter() - t) * 1000.0, 1),
                "timed_out": True}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        with lock:
            with (LOG_DIR / "fire_http.log").open("a", encoding="utf-8") as f:
                f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {self.client_address[0]} {fmt % args}\n")

    def _send(self, code, payload):
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):
        if self.path == "/health":
            self._send(200, {"status": "ok", "service": "pc-dsh-fire-bridge"})
        else:
            self._send(404, {"error": "not found"})

    def do_POST(self):
        n = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(n)
        request_id = self.headers.get("X-Request-Id", "") or uuid.uuid4().hex
        if self.path == "/echo":
            self._send(200, {"ok": True, "request_id": request_id, "received_bytes": len(body)})
            return
        if self.path == "/results":
            try:
                data = json.loads(body.decode("utf-8"))
            except Exception as exc:
                self._send(400, {"ok": False, "error": f"invalid json: {exc}"})
                return
            out = RESULT_DIR / "app_results.json"
            out.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            self._send(200, {"ok": True, "saved": str(out)})
            return
        if self.path != "/decide":
            self._send(404, {"error": "not found"})
            return
        if not body:
            self._send(400, {"ok": False, "error": "empty image"})
            return
        safe_id = re.sub(r"[^A-Za-z0-9_.-]", "_", request_id)
        img_path = IMAGE_DIR / f"{safe_id}.jpg"
        img_path.write_bytes(body)
        prompt = (
            f"请查看图片 {img_path}，判断这个山火场景中是否有人员"
            "（包括被困、待救援或救援人员）。只输出JSON："
            '{"person":true} 或 {"person":false}。不要使用其他工具。'
        )
        result = run_dsh(prompt)
        result["request_id"] = request_id
        result["image_path"] = str(img_path)
        with lock:
            with (LOG_DIR / "fire_dsh_runs.jsonl").open("a", encoding="utf-8") as f:
                f.write(json.dumps(result, ensure_ascii=False) + "\n")
        self._send(200 if result.get("ok") else 502, result)


def main():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"pc-dsh-fire-bridge listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
