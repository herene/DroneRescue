#!/usr/bin/env python
"""统一五宫格入口（由 multi_launch.py 启动，读取 OHSCRCPY_FLEET_CONFIG）。"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path


def main() -> int:
    from core import init_logger
    init_logger()
    cfg_path = os.environ.get('OHSCRCPY_FLEET_CONFIG', '')
    if not cfg_path:
        print('缺少 OHSCRCPY_FLEET_CONFIG；请从项目根目录运行 multi_launch.py 或 start_fivegrid.cmd', file=sys.stderr)
        return 2
    try:
        config = json.loads(Path(cfg_path).read_text(encoding='utf-8'))
    except Exception as exc:
        print(f'读取 fleet 配置失败: {exc}', file=sys.stderr)
        return 2
    from gui.fleet_window import FleetWindow
    app = FleetWindow(config)
    app.run()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
