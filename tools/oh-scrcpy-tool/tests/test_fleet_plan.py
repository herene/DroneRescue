"""五机同屏配置解析测试（纯 Python，不访问真实板子）。"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import multi_launch


def cfg(ids):
    return [{'nodeId': f'drone_0{i}', 'hdcId': id_} for i, id_ in enumerate(ids, 1)]


class FleetPlanTest(unittest.TestCase):
    def test_usb_serial_preferred_over_network(self):
        # 同时存在板 03 的网络目标和 USB 序列号；USB 应被选用。
        targets = ['10.77.0.11:8710', '10.77.0.12:8710', '10.77.0.13:8710',
                   '10.77.0.14:8710', '10.77.0.15:8710', 'USB_C_SERIAL']
        mapping = {
            '10.77.0.11:8710': 'drone_01', '10.77.0.12:8710': 'drone_02',
            '10.77.0.13:8710': 'drone_03', 'USB_C_SERIAL': 'drone_03',
            '10.77.0.14:8710': 'drone_04', '10.77.0.15:8710': 'drone_05',
        }
        with patch.object(multi_launch, 'read_board_node_id', side_effect=lambda _h, t: mapping.get(t)):
            plan = multi_launch.build_device_plan(cfg(['10.77.0.11:8710', '10.77.0.12:8710', '10.77.0.13:8710', '10.77.0.14:8710', '10.77.0.15:8710']), 'hdc', targets, 27183, True)
        self.assertEqual([p['nodeId'] for p in plan], multi_launch.NODE_ORDER)
        self.assertEqual([p['port'] for p in plan], [27183, 27184, 27185, 27186, 27187])
        self.assertEqual(plan[2]['deviceId'], 'USB_C_SERIAL')
        self.assertEqual(plan[2]['hdcKind'], 'usb')
        self.assertEqual(plan[0]['hdcKind'], 'network')
        self.assertEqual(plan[0]['displayName'], '人员搜索无人机')

    def test_all_usb_serials_with_stale_network_config(self):
        targets = ['USB01', 'USB02', 'USB03', 'USB04', 'USB05']
        mapping = {f'USB0{i}': f'drone_0{i}' for i in range(1, 6)}
        # 配置里原来写的是已失效的 IP，但 auto_map 应按真实 USB 序列号重新匹配。
        stale = cfg([f'10.77.0.{i}:8710' for i in range(11, 16)])
        with patch.object(multi_launch, 'read_board_node_id', side_effect=lambda _h, t: mapping.get(t)):
            plan = multi_launch.build_device_plan(stale, 'hdc', targets, 27183, True)
        self.assertEqual([p['deviceId'] for p in plan], ['USB01', 'USB02', 'USB03', 'USB04', 'USB05'])
        self.assertTrue(all(p['hdcKind'] == 'usb' for p in plan))

    def test_no_auto_uses_configured_targets(self):
        targets = ['id-1', 'id-2', 'id-3', 'id-4', 'id-5']
        with patch.object(multi_launch, 'read_board_node_id', side_effect=AssertionError('should not read prefs')):
            plan = multi_launch.build_device_plan(cfg(targets), 'hdc', targets, 28000, False)
        self.assertEqual([p['port'] for p in plan], [28000, 28001, 28002, 28003, 28004])
        self.assertEqual([p['hdcKind'] for p in plan], ['usb'] * 5)

    def test_missing_node_is_isolated_placeholder(self):
        targets = ['SER01', 'SER02']
        mapping = {'SER01': 'drone_01', 'SER02': 'drone_02'}
        with patch.object(multi_launch, 'read_board_node_id', side_effect=lambda _h, t: mapping.get(t)):
            plan = multi_launch.build_device_plan(
                cfg(['SER01', 'SER02', 'SER03', 'SER04', 'SER05']), 'hdc', targets, 27183, True)
        self.assertEqual(len(plan), 5)
        self.assertEqual([p['nodeId'] for p in plan], multi_launch.NODE_ORDER)
        self.assertTrue(plan[0]['available'])
        self.assertTrue(plan[1]['available'])
        for p in plan[2:]:
            self.assertFalse(p['available'])
            self.assertEqual(p['hdcKind'], 'offline')
            self.assertIn('未找到可用 HDC 目标', p['error'])
            # 保留配置里的 ID 作为后续重试依据，但此时不参与启动准备。
            self.assertEqual(p['deviceId'], p['configuredId'])
        self.assertEqual([p['port'] for p in plan], [27183, 27184, 27185, 27186, 27187])

    def test_no_targets_at_all_still_plans_all_five(self):
        with patch.object(multi_launch, 'read_board_node_id', return_value=None):
            plan = multi_launch.build_device_plan(
                cfg(['10.77.0.11:8710', '10.77.0.12:8710', 'USB03', '10.77.0.14:8710', '10.77.0.15:8710']),
                'hdc', [], 27183, True)
        self.assertEqual(len(plan), 5)
        self.assertTrue(all(not p['available'] and p['hdcKind'] == 'offline' for p in plan))
        self.assertEqual(plan[2]['deviceId'], 'USB03')

    def test_duplicate_target_is_isolated_to_later_node(self):
        # 两个 nodeId 都配置到同一个目标：前一个保留，后一个成为错误占位，不阻断其他。
        mapping = {'T1': 'drone_01', 'T2': 'drone_02', 'T3': 'drone_03', 'T4': 'drone_04', 'T5': 'drone_05'}
        targets = ['T1', 'T2', 'T3', 'T4', 'T5']
        devices = cfg(['T1', 'T2', 'T3', 'T4', 'T1'])
        with patch.object(multi_launch, 'read_board_node_id', side_effect=lambda _h, t: mapping.get(t)):
            plan = multi_launch.build_device_plan(devices, 'hdc', targets, 27183, True)
        self.assertTrue(plan[0]['available'])
        self.assertFalse(plan[4]['available'])
        self.assertIn('占用', plan[4]['error'])

    def test_duplicate_node_config_raises(self):
        with self.assertRaises(RuntimeError):
            multi_launch.build_device_plan([{'nodeId': 'drone_01', 'hdcId': 'a'}, {'nodeId': 'drone_01', 'hdcId': 'b'}], 'hdc', ['a', 'b'], 27183, False)

    def test_unknown_node_raises(self):
        with self.assertRaises(RuntimeError):
            multi_launch.build_device_plan([{'nodeId': 'drone_99', 'hdcId': 'a'}], 'hdc', ['a'], 27183, False)

    def test_usb_unplugged_uses_configured_network_id(self):
        devices = [
            {'nodeId': 'drone_01', 'hdcId': '10.77.0.11:8710'},
            {'nodeId': 'drone_02', 'hdcId': '10.77.0.12:8710'},
            {'nodeId': 'drone_03', 'hdcId': 'USB03', 'networkId': '10.77.0.13:8710'},
            {'nodeId': 'drone_04', 'hdcId': '10.77.0.14:8710'},
            {'nodeId': 'drone_05', 'hdcId': '10.77.0.15:8710'},
        ]
        targets = ['10.77.0.11:8710', '10.77.0.12:8710', '10.77.0.13:8710',
                   '10.77.0.14:8710', '10.77.0.15:8710']
        mapping = {t: f'drone_0{i}' for i, t in enumerate(targets, 1)}
        with patch.object(multi_launch, 'read_board_node_id', side_effect=lambda _h, t: mapping.get(t)):
            plan = multi_launch.build_device_plan(devices, 'hdc', targets, 27183, True)
        self.assertEqual(plan[2]['deviceId'], '10.77.0.13:8710')
        self.assertEqual(plan[2]['hdcKind'], 'network')
        self.assertTrue(plan[2]['available'])

    def test_missing_usb_with_network_id_keeps_network_retry_candidate(self):
        devices = [{'nodeId': 'drone_03', 'hdcId': 'USB03', 'networkId': '10.77.0.13:8710'}]
        with patch.object(multi_launch, 'read_board_node_id', return_value=None):
            plan = multi_launch.build_device_plan(devices, 'hdc', ['10.77.0.14:8710'], 27183, True)
        self.assertFalse(plan[0]['available'])
        self.assertEqual(plan[0]['deviceId'], '10.77.0.13:8710')
        self.assertEqual(plan[0]['networkId'], '10.77.0.13:8710')
        self.assertIn('networkId=10.77.0.13:8710', plan[0]['error'])


if __name__ == '__main__':
    unittest.main()
