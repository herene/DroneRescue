#!/usr/bin/env python3
"""DroneRescue 分发打包脚本（M5）。

产出：<repo父目录>/releases/DroneRescue-v<VERSION>-<label>.zip + .sha256
ZIP 内：干净 Git 克隆（main/develop/feature/m1..m5/tag v<VERSION>）+ dist 预构建 HAP。
不包含：node_modules、entry/build、.hvigor、local.properties、签名私钥/证书、.env。

用法：
  python scripts/package_release.py
  python scripts/package_release.py --output-dir F:\\some\\where
  python scripts/package_release.py --skip-validator
"""
from __future__ import annotations

import argparse
import hashlib
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import time
import zipfile
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_LABEL = "minimal-demo"
HAP_BUILD = ROOT / "ohos-client/entry/build/default/outputs/default/entry-default-signed.hap"
EXPECTED_BRANCHES = ["main", "develop", "feature/m1-server", "feature/m2-dashboard", "feature/m3-distributed", "feature/m4-ohos-app", "feature/m5-integration-qa"]
EXPECTED_HAP_BY_VERSION = {
    "0.1.0": "0c6594f86e4b01a939fda532d25ff3134ecd7800e9ed821556ba7b3a1fae8052",
    "0.2.0": "4642b406ace61d8ac95afb506fd8079cb3934370eafb5dc77b6e305b218e3d67",
    "0.3.0": "6fac1b883c06a14ab7d9d7debb2c931a1cd8dd8a8962315a50edf3d5955163f8",
}


def run(cmd: list[str], cwd: Path | None = None, check: bool = True) -> subprocess.CompletedProcess:
    printable = " ".join(str(c) for c in cmd)
    print("+", printable[:260])
    result = subprocess.run(cmd, cwd=str(cwd) if cwd else None, capture_output=True, text=True, encoding="utf-8", errors="replace")
    if check and result.returncode != 0:
        print(result.stdout[-2000:])
        print(result.stderr[-4000:])
        raise SystemExit(f"command failed ({result.returncode}): {printable[:200]}")
    return result


def sha256_file(p: Path) -> str:
    h = hashlib.sha256()
    with p.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def rmtree_force(p: Path) -> None:
    def onerror(func, path, exc_info):  # noqa: ANN001
        try:
            os.chmod(path, stat.S_IWRITE)
            func(path)
        except Exception:
            pass
    shutil.rmtree(p, ignore_errors=False, onerror=onerror)


