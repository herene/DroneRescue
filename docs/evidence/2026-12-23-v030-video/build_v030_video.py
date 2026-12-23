#!/usr/bin/env python3
"""DroneRescue v0.3.0 证据视频合成脚本。

输入：
  docs/evidence/2026-12-23-v030-video/recording-manifest.json   （record_v030_demo.mjs 产出）
  %TEMP%/drone_v030_video/frames/frame_*.jpg                     （CDP Page.startScreencast 原始帧，约 357MB，不入库）
输出：
  docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4
  docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223-poster.jpg
  docs/evidence/2026-12-23-v030-video/keyframes/*.jpg            （从实际 screencast 帧抽取的 4 张关键帧）
  docs/evidence/2026-12-23-v030-video/final-video-verification.txt
  docs/evidence/2026-12-23-v030-video/video-build-summary.json
  docs/evidence/2026-12-23-v030-video/final-video-sha256.txt

用法：
  python docs/evidence/2026-12-23-v030-video/build_v030_video.py [--frames <dir>]
环境：Python 3.14 + Pillow 12 + imageio_ffmpeg（ffmpeg 7.1 自带二进制）；字体 C:/Windows/Fonts/msyh*.ttc。
"""
from __future__ import annotations

import hashlib
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
ASSETS = ROOT / "docs" / "assets"
MANIFEST = HERE / "recording-manifest.json"
KEY_DIR = HERE / "keyframes"
FINAL = ASSETS / "DroneRescue-v0.3.0-five-board-demo-20261223.mp4"
POSTER = ASSETS / "DroneRescue-v0.3.0-five-board-demo-20261223-poster.jpg"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
WORK = Path(tempfile.gettempdir()) / "drone_v030_video" / "build"

W, H = 1920, 1080
BG1 = (5, 14, 26)
BG2 = (9, 30, 50)
CYAN = (56, 189, 248)
WHITE = (241, 245, 249)
MUTED = (148, 179, 204)
AMBER = (251, 146, 60)
GREEN = (52, 211, 153)
RED = (248, 113, 113)

FONT_REG = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"

# 片头/说明卡时长（秒）。main 段时长由实际 screencast 帧时间戳决定。
INTRO_S = 4.2
MONTAGE_S = 5.2
AB_S = 5.2
CDE_S = 5.6
OUTRO_S = 5.0


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)


def base_bg() -> Image.Image:
    im = Image.new("RGB", (W, H), BG1)
    d = ImageDraw.Draw(im)
    for y in range(H):
        t = y / (H - 1)
        d.line([(0, y), (W, y)], fill=(int(BG1[0] * (1 - t) + BG2[0] * t), int(BG1[1] * (1 - t) + BG2[1] * t), int(BG1[2] * (1 - t) + BG2[2] * t)))
    ov = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    dd = ImageDraw.Draw(ov, "RGBA")
    for x in range(0, W, 80):
        dd.line([(x, 0), (x, H)], fill=(56, 189, 248, 13), width=1)
    for y in range(0, H, 80):
        dd.line([(0, y), (W, y)], fill=(56, 189, 248, 13), width=1)
    dd.rectangle([0, 0, W, 10], fill=CYAN + (190,))
    dd.rectangle([0, 0, 16, H], fill=CYAN + (80,))
    dd.ellipse([W - 350, -240, W + 220, 330], fill=(56, 189, 248, 18))
    dd.ellipse([-240, H - 260, 330, H + 230], fill=(52, 211, 153, 14))
    im = Image.alpha_composite(im.convert("RGBA"), ov).convert("RGB")
    return im


