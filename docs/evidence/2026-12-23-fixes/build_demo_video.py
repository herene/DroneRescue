#!/usr/bin/env python3
"""将真实 Chrome CDP screencast 帧与真实板端 hdc 截图合成为 1920x1080 MP4 演示录屏。"""
from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont
import imageio_ffmpeg

ROOT = Path(r"F:\work\OpenHarmony\20261223\DroneRescue\DroneRescue")
FIX = ROOT / "docs" / "evidence" / "2026-12-23-fixes"
ASSETS = ROOT / "docs" / "assets"
FRAMES = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(r"C:\Users\63558\AppData\Local\Temp\drone_m5_rec_frames")
MANIFEST = FIX / "recording-manifest.json"
FFMPEG = imageio_ffmpeg.get_ffmpeg_exe()
WORK = Path(r"C:\Users\63558\AppData\Local\Temp\drone_m5_video_work")
W, H = 1920, 1080
BG1 = (5, 14, 26)
BG2 = (9, 30, 50)
CYAN = (56, 189, 248)
WHITE = (241, 245, 249)
MUTED = (148, 179, 204)
AMBER = (251, 146, 60)
GREEN = (52, 211, 153)

FONT_REG = r"C:\Windows\Fonts\msyh.ttc"
FONT_BOLD = r"C:\Windows\Fonts\msyhbd.ttc"


def font(size: int, bold: bool = False) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(FONT_BOLD if bold else FONT_REG, size)


def base_bg() -> Image.Image:
    im = Image.new("RGB", (W, H), BG1)
    px = im.load()
    for y in range(H):
        t = y / (H - 1)
        r = int(BG1[0] * (1 - t) + BG2[0] * t)
        g = int(BG1[1] * (1 - t) + BG2[1] * t)
        b = int(BG1[2] * (1 - t) + BG2[2] * t)
        for x in range(W):
            px[x, y] = (r, g, b)
    d = ImageDraw.Draw(im, "RGBA")
    # subtle technical grid
    for x in range(0, W, 80):
        d.line([(x, 0), (x, H)], fill=(56, 189, 248, 13), width=1)
    for y in range(0, H, 80):
        d.line([(0, y), (W, y)], fill=(56, 189, 248, 13), width=1)
    # corner accents
    d.rectangle([0, 0, W, 10], fill=CYAN + (190,))
    d.rectangle([0, 0, 16, H], fill=CYAN + (80,))
    d.ellipse([W - 350, -240, W + 220, 330], fill=(56, 189, 248, 18))
    d.ellipse([-240, H - 260, 330, H + 230], fill=(52, 211, 153, 14))
    return im


def wrap(draw: ImageDraw.ImageDraw, text: str, fnt: ImageFont.FreeTypeFont, max_width: int) -> list[str]:
    lines: list[str] = []
    cur = ""
    for ch in text:
        if ch == "\n":
            lines.append(cur)
            cur = ""
            continue
        if draw.textlength(cur + ch, font=fnt) <= max_width:
            cur += ch
        else:
            if cur:
                lines.append(cur)
            cur = ch
    if cur:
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


def header(draw: ImageDraw.ImageDraw, kicker: str, title: str, subtitle: str = ""):
    draw.text((92, 62), kicker, font=font(25, True), fill=CYAN)
    draw.text((92, 101), title, font=font(56, True), fill=WHITE)
    if subtitle:
        multiline(draw, (94, 181), subtitle, font(26), MUTED, W - 188, 7)


def save_slide(im: Image.Image, name: str) -> Path:
    p = WORK / name
    im.save(p)
    return p


def make_intro() -> Path:
    im = base_bg()
    d = ImageDraw.Draw(im, "RGBA")
    d.text((96, 150), "DRONERESCUE  /  LOW-ALTITUDE INTELLIGENCE RESCUE", font=font(28, True), fill=CYAN)
    d.text((92, 260), "DroneRescue · 低空智援", font=font(104, True), fill=WHITE)
    d.text((98, 410), "五机协同真实联调录屏", font=font(64, True), fill=CYAN)
    d.line([(98, 522), (900, 522)], fill=CYAN + (200,), width=4)
    items = [
        ("真实 M1 服务端", "http://127.0.0.1:8080 · WebSocket register / snapshot.nodes"),
        ("真实 M2 指挥大屏", "Chrome 1920×1080 实际渲染录屏（CDP Page.startScreencast）"),
        ("5 块真实 RoboPi 开发板", "同一份修复后 signed HAP · snapshot.nodes 5/5 online"),
        ("连续两轮真实任务", "真实设备事件 → 自动调度投送 → 评估报告 → 重置"),
    ]
    y = 590
    for i, (head, body) in enumerate(items, 1):
        d.rounded_rectangle([96, y - 8, 1200, y + 82], radius=18, fill=(11, 32, 51, 235), outline=(56, 189, 248, 70), width=2)
        d.rounded_rectangle([112, y + 10, 166, y + 64], radius=14, fill=(56, 189, 248, 235))
        d.text((129, y + 22), f"0{i}", font=font(26, True), fill=(5, 18, 32))
        d.text((190, y + 4), head, font=font(34, True), fill=WHITE)
        d.text((190, y + 48), body, font=font(23), fill=MUTED)
        y += 100
    pill(d, (96, 1005), "真实录屏 · 非概念仿真", font(27, True), GREEN)
    d.text((440, 1013), "2026-12-23  ·  M5 集成联调  ·  本视频不含模拟无人机节点", font=font(26), fill=MUTED)
    return save_slide(im, "01-intro.png")


