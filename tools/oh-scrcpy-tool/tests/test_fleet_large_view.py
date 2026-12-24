"""单格大屏视图的布局状态测试（假 Tk 控件，无需 GUI 窗口或设备）。"""
from __future__ import annotations

import sys
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT / 'Client') not in sys.path:
    sys.path.insert(0, str(ROOT / 'Client'))

from gui.fleet_window import FleetWindow


class FakeCard:
    def __init__(self):
        self.visible = False
        self.grid_options = None

    def grid(self, **kwargs):
        self.visible = True
        self.grid_options = kwargs

    def grid_remove(self):
        self.visible = False

    def grid_forget(self):
        self.visible = False


class FakeButton:
    def __init__(self):
        self.text = '大屏'

    def configure(self, **kwargs):
        if 'text' in kwargs:
            self.text = kwargs['text']


class FakeGrid:
    def __init__(self):
        self.colweights = {}
        self.rowweights = {}

    def grid_columnconfigure(self, index, **kwargs):
        self.colweights[index] = kwargs.get('weight', 0)

    def grid_rowconfigure(self, index, **kwargs):
        self.rowweights[index] = kwargs.get('weight', 0)


class DummySlot:
    def __init__(self, node_id, landscape=False):
        self.node_id = node_id
        self.landscape = landscape
        self.card = FakeCard()
        self.zoom_button = FakeButton()

    def _display_is_landscape(self):
        return self.landscape


def make_window(landscape_flags=(False, False, False, False, False)):
    window = object.__new__(FleetWindow)
    window.slots = [DummySlot(f'drone_{i + 1:02d}', flag)
                    for i, flag in enumerate(landscape_flags)]
    window.grid_frame = FakeGrid()
    window.width = 1683
    window.cols = 0
    window.rows = 0
    window._layout_key = None
    window.large_slot = None
    return window


class FleetLargeViewTest(unittest.TestCase):
    def test_all_portrait_five_columns_any_landscape_three_columns(self):
        window = make_window()
        window._layout_grid()
        self.assertEqual((window.cols, window.rows), (5, 1))
        self.assertTrue(all(slot.card.visible for slot in window.slots))
        window.slots[0].landscape = True
        window._layout_grid()
        self.assertEqual((window.cols, window.rows), (3, 2))
        self.assertEqual([slot.card.grid_options['column'] for slot in window.slots], [0, 1, 2, 0, 1])
        self.assertTrue(all(slot.card.visible for slot in window.slots))

    def test_large_view_shows_only_selected_and_returns_to_grid(self):
        window = make_window()
        window._layout_grid()
        selected = window.slots[2]
        window.large_slot = selected
        window._layout_grid()
        self.assertEqual((window.cols, window.rows), (1, 1))
        self.assertEqual([s.card.visible for s in window.slots], [False, False, True, False, False])
        self.assertEqual(selected.card.grid_options['row'], 0)
        self.assertEqual(selected.card.grid_options['column'], 0)
        self.assertEqual(window.grid_frame.colweights[0], 1)
        self.assertEqual(window.grid_frame.colweights[1], 0)

        window.large_slot = None
        window._layout_grid()
        self.assertEqual((window.cols, window.rows), (5, 1))
        self.assertTrue(all(slot.card.visible for slot in window.slots))
        self.assertEqual([slot.card.grid_options['column'] for slot in window.slots], [0, 1, 2, 3, 4])

    def test_large_view_switch_selected_slot_updates_layout_key(self):
        window = make_window()
        window._layout_grid()
        window.large_slot = window.slots[1]
        window._layout_grid()
        window.large_slot = window.slots[3]
        window._layout_grid()
        self.assertEqual([s.card.visible for s in window.slots], [False, False, False, True, False])
        self.assertEqual(window._layout_key, ('large', 'drone_04'))

    def test_zoom_button_text_follows_selected_slot(self):
        window = make_window()
        window.large_slot = window.slots[1]
        window._update_zoom_buttons()
        self.assertEqual([s.zoom_button.text for s in window.slots], ['大屏', '返回', '大屏', '大屏', '大屏'])
        window.large_slot = None
        window._update_zoom_buttons()
        self.assertEqual([s.zoom_button.text for s in window.slots], ['大屏'] * 5)

    def test_escape_consumes_event_and_exits_large_view(self):
        window = make_window()
        window.large_slot = window.slots[2]
        calls = []
        window.exit_large_view = lambda: calls.append('exit')
        self.assertEqual(window._on_escape(SimpleNamespace()), 'break')
        self.assertEqual(calls, ['exit'])

    def test_escape_without_large_view_exits_fullscreen(self):
        window = make_window()
        window.large_slot = None
        calls = []
        window._exit_fullscreen = lambda event: calls.append('fullscreen')
        self.assertEqual(window._on_escape(SimpleNamespace()), 'break')
        self.assertEqual(calls, ['fullscreen'])


if __name__ == '__main__':
    unittest.main()
