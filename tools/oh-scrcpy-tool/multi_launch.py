"""DroneRescue 五机同屏一键启动器。

在原 oh-scrcpy-tool 单板 launch.py 基础上：
  * 读取 devices.json + 自动探测每块板 DroneRescue 的 nodeId（drone_01..05）；
  * 为五块板分别准备无屏虚拟显示（headless holder）、清理旧投屏服务；
  * 分配互不冲突的实例端口（默认 27183–27187）；
  * 启动一个统一的 Tk 窗口（Client/main_multi.py）显示五宫格；
  * 退出时统一清理各板的 ohscrcpy_server 与 headless holder。

使用：
  .venv\\Scripts\\python.exe multi_launch.py --hdc <hdc.exe> --headless 720x1280
  .venv\\Scripts\\python.exe multi_launch.py --dry-run
"""
from __future__ import annotations

import argparse
import html
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

from hdc_communicator import Hdc
from launch import running_pids
from xpbdp_bootstrap import headless_size, recover_headless_desktop

ROOT = Path(__file__).resolve().parent
HOLDER_PATH = '/data/local/tmp/ohscrcpy_headless_holder'
HOLDER_LOG = '/data/local/tmp/ohscrcpy_headless_holder.log'
CFG_PREF = '/data/app/el2/100/base/com.ache.aeromesh/haps/entry/preferences/dronerescue_cfg'

NODE_META: dict[str, dict[str, str]] = {
    'drone_01': {'role': 'search', 'displayName': '人员搜索无人机', 'deviceName': 'RoboPi-01'},
    'drone_02': {'role': 'scout', 'displayName': '火情侦察无人机', 'deviceName': 'RoboPi-02'},
    'drone_03': {'role': 'transport', 'displayName': '物资运输无人机', 'deviceName': 'RoboPi-03'},
    'drone_04': {'role': 'relay', 'displayName': '通信中继无人机', 'deviceName': 'RoboPi-04'},
    'drone_05': {'role': 'coordinate', 'displayName': '综合协调无人机', 'deviceName': 'RoboPi-05'},
}
NODE_ORDER = ['drone_01', 'drone_02', 'drone_03', 'drone_04', 'drone_05']


def is_network_target(target: str) -> bool:
    """HDC 网络目标形如 10.77.0.11:8710 / [ip]:8710；USB 序列号不含冒号/点。"""
    return ':' in target or '.' in target


def list_hdc_targets(hdc_path: str) -> list[str]:
    h = Hdc(hdc_path)
    result = h.run('list', 'targets', target=False, check=False, timeout=10)
    text = (result.stdout or '') + '\n' + (result.stderr or '')
    targets: list[str] = []
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line == '[Empty]' or line.startswith('['):
            continue
        target = line.split()[0]
        if target and target not in targets:
            targets.append(target)
    return targets


def network_host_port(target: str) -> tuple[str, int] | None:
    """解析网络 HDC 目标 host:port（支持 [IPv6]:port）；UHD/串号返回 None。"""
    if not is_network_target(target):
        return None
    try:
        if target.startswith('['):
            host, rest = target[1:].split(']', 1)
            port = int(rest.lstrip(':'))
        else:
            host, port_text = target.rsplit(':', 1)
            port = int(port_text)
        if not host or not 0 < port <= 65535:
            return None
        return host, port
    except (ValueError, IndexError):
        return None


