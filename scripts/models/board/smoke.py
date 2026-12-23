#!/usr/bin/env python3
"""Board-side smoke helper for the DroneRescue v0.3.0 model services.

Runs ON the target board (stdlib only, Python 3.12) so it exercises the same
127.0.0.1 loopback HTTP path the ArkTS app uses.  Subcommands:

    health  --url http://127.0.0.1:19091/health --out result.json
    yolo    --url http://127.0.0.1:19091 --image /vendor/etc/models/bus.jpg --out result.json
    dino    --url http://127.0.0.1:8083 --image frame_000.png --out result.json
    qwen    --url http://127.0.0.1:19092 --question "..." --max-tokens 32 --out result.json
    busy    --kind yolo|dino|qwen --url ... [--image ...] [--question ...] --out result.json

Every result file is a JSON envelope with http_status, client timing and the
decoded server response.  `qwen` additionally samples /proc for the child
llama-completion process (VmRSS/VmHWM/Threads) and for the HTTP server RSS.
"""
import argparse
import base64
import json
import os
import sys
import threading
import time
import urllib.error
import urllib.request


def read_json(path):
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def write_json(path, obj):
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(obj, f, ensure_ascii=False, indent=2)
        f.write("\n")


def http_get(url, timeout):
    started = time.perf_counter()
    try:
        with urllib.request.urlopen(url, timeout=timeout) as resp:
            status = resp.status
            body = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        status = exc.code
        body = exc.read().decode("utf-8", "replace")
    elapsed = time.perf_counter() - started
    return status, parse_body(body), elapsed


def http_post(url, payload, timeout):
    started = time.perf_counter()
    data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as resp:
            status = resp.status
            body = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        status = exc.code
        body = exc.read().decode("utf-8", "replace")
    elapsed = time.perf_counter() - started
    return status, parse_body(body), elapsed


def parse_body(body):
    try:
        return json.loads(body)
    except ValueError:
        return {"_non_json_body": body[:2000]}


def image_b64(path):
    with open(path, "rb") as f:
        return base64.b64encode(f.read()).decode("ascii")


def http_post_raw(url, data, timeout):
    started = time.perf_counter()
    request = urllib.request.Request(url, data=data, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=timeout) as resp:
            status = resp.status
            body = resp.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        status = exc.code
        body = exc.read().decode("utf-8", "replace")
    elapsed = time.perf_counter() - started
    return status, parse_body(body), elapsed


def cmd_errors(args):
    base = args.url.rstrip("/")
    results = []
    if args.kind == "qwen":
        path = "/api/ask"
        cases = [
            ("malformed_json", b'{"question": '),
            ("missing_question", b"{}"),
            ("empty_question", json.dumps({"question": "   "}).encode("utf-8")),
            ("too_long_question", json.dumps({"question": "a" * 12001}).encode("utf-8")),
        ]
    elif args.kind == "yolo":
        path = "/detect"
        cases = [
            ("malformed_json", b'{"image_base64": '),
            ("missing_image", b"{}"),
            ("invalid_base64", json.dumps({"image_base64": "@@@not-base64@@@"}).encode("utf-8")),
            ("invalid_threshold", json.dumps({"image_base64": "AAAA", "threshold": 7}).encode("utf-8")),
            ("not_an_image", json.dumps({"image_base64": base64.b64encode(b"not an image").decode("ascii")}).encode("utf-8")),
        ]
    else:
        path = "/detect"
        dummy = "AAAA"
        cases = [
            ("malformed_json", b'{"prompt": '),
            ("missing_prompt", json.dumps({"image_base64": dummy}).encode("utf-8")),
            ("missing_image", json.dumps({"prompt": "fire. flames. smoke. person."}).encode("utf-8")),
            ("invalid_threshold", json.dumps({"image_base64": dummy, "prompt": "fire. flames. smoke. person.", "threshold": 7}).encode("utf-8")),
            ("not_an_image", json.dumps({"image_base64": base64.b64encode(b"not an image").decode("ascii"),
                                         "prompt": "fire. flames. smoke. person.", "threshold": 0.30}).encode("utf-8")),
        ]
    for name, data in cases:
        status, obj, elapsed = http_post_raw(base + path, data, args.timeout)
        results.append({"case": name, "http_status": status, "client_elapsed_s": round(elapsed, 3), "response": obj})
        print("ERROR_CASE %-18s status=%s ok=%s error=%s" % (name, status, obj.get("ok"), obj.get("error")))
    write_json(args.out, {"kind": args.kind, "cases": results})
    return 0


def cmd_health(args):
    status, obj, elapsed = http_get(args.url, args.timeout)
    write_json(args.out, {"http_status": status, "client_roundtrip_ms": round(elapsed * 1000.0, 2), "response": obj})
    print("HEALTH status=%s roundtrip_ms=%.2f response=%s" % (status, elapsed * 1000.0, json.dumps(obj, ensure_ascii=False)))
    return 0 if status == 200 else 1