def main() -> int:
    parser = argparse.ArgumentParser(description="Package DroneRescue release zip with .git and prebuilt HAP")
    parser.add_argument("--output-dir", type=Path, default=ROOT.parent / "releases")
    parser.add_argument("--label", default=DEFAULT_LABEL)
    parser.add_argument("--skip-validator", action="store_true")
    args = parser.parse_args()

    version = (ROOT / "VERSION").read_text(encoding="utf-8").strip()
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise SystemExit(f"VERSION 格式不合法: {version!r}")
    tag = f"v{version}"
    name = f"DroneRescue-{tag}-{args.label}"

    # 1) 发布前置状态
    if not (ROOT / ".git").is_dir():
        raise SystemExit("仓库尚未 git init")
    status = run(["git", "status", "--porcelain"], cwd=ROOT).stdout.strip()
    if status:
        raise SystemExit("工作树不干净，请先提交/清理:\n" + status)
    head = run(["git", "rev-parse", "HEAD"], cwd=ROOT).stdout.strip()
    tag_commit = run(["git", "rev-parse", f"{tag}^{{commit}}"], cwd=ROOT, check=False).stdout.strip()
    if tag_commit != head:
        raise SystemExit(f"tag {tag} 未指向 HEAD（tag={tag_commit[:12]!r}, HEAD={head[:12]!r}）；请按 VERSIONING.md 先升版/tag/提交")
    if not HAP_BUILD.is_file():
        raise SystemExit(f"未找到预构建签名 HAP：{HAP_BUILD}\n请先构建/签名，或从 dist 的同一版本恢复此产物再打包。")
    hap_hash = sha256_file(HAP_BUILD).lower()
    expected_hap = EXPECTED_HAP_BY_VERSION.get(version)
    if expected_hap is None:
        print(f"[WARN] 版本 {version} 尚未在 EXPECTED_HAP_BY_VERSION 登记 HAP 哈希；请同步更新 CHANGELOG/验收记录。")
    elif hap_hash != expected_hap:
        print(f"[WARN] 当前 HAP 哈希 {hap_hash} 与 {version} 记录 {expected_hap} 不一致；如为新构建请同步更新 CHANGELOG/验收记录。")
    branches_now = run(["git", "for-each-ref", "--format=%(refname:short)", "refs/heads"], cwd=ROOT).stdout.splitlines()
    missing = [b for b in EXPECTED_BRANCHES if b not in branches_now]
    if missing:
        raise SystemExit("缺少约定分支: " + ", ".join(missing))

    out_dir: Path = args.output_dir.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    zip_path = out_dir / (name + ".zip")
    sha_path = out_dir / (name + ".zip.sha256")

    tmp_base = Path(tempfile.mkdtemp(prefix="drone_release_stage_"))
    stage = tmp_base / name
    verify_dir = tmp_base / "verify"
    try:
        # 2) 干净克隆（只含跟踪文件），保留全部分支/tag
        run(["git", "clone", "--no-hardlinks", "--branch", "main", str(ROOT), str(stage)])
        for remote_ref in run(["git", "for-each-ref", "--format=%(refname:short)", "refs/remotes/origin/"], cwd=stage).stdout.splitlines():
            if not remote_ref.startswith("origin/"):
                continue
            short = remote_ref[len("origin/"):]
            if short in ("HEAD", "main"):
                continue
            exists = run(["git", "show-ref", "--verify", "--quiet", f"refs/heads/{short}"], cwd=stage, check=False).returncode == 0
            if not exists:
                run(["git", "branch", short, f"origin/{short}"], cwd=stage)
        run(["git", "remote", "remove", "origin"], cwd=stage)
        run(["git", "switch", "main"], cwd=stage)
        run(["git", "gc", "--quiet", "--prune=now"], cwd=stage)
        # Clone 默认配置分支跟踪；移除 origin 后保留普通本地分支即可。
        stage_status = run(["git", "status", "--porcelain"], cwd=stage).stdout.strip()
        if stage_status:
            raise SystemExit("干净克隆后工作树仍有改动:\n" + stage_status)

        # 3) dist 预构建产物（被 /dist/ 忽略，不进入 commit）
        dist_dir = stage / "dist" / name
        dist_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(HAP_BUILD, dist_dir / "entry-default-signed.hap")
        commit_date = run(["git", "show", "-s", "--format=%cI", "HEAD"], cwd=stage).stdout.strip()
        build_info = "\n".join([
            "DroneRescue baseline distribution",
            f"release: {tag}",
            f"version: {version}",
            f"label: {args.label}",
            f"commit: {head}",
            f"commit_date: {commit_date}",
            "branch: main",
            "hap: entry-default-signed.hap",
            f"hap_sha256: {hap_hash}",
            f"hap_size: {(dist_dir / 'entry-default-signed.hap').stat().st_size}",
            "hap_signature: local OpenHarmony SDK test CA (NOT a production/release certificate)",
            "git: main, develop, feature/m1-server, feature/m2-dashboard, feature/m3-distributed, feature/m4-ohos-app, feature/m5-integration-qa; tag " + tag,
            f"generated_at_utc: {datetime.now(timezone.utc).isoformat(timespec='seconds').replace('+00:00', 'Z')}",
            "notes: node_modules/build/.hvigor/local.properties/signing materials are not shipped.",
            "",
        ])
        (dist_dir / "BUILD_INFO.txt").write_text(build_info, encoding="utf-8", newline="\n")
        sums_lines = []
        for child in sorted(dist_dir.iterdir()):
            if child.name == "SHA256SUMS.txt":
                continue
            sums_lines.append(f"{sha256_file(child).lower()}  {child.name}")
        (dist_dir / "SHA256SUMS.txt").write_text("\n".join(sums_lines) + "\n", encoding="utf-8", newline="\n")
        # dist 应被 .gitignore 忽略 → 工作树仍然干净
        stage_status2 = run(["git", "status", "--porcelain"], cwd=stage).stdout.strip()
        if stage_status2:
            raise SystemExit("添加 dist 后工作树不再干净（dist 是否被忽略？）:\n" + stage_status2)

        # 4) 写 ZIP（保留 .git 隐藏目录、顶层目录名）
        tmp_zip = tmp_base / (name + ".zip")
        files_written = 0
        with zipfile.ZipFile(tmp_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as zf:
            for p in sorted(stage.rglob("*")):
                if p.is_dir():
                    # Git 的打包 refs 会留下空目录（如 .git/refs）；ZIP 必须写出目录项，
                    # 否则解压后 Git 找不到内部目录而报 not a git repository。
                    arcname = name + "/" + p.relative_to(stage).as_posix().rstrip("/") + "/"
                    zf.writestr(arcname, b"")
                    continue
                if not p.is_file():
                    continue
                arcname = name + "/" + p.relative_to(stage).as_posix()
                zf.write(p, arcname)
                files_written += 1

        # 5) ZIP 内容安全/洁净检查
        with zipfile.ZipFile(tmp_zip, "r") as zf:
            names = zf.namelist()
            bad = []
            for n in names:
                low = n.lower()
                parts = low.split("/")
                if "node_modules" in parts or "oh_modules" in parts or ".hvigor" in parts or ".preview" in parts:
                    bad.append(n)
                if "/entry/build/" in low or "/build/" in low or low.endswith("/entry/build"):
                    bad.append(n)
                if parts and parts[-1] == "local.properties":
                    bad.append(n)
                if any(low.endswith(ext) for ext in (".p12", ".p7b", ".pfx", ".jks", ".keystore", ".csr", ".cer", ".pem", ".key", ".env")):
                    bad.append(n)
                if "/dist/" not in low and low.endswith(".hap"):
                    bad.append(n)
            if bad:
                raise SystemExit("ZIP 含不允许的文件:\n" + "\n".join(sorted(set(bad))[:50]))
            required = [name + "/.git/HEAD", name + "/VERSION", name + "/VERSIONING.md", name + "/CHANGELOG.md", name + "/README.md", name + f"/dist/{name}/entry-default-signed.hap", name + f"/dist/{name}/SHA256SUMS.txt"]
            missing_files = [r for r in required if r not in names]
            if missing_files:
                raise SystemExit("ZIP 缺少必要条目: " + ", ".join(missing_files))
        zip_hash = sha256_file(tmp_zip)
        # 6) 解压验证 Git 状态、分支/tag、HAP、校验脚本
        with zipfile.ZipFile(tmp_zip, "r") as zf:
            zf.extractall(verify_dir)
        vroot = verify_dir / name
        v_status = run(["git", "status", "--porcelain"], cwd=vroot).stdout.strip()
        if v_status:
            raise SystemExit("解压验证：git status 不干净:\n" + v_status)
        v_branches = set(run(["git", "branch", "--format=%(refname:short)"], cwd=vroot).stdout.splitlines())
        if not set(EXPECTED_BRANCHES).issubset(v_branches):
            raise SystemExit("解压验证：缺少分支 " + str(set(EXPECTED_BRANCHES) - v_branches))
        v_tag = run(["git", "describe", "--tags", "--exact-match"], cwd=vroot).stdout.strip()
        if v_tag != tag:
            raise SystemExit(f"解压验证：HEAD tag={v_tag!r} != {tag!r}")
        v_remote = run(["git", "remote", "-v"], cwd=vroot).stdout.strip()
        if v_remote:
            raise SystemExit("解压验证：ZIP 中残留 remote: " + v_remote)
        run(["git", "fsck", "--full", "--no-progress"], cwd=vroot)
        v_hap = vroot / "dist" / name / "entry-default-signed.hap"
        if sha256_file(v_hap).lower() != hap_hash:
            raise SystemExit("解压验证：dist HAP 哈希不一致")
        if not args.skip_validator:
            vr = run([sys.executable, "scripts/tests/m5/validate_delivery.py"], cwd=vroot, check=False)
            if vr.returncode != 0:
                print(vr.stdout[-4000:])
                print(vr.stderr[-2000:])
                raise SystemExit("解压验证：validate_delivery.py 失败（可先检查是否需更新基线证据/哈希）")
            print("validator:", [line for line in vr.stdout.splitlines() if line.startswith("SUMMARY:")][-1:])

        # 7) 发布到输出目录
        if zip_path.exists():
            zip_path.unlink()
        shutil.copy2(tmp_zip, zip_path)
        sha_path.write_text(f"{zip_hash.lower()}  {zip_path.name}\n", encoding="utf-8", newline="\n")
        print("PACKAGING SUCCESS")
        print("zip:", zip_path)
        print("sha256:", zip_hash)
        print("size:", zip_path.stat().st_size)
        print("files:", files_written, "branches:", ", ".join(sorted(v_branches)))
        print("tag:", v_tag, "commit:", head)
        print("sha256_file:", sha_path)
        return 0
    finally:
        try:
            rmtree_force(tmp_base)
        except Exception as e:
            print("cleanup warning:", e)


if __name__ == "__main__":
    raise SystemExit(main())
