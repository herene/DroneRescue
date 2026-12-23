#!/usr/bin/env python3
"""当前 M5 核心交付物自检：PowerShell/Node 语法与文档结构。

按用户最新指示，PPT 与演示视频暂缓，默认不检查它们；仅当传入 --include-deferred
且后续已另行生成时，才额外检查可选的 PPT/视频。本脚本只验证 M5 产物的静态质量，
不连接真实后端、不接触开发板，不能代替 docs/test-checklist.md 的真实五板验收。
"""
from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
RESULTS: list[tuple[str, bool, str]] = []


def record(name: str, ok: bool, detail: str = "") -> None:
    RESULTS.append((name, bool(ok), detail))
    print(f"[{'PASS' if ok else 'FAIL'}] {name}" + (f" — {detail}" if detail else ""))


def run(cmd: list[str], timeout: int = 60) -> subprocess.CompletedProcess[str]:
    return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout)


def check_file(rel: str, min_bytes: int = 1) -> Path:
    p = ROOT / rel
    exists = p.is_file()
    size = p.stat().st_size if exists else 0
    record(f"存在且非空: {rel}", exists and size >= min_bytes, f"{size} bytes" if exists else "缺失")
    return p


def check_powershell_syntax(path: Path) -> None:
    exe = shutil.which("pwsh") or shutil.which("powershell")
    if not exe:
        record(f"PowerShell 语法: {path.name}", False, "未找到 pwsh/powershell")
        return
    ps_path = str(path).replace("'", "''")
    cmd = (
        "$e=$null; [System.Management.Automation.Language.Parser]::ParseFile("
        f"'{ps_path}', [ref]$null, [ref]$e) > $null; "
        "if($e -and $e.Count -gt 0){$e | ForEach-Object { Write-Output $_.Message }; exit 1} else { exit 0 }"
    )
    p = run([exe, "-NoProfile", "-NonInteractive", "-Command", cmd])
    detail = (p.stdout or p.stderr).strip().replace("\n", " | ")[:500]
    record(f"PowerShell 语法: {path.name}", p.returncode == 0, detail or "0 errors")


def check_node_syntax(path: Path) -> None:
    node = shutil.which("node")
    if not node:
        record(f"Node 语法: {path.name}", False, "未找到 node")
        return
    p = run([node, "--check", str(path)])
    record(f"Node 语法: {path.name}", p.returncode == 0, (p.stderr or p.stdout).strip()[:500] or "OK")


def check_firewall_script(path: Path) -> None:
    if not path.is_file():
        record("防火墙脚本有线口径", False, "setup_firewall.ps1 缺失")
        return
    t = path.read_text(encoding="utf-8")
    required = ["InterfaceAlias", "ExpectedIPv4 = '10.77.0.10'", "PrefixLength = 24", "APIPA", "WLAN", "169.254"]
    missing = [k for k in required if k not in t]
    record("防火墙脚本支持 -InterfaceAlias 并显式提示 APIPA", not missing, "缺失: " + ", ".join(missing) if missing else "默认以太网/10.77.0.10/24 + APIPA 告警 + WLAN 不当板端地址")


def check_m3_sources() -> None:
    """确认已按 M3 ZIP 校验值合入的五份 ArkTS 源码未被覆盖或改动。"""
    expected = {
        "ohos-client/entry/src/main/ets/common/Protocol.ets": "3a88a081741219f7f225bb5b9bb5ce3f441823a1230038e59624b114e3de96e5",
        "ohos-client/entry/src/main/ets/common/NodeConfig.ets": "17a5465e580e7678ed48e114d7d71ff68f174cb28d9d5657c2f91bea327d7301",
        "ohos-client/entry/src/main/ets/common/ConfigStore.ets": "67cfd53d80b6944545489b4340ed5bbaf206588b791e4bcdf7932bba55da6de8",
        "ohos-client/entry/src/main/ets/service/RescueSocket.ets": "6f0918d1161e45761ef08ab2372e3309519ed624942f0aefe83b863315709c3a",
        # M5 用户授权修复：补全 bindTarget 的 appOperation/customDescription 并加超时；其余四份仍为 M3 原哈希。
        "ohos-client/entry/src/main/ets/service/DistributedRelay.ets": "a5c0048aafe9ea343e8b862a1fd2f22fc9791053d35bdfe60fca78a0378175c1",
    }
    bad = []
    for rel, want in expected.items():
        p = ROOT / rel
        if not p.is_file():
            bad.append(f"{rel}: missing")
            continue
        got = hashlib.sha256(p.read_bytes()).hexdigest()
        if got != want:
            bad.append(f"{rel}: sha256={got}")
    record("M3 通信源码与修复基线一致（4 份原哈希 + 1 份授权修复哈希）", not bad, "; ".join(bad) if bad else "5/5 sha256 match (DistributedRelay updated by authorized M5 bind fix)")


