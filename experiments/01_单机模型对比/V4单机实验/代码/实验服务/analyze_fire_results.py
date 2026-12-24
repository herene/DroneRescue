import json
import re
from pathlib import Path

import numpy as np
import pandas as pd


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "数据"
MODEL_NAMES = {
    "Y": "yolov5s-rknn",
    "D": "groundingdino-tiny",
    "Q": "qwen3-0.6b",
    "R": "pc-dsh",
}


def load_response(text):
    try:
        return json.loads(text)
    except Exception:
        return {}


def lat_stats(values):
    v = np.asarray(values, dtype=float)
    return {
        "min": float(v.min()), "median": float(np.median(v)),
        "mean": float(v.mean()), "p95": float(np.percentile(v, 95)),
        "max": float(v.max()),
        "iqr": float(np.percentile(v, 75) - np.percentile(v, 25)),
    }


def majority_accuracy(group):
    ok = 0
    cases = []
    for cid, sub in group.groupby("caseId"):
        preds = sub["prediction"].astype(int).tolist()
        pred = 1 if sum(preds) > len(preds) / 2 else 0
        gold = bool(sub["label"].iloc[0])
        correct = (pred == int(gold))
        ok += correct
        cases.append({"caseId": cid, "label": gold, "prediction": bool(pred),
                      "correct": bool(correct), "known": int(sub["predictionKnown"].sum())})
    return {"n": len(cases), "correct": ok, "accuracy": ok / len(cases) if cases else 0.0,
            "cases": cases}