def tcp_reachable(host: str, port: int, timeout: float = 0.7) -> bool:
    """只做 TCP 探活，不发送 HDC 载荷；比 ICMP ping 更贴近 HDC 网络目标。"""
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def ensure_network_targets(hdc_path: str, targets: list[str], devices_cfg: list[dict[str, Any]],
                           timeout: float = 6.0, tcp_check=None, list_targets=None, run=None) -> list[str]:
    """对配置里不在 `hdc list targets`、但 TCP 可达到的网络板自动 hdc tconn。

    网络 HDC 会话会因为 HDC 服务重启/超时从 `list targets` 消失，但板子本身仍
    可能 ping 通、DroneRescue WebSocket 也还在线。此时 tconn 可重新建立 HDC
    目标，不必手工处理。ICMP 不通不代表 HDC 不通，所以优先 TCP 探活。
    """
    tcp_check = tcp_check or tcp_reachable
    list_targets = list_targets or list_hdc_targets
    run = run or subprocess.run
    current = set(targets)
    attempted = 0
    tried = set(current)
    for raw in devices_cfg:
        # hdcId 可能是 USB 序列号（拔掉后无法 tconn）；networkId 是按 nodeId
        # 配置的网络回退地址，USB 拔掉但仍接网线时靠它自动恢复 03 等格子。
        for key in ('hdcId', 'networkId'):
            target = str(raw.get(key) or '').strip()
            if not target or target in tried:
                continue
            tried.add(target)
            hp = network_host_port(target)
            if hp is None:
                continue
            if not tcp_check(*hp):
                print(f'[hdc] {target} 不在 HDC 目标列表，TCP {hp[1]} 不可达（ICMP 状态不作依据）；跳过自动 tconn', flush=True)
                continue
            print(f'[hdc] {target} 不在 HDC 目标列表，但 TCP {hp[1]} 可达；自动 hdc tconn 重连…', flush=True)
            attempted += 1
            try:
                result = run([hdc_path, 'tconn', target], text=True, capture_output=True, timeout=timeout)
                message = ((result.stdout or '') + ' ' + (result.stderr or '')).strip().replace('\n', ' ')
                print(f'[hdc] tconn {target}: rc={result.returncode} {message[:200]}', flush=True)
            except subprocess.TimeoutExpired:
                print(f'[hdc] tconn {target} 超过 {timeout:.0f} 秒超时', flush=True)
            except Exception as exc:
                print(f'[hdc] tconn {target} 异常: {exc}', flush=True)
    if not attempted:
        return targets
    time.sleep(0.3)
    refreshed = list_targets(hdc_path)
    added = [t for t in refreshed if t not in current]
    if added:
        print(f'[hdc] 自动 tconn 后新增目标: {", ".join(added)}', flush=True)
    else:
        print('[hdc] 自动 tconn 后 HDC 目标列表未增加；缺的板仍保留“连接不上”占位', flush=True)
    return refreshed


def read_board_node_id(hdc_path: str, target: str) -> str | None:
    """从板端 DroneRescue ConfigStore 的 preferences 读取当前 nodeId，失败返回 None。"""
    h = Hdc(hdc_path, target)
    try:
        r = h.run('shell', 'cat', CFG_PREF, check=False, timeout=4)
    except Exception:
        return None
    text = html.unescape((r.stdout or '') + '\n' + (r.stderr or ''))
    m = re.search(r'"nodeId"\s*:\s*"(drone_0[1-5])"', text)
    return m.group(1) if m else None


def load_config(path: Path) -> dict[str, Any]:
    if not path.is_file():
        raise RuntimeError(f'配置文件不存在: {path}')
    try:
        cfg = json.loads(path.read_text(encoding='utf-8'))
    except Exception as exc:
        raise RuntimeError(f'配置文件无法解析: {path}: {exc}') from exc
    if not isinstance(cfg, dict):
        raise RuntimeError('配置文件根节点必须是 JSON 对象')
    return cfg


def resolve_hdc_path(cli_value: str | None, config: dict[str, Any]) -> str:
    candidate = cli_value or os.environ.get('OHSCRCPY_HDC') or str(config.get('hdc_path') or '').strip() or 'hdc'
    resolved = shutil.which(candidate)
    if not resolved:
        # Purely absolute Windows paths with spaces are handled by shutil.which too;
        # keep a direct existence check as a helpful fallback.
        p = Path(candidate).expanduser()
        resolved = str(p.resolve()) if p.is_file() else None
    if not resolved:
        raise RuntimeError(f'HDC 可执行文件未找到: {candidate}；请用 --hdc 指定完整路径')
    return str(Path(resolved).resolve())


