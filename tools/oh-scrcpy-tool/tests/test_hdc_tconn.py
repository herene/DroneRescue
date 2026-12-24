"""网络 HDC 目标丢失但 TCP 可达时自动 tconn 的测试。"""
from __future__ import annotations

import contextlib
import sys
import unittest
from pathlib import Path
from types import SimpleNamespace
from unittest import mock

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
if str(ROOT / 'Client') not in sys.path:
    sys.path.insert(0, str(ROOT / 'Client'))

import multi_launch
from gui.fleet_window import FleetSlot, FleetWindow


class MultiLaunchTconnTest(unittest.TestCase):
    def test_parse_network_target(self):
        self.assertEqual(multi_launch.network_host_port('10.77.0.11:8710'), ('10.77.0.11', 8710))
        self.assertEqual(multi_launch.network_host_port('[fe80::1]:8710'), ('fe80::1', 8710))
        self.assertIsNone(multi_launch.network_host_port('51010144473658414bb200498127ac00'))

    def test_tconn_only_missing_and_tcp_reachable(self):
        devices = [
            {'nodeId': 'drone_01', 'hdcId': '10.77.0.11:8710'},
            {'nodeId': 'drone_02', 'hdcId': '10.77.0.12:8710'},
            {'nodeId': 'drone_04', 'hdcId': '10.77.0.14:8710'},
        ]
        calls = []

        def fake_run(cmd, **kwargs):
            calls.append(cmd)
            return SimpleNamespace(returncode=0, stdout='Connect OK\n', stderr='')

        def fake_list(_hdc):
            return ['10.77.0.11:8710', '10.77.0.14:8710']

        with mock.patch.object(multi_launch.time, 'sleep', lambda _: None):
            result = multi_launch.ensure_network_targets(
                'hdc.exe', ['10.77.0.14:8710'], devices,
                tcp_check=lambda host, port: (host, port) == ('10.77.0.11', 8710),
                list_targets=fake_list, run=fake_run)
        self.assertEqual(calls, [['hdc.exe', 'tconn', '10.77.0.11:8710']])
        self.assertIn('10.77.0.11:8710', result)

    def test_tconn_timeout_does_not_abort(self):
        devices = [{'nodeId': 'drone_01', 'hdcId': '10.77.0.11:8710'}]

        def fake_run(cmd, **kwargs):
            raise multi_launch.subprocess.TimeoutExpired(cmd, 6)

        with mock.patch.object(multi_launch.time, 'sleep', lambda _: None):
            result = multi_launch.ensure_network_targets(
                'hdc.exe', [], devices,
                tcp_check=lambda host, port: True,
                list_targets=lambda _h: [], run=fake_run)
        self.assertEqual(result, [])

    def test_tconn_uses_network_id_when_hdc_id_is_usb(self):
        devices = [
            {'nodeId': 'drone_03', 'hdcId': 'USB03', 'networkId': '10.77.0.13:8710'},
            {'nodeId': 'drone_04', 'hdcId': '10.77.0.14:8710'},
        ]
        calls = []

        def fake_run(cmd, **kwargs):
            calls.append(cmd)
            return SimpleNamespace(returncode=0, stdout='Connect OK\n', stderr='')

        with mock.patch.object(multi_launch.time, 'sleep', lambda _: None):
            result = multi_launch.ensure_network_targets(
                'hdc.exe', ['10.77.0.14:8710'], devices,
                tcp_check=lambda host, port: (host, port) == ('10.77.0.13', 8710),
                list_targets=lambda _h: ['10.77.0.14:8710', '10.77.0.13:8710'], run=fake_run)
        self.assertEqual(calls, [['hdc.exe', 'tconn', '10.77.0.13:8710']])
        self.assertIn('10.77.0.13:8710', result)