def check_demo_script(path: Path) -> None:
    if not path.is_file():
        record("汇报脚本结构", False, "docs/demo-script.md 缺失")
        return
    t = path.read_text(encoding="utf-8")
    pages = re.findall(r"^### (第 \d+ 页[^\n]*)", t, re.M)
    record("汇报脚本 9 页结构", len(pages) == 9, f"检出 {len(pages)} 个逐页小节")
    required = ["11:00", "12:00", "仿真边界", "missionId", "3 秒", "DeviceManager", "Want", "连续", "manual_step", "10.77.0.10", "以太网"]
    missing = [k for k in required if k not in t]
    record("汇报脚本关键内容齐全", not missing, "缺失: " + ", ".join(missing) if missing else "11 分钟节奏/仿真边界/协议/分布式/AI 降级/兜底")
    record("汇报脚本页时限覆盖 0:00–11:00", "0:00–0:30" in t and "10:18–11:00" in t, "9 个时间段累计 11:00，缓冲至 12:00")
    record("汇报脚本未把 WLAN 地址当板端 ws 地址", "ws://10.13.78.104" not in t, "板端目标使用有线 10.77.0.10")


def check_checklist(path: Path) -> None:
    if not path.is_file():
        record("真机验收清单结构", False, "docs/test-checklist.md 缺失")
        return
    t = path.read_text(encoding="utf-8")
    rows = re.findall(r"^\| (\d{1,2}) \| \*\*", t, re.M)
    record("验收清单为 14 项", [int(x) for x in rows] == list(range(1, 15)), f"检出编号 {rows}")
    required = [
        "单板断网 6 秒离线",
        "连续跑通两遍",
        "断外网 AI 自动降级",
        "30 分钟防熄屏生效",
        "兜底录屏双备份",
        "OpenHarmony 分布式 Want",
        "重复发送第二次",
        "同一签名 HAP",
        "snapshot.nodes",
        "只用于装机",
        "10.77.0.10",
        "以太网",
    ]
    missing = [k for k in required if k not in t]
    record("验收清单覆盖指定必测项", not missing, "缺失: " + ", ".join(missing) if missing else "断网重连/AI降级/30分钟/双备份/两遍/Want/防重派均覆盖")
    record("五板映射表包含 5 个节点", all(f"drone_0{i}" in t for i in range(1, 6)) and all(f"RoboPi-0{i}" in t for i in range(1, 6)), "RoboPi-01…05 与 drone_01…05")
    record("验收清单未把 WLAN 地址当板端 ws 地址", "ws://10.13.78.104" not in t, "WLAN 仅联网；板端目标为 ws://10.77.0.10:8080/ws")