def build_device_plan(
    devices_cfg: list[dict[str, Any]],
    hdc_path: str,
    targets: list[str],
    port_start: int,
    auto_map: bool,
) -> list[dict[str, Any]]:
    """按 nodeId 解析最终 hdcId 与端口。

    自动映射优先级：
      1) 板端 preferences 中 nodeId 匹配的 USB 序列号目标；
      2) 配置里的 hdcId（若仍在 targets 中）；
      3) 其他同 nodeId 候选（多网络/多连接时取排序首个）。
    这样当前 4 网络 + 1 USB 可直接用，未来五块 USB 插上后无需改序列号。
    """
    found: dict[str, list[str]] = {}
    if auto_map:
        for target in targets:
            node = read_board_node_id(hdc_path, target)
            if node in NODE_META:
                found.setdefault(node, []).append(target)

    configured: dict[str, str] = {}
    network_ids: dict[str, str] = {}
    wanted_nodes: list[str] = []
    for raw in devices_cfg:
        node = str(raw.get('nodeId') or '').strip()
        if node not in NODE_META:
            raise RuntimeError(f'未知 nodeId: {node!r}；只支持 drone_01..drone_05')
        if node in configured:
            raise RuntimeError(f'配置重复 nodeId: {node}')
        wanted_nodes.append(node)
        configured[node] = str(raw.get('hdcId') or '').strip()
        network_ids[node] = str(raw.get('networkId') or '').strip()

    if not wanted_nodes:
        wanted_nodes = NODE_ORDER[:]

    def choose(node: str) -> tuple[str, str]:
        cfg_id = configured.get(node, '')
        net_id = network_ids.get(node, '')
        candidates = found.get(node, [])[:]
        for candidate in (cfg_id, net_id):
            if candidate and candidate not in candidates and candidate in targets:
                candidates.append(candidate)
        if not candidates:
            return '', (f'未找到可用 HDC 目标（auto_map={auto_map}; configured={cfg_id or "auto"}; '
                        f'networkId={net_id or "-"}）')
        # USB 序列号优先于网络 IP 目标（所有 USB 接入后避免误用旧 tconn）
        candidates.sort(key=lambda t: (0 if not is_network_target(t) else 1,
                                       0 if t == cfg_id else (1 if t == net_id else 2), t))
        return candidates[0], ''

    plan: list[dict[str, Any]] = []
    used: dict[str, str] = {}
    for i, node in enumerate(wanted_nodes):
        target, error = choose(node)
        cfg_id = configured.get(node, '')
        net_id = network_ids.get(node, '')
        if target and target in used:
            error = f'HDC 目标 {target} 已被 {used[target]} 占用'
            target = ''
        if target:
            used[target] = node
        meta = NODE_META[node]
        port = port_start + i
        if not 1 <= port <= 65535:
            raise RuntimeError(f'端口超出范围: {port}')
        # 某块板故障/未接入时保留它的占位与配置里的备用 ID，让窗口仍能打开，
        # 其他板独立显示；该格可在修复后用“重试失败设备”重新连接。
        fallback = cfg_id if cfg_id and cfg_id not in used else ''
        if not target and net_id and net_id not in used:
            # hdcId 是已经拔掉的 USB 序列号时，让该格的重试有机会自动 tconn
            # 网络回退地址，而不是一直拿 USB 串号去安装。
            fallback = net_id
        available = bool(target)
        plan.append({
            'nodeId': node,
            **meta,
            'deviceId': target or fallback,
            'configuredId': cfg_id,
            'networkId': net_id,
            'port': port,
            'hdcKind': ('network' if is_network_target(target) else 'usb') if target else 'offline',
            'available': available,
            'error': '' if available else (error or '未找到可用 HDC 目标'),
        })
    return plan


def remove_port_forward(hdc: Hdc, port: int) -> None:
    try:
        hdc.run('fport', 'rm', f'tcp:{port}', f'tcp:{port}', check=False, timeout=5)
    except Exception:
        pass


def stop_existing_device_programs(hdc: Hdc, port: int) -> None:
    """清理上次投屏残留（只针对本工具使用的设备与分配端口）。"""
    try:
        existing = running_pids(hdc, 'ohscrcpy_server')
    except RuntimeError as exc:
        raise RuntimeError(f'无法检查旧投屏进程: {exc}') from exc
    if existing:
        hdc.run('shell', 'kill', '-TERM', *existing, check=False, timeout=5)
        time.sleep(0.35)
        # 兜底：被暂停/已无响应的旧服务不处理 TERM，会继续占端口。
        hdc.run('shell', 'kill', '-9', *existing, check=False, timeout=5)
    try:
        existing_h = running_pids(hdc, 'scrcpyoh_server', 'ohscrcpy_headless_holder')
    except RuntimeError as exc:
        raise RuntimeError(f'无法检查旧 headless 进程: {exc}') from exc
    if existing_h:
        hdc.run('shell', 'kill', '-TERM', *existing_h, check=False, timeout=5)
        time.sleep(0.35)
    remove_port_forward(hdc, port)