class FleetSlotTconnTest(unittest.TestCase):
    def make_slot(self, execute):
        slot = object.__new__(FleetSlot)
        slot.node_id = 'drone_05'
        slot.device_id = '10.77.0.15:8710'
        slot.hdc_kind = 'offline'
        slot.hdc_executor = SimpleNamespace(execute=execute)
        slot.kind_label = SimpleNamespace(text='OFF', configure=lambda **kw: None)
        return slot

    def test_retry_tconn_restores_missing_network_target(self):
        calls = []
        lists = iter([
            {'success': True, 'stdout': '10.77.0.14:8710\n', 'stderr': ''},
            {'success': True, 'stdout': '10.77.0.14:8710\n10.77.0.15:8710\n', 'stderr': ''},
        ])

        def execute(args, need_sn=True, timeout=5.0):
            calls.append((list(args), need_sn))
            if args[:2] == ['list', 'targets']:
                return next(lists)
            if args[:1] == ['tconn']:
                return {'success': True, 'stdout': 'Connect OK\n', 'stderr': ''}
            raise AssertionError(args)

        slot = self.make_slot(execute)
        with mock.patch('gui.fleet_window.socket.create_connection', return_value=contextlib.nullcontext()), \
                mock.patch('gui.fleet_window.time.sleep', lambda _: None):
            slot._ensure_hdc_target()
        self.assertEqual(calls[0], (['list', 'targets'], False))
        self.assertIn((['tconn', '10.77.0.15:8710'], False), calls)
        self.assertEqual(slot.hdc_kind, 'network')

    def test_existing_target_does_not_tconn(self):
        calls = []

        def execute(args, need_sn=True, timeout=5.0):
            calls.append(list(args))
            return {'success': True, 'stdout': '10.77.0.15:8710\n', 'stderr': ''}

        slot = self.make_slot(execute)
        slot._ensure_hdc_target()
        self.assertEqual(calls, [['list', 'targets']])

    def test_tconn_returns_false_when_target_still_missing(self):
        calls = []

        def execute(args, need_sn=True, timeout=5.0):
            calls.append(list(args))
            if args[:1] == ['tconn']:
                return {'success': True, 'stdout': '', 'stderr': ''}
            return {'success': True, 'stdout': '10.77.0.14:8710\n', 'stderr': ''}

        slot = self.make_slot(execute)
        with mock.patch('gui.fleet_window.socket.create_connection', return_value=contextlib.nullcontext()), \
                mock.patch('gui.fleet_window.time.sleep', lambda _: None):
            self.assertFalse(slot._ensure_hdc_target())
        # before-list + tconn + 8 polling lists
        self.assertEqual(sum(1 for c in calls if c[:2] == ['list', 'targets']), 9)
        self.assertEqual(sum(1 for c in calls if c[:1] == ['tconn']), 1)

    def test_connect_blocking_fails_fast_when_hdc_not_ready(self):
        slot = object.__new__(FleetSlot)
        slot.device_id = '10.77.0.11:8710'
        slot.device_manager = SimpleNamespace(get_port_forwarding=lambda: self.fail('should not start server'))
        slot.hdc_executor = object()
        slot.connection_manager = SimpleNamespace(prepare_connection=lambda: self.fail('should not disconnect'))
        slot._ensure_hdc_target = lambda: False
        with self.assertRaises(RuntimeError) as ctx:
            slot.connect_blocking()
        self.assertIn('HDC 目标尚未就绪', str(ctx.exception))

    def test_auto_retry_only_when_all_disconnected_and_idle(self):
        window = object.__new__(FleetWindow)
        window._closing = False
        window._active_nodes = set()
        window.slots = [
            SimpleNamespace(device_id='10.77.0.11:8710', connection_manager=object(),
                            connected=False, preflight_error='err', last_error='err', node_id='drone_01'),
            SimpleNamespace(device_id='10.77.0.12:8710', connection_manager=object(),
                            connected=False, preflight_error='err', last_error='err', node_id='drone_02'),
        ]
        after_calls = []
        window.root = SimpleNamespace(after=lambda delay, fn: after_calls.append((delay, fn)))
        started = []
        window._start_slot_worker = lambda slot: started.append(slot)
        window._auto_retry_tick()
        self.assertEqual([s.node_id for s in started], ['drone_01', 'drone_02'])
        self.assertTrue(all(s.preflight_error == '' for s in started))
        self.assertEqual(after_calls[0][0], 10000)
        # If one tile is connected, do not auto-retry (keep failures user-driven).
        window.slots[0].connected = True
        started.clear()
        window._auto_retry_tick()
        self.assertEqual(started, [])


if __name__ == '__main__':
    unittest.main()