def paste_shot(im: Image.Image, shot_path: Path, x: int, y: int, target_h: int):
    shot = Image.open(shot_path).convert("RGB")
    target_w = int(shot.width * target_h / shot.height)
    shot = shot.resize((target_w, target_h), Image.Resampling.LANCZOS)
    # drop shadow
    d = ImageDraw.Draw(im, "RGBA")
    d.rounded_rectangle([x - 8 + 8, y - 8 + 10, x + target_w + 8 + 8, y + target_h + 8 + 10], radius=26, fill=(0, 0, 0, 110))
    d.rounded_rectangle([x - 8, y - 8, x + target_w + 8, y + target_h + 8], radius=26, fill=(16, 42, 66, 255), outline=(56, 189, 248, 150), width=3)
    im.paste(shot, (x, y))
    return target_w


def make_want_slide() -> Path:
    im = base_bg()
    d = ImageDraw.Draw(im, "RGBA")
    header(d, "REAL DEVICE HANDOFF  /  真实板端直推", "板 A → RoboPi-03：分布式 Want 实机直推",
           "板 A 搜索进度≥60% 时点击“跨设备直推救援卡给绑定节点”；1.3 秒后 hdc 抓取板 C 实际屏幕：收到救援卡。板 C 本地已有正式投送任务，救援卡只作提示、不重启、不另派。")
    left = FIX / "board-A-after-push-final-cycle1.jpeg"
    right = FIX / "board-C-handoff-final-cycle1.jpeg"
    hh = 640
    tw = paste_shot(im, left, 410, 292, hh)
    paste_shot(im, right, 1110, 292, hh)
    # allow wide gap for arrow
    d.text((410, 950), "板 A：已绑定 RoboPi-03，救援卡已直推", font=font(25, True), fill=WHITE)
    d.text((1110, 950), "板 C：收到直推救援卡（仅提示，不另派）", font=font(25, True), fill=AMBER)
    d.text((920, 575), "→", font=font(96, True), fill=CYAN)
    d.text((930, 510), "hdc 真机", font=font(24, True), fill=MUTED)
    return save_slide(im, "02-want.png")


def make_ui_slide() -> Path:
    im = base_bg()
    d = ImageDraw.Draw(im, "RGBA")
    header(d, "M4 UI FIX  /  角色条横向滚动", "角色胶囊修复：800×1280 可选全五角色",
           "Index.ets 将节点角色 Row 包入 Scroll(ScrollDirection.Horizontal)；三张实机截图：滑出隐藏角色、选中 drone_05、再选回 drone_04。")
    shots = [
        (FIX / "board-D-role-chips-scrolled.jpeg", "① 横向滑动角色条\n可见 drone_04 / drone_05"),
        (FIX / "board-D-select-drone_05.jpeg", "② 点击隐藏胶囊 drone_05\n配置写入并重连"),
        (FIX / "board-D-restored-drone_04.jpeg", "③ 点击 drone_04 恢复\n中继角色与在线"),
    ]
    hh = 486
    for i, (shot, cap) in enumerate(shots):
        tw = paste_shot(im, shot, 190 + i * 550, 300, hh)
        cy = 810
        for line in cap.split("\n"):
            d.text((190 + i * 550, cy), line, font=font(25, i == 1), fill=WHITE)
            cy += 38
    return save_slide(im, "03-ui-fix.png")


