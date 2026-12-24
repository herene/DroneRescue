"""FleetSlot 强制清理旧 scrcpy 服务（端口被无响应旧进程占用时）的纯 Python 测试。"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / 'Client') not in sys.path:
    sys.path.insert(0, str(ROOT / 'Client'))

from gui.fleet_window import FleetSlot


class FakeHdc:
    def __init__(self):
        self.calls = []

    def execute(self, args, need_sn=True, timeout=5.0):
        self.calls.append(list(args))
        if args[:3] == ['shell', 'pidof', 'ohscrcpy_server']:
            return {'success': True, 'stdout': '23037 24001\n', 'stderr': ''}
        return {'success': True, 'stdout': '', 'stderr': ''}


class FleetForceKillTest(unittest.TestCase):
    def test_force_kill_uses_sigkill_for_pids(self):
        slot = object.__new__(FleetSlot)
        slot.node_id = 'drone_02'
        slot.hdc_executor = FakeHdc()
        with mock.patch('gui.fleet_window.time.sleep', lambda _: None):
            slot._force_kill_servers()
        self.assertEqual(slot.hdc_executor.calls[0], ['shell', 'pidof', 'ohscrcpy_server'])
        self.assertEqual(slot.hdc_executor.calls[1], ['shell', 'kill', '-9', '23037', '24001'])

    def test_force_kill_noop_when_no_server(self):
        class EmptyHdc(FakeHdc):
            def execute(self, args, need_sn=True, timeout=5.0):
                self.calls.append(list(args))
                return {'success': True, 'stdout': '', 'stderr': ''}

        slot = object.__new__(FleetSlot)
        slot.node_id = 'drone_02'
        slot.hdc_executor = EmptyHdc()
        slot._force_kill_servers()
        self.assertEqual(len(slot.hdc_executor.calls), 1)


if __name__ == '__main__':
    unittest.main()