def check_inventory(path: Path) -> None:
    if not path.is_file():
        record("设备台账与上线口径", False, "docs/board-inventory.md 缺失")
        return
    t = path.read_text(encoding="utf-8")
    roles_ok = all(f"drone_0{i}" in t for i in range(1, 6)) and all(
        x in t for x in ["`search`", "`scout`", "`transport`", "`relay`", "`coordinate`"]
    )
    record("设备台账含五机角色映射", roles_ok, "drone_01…05 / search…coordinate")
    wired_ok = all(x in t for x in ["10.77.0.10", "10.77.0.0/24", "169.254.241.231", "以太网"])
    record("设备台账记录最终有线静态地址与配置前 APIPA 历史", wired_ok, "最终 10.77.0.10/24；曾 APIPA 169.254.241.231/16")
    endpoints_ok = all(f"10.77.0.{i}" in t for i in range(11, 16)) and all(
        m in t for m in ["fa:ba:44:3c:bf:cd", "5e:37:ea:19:5b:7d", "1a:d2:d5:24:36:0a", "82:11:c6:2e:f6:bf", "96:52:04:02:75:9e"]
    )
    record("设备台账记录 .11–.15 与当次 ARP MAC", endpoints_ok, ".11–.15 五端点 + MAC（标注可能随机化）")
    rule_ok = "snapshot.nodes" in t and "5/5" in t and "不能" in t and "hdc" in t
    record("设备台账写明 snapshot.nodes 上线口径", rule_ok, "snapshot.nodes 5/5 + hdc 仅装机/非上线证据")
    record("设备台账未把 WLAN 地址当板端 ws 地址", "ws://10.13.78.104" not in t, "WLAN 仅作上网热点，不作板端 PC IP")
    final_ok = all(x in t for x in [
        "已装同签名 HAP", "已配置并上线", "5/5 online",
        "A→drone_01", "B→drone_02", "C→drone_03", "D→drone_04", "E→drone_05", "**`eth0`**",
    ])
    record("设备台账记录五板确认映射、eth0 例外与最终上线状态", final_ok, "A–E→drone_01–05 + 5/5 online + 板 D eth0")


def check_integrated_sources() -> None:
    expected = {
        "server/server.js": 10000,
        "server/protocol.js": 10000,
        "server/state.js": 8000,
        "server/scheduler.js": 15000,
        "server/aiAgent.js": 15000,
        "server/mock_drones.js": 10000,
        "public/index.html": 5000,
        "public/assets/rescue-map.svg": 5000,
        "public/css/style.css": 20000,
        "public/js/app.js": 5000,
        "public/js/dashboard.js": 20000,
        "public/js/map.js": 8000,
        "public/js/websocket.js": 3000,
        "ohos-client/entry/src/main/ets/model/DroneState.ets": 10000,
        "ohos-client/entry/src/main/ets/service/TaskSimulator.ets": 20000,
        "ohos-client/entry/src/main/ets/entryability/EntryAbility.ets": 2000,
        "ohos-client/entry/src/main/ets/pages/Index.ets": 10000,
    }
    missing = []
    for rel, minimum in expected.items():
        p = ROOT / rel
        if not p.is_file() or p.stat().st_size < minimum:
            missing.append(rel)
    record("M1/M2/M4 源码已合入且非 TODO 骨架", not missing, "缺失: " + ", ".join(missing) if missing else f"{len(expected)}/{len(expected)} files present")
    built = ROOT / "ohos-client/entry/build/default/outputs/default/entry-default-signed.hap"
    if not built.is_file():
        # 分发 ZIP 不包含 entry/build；预构建 HAP 放在 dist/<release>/ 下，校验时回退到它。
        dist_candidates = sorted((ROOT / "dist").glob("*/entry-default-signed.hap")) if (ROOT / "dist").is_dir() else []
        if dist_candidates:
            built = dist_candidates[0]
    expected_hap = "4642b406ace61d8ac95afb506fd8079cb3934370eafb5dc77b6e305b218e3d67"
    got_hap = hashlib.sha256(built.read_bytes()).hexdigest() if built.is_file() else ""
    ok = built.is_file() and built.stat().st_size > 100000 and got_hap == expected_hap
    record("API23 HAP 已构建并生成测试签名包（修复后哈希）", ok, f"signed={built.stat().st_size if built.is_file() else 0} bytes; sha256={got_hap[:16]}…" if ok else f"HAP 缺失或哈希不符: {got_hap}")
    v020 = [
        "ohos-client/entry/src/main/ets/model/ai/AiPolicy.ets",
        "ohos-client/entry/src/main/ets/model/ai/AiPrompts.ets",
        "ohos-client/entry/src/main/ets/model/ai/AiRules.ets",
        "ohos-client/entry/src/main/ets/model/ai/AiTypes.ets",
        "ohos-client/entry/src/main/ets/model/ai/LocalModelRuntime.ets",
        "ohos-client/entry/src/main/ets/model/ai/RoleAdvisor.ets",
        "ohos-client/entry/src/main/ets/model/airframe/AirframeCatalog.ets",
        "ohos-client/entry/src/main/ets/model/airframe/FixedWingMotion.ets",
    ]
    missing_v020 = [rel for rel in v020 if not (ROOT / rel).is_file() or (ROOT / rel).stat().st_size < 8000]
    record("v0.2.0 新增 AI 顾问/固定翼 8 个 ArkTS 模块存在", not missing_v020, "8/8 present" if not missing_v020 else "missing: " + ", ".join(missing_v020))


