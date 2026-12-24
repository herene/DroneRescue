import base64
import json
import subprocess
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path


BASE = Path("/data/local/tmp/v4_fire")
IMAGE_DIR = BASE / "images"
MANIFEST = BASE / "fire_app_manifest.json"
SCHEDULE = BASE / "fire_schedule.json"
DEMO = BASE / "rknn_yolov5_demo_cur"
CUR = Path("/data/local/tmp/cur.jpg")
DINO_URL = "http://127.0.0.1:8083/detect"
QWEN_URL = "http://127.0.0.1:19092/v1/chat/completions"
HOST = "127.0.0.1"
PORT = 19001
lock = threading.Lock()


def parse_manifest():
    rows = json.loads(MANIFEST.read_text(encoding="utf-8"))
    return {r["id"]: r for r in rows}


def run_yolo(body: bytes):
    CUR.write_bytes(body)
    t = time.perf_counter()
    p = subprocess.run(
        [str(DEMO)], capture_output=True, text=True, encoding="utf-8",
        errors="replace", timeout=60,
    )
    elapsed = (time.perf_counter() - t) * 1000.0
    lines = p.stdout.splitlines()
    persons = sum(1 for ln in lines if ln.startswith("person @"))
    cost_us = None
    for ln in lines:
        if "Run success,cost" in ln:
            try:
                cost_us = int(ln.split("Run success,cost", 1)[1].strip().split()[0].replace("usloadLabelName", ""))
            except ValueError:
                pass
            break
    return {
        "ok": p.returncode == 0,
        "model": "yolov5s-rknn",
        "person": persons > 0,
        "persons": persons,
        "run_cost_us": cost_us,
        "elapsed_ms": round(elapsed, 1),
        "returncode": p.returncode,
    }


def run_dino(body: bytes):
    b64 = base64.b64encode(body).decode()
    req_body = json.dumps({"image_base64": b64, "prompt": "person", "threshold": 0.35}).encode()
    req = urllib.request.Request(DINO_URL, data=req_body, headers={"Content-Type": "application/json"})
    t = time.perf_counter()
    with urllib.request.urlopen(req, timeout=90) as r:
        data = json.load(r)
    elapsed = (time.perf_counter() - t) * 1000.0
    dets = data.get("detections", [])
    return {
        "ok": True,
        "model": "groundingdino-tiny",
        "person": len(dets) > 0,
        "persons": len(dets),
        "max_score": max([d.get("score", 0) for d in dets], default=0),
        "dino_elapsed_ms": data.get("elapsed_ms"),
        "elapsed_ms": round(elapsed, 1),
    }


def run_qwen(report: str):
    body = {
        "model": "qwen3-nothink",
        "messages": [
            {"role": "system", "content": "你是山火救援端侧文本复核器。根据检测摘要回答：person 数量大于 0 时回答 YES；person 数量等于 0 时回答 NO。只输出 YES 或 NO。"},
            {"role": "user", "content": report},
        ],
        "temperature": 0,
        "max_tokens": 8,
        "stream": False,
    }
    req = urllib.request.Request(
        QWEN_URL, data=json.dumps(body, ensure_ascii=False).encode("utf-8"),
        headers={"Content-Type": "application/json"},
    )
    t = time.perf_counter()
    with urllib.request.urlopen(req, timeout=180) as r:
        data = json.load(r)
    elapsed = (time.perf_counter() - t) * 1000.0
    content = data["choices"][0]["message"].get("content", "").strip()
    up = content.upper()
    if "YES" in up:
        person, ok = True, True
    elif "NO" in up:
        person, ok = False, True
    else:
        person, ok = False, False
    return {
        "ok": ok,
        "model": "qwen3-0.6b",
        "person": person,
        "text": content,
        "qwen3_elapsed_ms": round(elapsed, 1),
        "elapsed_ms": round(elapsed, 1),
    }


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        with lock:
            with (BASE / "edge_gateway.log").open("a", encoding="utf-8") as f:
                f.write(f"{time.strftime('%Y-%m-%d %H:%M:%S')} {self.client_address[0]} {fmt % args}\n")

    def _send(self, code, raw: bytes, ctype="application/json"):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def _json(self, code, obj):
        self._send(code, json.dumps(obj, ensure_ascii=False).encode("utf-8"))

    def do_GET(self):
        if self.path == "/health":
            self._json(200, {"status": "ok", "service": "v4-edge-gateway"})
        elif self.path == "/manifest":
            self._send(200, MANIFEST.read_bytes())
        elif self.path == "/schedule":
            self._send(200, SCHEDULE.read_bytes())
        elif self.path.startswith("/images/"):
            name = self.path[len("/images/"):]
            if "/" in name or "\\" in name or name.startswith("."):
                self._json(400, {"error": "bad image name"})
                return
            p = IMAGE_DIR / name
            if not p.is_file():
                self._json(404, {"error": "not found"})
                return
            self._send(200, p.read_bytes(), "image/jpeg")
        else:
            self._json(404, {"error": "not found"})

    def do_POST(self):
        if self.path != "/decide":
            self._json(404, {"error": "not found"})
            return
        n = int(self.headers.get("Content-Length", "0"))
        body = self.rfile.read(n)
        trial_id = self.headers.get("X-Request-Id", "")
        parts = trial_id.split(":")
        prefix = parts[0] if parts else ""
        case_id = parts[1] if len(parts) > 1 else ""
        t0 = time.perf_counter()
        try:
            if prefix == "Y":
                result = run_yolo(body)
            elif prefix == "D":
                result = run_dino(body)
            elif prefix == "Q":
                manifest = parse_manifest()
                rep = manifest.get(case_id, {}).get("report")
                if not rep:
                    result = {"ok": False, "model": "qwen3-0.6b", "person": False, "error": "report not found"}
                else:
                    result = run_qwen(rep)
            else:
                result = {"ok": False, "error": "unknown model prefix", "person": False}
        except Exception as exc:
            result = {"ok": False, "person": False, "error": str(exc)}
        result["request_id"] = trial_id
        result["case_id"] = case_id
        result["elapsed_ms"] = round((time.perf_counter() - t0) * 1000.0, 1)
        with lock:
            with (BASE / "edge_gateway_runs.jsonl").open("a", encoding="utf-8") as f:
                f.write(json.dumps(result, ensure_ascii=False) + "\n")
        self._json(200 if result.get("ok") else 500, result)


def main():
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    print(f"v4-edge-gateway listening on http://{HOST}:{PORT}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()