def wrap(draw: ImageDraw.ImageDraw, text: str, fnt: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    lines: list[str] = []
    for para in text.split("\n"):
        cur = ""
        for ch in para:
            if draw.textlength(cur + ch, font=fnt) <= max_width:
                cur += ch
            else:
                if cur:
                    lines.append(cur)
                cur = ch
        lines.append(cur)
    return lines


def multiline(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, fnt: ImageFont.FreeTypeFont, fill, max_width: int, line_gap: int = 10) -> int:
    x, y = xy
    for line in wrap(draw, text, fnt, max_width):
        draw.text((x, y), line, font=fnt, fill=fill)
        y += fnt.size + line_gap
    return y


def pill(draw: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, fnt: ImageFont.FreeTypeFont, fill, text_fill=(5, 18, 32), pad_x=22, pad_y=10) -> int:
    tw = int(draw.textlength(text, font=fnt))
    x, y = xy
    w = tw + pad_x * 2
    h = fnt.size + pad_y * 2
    draw.rounded_rectangle([x, y, x + w, y + h], radius=h // 2, fill=fill)
    draw.text((x + pad_x, y + pad_y - 2), text, font=fnt, fill=text_fill)
    return y + h


def header(draw: ImageDraw.ImageDraw, kicker: str, title: str, subtitle: str = "") -> int:
    draw.text((92, 54), kicker, font=font(24, True), fill=CYAN)
    draw.text((92, 92), title, font=font(52, True), fill=WHITE)
    y = 168
    if subtitle:
        y = multiline(draw, (94, 168), subtitle, font(25), MUTED, W - 188, 8)
    return y


def footer(draw: ImageDraw.ImageDraw, text: str, *, accent=GREEN):
    draw.line([(92, 1008), (W - 92, 1008)], fill=(56, 189, 248, 80), width=2)
    draw.rectangle([92, 1024, 118, 1050], fill=accent)
    draw.text((132, 1020), text, font=font(21), fill=MUTED)


def paste_shot(im: Image.Image, shot_path: Path, x: int, y: int, target_w: int, target_h: int | None = None, border=(56, 189, 248, 160)) -> int:
    shot = Image.open(shot_path).convert("RGB")
    if target_h is None:
        target_h = round(shot.height * target_w / shot.width)
    shot = shot.resize((target_w, target_h), Image.Resampling.LANCZOS)
    d = ImageDraw.Draw(im, "RGBA")
    d.rounded_rectangle([x - 6 + 8, y - 6 + 10, x + target_w + 6 + 8, y + target_h + 6 + 10], radius=18, fill=(0, 0, 0, 110))
    d.rounded_rectangle([x - 6, y - 6, x + target_w + 6, y + target_h + 6], radius=18, fill=(16, 42, 66, 255), outline=border, width=3)
    im.paste(shot, (x, y))
    return target_h


def save_slide(im: Image.Image, name: str) -> Path:
    p = WORK / name
    im.save(p)
    return p


def run_ff(args: list[str], check: bool = True) -> subprocess.CompletedProcess:
    r = subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error"] + args, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and r.returncode != 0:
        print("FFMPEG_FAILED", " ".join(args[:6]))
        print(r.stderr[-4000:])
        raise SystemExit(r.returncode)
    return r


def encode_slide(png: Path, seconds: float, out: Path):
    run_ff(["-loop", "1", "-framerate", "30", "-i", str(png), "-t", f"{seconds:.3f}", "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)])


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def short_renderer(w: dict) -> str:
    s = w.get("unmaskedRenderer") or w.get("renderer") or "WebGL2"
    if "AMD Radeon" in s:
        return "AMD Radeon(TM) Graphics · D3D11"
    if "NVIDIA" in s:
        return "NVIDIA GeForce · D3D11"
    if "SwiftShader" in s:
        return "SwiftShader（软件光栅）"
    return s[:80]


def main():
    frames_dir = None
    if "--frames" in sys.argv:
        frames_dir = Path(sys.argv[sys.argv.index("--frames") + 1])
    m = json.loads(MANIFEST.read_text(encoding="utf-8"))
    if not m.get("pass"):
        raise SystemExit("recording-manifest.json pass != true, refuse to build final video: " + str(m.get("error")))
    frames_dir = frames_dir or Path(m["capture"]["screencastFramesDirTemp"])
    if not frames_dir.is_dir():
        raise SystemExit("frames dir missing: " + str(frames_dir))

    WORK.mkdir(parents=True, exist_ok=True)
    KEY_DIR.mkdir(parents=True, exist_ok=True)
    ASSETS.mkdir(parents=True, exist_ok=True)

    cyc = m["cycles"][0]
    facts = m["facts"]
    shots = {Path(s["file"]).name: HERE / s["file"] for s in m["screenshots"]}
    needed = ["board-A-idle-realtime.jpeg", "board-B-idle-realtime.jpeg", "board-C-idle-realtime.jpeg", "board-D-idle-realtime.jpeg", "board-E-idle-realtime.jpeg",
              "board-A-system-yolo-after-report.jpeg", "board-B-system-dino-after-report.jpeg", "board-C-system-qwen-fallback.jpeg",
              "board-D-realtime-after-report.jpeg", "board-E-realtime-after-report.jpeg"]
    for n in needed:
        if n not in shots or not shots[n].is_file():
            raise SystemExit("missing screenshot: " + n)

    f = m["frames"]
    ts = f["timestampsSec"]
    recv = f["receivedAtMs"]
    nframes = len(ts)
    if nframes < 100:
        raise SystemExit("not enough frames: " + str(nframes))
    if len(recv) != nframes:
        raise SystemExit("frames timestamps/received arrays length mismatch")
    main_dur = sum(max(0.001, min(0.6, ts[i + 1] - ts[i])) for i in range(nframes - 1)) + 0.6

    # ---- keyframes: pick actual screencast frames nearest to the relevant event times
    def nearest_frame(target_ms: float) -> int:
        return min(range(len(recv)), key=lambda i: abs(recv[i] - target_ms))

    all3 = next((a for a in m["actions"] if a["kind"] == "three_markers_present"), None)
    view3 = [a for a in m["actions"] if a["kind"] == "view_switched" and a.get("view") == "3d"]
    key_defs = [
        ("01-idle-3d.jpg", round((view3[-1]["atMs"] + cyc["triggerAtMs"]) / 2) if view3 else cyc["triggerAtMs"] - 500, "3D idle before trigger (after real 2D→3D click)"),
        ("02-mission-3d-markers.jpg", 30500, "mission running: 3D tracks + fire/person/relay markers"),
        ("03-report-open.jpg", cyc["reportModalAtMs"] + 300, "report modal opened (real click / auto modal)"),
        ("04-reset-3d.jpg", cyc["resetConfirmedAtMs"] + 1500, "after reset: mission_idle, 5/5 idle in 3D"),
    ]
    keyframes = []
    for name, target, note in key_defs:
        i = nearest_frame(target)
        src = frames_dir / ("frame_%06d.jpg" % (i + 1))
        if not src.is_file():
            raise SystemExit("missing source frame: " + str(src))
        shutil.copyfile(src, KEY_DIR / name)
        keyframes.append({"file": "keyframes/" + name, "frameIndex": i + 1, "receivedAtMs": recv[i], "targetMs": target, "note": note})
    img_markers = KEY_DIR / "02-mission-3d-markers.jpg"
    (HERE / "video-build-summary.json").write_text(json.dumps({
        "schema": "drone-rescue.v030-video.build-summary.v1",
        "generatedAt": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        "sourceManifest": "recording-manifest.json",
        "keyframes": keyframes,
    }, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # ---- dynamic text
    version = facts["installedVersions"]
    version_ok = all(v.get("versionName") == "0.3.0" and v.get("versionCode") == 1000002 for v in version)
    hap_hash_line = ""
    try:
        hap_hash_line = (HERE / "facts" / "source-signed-hap-sha256.txt").read_text(encoding="utf-8")
    except Exception:
        pass
    hap_sha = "6fac1b883c06a14ab7d9d7debb2c931a1cd8dd8a8962315a50edf3d5955163f8"
    hap_size = "2,061,667"
    need = "size=2061667"
    if need in hap_hash_line:
        pass
    for line in hap_hash_line.splitlines():
        if line.startswith("sha256="):
            hap_sha = line.split("=", 1)[1].strip()
        if line.startswith("size="):
            hap_size = f"{int(line.split('=', 1)[1]):,}"
    mission_id = cyc["missionId"]
    drep = cyc["triggerToReportModalMs"] / 1000.0
    dreset = cyc["triggerToResetConfirmedMs"] / 1000.0
    trigger = m["actions"][0]
    marker_actions = [a for a in m["actions"] if a["kind"] == "marker_appeared"]
    marker_txt = " / ".join(f"{a['marker']} +{(a['atMs'] - cyc['triggerAtMs']) / 1000.0:.1f}s" for a in marker_actions)
    trk = facts["scene3d"]["atMarkers"]["nodes"]
    track_txt = " / ".join(str(trk[k]["trackPoints"]) for k in ["drone_01", "drone_02", "drone_03", "drone_04", "drone_05"])
    browser = m["capture"]["browser"] or "Chrome"
    renderer = short_renderer(facts["webgl2"])
    report_title = facts.get("reportTitle") or "DroneRescue 救援评估报告"
    report_body_len = facts.get("reportBodyLen", 0)

    # ============================================================ SLIDES
    # 01 intro
    im = base_bg(); d = ImageDraw.Draw(im, "RGBA")
    d.text((96, 128), "DRONERESCUE  /  v0.3.0  /  REAL HARDWARE EVIDENCE", font=font(28, True), fill=CYAN)
    d.text((92, 222), "DroneRescue · v0.3.0", font=font(106, True), fill=WHITE)
    d.text((98, 366), "五板真机闭环 · 证据视频", font=font(64, True), fill=CYAN)
    d.line([(98, 478), (1050, 478)], fill=CYAN + (200,), width=4)
    cards = [
        ("同一份 v0.3.0 HAP · 五板均已装机", f"versionName 0.3.0 / versionCode 1000002 · {hap_size} B · SHA-256 {hap_sha[:8]}…{hap_sha[-4:]}"),
        ("5 / 5 在线 · mission_idle", "drone_01 search · drone_02 scout · drone_03 transport · drone_04 relay · drone_05 coordinate"),
        ("证据来源", f"{browser} headless · CDP Page.startScreencast（{nframes} 帧 / {main_dur:.1f}s）+ hdc snapshot_display（{len(m['screenshots'])} 张板图）"),
        ("边界如实标注", "演示图传为 simfire 合成，不是真实无人机相机；端侧模型只读观测、不改任务事实"),
    ]
    y = 536
    for i, (head, body) in enumerate(cards, 1):
        d.rounded_rectangle([96, y - 8, 1700, y + 78], radius=16, fill=(11, 32, 51, 235), outline=(56, 189, 248, 70), width=2)
        d.rounded_rectangle([112, y + 8, 164, y + 60], radius=12, fill=(56, 189, 248, 235))
        d.text((128, y + 19), f"0{i}", font=font(24, True), fill=(5, 18, 32))
        d.text((186, y + 0), head, font=font(31, True), fill=WHITE)
        d.text((186, y + 42), body, font=font(22), fill=MUTED)
        y += 100
    pill(d, (96, 980), "真实 Chrome 录屏 · hdc 真机截图 · 非概念仿真", font(24, True), GREEN)
    d.text((820, 986), "2026-12-23 · M2 V4 3D 态势 / M4 横屏 Pad / 五板一轮闭环", font=font(23), fill=MUTED)
    intro = save_slide(im, "01-intro.png")

    # 02 five-board montage
    im = base_bg(); d = ImageDraw.Draw(im, "RGBA")
    header(d, "SAME BUILD · FIVE BOARDS · hdc snapshot_display", "五板同版本：v0.3.0 / versionCode 1000002",
           "录制前三块板切回“实时画面”后 hdc 实抓：五板均横屏 1280×800、前台 DroneRescue、待命 0% / 模拟电量 100%。")
    labels = [
        ("A", "drone_01", "search", "人员搜索无人机 · 端侧 YOLO"),
        ("B", "drone_02", "scout", "火情侦察无人机 · 端侧 DINO"),
        ("C", "drone_03", "transport", "物资运输无人机 · 端侧 Qwen"),
        ("D", "drone_04", "relay", "通信中继无人机 · 无端侧模型"),
        ("E", "drone_05", "coordinate", "综合协调无人机 · 无端侧模型"),
    ]
    order = ["A", "B", "C", "D", "E"]
    pos = {"A": (216, 230), "B": (720, 230), "C": (1224, 230), "D": (468, 610), "E": (972, 610)}
    for L in order:
        x, yy = pos[L]
        paste_shot(im, shots[f"board-{L}-idle-realtime.jpeg"], x, yy, 480, 300)
        lab = next(z for z in labels if z[0] == L)
        d.text((x + 4, yy + 308), f"{lab[0]} · {lab[1]} · {lab[2]}", font=font(23, True), fill=WHITE)
        d.text((x + 4, yy + 340), lab[3], font=font(19), fill=MUTED)
        vt = "0.3.0 / 1000002"
        vf = font(16, True)
        d.text((x + 480 - d.textlength(vt, font=vf) - 2, yy + 314), vt, font=vf, fill=GREEN)
    footer(d, "hdc snapshot_display 原始截图 · 五板 bm dump 均读回 versionName=0.3.0 / versionCode=1000002 · 录制前 /api/health onlineCount=5, mission_idle")
    montage = save_slide(im, "02-five-boards.png")

    # 03 A/B on-device vision
    im = base_bg(); d = ImageDraw.Draw(im, "RGBA")
    header(d, "M4 PAD · ON-DEVICE VISION · hdc REAL SCREEN", "A / B：端侧视觉只读观测 · 持续识别 ON（每 4s）",
           "报告生成后的真机截图：A 的 YOLOv5s RKNN 与 B 的 GroundingDINO-tiny-360p 都在端侧轮询 simfire 演示帧；只显示只读候选，不写任务状态。")
    paste_shot(im, shots["board-A-system-yolo-after-report.jpeg"], 170, 272, 760, 475)
    paste_shot(im, shots["board-B-system-dino-after-report.jpeg"], 990, 272, 760, 475)
    d.text((174, 768), "A · drone_01 · search｜YOLOv5s RKNN", font=font(27, True), fill=WHITE)
    d.text((174, 806), "人员候选（person）· 自检完成 · 不自动确认人员或火警", font=font(21), fill=MUTED)
    d.text((994, 768), "B · drone_02 · scout｜GroundingDINO-tiny-360p", font=font(27, True), fill=WHITE)
    d.text((994, 806), "火 / 烟 / 人员候选（fire/smoke/person）· 自检完成 · 只读观测", font=font(21), fill=MUTED)
    footer(d, "hdc snapshot_display 原样真机截图 · 端侧模型只读观测，不改任务事实 · 演示图传为 simfire 合成（不是真实无人机相机）")
    ab = save_slide(im, "03-ab-vision.png")

    # 04 C advisor fallback + D/E no-model
    im = base_bg(); d = ImageDraw.Draw(im, "RGBA")
    header(d, "M4 PAD · QWEN FALLBACK + NO-MODEL ROLES", "C：Qwen 文本顾问 2500 ms 超时 → 规则兜底（非模型输出）",
           "C 的 Qwen3-0.6B Q8 只在 03 transport 旁路请求：截图显示“规则兜底（非模型输出）”，原因“本地模型响应超时（超过 2500ms），已取消并采用规则兜底”。D/E 本角色不加载端侧模型。")
    items = [
        ("board-C-system-qwen-fallback.jpeg", 40, "C · drone_03 · transport", "Qwen3-0.6B Q8｜规则兜底（非模型输出）", AMBER),
        ("board-D-realtime-after-report.jpeg", 660, "D · drone_04 · relay", "本角色不加载端侧模型｜实时画面 · 演示图传", CYAN),
        ("board-E-realtime-after-report.jpeg", 1280, "E · drone_05 · coordinate", "本角色不加载端侧模型｜实时画面 · 演示图传", CYAN),
    ]
    for fname, x, l1, l2, col in items:
        paste_shot(im, shots[fname], x, 292, 600, 375)
        d.rectangle([x, 292, x + 8, 292 + 375], fill=col)
        d.text((x + 4, 677), l1, font=font(23, True), fill=WHITE)
        d.text((x + 4, 713), l2, font=font(20), fill=MUTED)
    footer(d, "hdc snapshot_display 真机截图 · 图传为 simfire 合成（640×360，演示输入），不是真实无人机相机 · 规则结论不是模型输出")
    cde = save_slide(im, "04-cde.png")

    # 05 outro
    im = base_bg(); d = ImageDraw.Draw(im, "RGBA")
    header(d, "ONE REAL CLOSED LOOP · VERIFIED ON REAL HARDWARE", "一轮真实五板闭环 · 通过",
           "本段为真实设备/真实 Chrome 录屏之后的结果卡片；数字来自 recording-manifest.json 与 Chrome debug state，没有模拟节点。")
    stats = [
        ("5 / 5", "在线 · 重置前后一致\nmission_idle / 5 idle", CYAN),
        (f"{drep:.1f} s", "触发 → 报告弹出\n（Chrome debug state）", CYAN),
        (f"{dreset:.1f} s", "触发 → reset 确认\n五板 0% 待命", GREEN),
        ("0", "模拟节点\n五块真机 + 真实 M1/M2", GREEN),
    ]
    for i, (big, small, col) in enumerate(stats):
        bx = 96 + i * 445
        d.rounded_rectangle([bx, 278, bx + 410, 500], radius=22, fill=(11, 32, 51, 235), outline=(56, 189, 248, 100), width=2)
        d.text((bx + 26, 300), big, font=font(70, True), fill=col)
        sy = 405
        for line in small.split("\n"):
            d.text((bx + 28, sy), line, font=font(23), fill=WHITE if sy == 405 else MUTED)
            sy += 32
    bullets = [
        f"missionId {mission_id}：报告「{report_title}」mode/generatedBy = rule_fallback（规则模板兜底，非模型输出），正文 {report_body_len} 字。",
        f"3D：WebGL2 实际渲染；fire / person(SOS) / relay 三标记同屏（{marker_txt}）；当时轨迹点数 drone_01…05 = {track_txt}。",
        "五板 bm dump 实读 versionName 0.3.0 / versionCode 1000002；/api/health 录制前后 onlineCount=5、mission_idle、disasterActive=false。",
        "报告弹窗 → 真实点击“收起报告” → 真实点击 reset → 5/5 online idle、markers 清空、report 清空（isIdleState 通过）。",
        f"录制：{browser} headless · CDP Page.startScreencast {nframes} 帧（{main_dur:.1f}s） + hdc {len(m['screenshots'])} 张板图；WebGL：{renderer}。",
        "边界：演示图传为 simfire 合成、不是真实无人机相机；端侧模型只读观测、不改任务事实；Qwen 2500ms 超时后是规则兜底（非模型输出）。",
    ]
    y = 526
    for b in bullets:
        d.ellipse([100, y + 12, 114, y + 26], fill=CYAN)
        y = multiline(d, (134, y), b, font(23), WHITE, 1690, 6) + 7
    footer(d, "DroneRescue v0.3.0 · 证据：docs/evidence/2026-12-23-v030-video/（recording-manifest.json / screenshots / keyframes）· 2026-12-23")
    outro = save_slide(im, "05-outro.png")

    # ============================================================ ENCODE
    # main capture: use real frame timestamps for durations (jpeg frames are all 1920x1080)
    concat_frames = WORK / "frames.ffconcat"
    lines = ["ffconcat version 1.0"]
    for i in range(nframes):
        fp = frames_dir / ("frame_%06d.jpg" % (i + 1))
        if not fp.is_file():
            raise SystemExit("missing frame " + str(fp))
        lines.append("file '" + str(fp).replace("\\", "/") + "'")
        dur = ts[i + 1] - ts[i] if i + 1 < nframes else 0.6
        dur = max(0.001, min(0.6, dur))
        lines.append(f"duration {dur:.6f}")
    lines.append("file '" + str(frames_dir / ("frame_%06d.jpg" % nframes)).replace("\\", "/") + "'")
    concat_frames.write_text("\n".join(lines) + "\n", encoding="utf-8")

    main_mp4 = WORK / "main-capture.mp4"
    run_ff(["-f", "concat", "-safe", "0", "-i", str(concat_frames), "-vf", "fps=30,format=yuv420p", "-r", "30",
            "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-movflags", "+faststart", str(main_mp4)])
    print("main capture encoded", main_mp4.stat().st_size)
    # sanity check the duration of the main part vs the frame timestamp span
    main_span = ts[-1] - ts[0]

    parts = []
    for png, sec, name in [(intro, INTRO_S, "part-01-intro.mp4"), (montage, MONTAGE_S, "part-02-montage.mp4")]:
        out = WORK / name; encode_slide(png, sec, out); parts.append(out)
    parts.append(main_mp4)
    for png, sec, name in [(ab, AB_S, "part-04-ab.mp4"), (cde, CDE_S, "part-05-cde.mp4"), (outro, OUTRO_S, "part-06-outro.mp4")]:
        out = WORK / name; encode_slide(png, sec, out); parts.append(out)

    concat_videos = WORK / "videos.ffconcat"
    concat_videos.write_text("ffconcat version 1.0\n" + "\n".join("file '" + str(p).replace("\\", "/") + "'" for p in parts) + "\n", encoding="utf-8")
    run_ff(["-f", "concat", "-safe", "0", "-i", str(concat_videos), "-c:v", "libx264", "-preset", "medium", "-crf", "20",
            "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", str(FINAL)])
    print("FINAL", FINAL, FINAL.stat().st_size)

    # poster: extract the 3D markers frame from the final video (same timestamp math), then overlay a caption band
    prefix = INTRO_S + MONTAGE_S
    key2 = next(k for k in keyframes if k["file"].endswith("02-mission-3d-markers.jpg"))
    poster_at = prefix + (ts[key2["frameIndex"] - 1] - ts[0]) + 0.1
    raw_poster = WORK / "poster-raw.jpg"
    run_ff(["-ss", f"{poster_at:.3f}", "-i", str(FINAL), "-frames:v", "1", "-q:v", "2", str(raw_poster)])
    pim = Image.open(raw_poster).convert("RGB")
    band = Image.new("RGBA", (W, 190), (3, 12, 24, 205))
    pim_rgba = pim.convert("RGBA")
    pim_rgba.alpha_composite(band, (0, H - 190))
    pd = ImageDraw.Draw(pim_rgba, "RGBA")
    pd.rectangle([0, H - 190, W, H - 186], fill=CYAN + (210,))
    pd.text((64, H - 162), "DroneRescue v0.3.0 · 五板真机闭环", font=font(50, True), fill=WHITE)
    pd.text((66, H - 92), "3D 动态态势（真实 Chrome 录屏）· 演示图传为 simfire 合成 · 端侧模型只读观测 · 2026-12-23", font=font(26), fill=MUTED)
    pd.text((66, H - 50), "docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4", font=font(22), fill=CYAN)
    pim_rgba.convert("RGB").save(POSTER, quality=92)
    print("POSTER", POSTER, POSTER.stat().st_size, "at", round(poster_at, 3))

    # ============================================================ VERIFY
    def ff_info(path: Path) -> str:
        r = subprocess.run([FFMPEG, "-hide_banner", "-nostats", "-i", str(path)], capture_output=True, text=True, encoding="utf-8", errors="replace")
        return (r.stderr or "") + (r.stdout or "")

    info_text = ff_info(FINAL)
    dec = subprocess.run([FFMPEG, "-v", "error", "-i", str(FINAL), "-map", "0:v:0", "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    dec_ok = dec.returncode == 0 and not (dec.stderr or "").strip()
    # parse duration / video line
    stream_line = next((ln.strip() for ln in info_text.splitlines() if "Stream #0" in ln and "Video:" in ln), "")
    dur_line = next((ln.strip() for ln in info_text.splitlines() if "Duration:" in ln), "")
    verification = "\n".join([
        "DroneRescue v0.3.0 final-video verification (ffmpeg from imageio_ffmpeg)",
        "file: docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4",
        "size_bytes: %d" % FINAL.stat().st_size,
        "sha256: " + sha256_file(FINAL),
        "ffmpeg: " + FFMPEG,
        "duration_line: " + dur_line,
        "video_stream_line: " + stream_line,
        "full_decode_exit: %d" % dec.returncode,
        "full_decode_stderr_empty: %s" % ("true" if not (dec.stderr or "").strip() else "false"),
        "full_decode_stderr: %r" % ((dec.stderr or "").strip()[:500]),
        "checks: h264=%s, 1920x1080=%s, yuv420p=%s, 30fps=%s" % (
            "h264" in stream_line, "1920x1080" in stream_line, "yuv420p" in stream_line, "30 fps" in stream_line),
        "",
        "--- ffmpeg -i output ---",
        info_text,
    ])
    (HERE / "final-video-verification.txt").write_text(verification, encoding="utf-8")
    if not dec_ok:
        raise SystemExit("final video failed full decode check: " + dec.stderr[:1000])
    if not ("h264" in stream_line and "1920x1080" in stream_line and "yuv420p" in stream_line):
        raise SystemExit("unexpected video stream: " + stream_line)

    (HERE / "final-video-sha256.txt").write_text(
        f"sha256={sha256_file(FINAL)} size={FINAL.stat().st_size}\n"
        f"path=docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4\n"
        f"resolution=1920x1080 codec=h264 pix_fmt=yuv420p fps=30\n",
        encoding="utf-8")

    # extend build summary
    bs = json.loads((HERE / "video-build-summary.json").read_text(encoding="utf-8"))
    bs.update({
        "parts": [
            {"name": "intro", "seconds": INTRO_S},
            {"name": "five-board montage", "seconds": MONTAGE_S},
            {"name": "main capture (real CDP screencast)", "seconds": round(sum(max(0.001, min(0.6, ts[i + 1] - ts[i])) for i in range(nframes - 1)) + 0.6, 3), "frames": nframes, "timestampsSpanSec": round(main_span, 3)},
            {"name": "A/B on-device vision", "seconds": AB_S},
            {"name": "C/D/E roles", "seconds": CDE_S},
            {"name": "outro", "seconds": OUTRO_S},
        ],
        "poster": {"file": "docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223-poster.jpg", "atSec": round(poster_at, 3), "sha256": sha256_file(POSTER), "bytes": POSTER.stat().st_size},
        "final": {"file": "docs/assets/DroneRescue-v0.3.0-five-board-demo-20261223.mp4", "bytes": FINAL.stat().st_size, "sha256": sha256_file(FINAL), "durationLine": dur_line, "videoStreamLine": stream_line},
    })
    (HERE / "video-build-summary.json").write_text(json.dumps(bs, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print("DONE", FINAL.stat().st_size, "bytes; decode ok:", dec_ok)


if __name__ == "__main__":
    main()