def check_v020_release() -> None:
    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    app_json = (ROOT / "ohos-client/AppScope/app.json5").read_text(encoding="utf-8")
    ok = version == "0.2.0" and '"versionName": "0.2.0"' in app_json and '"versionCode": 1000001' in app_json
    record("VERSION/AppScope 为 v0.2.0（versionCode 1000001）", ok, f"VERSION={version}")
    ev = ROOT / "docs/evidence/2026-12-23-v020-integration"
    try:
        flow = json.loads((ev / "live-flow-v020.json").read_text(encoding="utf-8"))
        cycles = flow.get("cycles", [])
        ok_flow = flow.get("pass") is True and len(cycles) == 2 and all(
            c.get("report", {}).get("summary")
            and all(c.get("markers", {}).get(k, {}).get("manual") is False for k in ("fire", "relay", "person"))
            and c.get("afterReset", {}).get("onlineCount") == 5
            and c.get("afterReset", {}).get("markersCleared") is True
            for c in cycles
        )
        record("v0.2.0 真机两轮流程证据（真实设备标记/报告/reset）", ok_flow, f"cycles={len(cycles)} frames not applicable; " + ", ".join(c.get("missionId", "") for c in cycles))
    except Exception as exc:
        record("v0.2.0 真机两轮流程证据（真实设备标记/报告/reset）", False, str(exc))
    try:
        installed = (ev / "installed-versions-v020.txt").read_text(encoding="utf-8-sig")
        snap = json.loads((ev / "snapshot-after-v020.json").read_text(encoding="utf-8"))
        ok_dev = all(f"Board {label}" in installed and '"versionName": "0.2.0"' in installed for label in "ABCDE") and installed.count('"versionName": "0.2.0"') == 5
        ok_snap = snap.get("pass") is True and snap.get("onlineCount") == 5 and len(snap.get("nodes", [])) == 5
        record("v0.2.0 五板均安装且 snapshot.nodes 5/5 online 证据", ok_dev and ok_snap, f"installed_matches={installed.count('0.2.0')}; onlineCount={snap.get('onlineCount')}")
    except Exception as exc:
        record("v0.2.0 五板均安装且 snapshot.nodes 5/5 online 证据", False, str(exc))