def main():
    rows = json.loads((DATA / "app_results.json").read_text(encoding="utf-8"))
    manifest = json.loads((DATA / "fire_app_manifest.json").read_text(encoding="utf-8"))
    byid = {m["id"]: m for m in manifest}
    dino = json.loads((DATA / "dino_raw.json").read_text(encoding="utf-8"))
    dino_byid = {d["id"]: d for d in dino}
    df = pd.DataFrame(rows)
    df["warmup"] = df["warmup"].astype(bool)
    df["predictionKnown"] = df["predictionKnown"].astype(bool)
    df["correct"] = df["correct"].astype(bool)
    df["prefix"] = df["trialId"].map(lambda x: str(x).split(":")[0])
    df["model"] = df["prefix"].map(MODEL_NAMES).fillna("unknown")
    df["caseIdFromId"] = df["trialId"].map(lambda x: str(x).split(":")[1] if ":" in str(x) else "")
    official = df[~df["warmup"]].copy()
    warm = df[df["warmup"]].copy()

    # model-side timings
    yolo_us, dino_ms, qwen_ms, dsh_ms = [], [], [], []
    for _, r in official.iterrows():
        obj = load_response(r.get("response", ""))
        if r["prefix"] == "Y" and obj.get("run_cost_us"):
            yolo_us.append(obj["run_cost_us"])
        elif r["prefix"] == "D" and obj.get("dino_elapsed_ms") is not None:
            dino_ms.append(obj["dino_elapsed_ms"])
        elif r["prefix"] == "Q" and obj.get("qwen3_elapsed_ms") is not None:
            qwen_ms.append(obj["qwen3_elapsed_ms"])
        elif r["prefix"] == "R" and obj.get("elapsed_ms") is not None:
            dsh_ms.append(obj["elapsed_ms"])

    # DINO native inference from raw service timings
    dino_native, dino_service = [], []
    for d in dino:
        for p in ("person",):
            rr = d["prompts"].get(p, {})
            if rr.get("timings", {}).get("native_run_sync_ms") is not None:
                dino_native.append(rr["timings"]["native_run_sync_ms"])
            if rr.get("elapsed_ms") is not None:
                dino_service.append(rr["elapsed_ms"])

    summary = {
        "total_rows": len(df), "warmup_rows": len(warm), "official_rows": len(official),
        "counts": {k: int(v) for k, v in official["prefix"].value_counts().items()},
        "warmup_counts": {k: int(v) for k, v in warm["prefix"].value_counts().items()},
        "models": {},
        "warmup": {},
        "dino_native_infer_ms": lat_stats(dino_native) if dino_native else None,
        "dino_service_ms": lat_stats(dino_service) if dino_service else None,
        "dino_small_misses": [d["id"] for d in dino if d["person"] and not d["dino_person"]],
    }

    for prefix, name in MODEL_NAMES.items():
        sub = official[official["prefix"] == prefix]
        if len(sub) == 0:
            continue
        entry = {
            "n": int(len(sub)),
            "network_ok": int(sub["networkOk"].sum()),
            "prediction_known": int(sub["predictionKnown"].sum()),
            "correct": int(sub["correct"].sum()),
            "accuracy_all": float(sub["correct"].mean()),
            "latency_ms": lat_stats(sub["latencyMs"].astype(float)),
            "case_majority": majority_accuracy(sub),
        }
        summary["models"][prefix] = entry

    summary["models"]["Y"]["run_cost_us"] = lat_stats(yolo_us) if yolo_us else None
    summary["models"]["D"]["dino_service_ms"] = lat_stats(dino_ms) if dino_ms else None
    summary["models"]["Q"]["qwen3_ms"] = lat_stats(qwen_ms) if qwen_ms else None
    summary["models"]["R"]["dsh_bridge_ms"] = lat_stats(dsh_ms) if dsh_ms else None

    # Qwen3 review-stage consistency: valid Q answer vs DINO person report.
    q_all = official[official["prefix"] == "Q"]
    q = q_all[q_all["networkOk"]]
    stage_ok = 0
    q_cases = []
    for _, r in q.iterrows():
        cid = r["caseId"]
        d = dino_byid.get(cid, {})
        stage_expected = bool(d.get("dino_person"))
        stage_ok += (bool(r["prediction"]) == stage_expected)
        q_cases.append({"caseId": cid, "dino_person": stage_expected,
                        "qwen": bool(r["prediction"]), "match": bool(r["prediction"]) == stage_expected})
    summary["qwen3_review_stage"] = {
        "n": int(len(q)), "match": int(stage_ok),
        "accuracy": float(stage_ok / len(q)) if len(q) else 0.0,
        "invalid_outputs": int(len(q_all) - len(q)),
    }

    # DINO misses list and DINO accuracy on labels.
    summary["dino_label_accuracy"] = {
        "n": len(dino),
        "correct": int(sum((d["person"] == d["dino_person"]) for d in dino)),
    }

    for prefix in MODEL_NAMES:
        sub = warm[warm["prefix"] == prefix]
        summary["warmup"][prefix] = {
            "n": int(len(sub)),
            "median_ms": float(sub["latencyMs"].median()) if len(sub) else None,
        }

    df.to_csv(DATA / "all_trials.csv", index=False, encoding="utf-8")
    official.to_csv(DATA / "official_trials.csv", index=False, encoding="utf-8")
    (DATA / "analysis_summary.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )

    # per-case table for all four models
    rows_case = []
    for m in manifest:
        cid = m["id"]
        rec = {"case_id": cid, "label": bool(m["person"])}
        for prefix in ("Y", "D", "Q", "R"):
            sub = official[(official["caseId"] == cid) & (official["prefix"] == prefix)]
            if len(sub):
                # case-level majority (invalid Q outputs count as negative votes)
                maj = sum(bool(x) for x in sub["prediction"].tolist()) > len(sub) / 2
                rec[f"{prefix}_pred"] = bool(maj)
                rec[f"{prefix}_correct"] = bool(maj) == bool(m["person"])
                rec[f"{prefix}_all_trials_correct"] = bool(sub["correct"].all())
                rec[f"{prefix}_valid"] = int(sub["networkOk"].sum())
                rec[f"{prefix}_latency_ms"] = float(sub["latencyMs"].median())
        rows_case.append(rec)
    pd.DataFrame(rows_case).to_csv(DATA / "case_results.csv", index=False, encoding="utf-8")

    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
