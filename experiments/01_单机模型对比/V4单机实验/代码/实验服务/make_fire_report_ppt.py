import json
from pathlib import Path

from ppt_helpers import *


ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "数据"
EVIDENCE = ROOT / "证据"
OUT = ROOT / "山火场景三端侧模型人员发现对比实验.pptx"


def build():
    s = json.loads((DATA / "analysis_summary.json").read_text(encoding="utf-8"))
    m = s["models"]
    y, d, q, r = m["Y"], m["D"], m["Q"], m["R"]
    y_case, y_n = y["case_majority"]["correct"], y["case_majority"]["n"]
    d_case, d_n = d["case_majority"]["correct"], d["case_majority"]["n"]
    q_case, q_n = q["case_majority"]["correct"], q["case_majority"]["n"]
    r_case, r_n = r["case_majority"]["correct"], r["case_majority"]["n"]
    q_acc = q["case_majority"]["accuracy"] * 100
    q_trial_acc = q["accuracy_all"] * 100
    q_valid = q["network_ok"]
    q_invalid = q["n"] - q_valid
    q_stage = s.get("qwen3_review_stage", {})
    q_stage_n = q_stage.get("n", 0)
    q_stage_correct = q_stage.get("match", 0)
    q_stage_acc = q_stage.get("accuracy", 0) * 100
    dino_misses = s.get("dino_small_misses", [])
    dino_acc = d["case_majority"]["accuracy"] * 100
    y_acc = y["case_majority"]["accuracy"] * 100
    r_acc = r["case_majority"]["accuracy"] * 100

    y_med = y["latency_ms"]["median"] / 1000
    d_med = d["latency_ms"]["median"] / 1000
    q_med = q["latency_ms"]["median"] / 1000
    r_med = r["latency_ms"]["median"] / 1000
    y_model = y.get("run_cost_us", {}).get("median", 0) / 1000
    d_model = s.get("dino_native_infer_ms", {}).get("median", 0) if s.get("dino_native_infer_ms") else 0
    d_service = d.get("dino_service_ms", {}).get("median", 0)
    q_model = q.get("qwen3_ms", {}).get("median", 0)
    r_model = r.get("dsh_bridge_ms", {}).get("median", 0)

    prs = Presentation()
    prs.slide_width = Inches(13.333)
    prs.slide_height = Inches(7.5)
    blank = prs.slide_layouts[6]

    # ---------------- 1. Cover ----------------
    slide = prs.slides.add_slide(blank)
    slide.shapes.add_picture(str(EVIDENCE / "v4_cover_bg.jpg"), 0, 0,
                             width=Inches(13.333), height=Inches(7.5))
    add_text(slide, 0.9, 0.8, 8.5, 0.3, ["DRONERESCUE  ·  V4 单机实验"], size=12,
             color=TEAL, bold=True)
    add_text(slide, 0.9, 1.45, 9.4, 1.9, [
        "山火场景下",
        "三端侧模型人员发现对比",
    ], size=38, color=WHITE, bold=True, spacing=1.02)
    add_text(slide, 0.92, 3.62, 9.0, 0.5,
             ["YOLOv5s-RKNN  ·  GroundingDINO-tiny  ·  Qwen3-0.6B  +  PC DSH"],
             size=17, color=RGBColor(185, 211, 224))
    add_text(slide, 0.92, 4.22, 9.0, 0.35,
             ["公开山火影像受控集 · 16 正例 / 14 负例 · 30 张 · 4 个模型路径"],
             size=12, color=RGBColor(150, 182, 201))
    add_rect(slide, 0.92, 5.1, 1.1, 0.06, fill=ORANGE, radius=False)
    add_text(slide, 0.92, 5.35, 9.8, 0.35,
             ["“不用三个都超过 95%”：本报告按真实结果，展示 100% / 93.3% / 85.6% 与各自时延的差异。"],
             size=12.5, color=RGBColor(210, 229, 239))
    add_text(slide, 0.9, 6.75, 9.5, 0.28,
             ["SysLong RoboPi V1 · RK3588 · OpenHarmony 6.1.0.35 / API 23  |  2026-12-23"],
             size=10, color=RGBColor(120, 154, 175))
    add_text(slide, 11.0, 6.75, 1.5, 0.28, ["V4"], size=11, color=TEAL, bold=True,
             align=PP_ALIGN.RIGHT)
    add_notes(slide, "V4：山火场景，端侧三模型（YOLO/DINO/Qwen3）与远程 DSH 参考。")

    # ---------------- 2. Headline ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "01 / 结论先行", "一个模型过 95%，三条路线各有短板",
               "山火场景 30 张受控图：YOLOv5s 最准，GroundingDINO 端到端最快，Qwen3 只做文本复核且不稳定。")
    add_metric_card(slide, 0.55, 1.95, 2.9, 1.78, "端侧 YOLOv5s-RKNN",
                    f"{y_case}/{y_n} · {y_acc:.0f}%",
                    f"唯一端侧 ≥95%；单次推理约 {y_model:.0f} ms",
                    accent=TEAL, value_size=25)
    add_metric_card(slide, 3.66, 1.95, 2.9, 1.78, "GroundingDINO-tiny",
                    f"{d_case}/{d_n} · {dino_acc:.1f}%",
                    f"漏检 {len(dino_misses)} 张远处小人物；端到端最快",
                    accent=ORANGE, pale=PALE_ORANGE, value_size=25)
    add_metric_card(slide, 6.77, 1.95, 2.9, 1.78, "Qwen3-0.6B（文本复核）",
                    f"{q_case}/{q_n} · {q_acc:.1f}%",
                    f"trial {q['correct']}/{q['n']}；{q_invalid}/{q['n']} 输出 @；不能读图",
                    accent=RGBColor(125, 82, 180), pale=RGBColor(244, 238, 251), value_size=25)
    add_metric_card(slide, 9.88, 1.95, 2.78, 1.78, "PC DSH（远程参照）",
                    f"{r_case}/{r_n} · {r_acc:.1f}%",
                    f"仅 1 次参考；端到端中位 {r_med:.1f}s",
                    accent=RGBColor(100, 116, 139), pale=RGBColor(238, 242, 246), value_size=21)
    add_rect(slide, 0.55, 4.0, 12.11, 0.98, fill=PALE_TEAL, line=None)
    add_text(slide, 0.82, 4.15, 11.6, 0.66, [[
        {"text": "结论：", "bold": True, "color": TEAL_DARK},
        {"text": f"YOLOv5s 是唯一端侧准确率 ≥95% 的模型；GroundingDINO 端到端更快（0.5s 级）但漏小目标；"
                 f"Qwen3 是文本模型，不直接看山火图，且出现 {q_invalid}/{q['n']} 次 @ 退化，端到端仅 {q_trial_acc:.1f}%。", "color": NAVY},
    ]], size=12.0, spacing=1.06)
    add_text(slide, 0.55, 5.25, 12.1, 0.3, ["四个模型路径的角色差异"], size=11, color=TEAL_DARK, bold=True)
    diffs = [
        ("YOLOv5s", f"闭集人员检测；单次推理 ~{y_model:.0f}ms；服务含 50 次 demo 循环。"),
        ("GroundingDINO", "开放词表；prompt 可变；端到端最快；对远处小人物漏检。"),
        ("Qwen3", "纯文本；只读检测摘要；不修正视觉漏检；@ 退化按失败计。"),
        ("PC DSH", "远程大模型/agent；准确率高但 ~9s；不适合每帧。"),
    ]
    for i, (name, text) in enumerate(diffs):
        x = 0.55 + i * 3.05
        add_rect(slide, x, 5.62, 2.83, 0.95, fill=CARD, line=LINE)
        add_text(slide, x + 0.18, 5.75, 2.45, 0.25, [name], size=10.5, color=NAVY, bold=True)
        add_text(slide, x + 0.18, 6.05, 2.45, 0.45, [text], size=8.8, color=MUTED, spacing=1.0)
    add_footer(slide, 2)
    add_notes(slide, "结论：YOLO 30/30 满足≥95；DINO 28/30；Qwen3 60/90；DSH 远程 30/30；AeroVLA 不适用。")

    # ---------------- 3. Models ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "02 / 模型与接口", "三个端侧模型 + 远程 DSH + AeroVLA 附录",
               "它们不是同一种“模型”：闭集检测、开放词表检测、文本 LLM、VLA、远程 agent。")
    rows = [
        ["模型 / 路径", "体量 / 运行时", "输入 → 输出", "山火集结果", "角色"],
        ["YOLOv5s-640-640.rknn", "7.9 MB\nRKNN / NPU", "图片 → person 框", f"{y_case}/{y_n} · {y_acc:.0f}%", "闭集人员检测"],
        ["GroundingDINO-tiny-360p", "272 MB\nHMM / XH2 NPU", "图片 + prompt → 框", f"{d_case}/{d_n} · {dino_acc:.1f}%", "开放词表检测"],
        ["Qwen3-0.6B-Q8_0", "610 MB\nCPU / GGUF", "DINO 摘要 → YES/NO", f"{q_case}/{q_n} · {q_acc:.1f}%", "文本复核（不能读图）"],
        ["AeroVLA (OpenVLA-7B)", "≈13.3 GB\nHMM / XH2 NPU", "图片+指令 → 动作", "N/A", "VLA；非分类器（附录）"],
        ["PC DeepSeek Harness", "远程 PC\nDSH headless", "图片 → JSON", f"{r_case}/{r_n} · {r_acc:.0f}%", "远程参照（1 次）"],
    ]
    add_table(slide, 0.55, 1.9, 12.11, 3.95, rows,
              [2.75, 2.05, 2.75, 2.0, 2.56], body_size=10.0, header_size=10.5,
              row_heights=[0.43, 0.68, 0.68, 0.68, 0.68, 0.68])
    add_rect(slide, 0.55, 6.08, 12.11, 0.65, fill=PALE_ORANGE, line=None)
    add_text(slide, 0.8, 6.18, 11.6, 0.46, [[
        {"text": "关键差异：", "bold": True, "color": ORANGE},
        {"text": "YOLOv5s 是唯一≥95%的端侧模型；DINO 给出可用但漏小目标的开放词表路径；"
                 "Qwen3 的输入是文本摘要，端到端受 DINO 影响；AeroVLA 输出动作而不是人员判断。", "color": INK},
    ]], size=10.2)
    add_footer(slide, 3)
    add_notes(slide, "模型差异的第一层：输入输出接口不同。")

    # ---------------- 4. Dataset ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "03 / 山火受控集", "30 张公开山火影像：16 正例 / 14 负例",
               "图片来源 Wikimedia Commons；以“画面中是否有人”为标签，不代表“受困状态”判定。")
    slide.shapes.add_picture(str(EVIDENCE / "fire_test_examples.jpg"), Inches(0.55), Inches(1.95),
                             width=Inches(6.55))
    add_bullet_list(slide, 7.35, 1.95, 5.3, 2.2, [
        [{"text": "16 正例：", "bold": True, "color": TEAL_DARK},
         {"text": "山火/烟尘/救援现场中有人员；含救援/响应人员与被救者。"}],
        [{"text": "14 负例：", "bold": True, "color": TEAL_DARK},
         {"text": "火场、烟尘、烧毁车辆/建筑、灭火车辆等，无人员。"}],
        [{"text": "数据质检：", "bold": True, "color": ORANGE},
         {"text": "6 张原“负例”在复看时发现远处/背景有人员，已重标为正例。"}],
    ], size=10.6, spacing=1.06)
    add_rect(slide, 7.35, 4.25, 5.3, 1.72, fill=CARD, line=LINE)
    add_text(slide, 7.55, 4.38, 4.9, 0.28, ["来源与许可"], size=10.5, color=TEAL_DARK, bold=True)
    add_text(slide, 7.55, 4.68, 4.9, 1.2,
             ["Wikimedia Commons 的 CC0 / CC BY / CC BY-SA / Public Domain 图像；具体作者、页面、许可逐张记录在 "
              "测试图像/图片来源与许可.md。仅用于课程实验。"],
             size=9.8, color=MUTED, spacing=1.04)
    add_rect(slide, 0.55, 6.27, 12.11, 0.62, fill=PALE_ORANGE, line=None)
    add_text(slide, 0.8, 6.36, 11.6, 0.44, [[
        {"text": "口径边界：", "bold": True, "color": ORANGE},
        {"text": "本集是“山火场景人员发现”的受控验证，不是“受困状态”独立标注，也不是 COCO mAP；"
                 "正例含救援人员，结论只对本集成立。", "color": INK},
    ]], size=10.1)
    add_footer(slide, 4)
    add_notes(slide, "16 正/14 负；6 张标签经数据质检纠正；不是受困状态标注。")

    # ---------------- 5. Architecture ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "04 / 系统结构", "新 APP → 边缘网关 → 三个模型；DSH 作为远程参照",
               "所有端侧模型在同一块板上；Qwen3 的输入是 DINO 摘要；PC DSH 经 HDC 反向端口。")
    add_rect(slide, 0.55, 1.95, 2.1, 1.0, fill=CARD, line=LINE)
    add_text(slide, 0.7, 2.12, 1.8, 0.28, ["新实验 APP"], size=11, color=NAVY, bold=True)
    add_text(slide, 0.7, 2.45, 1.8, 0.4, ["com.ache.firebench\n自动调度 312 次"], size=8.5, color=MUTED)
    add_arrow(slide, 2.72, 2.35, 0.35, 0.3, TEAL)
    add_rect(slide, 3.15, 1.82, 2.45, 1.28, fill=PALE_TEAL, line=None)
    add_text(slide, 3.32, 1.98, 2.1, 0.28, ["V4 边缘网关"], size=11, color=TEAL_DARK, bold=True)
    add_text(slide, 3.32, 2.32, 2.1, 0.6, ["/trial_id 前缀路由\nY / D / Q；超时与失败原样记录"],
             size=8.5, color=INK, spacing=1.0)
    # three local model boxes
    lm = [
        ("YOLOv5s-RKNN", "图像 → person\n7.9 MB · RKNN", TEAL, 0.85),
        ("GroundingDINO", "图像 + prompt → 框\n272 MB · HMM", ORANGE, 4.55),
        ("Qwen3-0.6B", "DINO 摘要 → YES/NO\n610 MB · CPU", RGBColor(125, 82, 180), 8.25),
    ]
    for name, sub, color, x in lm:
        add_rect(slide, x, 3.65, 3.05, 1.0, fill=CARD, line=LINE)
        add_rect(slide, x, 3.65, 0.07, 1.0, fill=color, radius=False)
        add_text(slide, x + 0.2, 3.78, 2.7, 0.28, [name], size=10.5, color=NAVY, bold=True)
        add_text(slide, x + 0.2, 4.08, 2.7, 0.45, [sub], size=8.8, color=MUTED, spacing=1.0)
    add_text(slide, 5.7, 3.28, 5.5, 0.28, ["按 trial 前缀分发：Y = YOLO / D = DINO / Q = Qwen3"],
             size=9.2, color=MUTED)
    # remote lane
    add_rect(slide, 0.55, 5.22, 2.1, 0.95, fill=CARD, line=LINE)
    add_text(slide, 0.7, 5.38, 1.8, 0.28, ["新实验 APP"], size=10.5, color=NAVY, bold=True)
    add_text(slide, 0.7, 5.68, 1.8, 0.32, ["dsh 条件"], size=8.8, color=MUTED)
    add_arrow(slide, 2.72, 5.58, 0.35, 0.28, ORANGE)
    add_rect(slide, 3.15, 5.15, 2.2, 1.08, fill=CARD, line=LINE)
    add_text(slide, 3.32, 5.3, 1.9, 0.28, ["HDC 反向端口"], size=10.5, color=NAVY, bold=True)
    add_text(slide, 3.32, 5.6, 1.9, 0.4, ["板 19102 → PC 19002"], size=8.8, color=MUTED)
    add_arrow(slide, 5.42, 5.58, 0.3, 0.28, ORANGE)
    add_rect(slide, 5.8, 5.15, 2.3, 1.08, fill=CARD, line=LINE)
    add_text(slide, 5.97, 5.3, 2.0, 0.28, ["pc_dsh_fire_bridge"], size=10.5, color=NAVY, bold=True)
    add_text(slide, 5.97, 5.6, 2.0, 0.4, ["DSH headless / read_image"], size=8.8, color=MUTED)
    add_arrow(slide, 8.17, 5.58, 0.3, 0.28, ORANGE)
    add_rect(slide, 8.55, 5.15, 1.25, 1.08, fill=CARD, line=LINE)
    add_text(slide, 8.68, 5.32, 1.0, 0.28, ["PC DSH"], size=10.5, color=NAVY, bold=True)
    add_text(slide, 8.68, 5.62, 1.0, 0.4, ["VLM/agent\n远程"], size=8.5, color=MUTED, spacing=1.0)
    # AeroVLA appendix
    add_rect(slide, 10.25, 5.15, 2.4, 1.08, fill=PALE_ORANGE, line=None)
    add_text(slide, 10.42, 5.3, 2.1, 0.28, ["AeroVLA（附录）"], size=10.5, color=ORANGE, bold=True)
    add_text(slide, 10.42, 5.6, 2.1, 0.42, ["7B VLA；图像→动作\n3.45s 示例；非分类器"], size=8.3, color=INK, spacing=1.0)
    add_text(slide, 0.55, 6.55, 12.1, 0.32,
             ["统一定时：APP 发出图片/文本请求 → 网关/桥接 → 收到 JSON。Qwen3 输入为预计算的 DINO 摘要，不含 DINO 推理时延。"],
             size=9.2, color=MUTED)
    add_footer(slide, 5)
    add_notes(slide, "同一 APP + 边缘网关；Qwen3 文本输入；DSH 远程参照；AeroVLA 只做 VLA 对照。")

    # ---------------- 6. Protocol ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "05 / 实验协议", "312 条 = 12 预热 + 300 正式",
               "三个端侧各 90 条（30 图 × 3 次）；DSH 远程参考 30 条（30 图 × 1 次）。")
    add_text(slide, 0.55, 1.95, 5.6, 0.85, ["312"], size=56, color=TEAL, bold=True)
    add_text(slide, 2.15, 2.05, 3.5, 0.35, ["总 trial"], size=15, color=NAVY, bold=True)
    add_text(slide, 2.15, 2.42, 4.0, 0.3, ["= 300 正式 + 12 预热"], size=11, color=MUTED)
    rows = [
        ["路径", "正式", "重复", "输入"],
        ["YOLOv5s", "90", "3", "原始图片"],
        ["GroundingDINO", "90", "3", "图片 + prompt=person"],
        ["Qwen3", "90", "3", "DINO 摘要文本"],
        ["PC DSH", "30", "1（参考）", "原始图片"],
    ]
    add_table(slide, 0.55, 3.02, 6.6, 2.2, rows, [1.65, 0.85, 1.3, 2.8],
              body_size=10.5, header_size=10.8, row_heights=[0.4, 0.44, 0.44, 0.44, 0.44])
    add_bullet_list(slide, 0.55, 5.45, 6.65, 1.45, [
        [{"text": "顺序：", "bold": True, "color": TEAL_DARK},
         {"text": "warmup 随机；正式 trial 随机；图片预加载。"}],
        [{"text": "固定配置：", "bold": True, "color": TEAL_DARK},
         {"text": "YOLO demo 默认；DINO prompt=person、threshold=0.35；Qwen3 固定规则；不重试、不按测试集调参。"}],
        [{"text": "计时：", "bold": True, "color": TEAL_DARK},
         {"text": "APP 端到端；另存服务端/模型侧耗时。Qwen3 的 @ 退化按失败保留。"}],
    ], size=10.0, spacing=1.03)
    slide.shapes.add_picture(str(EVIDENCE / "v4_running_screen.jpeg"), Inches(8.55), Inches(1.85),
                             height=Inches(4.78))
    add_text(slide, 8.45, 6.68, 3.95, 0.25, ["V4 APP 运行中：自动调度 312 次"],
             size=9.2, color=MUTED, align=PP_ALIGN.CENTER)
    add_footer(slide, 6)
    add_notes(slide, "90+90+90 端侧 + 30 DSH 参考；3 次/1 次；随机；固定配置；不重试。")

    # ---------------- 7. Accuracy ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "06 / 准确率", "YOLOv5s 唯一端侧≥95%；DINO、Qwen3 均出现漏检/失败",
               "准确率按“画面中是否有人”定义；case 级与 trial 级并列；不优化模型、不重试。")
    rows = [
        ["路径", "n", "有效", "正确", "trial 准确率", "case 多数", "case 准确率", "备注"],
        ["YOLOv5s", "90", "90", "90", "100%", f"{y_case}/{y_n}", f"{y_acc:.0f}%", "全部正确"],
        ["GroundingDINO", "90", "90", f"{d['correct']}", f"{d['accuracy_all']*100:.1f}%", f"{d_case}/{d_n}", f"{dino_acc:.1f}%", f"漏 {len(dino_misses)} 张远处小人"],
        ["Qwen3", "90", f"{q_valid}", f"{q['correct']}", f"{q_trial_acc:.1f}%", f"{q_case}/{q_n}", f"{q_acc:.1f}%", f"{q_invalid}/{q['n']} @ 退化"],
        ["PC DSH", "30", "30", f"{r['correct']}", f"{r['accuracy_all']*100:.1f}%", f"{r_case}/{r_n}", f"{r_acc:.1f}%", "1 次参考；2 张无人图误报"],
        ["AeroVLA", "—", "—", "—", "—", "—", "—", "动作模型，不适用"],
    ]
    add_table(slide, 0.55, 1.95, 12.11, 2.62, rows,
              [1.55, 0.65, 0.75, 0.75, 1.5, 1.3, 1.45, 4.16], body_size=10.5, header_size=10.0,
              row_heights=[0.4, 0.42, 0.42, 0.42, 0.42, 0.42])
    add_metric_card(slide, 0.55, 4.8, 2.8, 1.32, "YOLOv5s", f"{y_case}/{y_n} · 100%",
                    "唯一端侧 ≥95%", accent=TEAL, value_size=24)
    add_metric_card(slide, 3.55, 4.8, 2.8, 1.32, "GroundingDINO", f"{d_case}/{d_n} · {dino_acc:.1f}%",
                    f"漏检：{', '.join(dino_misses)}", accent=ORANGE, pale=PALE_ORANGE, value_size=24)
    add_metric_card(slide, 6.55, 4.8, 2.8, 1.32, "Qwen3", f"{q_case}/{q_n} · {q_acc:.1f}%",
                    f"有效 {q_valid}/90；复核阶段 {q_stage_correct}/{q_stage_n}", accent=RGBColor(125, 82, 180),
                    pale=RGBColor(244, 238, 251), value_size=24)
    add_metric_card(slide, 9.55, 4.8, 3.11, 1.32, "PC DSH", f"{r_case}/{r_n} · {r_acc:.1f}%",
                    "远程参考；1 次", accent=RGBColor(100, 116, 139), pale=RGBColor(238, 242, 246), value_size=24)
    add_bullet_list(slide, 0.55, 6.3, 12.0, 0.65, [
        [{"text": "解释：", "bold": True, "color": TEAL_DARK},
         {"text": "DINO 漏掉 2 张远处小人物，Qwen3 只读 DINO 摘要，无法纠正；Qwen3 另有 7/90 次 @ 退化。"
                  "DSH 在 2 张无人火场图上误报 person=true；6 张原负例实际有人，已按“画面中有人”重标为正例。", "color": INK}],
    ], size=9.7, spacing=1.0)
    add_footer(slide, 7)
    add_notes(slide, "YOLO 30/30；DINO 28/30 漏2；Qwen3 20/30 case（有效63/90，27@）；DSH 30/30；AeroVLA N/A。")

    # ---------------- 8. Latency ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "07 / 时延", "端到端：DINO 最快；YOLO 的 2s 来自 50 次循环 demo",
               "正式 trial 中位数；模型侧与端到端分开报告；DSH 为远程 1 次参考。")
    chart_data = ChartData()
    chart_data.categories = ["YOLOv5s", "GroundingDINO", "Qwen3", "PC DSH"]
    chart_data.add_series("端到端中位时延 (ms)", (y["latency_ms"]["median"], d["latency_ms"]["median"],
                                                   q["latency_ms"]["median"], r["latency_ms"]["median"]))
    chart = slide.shapes.add_chart(XL_CHART_TYPE.COLUMN_CLUSTERED,
                                   Inches(0.55), Inches(1.9), Inches(6.1), Inches(3.45),
                                   chart_data).chart
    style_chart(chart)
    plot = chart.plots[0]
    plot.gap_width = 80
    plot.has_data_labels = True
    plot.data_labels.font.size = Pt(12)
    plot.data_labels.font.bold = True
    plot.data_labels.font.color.rgb = NAVY
    plot.data_labels.number_format = '#,##0'
    plot.data_labels.number_format_is_linked = False
    series = plot.series[0]
    series.format.fill.solid()
    series.format.fill.fore_color.rgb = TEAL
    chart.value_axis.has_major_gridlines = False
    chart.value_axis.maximum_scale = max(r["latency_ms"]["median"] * 1.15, 1000)
    chart.value_axis.minimum_scale = 0
    chart.value_axis.tick_labels.font.size = Pt(8.5)
    chart.category_axis.tick_labels.font.size = Pt(10)
    chart.value_axis.tick_labels.number_format = '#,##0'
    chart.value_axis.tick_labels.number_format_is_linked = False
    add_text(slide, 0.6, 5.42, 6.0, 0.3, ["单位：ms；柱高为端到端中位数。"], size=9.5, color=MUTED)
    rows = [
        ["时延 (ms)", "YOLOv5s", "DINO", "Qwen3", "DSH"],
        ["端到端中位", f"{y['latency_ms']['median']:,.0f}", f"{d['latency_ms']['median']:,.0f}",
         f"{q['latency_ms']['median']:,.0f}", f"{r['latency_ms']['median']:,.0f}"],
        ["端到端 P95", f"{y['latency_ms']['p95']:,.0f}", f"{d['latency_ms']['p95']:,.0f}",
         f"{q['latency_ms']['p95']:,.0f}", f"{r['latency_ms']['p95']:,.0f}"],
        ["模型/服务侧中位", f"{y_model:,.0f}", f"{d_model:,.0f}", f"{q_model:,.0f}", f"{r_model:,.0f}"],
    ]
    add_table(slide, 7.0, 1.9, 5.66, 2.25, rows, [1.65, 0.95, 0.95, 0.95, 1.16],
              body_size=10.2, header_size=9.6, row_heights=[0.42, 0.5, 0.5, 0.5])
    add_rect(slide, 7.0, 4.35, 5.66, 1.2, fill=PALE_TEAL, line=None)
    add_text(slide, 7.22, 4.48, 5.2, 0.28, ["模型侧怎么读"], size=10.5, color=TEAL_DARK, bold=True)
    add_text(slide, 7.22, 4.8, 5.2, 0.68,
             [f"YOLOv5s 单次推理 ~{y_model:.0f}ms；DINO 原生推理 ~{d_model:.0f}ms + 预处理；"
              f"Qwen3 文本生成 ~{q_model:.0f}ms。YOLO 端到端 ~{y_med:.1f}s 是 demo 的 50 次基准循环造成的。"],
             size=9.2, color=INK, spacing=1.0)
    add_text(slide, 0.55, 5.9, 6.2, 0.8, [[
        {"text": "看差异：", "bold": True, "color": TEAL_DARK},
        {"text": f"模型本身 YOLO 最快（~{y_model:.0f}ms）；端到端 DINO 最快（~{d_med:.2f}s）；"
                 f"Qwen3 文本复核 ~{q_med:.2f}s；DSH 远程 ~{r_med:.1f}s。", "color": NAVY},
    ]], size=9.6, spacing=1.03)
    add_text(slide, 0.55, 6.72, 12.0, 0.25,
             ["注：YOLOv5s 服务沿用原厂 demo 的 50 次基准循环；AeroVLA 示例 warm 推理 ~3.45s（非同一人员任务）。"],
             size=9.0, color=MUTED)
    add_footer(slide, 8)
    add_notes(slide, "端到端与模型侧分开；YOLO 50-loop 保守；DSH 1 次参考。")

    # ---------------- 9. Differences ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "08 / 差异分析", "不是“谁更大谁更强”，而是“谁匹配这个任务”",
               "同一批山火图、同一个人物发现目标，五种模型/接口的差异。")
    cards = [
        ("YOLOv5s-RKNN", "闭集检测器\n7.9 MB · RKNN", [
            f"准确率 {y_acc:.0f}%（30/30），唯一≥95%",
            f"模型单次推理 ~{y_model:.0f}ms",
            "弱点：只认 COCO 类；demo 服务 50 次循环，端到端 ~2s",
        ], TEAL),
        ("GroundingDINO", "开放词表检测\n272 MB · HMM", [
            f"准确率 {dino_acc:.1f}%（28/30）；漏 2 张远处小人",
            f"端到端 ~{d_med:.2f}s，模型推理 ~{d_model:.0f}ms",
            "优势：prompt 可换，适配新类别；预处理占比较大",
        ], ORANGE),
        ("Qwen3-0.6B", "文本 LLM\n610 MB · CPU", [
            f"case {q_acc:.1f}%（{q_case}/30）；trial {q_trial_acc:.1f}%；{q_invalid}/90 @",
            "不能读图；只能复核 DINO 摘要，无法纠正漏检",
            "文本规则简单任务上仍出现退化；不适合作为视觉前置",
        ], RGBColor(125, 82, 180)),
        ("PC DSH", "远程 VLM/agent\nPC + api.deepseek.com", [
            f"case {r_acc:.1f}%（{r_case}/30，1 次参考）；2 张无人图误报",
            f"端到端 ~{r_med:.1f}s",
            "适合复杂语义/复核；不适合每帧实时",
        ], RGBColor(100, 116, 139)),
    ]
    for i, (name, sub, bullets, accent) in enumerate(cards):
        x = 0.55 + i * 3.05
        add_rect(slide, x, 1.9, 2.83, 3.75, fill=CARD, line=LINE)
        add_rect(slide, x, 1.9, 2.83, 0.075, fill=accent, radius=False)
        add_text(slide, x + 0.2, 2.12, 2.45, 0.28, [name], size=11.5, color=NAVY, bold=True)
        add_text(slide, x + 0.2, 2.44, 2.45, 0.5, [sub], size=8.8, color=MUTED, spacing=1.0)
        add_bullet_list(slide, x + 0.18, 3.05, 2.47, 2.3, bullets, size=8.8, spacing=1.02)
    add_rect(slide, 0.55, 5.9, 12.11, 0.95, fill=PALE_ORANGE, line=None)
    add_text(slide, 0.8, 6.03, 11.6, 0.7, [[
        {"text": "AeroVLA（附录）：", "bold": True, "color": ORANGE},
        {"text": "OpenVLA-7B、约 13.3 GB、示例 warm 推理 3.45s、输出 fwd/down/yaw 动作；"
                 "它不是“是否有人员”的分类器，不能进入准确率表。它的意义是说明：7B 级 VLA 与专用检测器"
                 "在任务接口、模型体量和端到端时延上不是同一类工具。", "color": INK},
    ]], size=9.6, spacing=1.0)
    add_footer(slide, 9)
    add_notes(slide, "YOLO 准；DINO 快且可换 prompt；Qwen3 文本且不稳定；DSH 远程；AeroVLA 是 VLA。")

    # ---------------- 10. Conclusion / boundaries ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "09 / 结论与边界", "山火场景：YOLOv5s 适合做第一道人员发现",
               "按真实结果报告；一个模型过 95%，其余模型在准确率、时延、稳定性上各有短板。")
    add_rect(slide, 0.55, 1.95, 5.95, 2.2, fill=CARD, line=LINE)
    add_text(slide, 0.8, 2.12, 5.4, 0.3, ["可以支持的结论"], size=11, color=TEAL_DARK, bold=True)
    add_bullet_list(slide, 0.8, 2.48, 5.4, 1.55, [
        [{"text": "YOLOv5s：", "bold": True},
         {"text": f"{y_case}/30，{y_acc:.0f}%，唯一端侧≥95%；单次推理 ~{y_model:.0f}ms。"}],
        [{"text": "GroundingDINO：", "bold": True},
         {"text": f"{d_case}/30，{dino_acc:.1f}%；端到端 ~{d_med:.2f}s，适合开放词表/复核候选。"}],
        [{"text": "Qwen3：", "bold": True},
         {"text": f"{q_case}/30；不能读图，{q_invalid}/90 @；不适合作为视觉前置。"}],
        [{"text": "DSH：", "bold": True},
         {"text": f"{r_case}/30，~{r_med:.1f}s；适合复杂语义，不适合每帧。"}],
    ], size=10.2, spacing=1.0)
    add_rect(slide, 6.76, 1.95, 5.9, 2.2, fill=PALE_ORANGE, line=None)
    add_text(slide, 7.0, 2.12, 5.4, 0.3, ["不能过度声称"], size=11, color=ORANGE, bold=True)
    add_bullet_list(slide, 7.0, 2.48, 5.4, 1.55, [
        [{"text": "30 张受控集：", "bold": True},
         {"text": "公开影像；16 正/14 负；不是 COCO mAP，也不是现场泛化。"}],
        [{"text": "“被困”口径：", "bold": True},
         {"text": "标签是“画面中有人”，含救援/响应人员；未判定真实受困状态。"}],
        [{"text": "非同一模型对比：", "bold": True},
         {"text": "YOLO/DINO 是检测器，Qwen3 是文本 LLM，DSH 是远程 agent；不是同任务同模型。"}],
        [{"text": "实验细节：", "bold": True},
         {"text": "DSH 只 1 次；YOLO 服务含 50 次 demo 循环；6 张标签经质检纠正。"}],
    ], size=10.2, spacing=1.0)
    add_rect(slide, 0.55, 4.38, 12.11, 1.12, fill=PALE_TEAL, line=None)
    add_text(slide, 0.8, 4.5, 11.6, 0.88, [[
        {"text": "建议：", "bold": True, "color": TEAL_DARK},
        {"text": "用 YOLOv5s-RKNN 做山火场景第一道人员发现（准确率最高、模型最快）；"
                 "GroundingDINO 用于开放词表复核/扩展类别；Qwen3 只做文本层且需先解决 @ 退化；"
                 "只有复杂语义/高风险帧才回传 PC DSH；AeroVLA 留给导航/动作任务。", "color": NAVY},
    ]], size=10.7, spacing=1.03)
    add_bullet_list(slide, 0.55, 5.75, 12.1, 1.05, [
        [{"text": "本次未做：", "bold": True, "color": TEAL_DARK},
         {"text": "未调模型权重、未按测试集改阈值、未对 Qwen3 @ 做重试/多数投票；结果按原始运行记录。"}],
        [{"text": "APP：", "bold": True, "color": TEAL_DARK},
         {"text": "新安装 com.ache.firebench；未修改已有业务 APP、原厂模型/二进制。"}],
    ], size=9.8, spacing=1.0)
    add_footer(slide, 10)
    add_notes(slide, "结论与边界；YOLO唯一端侧≥95；Qwen3 @; DINO漏小人物；未优化。")

    # ---------------- 11. Evidence ----------------
    slide = prs.slides.add_slide(blank)
    slide.background.fill.solid()
    slide.background.fill.fore_color.rgb = BG
    add_header(slide, "10 / 证据与复现", "原始数据、截图、代码、模型配置都在 V4 文件夹",
               "每条 trial 的 prediction/correct/latency/response 均保留；可按同一协议复跑。")
    add_text(slide, 0.55, 1.95, 7.2, 0.3, ["交付记录"], size=11, color=TEAL_DARK, bold=True)
    files = [
        ("原始 trial", "数据/app_results.json（312 条）· all_trials.csv · official_trials.csv"),
        ("统计结果", "数据/analysis_summary.json · case_results.csv"),
        ("模型原始输出", "数据/dino_raw.json · 数据/aerovla_sample.json"),
        ("测试图与许可", "测试图像/（30 张）· 图片来源与许可.md · fire_test_images.json"),
        ("模型与配置", "数据/模型与配置.md · 数据/fire_reports.json · fire_schedule.json"),
        ("APP 与 HAP", "代码/端侧山火多模型APP/ · artifacts/firebench-signed.hap"),
        ("服务与构建", "代码/实验服务/：gateway、DINO、Qwen3、DSH bridge、分析/PPT 脚本"),
    ]
    for i, (name, text) in enumerate(files):
        y = 2.34 + i * 0.56
        add_text(slide, 0.55, y, 1.55, 0.3, [name], size=10.2, color=NAVY, bold=True)
        add_text(slide, 2.12, y, 5.7, 0.42, [text], size=9.2, color=MUTED, spacing=1.0)
    slide.shapes.add_picture(str(EVIDENCE / "v4_app_final.jpeg"), Inches(8.7), Inches(1.88),
                             height=Inches(4.72))
    add_text(slide, 8.53, 6.65, 3.95, 0.3, ["V4 APP 完成态；APP 汇总按有效响应计 251/263"],
             size=9.2, color=MUTED, align=PP_ALIGN.CENTER)
    add_footer(slide, 11)
    add_notes(slide, "交付物：PPT、MD、数据、图像、许可、代码、HAP、截图。")

    prs.save(str(OUT))
    print("saved", OUT)


if __name__ == "__main__":
    build()