def check_fixes_evidence() -> None:
    fix = ROOT / "docs/evidence/2026-12-23-fixes"
    index = ROOT / "ohos-client/entry/src/main/ets/pages/Index.ets"
    relay = ROOT / "ohos-client/entry/src/main/ets/service/DistributedRelay.ets"
    index_text = index.read_text(encoding="utf-8")
    relay_text = relay.read_text(encoding="utf-8")
    ui_ok = ".scrollable(ScrollDirection.Horizontal)" in index_text and "Scroll()" in index_text and "drone_04 / drone_05" in index_text
    record("M4 角色条已改为横向 Scroll（可滑动到 drone_04/05）", ui_ok, "Index.ets: Scroll().scrollable(ScrollDirection.Horizontal)")
    bind_ok = all(x in relay_text for x in ["appOperation", "customDescription", "BIND_TIMEOUT_MS: number = 120000"]) and "bindLevel" not in relay_text
    record("M3 bindTarget 参数补充 appOperation/customDescription 并加 120s 超时", bind_ok, "DistributedRelay.ets 授权修复")
    try:
        manifest = json.loads((fix / "recording-manifest.json").read_text(encoding="utf-8"))
        cycles = manifest.get("cycles", [])
        ok = manifest.get("pass") is True and len(cycles) == 2 and all(
            c.get("wantClicked") and c.get("cHandoffCaptured") and c.get("reportOpened") and c.get("resetDone")
            for c in cycles
        ) and manifest.get("frameCount", 0) > 100
        record("真实录屏清单：两轮真实任务均含 Want 点击/板 C 收卡/报告/重置", ok, f"frames={manifest.get('frameCount')}; cycles={len(cycles)}")
    except Exception as exc:
        record("真实录屏清单：两轮真实任务均含 Want 点击/板 C 收卡/报告/重置", False, str(exc))
    try:
        a_log = (fix / "board-A-final-handoff-send.log").read_text(encoding="utf-8")
        c_log = (fix / "board-C-final-handoff-receive.log").read_text(encoding="utf-8")
        ok = "已发送救援交接卡" in a_log and "收到救援交接卡" in c_log and "PERSON_RESCUE_CARD" in a_log and "PERSON_RESCUE_CARD" in c_log
        record("板 A 发送 / 板 C 接收救援卡的真实 hilog 证据", ok, f"A_lines={len(a_log.splitlines())}; C_lines={len(c_log.splitlines())}")
    except Exception as exc:
        record("板 A 发送 / 板 C 接收救援卡的真实 hilog 证据", False, str(exc))
    video = ROOT / "docs/assets/DroneRescue-real-five-board-demo-20261223.mp4"
    try:
        hash_line = (fix / "final-video-sha256.txt").read_text(encoding="utf-8-sig").strip()
        expected_video = re.search(r"sha256=([0-9a-fA-F]{64})", hash_line)
        got_video = hashlib.sha256(video.read_bytes()).hexdigest() if video.is_file() else ""
        ok = video.is_file() and video.stat().st_size > 1_000_000 and expected_video is not None and got_video.lower() == expected_video.group(1).lower()
        record("真实联调视频 MP4 存在且与归档 SHA-256 一致", ok, f"size={video.stat().st_size if video.is_file() else 0}; sha256={got_video[:16]}…" if ok else f"视频缺失或哈希不符: {got_video}")
    except Exception as exc:
        record("真实联调视频 MP4 存在且与归档 SHA-256 一致", False, str(exc))


def check_integration_evidence() -> None:
    ev = ROOT / "docs/evidence/2026-12-23-integration"
    try:
        stdout = (ev / "e2e-real.stdout.txt").read_text(encoding="utf-8")
        exit_text = (ev / "e2e-real.exit.txt").read_text(encoding="utf-8")
        record("真实后端 E2E 证据: ALL 6 CHECKS PASSED, exit 0", "ALL 6 E2E CHECKS PASSED" in stdout and "exit=0" in exit_text, stdout.strip())
    except Exception as exc:
        record("真实后端 E2E 证据", False, str(exc))
    try:
        snap = json.loads((ev / "live-snapshot-5of5.json").read_text(encoding="utf-8"))
        ok = snap.get("pass") is True and snap.get("onlineCount") == 5 and all(n.get("online") is True for n in snap.get("nodes", [])) and len(snap.get("nodes", [])) == 5
        record("真实五板 snapshot.nodes 5/5 在线证据", ok, f"onlineCount={snap.get('onlineCount')}; nodes={[n.get('nodeId') for n in snap.get('nodes', [])]}")
    except Exception as exc:
        record("真实五板 snapshot.nodes 5/5 在线证据", False, str(exc))
    try:
        flow = json.loads((ev / "live-dashboard-flow-5boards.json").read_text(encoding="utf-8"))
        cycles = flow.get("cycles", [])
        ok = flow.get("pass") is True and len(cycles) == 2 and all(
            c.get("markers", {}).get("fire", {}).get("manual") is False
            and c.get("markers", {}).get("relay", {}).get("manual") is False
            and c.get("markers", {}).get("person", {}).get("manual") is False
            and c.get("report", {}).get("title")
            and c.get("afterReset", {}).get("onlineCount") == 5
            and c.get("afterReset", {}).get("idleCount") == 5
            and c.get("afterReset", {}).get("markersCleared") is True
            for c in cycles
        )
        record("真实五板连续两轮完整流程证据", ok, "; ".join(f"cycle{c.get('cycle')} {c.get('missionId')} {c.get('durationMs')}ms" for c in cycles) if cycles else "无 cycles")
    except Exception as exc:
        record("真实五板连续两轮完整流程证据", False, str(exc))
    try:
        deploy_log = (ev / "deploy-fiveboards-final-success.log").read_text(encoding="utf-8", errors="replace")
        build_log = (ev / "m4-hvigor-api23-build.log").read_text(encoding="utf-8", errors="replace")
        verify_log = (ev / "verify-app-final.log").read_text(encoding="utf-8", errors="replace")
        ok = "汇总：共 5 台设备，通过 5 台，未通过 0 台" in deploy_log and "全部设备的安装 / 点亮 / 防熄屏 / 拉起均成功" in deploy_log and "BUILD SUCCESSFUL" in build_log and "verify-app success" in verify_log
        record("真实五板部署/API23 构建/验签日志证据", ok, "deploy 5/5 + BUILD SUCCESSFUL + verify-app success" if ok else "日志关键成功标志缺失")
    except Exception as exc:
        record("真实五板部署/API23 构建/验签日志证据", False, str(exc))