def cmd_yolo(args):
    payload = {"image_base64": image_b64(args.image), "threshold": args.threshold}
    status, obj, elapsed = http_post(args.url.rstrip("/") + "/detect", payload, args.timeout)
    envelope = {
        "image": args.image,
        "threshold": args.threshold,
        "http_status": status,
        "client_roundtrip_ms": round(elapsed * 1000.0, 2),
        "response": obj,
    }
    write_json(args.out, envelope)
    print("YOLO status=%s roundtrip_ms=%.2f ok=%s detections=%s server_elapsed_ms=%s" % (
        status, elapsed * 1000.0, obj.get("ok"),
        len(obj.get("detections", [])) if isinstance(obj.get("detections"), list) else None,
        obj.get("elapsed_ms")))
    return 0 if status == 200 and obj.get("ok") else 1


def cmd_dino(args):
    payload = {"image_base64": image_b64(args.image), "prompt": args.prompt, "threshold": args.threshold}
    status, obj, elapsed = http_post(args.url.rstrip("/") + "/detect", payload, args.timeout)
    envelope = {
        "image": args.image,
        "prompt": args.prompt,
        "threshold": args.threshold,
        "http_status": status,
        "client_roundtrip_ms": round(elapsed * 1000.0, 2),
        "response": obj,
    }
    write_json(args.out, envelope)
    labels = {}
    if isinstance(obj.get("detections"), list):
        for d in obj["detections"]:
            labels[d.get("label")] = labels.get(d.get("label"), 0) + 1
    print("DINO status=%s roundtrip_ms=%.2f ok=%s detections=%s labels=%s server_elapsed_ms=%s" % (
        status, elapsed * 1000.0, obj.get("ok"),
        len(obj.get("detections", [])) if isinstance(obj.get("detections"), list) else None,
        json.dumps(labels, ensure_ascii=False), obj.get("elapsed_ms")))
    return 0 if status == 200 and obj.get("ok") else 1


def _proc_status(pid):
    out = {}
    try:
        with open("/proc/%d/status" % pid, "r", encoding="utf-8", errors="replace") as f:
            for line in f:
                key = line.split(":", 1)[0]
                if key in ("VmRSS", "VmHWM", "Threads"):
                    try:
                        out[key] = int(line.split()[1])
                    except (IndexError, ValueError):
                        pass
    except OSError:
        return None
    return out or None


def _find_llama_pids():
    pids = []
    try:
        names = os.listdir("/proc")
    except OSError:
        return pids
    for name in names:
        if not name.isdigit():
            continue
        try:
            with open("/proc/%s/cmdline" % name, "rb") as f:
                cmd = f.read()
        except OSError:
            continue
        if b"llama-completion" in cmd and b"Qwen3-0.6B-Q8_0.gguf" in cmd:
            pids.append(int(name))
    return pids


class QwenSampler(threading.Thread):
    def __init__(self, server_pid_file, interval=0.08):
        super().__init__(daemon=True)
        self.interval = interval
        self.stop_event = threading.Event()
        self.samples = 0
        self.max_llama_rss_kb = 0
        self.max_llama_hwm_kb = 0
        self.max_llama_threads = 0
        self.llama_pids = set()
        self.max_server_rss_kb = 0
        self.server_rss_kb = 0
        self.server_pid = None
        try:
            with open(server_pid_file, "r", encoding="utf-8") as f:
                self.server_pid = int(f.read().strip())
        except (OSError, ValueError):
            self.server_pid = None

    def run(self):
        while not self.stop_event.is_set():
            self.samples += 1
            for pid in _find_llama_pids():
                st = _proc_status(pid)
                if not st:
                    continue
                self.llama_pids.add(pid)
                self.max_llama_rss_kb = max(self.max_llama_rss_kb, st.get("VmRSS", 0))
                self.max_llama_hwm_kb = max(self.max_llama_hwm_kb, st.get("VmHWM", 0))
                self.max_llama_threads = max(self.max_llama_threads, st.get("Threads", 0))
            if self.server_pid:
                st = _proc_status(self.server_pid)
                if st:
                    self.server_rss_kb = st.get("VmRSS", 0)
                    self.max_server_rss_kb = max(self.max_server_rss_kb, self.server_rss_kb)
            time.sleep(self.interval)