def make_outro() -> Path:
    im = base_bg()
    d = ImageDraw.Draw(im, "RGBA")
    header(d, "VERIFIED ON REAL HARDWARE  /  2026-12-23", "真实联调结果 · 连续两轮通过", "本段为真实设备录屏后的结果卡片")
    results = [
        ("5 / 5", "snapshot.nodes 全部 online\n角色映射正确"),
        ("2 轮", "真实任务连续两轮通过\n每轮约 16 秒"),
        ("Want", "板 A → RoboPi-03\n两轮均真实收到救援卡"),
        ("0 模拟", "本录屏未模拟无人机\n事件来自真实 5 板"),
    ]
    x = 96
    for i, (big, small) in enumerate(results):
        bx = x + i * 445
        d.rounded_rectangle([bx, 300, bx + 410, 530], radius=24, fill=(11, 32, 51, 235), outline=(56, 189, 248, 100), width=2)
        d.text((bx + 30, 326), big, font=font(74, True), fill=CYAN if i != 3 else GREEN)
        sy = 435
        for line in small.split("\n"):
            d.text((bx + 30, sy), line, font=font(27), fill=WHITE if sy == 435 else MUTED)
            sy += 40
    bullets = [
        "真实设备事件：fire / relay / person 标记 manual=false；03 收到自动投送任务并完成，报告非空。",
        "重置后：5 online、5 idle、markers 清空、missionId=mission_idle，无需重启 M1 服务。",
        "修复后 HAP SHA-256：0C6594F86E4B01A939FDA532D25FF3134ECD7800E9ED821556BA7B3A1FAE8052。",
        "AI 报告模式：rule_fallback（当前未配置 LLM_API_KEY；在线模式配置见 docs/AI-online-setup.md）。",
        "真实证据：Chrome CDP 录屏帧 + hdc 抓取板端截图；完整日志/截图/清单见 docs/evidence/2026-12-23-fixes/。",
    ]
    y = 580
    for b in bullets:
        d.ellipse([100, y + 13, 116, y + 29], fill=CYAN)
        y = multiline(d, (138, y), b, font(27), WHITE, 1620, 8) + 12
    pill(d, (96, 1005), "真实录屏 · 非概念仿真", font(26, True), GREEN)
    d.text((440, 1014), "DroneRescue · 低空智援  |  M5 系统集成 / 验收", font=font(25), fill=MUTED)
    return save_slide(im, "04-outro.png")


def run_ff(args: list[str]):
    print("+ ffmpeg " + " ".join(args[:8]) + " ...")
    r = subprocess.run([FFMPEG, "-y", "-hide_banner", "-loglevel", "error"] + args, capture_output=True, text=True)
    if r.returncode != 0:
        print(r.stdout[-2000:])
        print(r.stderr[-4000:])
        raise SystemExit(r.returncode)


def encode_slide(png: Path, seconds: float, out: Path):
    run_ff(["-loop", "1", "-framerate", "30", "-i", str(png), "-t", str(seconds), "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(out)])


def main():
    WORK.mkdir(parents=True, exist_ok=True)
    ASSETS.mkdir(parents=True, exist_ok=True)
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    frames = manifest["frames"]
    if len(frames) < 100:
        raise SystemExit("not enough frames")

    intro = make_intro(); want = make_want_slide(); ui = make_ui_slide(); outro = make_outro()
    print("slides generated")

    concat_frames = WORK / "frames.ffconcat"
    lines = ["ffconcat version 1.0"]
    for i, f in enumerate(frames):
        fp = FRAMES / f["file"]
        if not fp.is_file():
            raise SystemExit("missing frame " + str(fp))
        lines.append("file '" + str(fp).replace("\\", "/") + "'")
        if i + 1 < len(frames):
            dur = frames[i + 1]["frameTimestamp"] - f["frameTimestamp"]
            dur = max(0.001, min(1.9, dur))
        else:
            dur = 1.5
        lines.append(f"duration {dur:.6f}")
    # concat demuxer: repeat final frame so its duration is honored before the next clip
    lines.append("file '" + str(FRAMES / frames[-1]["file"]).replace("\\", "/") + "'")
    concat_frames.write_text("\n".join(lines) + "\n", encoding="utf-8")

    main_mp4 = WORK / "02-main-capture.mp4"
    run_ff(["-f", "concat", "-safe", "0", "-i", str(concat_frames), "-vf", "fps=30,format=yuv420p", "-r", "30", "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-movflags", "+faststart", str(main_mp4)])
    print("main capture encoded", main_mp4.stat().st_size)

    parts = []
    for png, sec, name in [(intro, 4.0, "01-intro.mp4"), (None, 0, ""), (want, 8.0, "03-want.mp4"), (ui, 6.5, "04-ui.mp4"), (outro, 5.5, "05-outro.mp4")]:
        if png is None:
            parts.append(main_mp4); continue
        out = WORK / name
        encode_slide(png, sec, out)
        parts.append(out)
    concat_videos = WORK / "videos.ffconcat"
    concat_videos.write_text("ffconcat version 1.0\n" + "\n".join("file '" + str(p).replace("\\", "/") + "'" for p in parts) + "\n", encoding="utf-8")
    final = ASSETS / "DroneRescue-real-five-board-demo-20261223.mp4"
    run_ff(["-f", "concat", "-safe", "0", "-i", str(concat_videos), "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-pix_fmt", "yuv420p", "-r", "30", "-movflags", "+faststart", str(final)])
    poster = ASSETS / "DroneRescue-real-five-board-demo-20261223-poster.jpg"
    run_ff(["-ss", "00:00:25", "-i", str(final), "-frames:v", "1", "-q:v", "2", str(poster)])
    print("FINAL", final, final.stat().st_size, "poster", poster, poster.stat().st_size)


if __name__ == "__main__":
    main()