def prepare_headless(hdc: Hdc, width: int, height: int, port: int) -> int:
    """部署并启动一个板的 headless holder，返回 holder PID。"""
    hdc.run('shell', 'mkdir', '-p', '/data/local/tmp')
    holder_src = ROOT / 'scrcpyoh_headless_holder'
    if not holder_src.is_file():
        raise FileNotFoundError(holder_src)
    hdc.run('file', 'send', holder_src, HOLDER_PATH, timeout=20)
    hdc.run('shell', 'chmod', '755', HOLDER_PATH)
    holder_port = 18184 if port == 18183 else 18183
    command = (f'{HOLDER_PATH} --headless {width}x{height} --port {holder_port} '
               f'>{HOLDER_LOG} 2>&1 </dev/null & echo $!')
    holder_pid = int(hdc.run('shell', command, timeout=10).stdout.strip().splitlines()[-1].strip())
    deadline = time.monotonic() + 15
    log = ''
    while time.monotonic() < deadline:
        log = hdc.run('shell', 'cat', HOLDER_LOG, check=False, timeout=5).stdout
        if 'OHS1 listening on' in log:
            break
        time.sleep(0.2)
    else:
        raise RuntimeError(f'headless helper 未就绪: {log[-500:]}')
    recover_headless_desktop(hdc, log)
    return holder_pid