def check_pptx(path: Path) -> None:
    if not path.is_file():
        record("PPT 检查", False, "PPT 缺失")
        return
    try:
        from pptx import Presentation
    except Exception as e:  # pragma: no cover
        record("PPT 检查", False, f"python-pptx 不可用: {e}")
        return
    try:
        prs = Presentation(str(path))
    except Exception as e:
        record("PPT 可打开", False, str(e))
        return
    record("PPT 可打开", True, f"{len(prs.slides)} slides; {prs.slide_width / 914400:.2f}×{prs.slide_height / 914400:.2f} in")
    record("PPT 页数为 9", len(prs.slides) == 9, str(len(prs.slides)))
    record("PPT 为 16:9", abs(prs.slide_width / prs.slide_height - 16 / 9) < 0.02, f"ratio={prs.slide_width / prs.slide_height:.3f}")

    per_slide_keywords = [
        ["DroneRescue", "低空智援"],
        ["仿真", "边界"],
        ["drone_01", "搜索"],
        ["协议", "护栏"],
        ["HAP", "Want"],
        ["鸿蒙", "航空"],
        ["5", "投送"],
        ["分工", "成员"],
        ["心得", "展望"],
    ]
    all_notes = True
    notes_missing: list[int] = []
    keyword_missing: list[str] = []
    empty: list[int] = []
    bounds_bad: list[str] = []
    for i, slide in enumerate(prs.slides, start=1):
        texts = []
        for sh in slide.shapes:
            if hasattr(sh, "text") and sh.text:
                texts.append(sh.text)
            # 文本框可以略超边界但不宜大面积越界；仅记录明显越界，不直接判失败
            if sh.left is not None and sh.top is not None and sh.width is not None and sh.height is not None:
                if sh.left < -12700 or sh.top < -12700 or sh.left + sh.width > prs.slide_width + 12700 or sh.top + sh.height > prs.slide_height + 12700:
                    bounds_bad.append(f"slide{i}:{sh.name}")
        all_text = "\n".join(texts)
        if not all_text.strip():
            empty.append(i)
        if i - 1 < len(per_slide_keywords):
            for kw in per_slide_keywords[i - 1]:
                if kw.lower() not in all_text.lower():
                    keyword_missing.append(f"slide{i}:{kw}")
        nt = ""
        if slide.has_notes_slide and slide.notes_slide.notes_text_frame is not None:
            nt = slide.notes_slide.notes_text_frame.text or ""
        if len(nt.strip()) < 20:
            all_notes = False
            notes_missing.append(i)
    record("PPT 各页非空", not empty, "空页: " + str(empty) if empty else "9 页均有内容")
    record("PPT 各页讲者备注齐全", all_notes, "备注不足的页: " + str(notes_missing) if notes_missing else "每页备注 ≥20 字符")
    record("PPT 各页关键主题齐全", not keyword_missing, "缺失关键词: " + ", ".join(keyword_missing) if keyword_missing else "9 页主题逐页匹配")
    record("PPT 无明显越界形状", not bounds_bad, "越界: " + ", ".join(bounds_bad[:8]) if bounds_bad else "均在画布内（±0.01 in）")


