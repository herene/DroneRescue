#!/usr/bin/env python3
"""DroneRescue v0.3.0 - Qwen3-0.6B-Q8_0 HTTP sidecar for board C (transport).

Adapted from A's /data/local/tmp/qwen_ui/qwen_server.py (sha256
1e68b4f4596f67b29d5c019d1f4644dc9a12916ec22b608a6300ef4d687bffcd).

Changes for the DroneRescue C deployment:
  * listens on 127.0.0.1:19092 (QWEN_PORT), not 18765; no index.html needed;
  * `GET /health` contract -> ok/ready/provider/model;
  * prompt budget: `-c 4096` (QWEN_CTX) and question up to 12000 chars so the
    full system+user AiPrompts text fits; body limit 512 KiB;
  * English error strings and `provider` field; busy stays HTTP 429 ok:false.

Unchanged semantics: `question` is wrapped by the SERVER in a single user
ChatML turn (no separate system/user fields), the model is CPU-only
`llama-completion -t 2 -tb 2 -ngl 0 --temp 0`, one ASK_LOCK (non-blocking;
busy -> 429), and every request starts a fresh llama-completion process with a
180 s hard timeout. There is no cancellation: the subprocess keeps running to
completion even if the HTTP client disconnects; the lock is released when it
ends.
"""
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

HERE = Path(__file__).resolve().parent
MODEL_DIR = Path("/data/local/tmp/llama_model")
MODEL = MODEL_DIR / "Qwen3-0.6B-Q8_0.gguf"
RUNNER = MODEL_DIR / "llama-completion"
PROVIDER = "qwen3-0.6b-q8-cpu"

HOST = "127.0.0.1"
PORT = int(os.environ.get("QWEN_PORT", "19092"))
CTX_SIZE = int(os.environ.get("QWEN_CTX", "4096"))
MAX_BODY = 512 * 1024
MAX_QUESTION_CHARS = 12000
DEFAULT_MAX_TOKENS = 96
MAX_TOKENS_LIMIT = 256
ASK_TIMEOUT = 180
ASK_LOCK = threading.Lock()

ANSI = re.compile(r"\x1b\[[0-9;]*m")
PROMPT_OPEN = "<|im_start|>user\n"
PROMPT_CLOSE = (
    "<|im_end|>\n"
    "<|im_start|>assistant\n"
    "<think>\n\n</think>\n\n"
)


def clean_question(value):
    if not isinstance(value, str):
        return ""
    return value.replace("\r\n", "\n").replace("\r", "\n").strip()


def clean_tokens(value):
    try:
        value = int(value)
    except (TypeError, ValueError):
        return DEFAULT_MAX_TOKENS
    return max(1, min(MAX_TOKENS_LIMIT, value))


def extract_answer(raw):
    """Skip the llama.cpp log prefix and return only generated text."""
    lines = ANSI.sub("", raw or "").splitlines()
    start = None
    for i, line in enumerate(lines):
        if "n_keep = 0" in line:
            start = i + 1
            break
    if start is None:
        return ""
    out = []
    for line in lines[start:]:
        if "common_perf_print" in line or "sampling time" in line:
            break
        if re.match(r"^\d+\.\d+\.\d+\.\d+\s+[IWED]\s", line):
            continue
        if line.strip():
            out.append(line.strip())
    answer = "\n".join(out).strip()
    answer = re.sub(r"\s*\[end of text\]\s*$", "", answer)
    return answer.strip()


def run_model(question, max_tokens):
    if not RUNNER.is_file():
        return {"ok": False, "error": "llama-completion not found at %s" % RUNNER}
    if not MODEL.is_file():
        return {"ok": False, "error": "Qwen3-0.6B-Q8_0.gguf not found at %s" % MODEL}
    prompt = PROMPT_OPEN + question + PROMPT_CLOSE
    command = [
        str(RUNNER),
        "-m", str(MODEL),
        "-no-cnv",
        "--no-display-prompt",
        "-p", prompt,
        "-c", str(CTX_SIZE),
        "-n", str(max_tokens),
        "-t", "2",
        "-tb", "2",
        "-ngl", "0",
        "--temp", "0",
    ]
    started = time.monotonic()
    try:
        proc = subprocess.run(
            command,
            cwd=str(MODEL_DIR),
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            stdin=subprocess.DEVNULL,
            timeout=ASK_TIMEOUT,
            text=True,
            encoding="utf-8",
            errors="replace",
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "inference timed out after %ss; llama-completion was killed" % ASK_TIMEOUT}
    except OSError as exc:
        return {"ok": False, "error": "cannot start llama-completion: %s" % exc}
    elapsed = time.monotonic() - started
    raw = proc.stdout or ""
    answer = extract_answer(raw)
    if proc.returncode != 0 or not answer:
        tail = " | ".join(line.strip() for line in raw.splitlines()[-4:] if line.strip())
        print("ASK_FAILED rc=%s tail=%s" % (proc.returncode, tail[:2000]), flush=True)
        return {"ok": False, "error": "model inference failed (exit code %s); no answer text" % proc.returncode}

    prompt_m = re.search(r"prompt eval time\s*=\s*([\d.]+) ms /\s*(\d+) tokens", raw)
    eval_m = re.search(r"(?<!prompt )eval time\s*=\s*([\d.]+) ms /\s*(\d+) runs", raw)
    return {
        "ok": True,
        "provider": PROVIDER,
        "answer": answer,
        "elapsed_s": round(elapsed, 3),
        "prompt_tokens": int(prompt_m.group(2)) if prompt_m else None,
        "prefill_ms": float(prompt_m.group(1)) if prompt_m else None,
        "runs": int(eval_m.group(2)) if eval_m else None,
        "decode_ms": float(eval_m.group(1)) if eval_m else None,
        "max_tokens": max_tokens,
        "model": MODEL.name,
    }