def cleanup_devices(prepared: list[dict[str, Any]], ports: list[int]) -> None:
    for item in prepared:
        hdc: Hdc = item['hdc']
        pid = item.get('holderPid')
        try:
            if pid:
                hdc.run('shell', 'kill', '-TERM', str(pid), check=False, timeout=5)
            try:
                pids = running_pids(hdc, 'ohscrcpy_server')
            except Exception:
                pids = []
            if pids:
                hdc.run('shell', 'kill', '-TERM', *pids, check=False, timeout=5)
                time.sleep(0.15)
                hdc.run('shell', 'kill', '-9', *pids, check=False, timeout=5)
        except Exception as exc:
            print(f'清理 {item["plan"]["nodeId"]} 失败: {exc}', flush=True)
        try:
            remove_port_forward(hdc, int(item['plan']['port']))
        except Exception as exc:
            print(f'清理 {item["plan"]["nodeId"]} 端口转发失败: {exc}', flush=True)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description='DroneRescue 五机同屏一键启动')
    parser.add_argument('--config', default=str(ROOT / 'devices.json'), help='devices.json 路径')
    parser.add_argument('--hdc', default=None, help='hdc.exe 完整路径（默认 config.hdc_path / OHSCRCPY_HDC / hdc）')
    parser.add_argument('--headless', type=headless_size, default=None, metavar='WIDTHxHEIGHT',
                        help='无屏虚拟显示尺寸（默认 config.headless 或 720x1280）')
    parser.add_argument('--port-start', type=int, default=None, help='起始实例端口（默认 config.port_start 或 27183）')
    parser.add_argument('--auto', dest='auto_map', action='store_true', default=None,
                        help='从各板 DroneRescue preferences 自动识别 nodeId（默认 config.auto_map 或 true）')
    parser.add_argument('--no-auto', dest='auto_map', action='store_false', help='只用 devices.json 的 hdcId，不读板端偏好')
    parser.add_argument('--no-tconn', action='store_true',
                        help='不自动 hdc tconn 重连 list targets 里缺失、但 TCP 可达的网络目标')
    parser.add_argument('--dry-run', action='store_true',
                        help='只解析并打印映射（不准备 headless/不启动投屏；仍可能自动 tconn 恢复网络 HDC 目标）')
    args = parser.parse_args(argv)

    try:
        config_path = Path(args.config).resolve()
        cfg = load_config(config_path)
        hdc_path = resolve_hdc_path(args.hdc, cfg)
        targets = list_hdc_targets(hdc_path)
        devices_cfg = cfg.get('devices') or []
        if not isinstance(devices_cfg, list):
            raise RuntimeError('devices 必须是数组')
        if not args.no_tconn:
            # 先修复 list targets 缺失但 TCP 可达的网络 HDC 会话；否则会误判为缺板。
            targets = ensure_network_targets(hdc_path, targets, devices_cfg)
        auto_map = args.auto_map if args.auto_map is not None else bool(cfg.get('auto_map', True))
        port_start = args.port_start if args.port_start is not None else int(cfg.get('port_start', 27183))
        plan = build_device_plan(devices_cfg, hdc_path, targets, port_start, auto_map)
        headless = args.headless
        if headless is None:
            hraw = cfg.get('headless', '720x1280')
            headless = headless_size(hraw) if hraw else None
        result = {
            'hdcPath': hdc_path,
            'configPath': str(config_path),
            'targets': targets,
            'autoMap': auto_map,
            'headless': f'{headless[0]}x{headless[1]}' if headless else None,
            'portStart': port_start,
            'devices': plan,
        }
        print(json.dumps(result, ensure_ascii=False, indent=2), flush=True)
        if args.dry_run:
            return 0
        if len(plan) != len(NODE_ORDER):
            # 容错：即使配置少于 5 个 nodeId，也保留已配置的项目并打开窗口，
            # 不对其它项目做全量阻断。
            print(f'警告：配置只有 {len(plan)} 个 nodeId（完整五机应为 5 个）', file=sys.stderr, flush=True)
        ports = [int(p['port']) for p in plan]
        prepared: list[dict[str, Any]] = []
        config_fd, config_tmp = tempfile.mkstemp(prefix='drone_fleet_', suffix='.json')
        os.close(config_fd)
        try:
            for item in plan:
                node = item['nodeId']
                target = item['deviceId']
                if not item.get('available'):
                    print(f'[{node}] 跳过准备：{item.get("error") or "HDC 目标当前不可用"}；该格将显示“连接不上”', flush=True)
                    continue
                h = Hdc(hdc_path, target)
                prepared_item = {'plan': item, 'hdc': h, 'holderPid': None}
                prepared.append(prepared_item)
                try:
                    print(f'[{node}] 准备 {target}（端口 {item["port"]}）...', flush=True)
                    stop_existing_device_programs(h, int(item['port']))
                    if headless:
                        prepared_item['holderPid'] = prepare_headless(h, headless[0], headless[1], int(item['port']))
                        print(f'[{node}] headless {headless[0]}x{headless[1]} holder PID={prepared_item["holderPid"]}', flush=True)
                    item['available'] = True
                    item['error'] = ''
                except Exception as exc:
                    item['available'] = False
                    item['hdcKind'] = 'offline'
                    item['error'] = '启动准备失败: ' + str(exc).strip().splitlines()[0]
                    print(f'[{node}] 单独失败（{target}）：{item["error"]}', flush=True)
                    continue
                # 新建虚拟显示/恢复桌面后，DroneRescue 可能在后端；默认把它带回前台。
                # 仅当配置里明确提供 bring_app 时执行，且失败只告警、不阻断五机投屏。
                bring_app = cfg.get('bring_app')
                if isinstance(bring_app, dict) and bring_app.get('bundleName'):
                    try:
                        r = h.run('shell', 'aa', 'start', '-a', str(bring_app.get('abilityName') or 'EntryAbility'),
                                  '-b', str(bring_app['bundleName']), check=False, timeout=15)
                        msg = ((r.stdout or '') + ' ' + (r.stderr or '')).strip().replace('\n', ' ')
                        print(f'[{node}] bring app: {msg[:180]}', flush=True)
                    except Exception as exc:
                        print(f'[{node}] bring app 告警: {exc}', flush=True)
            runtime = dict(result)
            runtime['devices'] = plan
            Path(config_tmp).write_text(json.dumps(runtime, ensure_ascii=False, indent=2), encoding='utf-8')
            env = os.environ.copy()
            env['OHSCRCPY_HDC'] = hdc_path
            env['OHSCRCPY_FLEET_CONFIG'] = config_tmp
            env.pop('OHSCRCPY_DEVICE', None)
            env.pop('OHSCRCPY_PORT', None)
            print('启动统一五宫格窗口...（关闭窗口即清理五板投屏进程）', flush=True)
            rc = subprocess.call([sys.executable, str(ROOT / 'Client' / 'main_multi.py')], cwd=str(ROOT / 'Client'), env=env)
            return int(rc)
        finally:
            cleanup_devices(prepared, ports)
            try:
                os.unlink(config_tmp)
            except OSError:
                pass
    except KeyboardInterrupt:
        print('已取消', file=sys.stderr)
        return 130
    except Exception as exc:
        print(f'启动失败: {exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    sys.exit(main())