def cmd_qwen(args):
    question = args.question
    if args.question_file:
        with open(args.question_file, "r", encoding="utf-8") as f:
            question = f.read()
    if question is None:
        question = "What is 2 + 2? Answer with one number."
    sampler = QwenSampler(args.server_pid_file)
    sampler.start()
    status, obj, elapsed = http_post(args.url.rstrip("/") + "/api/ask",
                                     {"question": question, "max_tokens": args.max_tokens}, args.timeout)
    time.sleep(0.2)
    sampler.stop_event.set()
    sampler.join(timeout=2)
    measurement = {
        "method": "smoke.py QwenSampler polls /proc cmdline for llama-completion + Qwen3-0.6B-Q8_0.gguf and reads VmRSS/VmHWM/Threads",
        "sample_interval_s": sampler.interval,
        "samples": sampler.samples,
        "llama_pids_seen": sorted(sampler.llama_pids),
        "max_llama_rss_mb": round(sampler.max_llama_rss_kb / 1024.0, 1),
        "max_llama_hwm_mb": round(sampler.max_llama_hwm_kb / 1024.0, 1),
        "max_llama_threads": sampler.max_llama_threads,
        "server_pid": sampler.server_pid,
        "server_rss_mb": round(max(sampler.server_rss_kb, sampler.max_server_rss_kb) / 1024.0, 1),
    }
    envelope = {
        "question_chars": len(question),
        "max_tokens": args.max_tokens,
        "http_status": status,
        "client_elapsed_s": round(elapsed, 3),
        "response": obj,
        "measurement": measurement,
    }
    write_json(args.out, envelope)
    print("QWEN status=%s client_elapsed_s=%.3f ok=%s server_elapsed_s=%s prompt_tokens=%s runs=%s llama_rss_mb=%s llama_hwm_mb=%s server_rss_mb=%s llama_threads=%s" % (
        status, elapsed, obj.get("ok"), obj.get("elapsed_s"), obj.get("prompt_tokens"), obj.get("runs"),
        measurement["max_llama_rss_mb"], measurement["max_llama_hwm_mb"],
        measurement["server_rss_mb"], measurement["max_llama_threads"]))
    return 0 if status == 200 and obj.get("ok") else 1


def cmd_busy(args):
    payload = {}
    if args.kind in ("yolo", "dino"):
        payload["image_base64"] = image_b64(args.image)
        payload["threshold"] = args.threshold
        if args.kind == "dino":
            payload["prompt"] = args.prompt
        path = "/detect"
    else:
        payload["question"] = args.question or "What is 2 + 2? Answer with one number."
        payload["max_tokens"] = args.max_tokens
        path = "/api/ask"
    url = args.url.rstrip("/") + path
    barrier = threading.Barrier(2)
    results = [None, None]

    def worker(index):
        barrier.wait()
        status, obj, elapsed = http_post(url, payload, args.timeout)
        results[index] = {"http_status": status, "client_elapsed_s": round(elapsed, 3), "response": obj}

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(2)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    write_json(args.out, {"kind": args.kind, "concurrent_requests": 2, "results": results})
    for i, r in enumerate(results):
        obj = r["response"]
        print("BUSY[%d] status=%s client_elapsed_s=%s ok=%s error=%s" % (
            i, r["http_status"], r["client_elapsed_s"], obj.get("ok"), obj.get("error")))
    return 0


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="command", required=True)

    def add_common(p):
        p.add_argument("--url", required=True)
        p.add_argument("--out", required=True)
        p.add_argument("--timeout", type=float, default=200.0)

    p = sub.add_parser("health")
    add_common(p)
    p.set_defaults(func=cmd_health)

    p = sub.add_parser("yolo")
    add_common(p)
    p.add_argument("--image", required=True)
    p.add_argument("--threshold", type=float, default=0.25)
    p.set_defaults(func=cmd_yolo, timeout=60.0)

    p = sub.add_parser("dino")
    add_common(p)
    p.add_argument("--image", required=True)
    p.add_argument("--prompt", default="fire. flames. smoke. person.")
    p.add_argument("--threshold", type=float, default=0.30)
    p.set_defaults(func=cmd_dino, timeout=120.0)

    p = sub.add_parser("qwen")
    add_common(p)
    p.add_argument("--question", default=None)
    p.add_argument("--question-file", default=None)
    p.add_argument("--max-tokens", type=int, default=32)
    p.add_argument("--server-pid-file", default="/data/local/tmp/dr-models/qwen/server.pid")
    p.set_defaults(func=cmd_qwen, timeout=240.0)

    p = sub.add_parser("busy")
    add_common(p)
    p.add_argument("--kind", required=True, choices=["yolo", "dino", "qwen"])
    p.add_argument("--image", default=None)
    p.add_argument("--prompt", default="fire. flames. smoke. person.")
    p.add_argument("--threshold", type=float, default=0.30)
    p.add_argument("--question", default=None)
    p.add_argument("--max-tokens", type=int, default=16)
    p.set_defaults(func=cmd_busy, timeout=240.0)

    p = sub.add_parser("errors")
    add_common(p)
    p.add_argument("--kind", required=True, choices=["yolo", "dino", "qwen"])
    p.set_defaults(func=cmd_errors, timeout=60.0)

    args = ap.parse_args()
    if args.command == "busy" and args.kind in ("yolo", "dino") and not args.image:
        ap.error("busy --kind %s requires --image" % args.kind)
    sys.exit(args.func(args))


if __name__ == "__main__":
    main()