class Handler(BaseHTTPRequestHandler):
    server_version = "DroneRescueQwen/0.3.0"

    def log_message(self, fmt, *args):
        # Only errors and ask-completion lines are logged by _handle_ask.
        pass

    def _send(self, status, body, content_type="application/json; charset=utf-8"):
        if isinstance(body, str):
            body = body.encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
        except (BrokenPipeError, ConnectionResetError):
            pass

    def _json(self, status, payload):
        self._send(status, json.dumps(payload, ensure_ascii=False))

    def _handle_ask(self, question, max_tokens):
        question = clean_question(question)
        if not question:
            self._json(400, {"ok": False, "error": "missing question"})
            return
        if len(question) > MAX_QUESTION_CHARS:
            self._json(400, {"ok": False, "error": "question too long; limit is %d chars" % MAX_QUESTION_CHARS})
            return
        if "\x00" in question:
            self._json(400, {"ok": False, "error": "question contains a NUL byte"})
            return
        if not ASK_LOCK.acquire(blocking=False):
            self._json(429, {"ok": False, "error": "busy: previous question is still being answered"})
            return
        try:
            print("ASK chars=%d max_tokens=%s ctx=%d" % (len(question), max_tokens, CTX_SIZE), flush=True)
            result = run_model(question, max_tokens)
            if result.get("ok"):
                print(
                    "DONE elapsed=%.3fs prompt_tokens=%s runs=%s prefill_ms=%s decode_ms=%s"
                    % (result["elapsed_s"], result.get("prompt_tokens"), result.get("runs"),
                       result.get("prefill_ms"), result.get("decode_ms")),
                    flush=True,
                )
            else:
                print("ERROR " + result.get("error", "unknown"), flush=True)
            self._json(200 if result.get("ok") else 500, result)
        finally:
            ASK_LOCK.release()

    def do_GET(self):
        parsed = urlparse(self.path)
        ready = MODEL.is_file() and RUNNER.is_file()
        if parsed.path == "/health":
            self._json(200, {
                "ok": ready,
                "ready": ready,
                "provider": PROVIDER,
                "model": MODEL.name,
                "busy": ASK_LOCK.locked(),
                "context": CTX_SIZE,
                "max_question_chars": MAX_QUESTION_CHARS,
                "max_tokens_limit": MAX_TOKENS_LIMIT,
                "port": PORT,
                "pid": os.getpid(),
            })
            return
        if parsed.path == "/api/status":
            self._json(200, {
                "ok": True,
                "ready": ready,
                "busy": ASK_LOCK.locked(),
                "provider": PROVIDER,
                "model": MODEL.name,
                "model_bytes": MODEL.stat().st_size if MODEL.is_file() else 0,
                "context": CTX_SIZE,
                "port": PORT,
            })
            return
        if parsed.path == "/api/ask":
            query = parse_qs(parsed.query)
            self._handle_ask(
                query.get("q", [""])[0],
                clean_tokens(query.get("max_tokens", [DEFAULT_MAX_TOKENS])[0]),
            )
            return
        self._json(404, {"ok": False, "error": "not found"})

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path != "/api/ask":
            self._json(404, {"ok": False, "error": "not found"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            self._json(400, {"ok": False, "error": "request body is empty or too large"})
            return
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, ValueError):
            self._json(400, {"ok": False, "error": "request body is not valid JSON"})
            return
        if not isinstance(payload, dict):
            self._json(400, {"ok": False, "error": "request body must be a JSON object"})
            return
        self._handle_ask(payload.get("question", ""), clean_tokens(payload.get("max_tokens", DEFAULT_MAX_TOKENS)))


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


if __name__ == "__main__":
    print("DroneRescue Qwen server on http://%s:%s ctx=%s provider=%s" % (HOST, PORT, CTX_SIZE, PROVIDER), flush=True)
    print("model=%s bytes=%s runner=%s" % (MODEL, MODEL.stat().st_size if MODEL.is_file() else "missing", RUNNER), flush=True)
    Server((HOST, PORT), Handler).serve_forever()