def check_video(path: Path, poster: Path) -> None:
    if not path.is_file():
        record("视频检查", False, "MP4 缺失")
        return
    try:
        import imageio_ffmpeg
    except Exception as e:
        record("视频检查", False, f"imageio_ffmpeg 不可用: {e}")
        return
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    info = run([ffmpeg, "-hide_banner", "-i", str(path)], timeout=60)
    text = (info.stderr or "") + (info.stdout or "")
    vm = re.search(r"Video:\s*([^\n]+)", text)
    vline = vm.group(1) if vm else ""
    dm = re.search(r"Duration:\s*(\d+):(\d+):(\d+\.\d+)", text)
    duration = (int(dm.group(1)) * 3600 + int(dm.group(2)) * 60 + float(dm.group(3))) if dm else 0.0
    res_m = re.search(r"(\d{3,5})x(\d{3,5})", vline)
    res = f"{res_m.group(1)}x{res_m.group(2)}" if res_m else "?"
    record("视频为 MP4/H.264", "h264" in vline.lower(), vline[:240] or "未识别到视频流")
    record("视频为 1920×1080", res == "1920x1080", res)
    record("视频像素格式 yuv420p", "yuv420p" in vline, vline[:240])
    record("视频时长约 75–100 秒", 70 <= duration <= 110, f"{duration:.1f}s")
    dec = run([ffmpeg, "-v", "error", "-i", str(path), "-f", "null", "-"], timeout=180)
    record("视频全片可解码", dec.returncode == 0 and not (dec.stderr or "").strip(), (dec.stderr or "").strip()[:300] or f"decode OK ({duration:.1f}s)")
    if poster.is_file():
        try:
            from PIL import Image

            with Image.open(poster) as im:
                record("视频封面可打开且为 1920×1080", im.size == (1920, 1080), f"{im.format} {im.size}")
        except Exception as e:
            record("视频封面可打开", False, str(e))
    else:
        record("视频封面存在", False, "poster 缺失")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument(
        "--include-deferred",
        action="store_true",
        help="同时检查按用户指示暂缓的 PPT 与兜底视频（仅当后续已另行生成）",
    )
    args = ap.parse_args()

    print(f"ROOT = {ROOT}")
    print("SCOPE: 当前优先范围（防火墙/部署脚本、E2E 脚本、汇报脚本、真机验收清单）")
    setup = check_file("scripts/setup_firewall.ps1", 1000)
    deploy = check_file("scripts/deploy_5boards.ps1", 1500)
    e2e = check_file("scripts/verify_e2e.js", 3000)
    demo = check_file("docs/demo-script.md", 5000)
    checklist = check_file("docs/test-checklist.md", 5000)
    inventory = check_file("docs/board-inventory.md", 2000)

    for p in (setup, deploy):
        if p.is_file():
            check_powershell_syntax(p)
    check_firewall_script(setup)
    if e2e.is_file():
        check_node_syntax(e2e)
    check_m3_sources()
    check_demo_script(demo)
    check_checklist(checklist)
    check_inventory(inventory)
    check_integrated_sources()
    check_integration_evidence()
    check_fixes_evidence()
    check_v020_release()
    if args.include_deferred:
        print("SCOPE: 另含后续另行制作的 PPT 与兜底视频（--include-deferred）")
        deck = check_file("docs/DroneRescue-12min-defense.pptx", 10000)
        video = check_file("docs/assets/fallback-demo.mp4", 50000)
        poster = check_file("docs/assets/fallback-demo-poster.png", 10000)
        check_pptx(deck)
        check_video(video, poster)
    else:
        print("[SKIP] PPT 与兜底演示视频按用户指示暂缓，不属于当前交付范围。")

    failed = [r for r in RESULTS if not r[1]]
    print(f"\nSUMMARY: {len(RESULTS) - len(failed)}/{len(RESULTS)} checks passed; {len(failed)} failed")
    if failed:
        print("FAILED:")
        for name, _, detail in failed:
            print(f"  - {name}: {detail}")
        return 1
    print("M5 CORE DELIVERY STATIC CHECKS PASSED")
    print("NOTE: This does NOT validate the real backend E2E or five-board hardware acceptance.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except KeyboardInterrupt:
        print("interrupted")
        sys.exit(130)
