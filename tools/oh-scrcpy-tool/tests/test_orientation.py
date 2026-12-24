"""客户端旋转后的显示尺寸与触控坐标反变换测试（纯 Python，不访问设备）。"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / 'Client') not in sys.path:
    sys.path.insert(0, str(ROOT / 'Client'))

from gui.device_controller import DeviceController
from gui.fleet_window import FleetSlot


def make_controller(rotation: int):
    c = DeviceController(None)  # 坐标计算不需要真实 HDC
    c.video_canvas = object()
    # set_display_resolution 在 video_canvas 存在时会算 left/top/right/bottom
    c.set_display_resolution(800, 1280, 314, 783, rotation)
    return c


class OrientationMappingTest(unittest.TestCase):
    def assertPointNear(self, got, expected, delta=6):
        self.assertAlmostEqual(got[0], expected[0], delta=delta)
        self.assertAlmostEqual(got[1], expected[1], delta=delta)

    def test_portrait_layout(self):
        c = make_controller(0)
        self.assertEqual(c.effective_width, 800)
        self.assertEqual(c.effective_height, 1280)
        self.assertEqual((c.display_width, c.display_height), (314, 502))
        self.assertPointNear(c._window_to_device_coords(c.left, c.top), (0, 0))
        x = c.right - 1
        y = c.bottom - 1
        dx, dy = c._window_to_device_coords(x, y)
        self.assertGreaterEqual(dx, 790)
        self.assertGreaterEqual(dy, 1270)

    def test_clockwise_90_corner_mapping(self):
        c = make_controller(90)
        self.assertEqual((c.effective_width, c.effective_height), (1280, 800))
        self.assertEqual((c.display_width, c.display_height), (314, 196))
        # 顺时针旋转：显示左上 = 原图左下；显示右上 = 原图左上；显示右下 = 原图右上。
        self.assertPointNear(c._window_to_device_coords(c.left, c.top), (0, 1279))
        self.assertPointNear(c._window_to_device_coords(c.right - 1, c.top), (0, 0))
        self.assertPointNear(c._window_to_device_coords(c.right - 1, c.bottom - 1), (799, 0))
        self.assertPointNear(c._window_to_device_coords(c.left, c.bottom - 1), (799, 1279))

    def test_counterclockwise_270_corner_mapping(self):
        c = make_controller(270)
        # 逆时针旋转：显示左上 = 原图右上；显示右下 = 原图左下。
        self.assertPointNear(c._window_to_device_coords(c.left, c.top), (799, 0))
        self.assertPointNear(c._window_to_device_coords(c.right - 1, c.bottom - 1), (0, 1279))

    def test_180_mapping(self):
        c = make_controller(180)
        self.assertPointNear(c._window_to_device_coords(c.left, c.top), (799, 1279))
        self.assertPointNear(c._window_to_device_coords(c.right - 1, c.bottom - 1), (0, 0))

    def test_rotation_change_preserves_original_device_dimensions(self):
        c = make_controller(90)
        self.assertEqual((c.device_width, c.device_height), (800, 1280))
        c.set_display_resolution(800, 1280, 314, 783, 0)
        self.assertEqual((c.display_width, c.display_height), (314, 502))
        self.assertPointNear(c._window_to_device_coords(c.left, c.top), (0, 0))
        c.set_display_resolution(800, 1280, 314, 783, 90)
        self.assertPointNear(c._window_to_device_coords(c.left, c.top), (0, 1279))

    def test_drag_can_start_in_letterbox_black_area(self):
        class DummyCanvas:
            def focus_set(self):
                pass

        class FakeControl:
            def __init__(self):
                self.calls = []

            def touch(self, action, x, y, finger=0):
                self.calls.append((action, x, y))
                return True

        c = DeviceController(None)
        c.video_canvas = DummyCanvas()
        c.set_display_resolution(800, 1280, 314, 783, 90)
        c.control_channel = FakeControl()
        c._input_enabled = True
        # (5,5) is well above the rotated video's top=293, formerly ignored.
        c._on_mouse_down(SimpleNamespace(x=5, y=5))
        self.assertEqual(c.drag_start, (5, 5))
        self.assertEqual(c.control_channel.calls[0][0], 1)  # DOWN


class DisplayOrientationStateTest(unittest.TestCase):
    def make_slot(self, width, height, rotation=0):
        slot = object.__new__(FleetSlot)
        slot.device_controller = SimpleNamespace(device_width=width, device_height=height)
        slot.connection_manager = None
        slot.video_display = None
        slot.orientation_button = None
        slot.rotation = rotation
        return slot

    def test_effective_orientation_accounts_for_landscape_source(self):
        portrait_source = self.make_slot(800, 1280, 0)
        self.assertFalse(portrait_source._display_is_landscape())
        portrait_source.rotation = 90
        self.assertTrue(portrait_source._display_is_landscape())
        landscape_source = self.make_slot(1280, 800, 0)
        self.assertTrue(landscape_source._display_is_landscape())
        landscape_source.rotation = 90
        self.assertFalse(landscape_source._display_is_landscape())

    def test_set_display_landscape_picks_correct_rotation(self):
        for width, height in [(800, 1280), (1280, 800)]:
            slot = self.make_slot(width, height, 0)
            slot.set_display_landscape(False)
            self.assertFalse(slot._display_is_landscape(), (width, height, slot.rotation))
            slot.set_display_landscape(True)
            self.assertTrue(slot._display_is_landscape(), (width, height, slot.rotation))
            slot.set_display_landscape(False)
            self.assertFalse(slot._display_is_landscape(), (width, height, slot.rotation))


if __name__ == '__main__':
    unittest.main()
