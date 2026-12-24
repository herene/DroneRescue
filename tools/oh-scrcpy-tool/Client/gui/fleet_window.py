#!/usr/bin/env python
"""统一五宫格窗口：一个 Tk 窗口同时显示 drone_01..drone_05 五个真实投屏。

每个格位独立管理 HDC / 视频流 / 旋转 / 错误状态；任意一块板不在线或视频流断开，
只影响自己的格子（黑屏并显示“连接不上”），不会阻塞或清空其他四格。
"""
from __future__ import annotations

import math
import socket
import threading
import time
import tkinter as tk
from typing import Any, Optional

from core import HDCCommandExecutor, DeviceInfo, DeviceManager, ServerManager, LogLevel, print_log
from gui.connection_manager import ConnectionManager, ConnectionState
from gui.device_controller import DeviceController
from gui.video_display import VideoDisplay

ROLE_ACCENTS = {
    'search': '#38BDF8',
    'scout': '#FB7185',
    'transport': '#FBBF24',
    'relay': '#34D399',
    'coordinate': '#A78BFA',
}
BG = '#061321'
PANEL = '#0B1F33'
TEXT = '#E2F3FF'
MUTED = '#8FA9C2'
GREEN = '#34D399'
AMBER = '#FBBF24'
RED = '#FB7185'


class FleetSlot:
    """一块板的界面 + HDC + 视频流 + 输入/旋转管理。"""

    def __init__(self, app: 'FleetWindow', config: dict[str, Any], card: tk.Frame, canvas: tk.Canvas,
                 status_label: tk.Label, perf_label: tk.Label) -> None:
        self.app = app
        self.config = config
        self.node_id = str(config['nodeId'])
        self.role = str(config.get('role', ''))
        self.display_name = str(config.get('displayName', self.node_id))
        self.device_name = str(config.get('deviceName', ''))
        self.device_id = str(config.get('deviceId') or '')
        self.port = int(config['port'])
        self.hdc_kind = str(config.get('hdcKind', 'network'))
        self.card = card
        self.canvas = canvas
        self.status_label = status_label
        self.perf_label = perf_label
        self.connected = False
        self.ever_activated = False
        self.last_error = ''
        self.rotation = 0
        self.orientation_button: Optional[tk.Button] = None
        self.zoom_button: Optional[tk.Button] = None
        self.kind_label: Optional[tk.Label] = None
        self.preflight_error = ''
        self._offline_text: Optional[tuple[str, str]] = None
        self.canvas.bind('<Configure>', self._on_canvas_configure, add='+')
        if config.get('available', True) is False:
            self.preflight_error = str(config.get('error') or '未找到可用 HDC 目标')
        self.hdc_executor: Optional[HDCCommandExecutor] = None
        self.device_manager: Optional[DeviceManager] = None
        self.server_manager: Optional[ServerManager] = None
        self.device_controller: Optional[DeviceController] = None
        self.connection_manager: Optional[ConnectionManager] = None
        self.video_display: Optional[VideoDisplay] = None

    def build_components(self) -> None:
        """在主线程中创建视频/连接/触控组件；失败留到该格显示，不影响其他格。"""
        if not self.device_id:
            raise RuntimeError(self.preflight_error or '未找到可用 HDC 目标')
        self.hdc_executor = HDCCommandExecutor(device_sn=self.device_id)
        self.device_manager = DeviceManager(self.hdc_executor)
        self.device_manager.devices = [DeviceInfo(sn=self.device_id, model=self.device_name or 'RoboPi', manufacturer='default')]
        if not self.device_manager.select_device(self.device_id):
            raise RuntimeError(f'无法选择 HDC 目标 {self.device_id}')
        self.device_manager.requested_port = self.port

        self.device_controller = DeviceController(self.hdc_executor)
        self.device_controller.bind_video_canvas(self.canvas)
        self.video_display = VideoDisplay(
            root=self.app.root,
            canvas=self.canvas,
            device_controller=self.device_controller,
            performance_label=self.perf_label,
        )
        self.connection_manager = ConnectionManager(
            device_manager=self.device_manager,
            hdc_executor=self.hdc_executor,
            on_frame_decoded=self.video_display.on_frame_decoded,
            on_state_changed=self._on_state_changed,
            debug=False,
        )
        self.video_display.connection_manager = self.connection_manager
        self.video_display.on_layout_changed = self._on_video_layout
        self.video_display.set_rotation(self.rotation)

    def _on_state_changed(self, state: str) -> None:
        self.app.schedule(self.app.apply_slot_state, self, state)

    def show_waiting(self, message: str = '等待连接...') -> None:
        self._offline_text = None
        if self.video_display:
            self.video_display.show_waiting_screen(message)

    def _show_offline(self, headline: str = '连接不上', detail: str = '') -> None:
        """黑屏 + 居中错误文字；仅影响本格，清空旧视频帧与状态控件。"""
        self._offline_text = (headline, detail)
        self._draw_offline()

    def _draw_offline(self) -> None:
        if self._offline_text is None:
            return
        headline, detail = self._offline_text
        self.canvas.delete('all')
        self.canvas.configure(bg='#02070d')
        w = self.canvas.winfo_width()
        h = self.canvas.winfo_height()
        if w <= 10 or h <= 10:
            w, h = 300, 480
        text = headline
        if detail:
            text += '\n' + detail
        self.canvas.create_text(w // 2, h // 2, text=text, fill=RED,
                                font=('Microsoft YaHei UI', 11, 'bold'),
                                width=max(120, w - 24), justify='center', anchor='center')

    def _on_canvas_configure(self, event=None) -> None:
        # 重新布局（横竖屏切换/窗口 resize）后让离线文字重新居中。
        if self._offline_text is not None:
            self._draw_offline()

    def _source_landscape(self) -> bool:
        """板端原始画面是否为横屏；首帧前优先用流配置，再保守按竖屏处理。"""
        dc = self.device_controller
        if dc is not None and dc.device_width > 0 and dc.device_height > 0:
            return dc.device_width > dc.device_height
        cm = self.connection_manager
        client = cm.get_video_client() if cm is not None else None
        cfg = getattr(client, 'config', None) if client is not None else None
        try:
            w, h = int(getattr(cfg, 'width', 0)), int(getattr(cfg, 'height', 0))
            if w > 0 and h > 0:
                return w > h
        except (TypeError, ValueError):
            pass
        return False

    def _display_is_landscape(self) -> bool:
        source_landscape = self._source_landscape()
        rotated = self.rotation in (90, 270)
        return (not source_landscape) if rotated else source_landscape

    def _update_orientation_button(self) -> None:
        if self.orientation_button is not None:
            self.orientation_button.configure(text=('转竖屏' if self._display_is_landscape() else '转横屏'))

    def set_display_landscape(self, landscape: bool) -> None:
        """让当前格显示成横屏或竖屏（相对原始流方向自动选择是否旋转 90°）。"""
        source_landscape = self._source_landscape()
        self.set_rotation(90 if source_landscape != landscape else 0)

    def toggle_display_orientation(self) -> None:
        self.set_display_landscape(not self._display_is_landscape())

    def _on_video_layout(self, width: int, height: int, rotation: int) -> None:
        # VideoDisplay calls this on the Tk main thread when frame size/layout changes.
        self._update_orientation_button()
        self.app.schedule(self.app.refresh_layout_ui)

    def set_rotation(self, rotation: int) -> None:
        """仅客户端旋转画面 90°，不重启板子/不改 headless 分辨率；触控坐标同步变换。"""
        self.rotation = int(rotation) % 360
        if self.video_display:
            self.video_display.set_rotation(self.rotation)
        self._update_orientation_button()

    def connect_blocking(self) -> None:
        """在后台线程：安装/启动该板投屏服务 → 端口转发 → 建立视频流。"""
        dm = self.device_manager
        h = self.hdc_executor
        cm = self.connection_manager
        if dm is None or h is None or cm is None:
            raise RuntimeError('投屏组件未初始化')
        # 网络 HDC 会话可能因 HDC 服务重启/超时从 list targets 消失，但板子
        # ping/TCP 仍通。重试每个格子时，先自动 tconn 恢复这个网络目标。
        # 若 tconn 后仍未进入目标列表，直接报“尚未就绪”，不要继续走安装/启动
        # 服务的分支（因此前容易把 HDC 尚未就绪误报成“投屏服务启动失败或超时”）。
        if not self._ensure_hdc_target():
            raise RuntimeError(f'HDC 目标尚未就绪：{self.device_id}（请稍后重试）')
        # 重试前先断开旧连接/旧服务，释放本格自己的端口转发（不影响其他格）。
        cm.prepare_connection()
        port = dm.get_port_forwarding()
        if port < 0:
            raise RuntimeError(dm.last_error or '无法获取可用端口')

        sm = ServerManager('default', h)
        cm.set_server_manager(sm)
        if not dm.check_server_installed(sm):
            if not dm.install_server(sm):
                raise RuntimeError('服务端安装失败')
        if dm.check_server_running(sm):
            dm.stop_server(sm)
            # 若旧服务卡死（例如无响应/被暂停），普通 TERM 无法杀掉，
            # 它还占着端口会让新服务 bind 失败；只对本板强制清理。
            self._force_kill_servers()
        if not dm.start_server(sm, port):
            raise RuntimeError('投屏服务启动失败或超时')
        if not dm.setup_port_forwarding(port, port):
            raise RuntimeError(dm.last_error or f'端口转发 tcp:{port} 失败')
        if not cm.connect(port):
            raise RuntimeError(cm.last_error or f'无法连接视频流 127.0.0.1:{port}')

    def _mark_network_badge(self) -> None:
        self.hdc_kind = 'network'
        if self.kind_label is not None:
            self.kind_label.configure(text='NET')

    def _mark_network_target(self) -> None:
        # Tk 控件只在主线程更新；后台线程通过 app.schedule 回到主线程。
        app = getattr(self, 'app', None)
        if app is not None and hasattr(app, 'schedule'):
            app.schedule(self._mark_network_badge)
        else:
            self._mark_network_badge()

    def _targets_include_device(self, h: HDCCommandExecutor, attempts: int = 1) -> bool:
        for attempt in range(attempts):
            result = h.execute(['list', 'targets'], need_sn=False, timeout=5)
            text = (result.get('stdout') or '') + '\n' + (result.get('stderr') or '')
            if self.device_id in text:
                return True
            if attempt + 1 < attempts:
                time.sleep(0.3)
        return False

    def _ensure_hdc_target(self) -> bool:
        """确认本格 HDC 目标在此刻的 list targets 中；网络板缺失时自动 tconn。

        返回 True 才继续安装/启动/连接投屏服务。启动器在本工具窗口打开之后
        才恢复 HDC 目标（例如设备重启后）是常见情况：tconn 可能返回成功但
        目标列表还没刷新，这时返回 False，让上层报清楚的“尚未就绪”，并在
        全部格子都未连接时由 _auto_retry_tick 稍后重试。
        """
        h = self.hdc_executor
        if h is None:
            return False
        try:
            if self._targets_include_device(h, attempts=1):
                if ':' in self.device_id:
                    self._mark_network_target()
                return True
            if ':' not in self.device_id:
                # USB 目标不在列表（线拔了/未授权/重启中）：不能 tconn。
                print_log(LogLevel.WARN, '五机同屏', f'{self.node_id} USB HDC 目标 {self.device_id} 不在列表')
                return False
            host, port_text = self.device_id.rsplit(':', 1)
            port = int(port_text)
            try:
                with socket.create_connection((host, port), timeout=0.7):
                    pass
            except OSError as exc:
                print_log(LogLevel.INFO, '五机同屏',
                          f'{self.node_id} {self.device_id} 不在 HDC 目标列表，TCP {port} 不可达，跳过自动 tconn: {exc}')
                return False
            print_log(LogLevel.INFO, '五机同屏',
                      f'{self.node_id} {self.device_id} 不在 HDC 目标列表但 TCP {port} 可达；自动 tconn 重连…')
            result = h.execute(['tconn', self.device_id], need_sn=False, timeout=6)
            msg = ((result.get('stdout') or '') + ' ' + (result.get('stderr') or '')).strip().replace('\n', ' ')
            print_log(LogLevel.INFO, '五机同屏',
                      f'{self.node_id} tconn {self.device_id}: success={result.get("success")} {msg[:200]}')
            if not self._targets_include_device(h, attempts=8):
                print_log(LogLevel.WARN, '五机同屏',
                          f'{self.node_id} 自动 tconn 后仍不在 HDC 目标列表（设备 HDC 可能仍在启动）')
                return False
            self._mark_network_target()
            print_log(LogLevel.INFO, '五机同屏', f'{self.node_id} 自动 tconn 成功，已进入 HDC 目标列表')
            return True
        except Exception as exc:
            print_log(LogLevel.WARN, '五机同屏', f'{self.node_id} HDC 目标检查/自动 tconn 异常: {exc}')
            return False

    def _force_kill_servers(self) -> None:
        h = self.hdc_executor
        if h is None:
            return
        try:
            result = h.execute(['shell', 'pidof', 'ohscrcpy_server'])
            pids = [p for p in str(result.get('stdout', '')).split() if p.isdigit()]
            if pids:
                print_log(LogLevel.WARN, '五机同屏', f'{self.node_id} 强制结束无响应旧投屏服务 PID={",".join(pids)}')
                h.execute(['shell', 'kill', '-9', *pids])
                time.sleep(0.25)
        except Exception as exc:
            print_log(LogLevel.WARN, '五机同屏', f'{self.node_id} 强制清理旧服务异常: {exc}')

    def activate(self) -> None:
        if self.connected:
            return
        self._offline_text = None
        self.connected = True
        self.last_error = ''
        cm = self.connection_manager
        dc = self.device_controller
        vd = self.video_display
        if cm is None or dc is None or vd is None:
            return
        client = cm.get_video_client()
        control = client.control if (client is not None and client.control_advertised) else None
        dc.set_control_channel(control)
        dc.set_input_enabled(True)
        self.status_label.configure(text=f'已连接 · {self.device_id}', fg=GREEN)
        vd.start()
        self.ever_activated = True

    def mark_disconnected(self, headline: str = '连接不上', detail: str = '') -> None:
        self.connected = False
        if self.device_controller:
            self.device_controller.set_input_enabled(False)
        if self.video_display:
            self.video_display.reset()
        self._show_offline(headline, detail)
        self.status_label.configure(text=(headline + (f' · {detail}' if detail else '')), fg=RED)
        self.perf_label.configure(text='FPS: —')
        self.app.update_summary()

    def mark_error(self, message: str) -> None:
        self.connected = False
        self.last_error = message
        if self.device_controller:
            self.device_controller.set_input_enabled(False)
        if self.video_display:
            self.video_display.reset()
        self._show_offline('连接不上', message)
        short = message.replace('\n', ' ').strip()
        if len(short) > 44:
            short = short[:41] + '…'
        self.status_label.configure(text=('连接不上 · ' + short) if short else '连接不上', fg=RED)
        self.perf_label.configure(text='FPS: —')
        self.app.update_summary()

    def shutdown(self) -> None:
        if self.video_display:
            try:
                self.video_display.stop()
            except Exception:
                pass
        if self.device_controller:
            try:
                self.device_controller.close()
            except Exception:
                pass
        if self.connection_manager:
            try:
                self.connection_manager.disconnect()
            except Exception as exc:
                print_log(LogLevel.WARN, '五机同屏', f'{self.node_id} 断开清理异常: {exc}')


class FleetWindow:
    """一个窗口内的 5 块板五宫格视图（每格独立连接，支持横竖屏切换）。"""

    def __init__(self, config: dict[str, Any]) -> None:
        self.config = config
        devices = list(config.get('devices') or [])
        self.root = tk.Tk()
        self._base_title = 'DroneRescue · 五机统一投屏  |  drone_01–drone_05'
        self.root.title(self._base_title)
        self.root.configure(bg=BG)
        screen_w = self.root.winfo_screenwidth()
        screen_h = self.root.winfo_screenheight()
        self.width = min(1680, max(1280, screen_w - 40))
        self.height = min(980, max(860, screen_h - 110))
        x = max(0, (screen_w - self.width) // 2)
        y = max(0, (screen_h - self.height) // 2 - 10)
        self.root.geometry(f'{self.width}x{self.height}+{x}+{y}')
        self.root.minsize(1280, 820)
        self._closing = False
        self._active_nodes: set[str] = set()
        self._workers: list[threading.Thread] = []
        self.slots: list[FleetSlot] = []
        self.grid_frame: Optional[tk.Frame] = None
        self.cols = 0
        self.rows = 0
        self._layout_key: Any = None
        self.large_slot: Optional[FleetSlot] = None

        self._build_header()
        self._build_grid(devices)
        self._build_footer()
        self.root.protocol('WM_DELETE_WINDOW', self._on_closing)
        self.root.bind('<F11>', self._toggle_fullscreen)
        self.root.bind('<Escape>', self._on_escape)
        self.root.bind('<F5>', lambda e: self.retry_failed())
        self.root.update_idletasks()
        for slot in self.slots:
            if not slot.preflight_error:
                slot.show_waiting('等待连接…')

    def _build_header(self) -> None:
        bar = tk.Frame(self.root, bg='#071827', height=52)
        bar.pack(fill=tk.X, side=tk.TOP)
        bar.pack_propagate(False)
        tk.Label(bar, text='DroneRescue  ·  五机统一投屏', font=('Microsoft YaHei UI', 15, 'bold'),
                 fg='#38BDF8', bg='#071827').pack(side=tk.LEFT, padx=(16, 10))
        tk.Label(bar, text='drone_01  —  drone_05', font=('Consolas', 10), fg=MUTED,
                 bg='#071827').pack(side=tk.LEFT)
        self.summary_label = tk.Label(bar, text='已连接 0/5', font=('Microsoft YaHei UI', 10, 'bold'),
                                      fg=MUTED, bg='#071827')
        self.summary_label.pack(side=tk.RIGHT, padx=(4, 14))
        btn_style = dict(font=('Microsoft YaHei UI', 9), bg='#163956', fg='#BAE6FD',
                         activebackground='#245A80', activeforeground=TEXT, relief='flat',
                         bd=0, padx=9, pady=3, cursor='hand2')
        self.orientation_button = tk.Button(bar, text='全部转横屏', command=self.toggle_all_orientation, **btn_style)
        self.orientation_button.pack(side=tk.RIGHT, padx=4)
        self.retry_button = tk.Button(bar, text='重试失败设备', command=self.retry_failed, **btn_style)
        self.retry_button.pack(side=tk.RIGHT, padx=4)
        tk.Label(bar, text='点标题/大屏放大 · Esc 返回 · F11 全屏 · F5 重试', font=('Microsoft YaHei UI', 9),
                 fg=MUTED, bg='#071827').pack(side=tk.RIGHT, padx=10)

    def _build_grid(self, devices: list[dict[str, Any]]) -> None:
        title = tk.Frame(self.root, bg=BG)
        title.pack(fill=tk.BOTH, expand=True, padx=8, pady=(8, 0))
        self.grid_frame = title

        for index, cfg in enumerate(devices):
            accent = ROLE_ACCENTS.get(str(cfg.get('role', '')), '#38BDF8')
            card = tk.Frame(title, bg=PANEL, highlightbackground=accent, highlightcolor=accent,
                            highlightthickness=1, bd=0)

            header = tk.Frame(card, bg=PANEL, height=46)
            header.pack(fill=tk.X, side=tk.TOP, padx=2, pady=(4, 0))
            header.pack_propagate(False)
            tk.Frame(header, bg=accent, width=4).pack(side=tk.LEFT, fill=tk.Y, padx=(5, 7), pady=5)
            node_label = tk.Label(header, text=str(cfg.get('nodeId', '')), font=('Consolas', 12, 'bold'),
                                  fg=accent, bg=PANEL)
            node_label.pack(side=tk.LEFT)
            kind = 'USB' if cfg.get('hdcKind') == 'usb' else ('OFF' if cfg.get('hdcKind') == 'offline' else 'NET')
            kind_label = tk.Label(header, text=kind, font=('Consolas', 8, 'bold'), fg='#061321', bg=accent,
                                  padx=4, pady=1)
            kind_label.pack(side=tk.RIGHT, padx=(2, 5))
            # 两行紧凑显示角色与设备名，给“大屏”按钮让出 5 列模式下的横向空间。
            info_label = tk.Label(header, text=f"{cfg.get('displayName', '')}\n{cfg.get('deviceName', '')}",
                                  font=('Microsoft YaHei UI', 8), fg=TEXT, bg=PANEL, justify='left', anchor='w')
            info_label.pack(side=tk.LEFT, padx=(6, 2))

            canvas = tk.Canvas(card, bg='#02070d', highlightthickness=0, bd=0, width=300, height=480)
            canvas.pack(fill=tk.BOTH, expand=True, side=tk.TOP, padx=3, pady=2)

            footer = tk.Frame(card, bg='#071827', height=26)
            footer.pack(fill=tk.X, side=tk.BOTTOM, padx=2)
            footer.pack_propagate(False)
            status = tk.Label(footer, text='等待连接…', font=('Microsoft YaHei UI', 8), fg=MUTED,
                              bg='#071827', anchor='w')
            status.pack(side=tk.LEFT, fill=tk.X, expand=True, padx=(6, 0))
            perf = tk.Label(footer, text='FPS: —', font=('Consolas', 8), fg=MUTED, bg='#071827', anchor='e')
            perf.pack(side=tk.RIGHT, padx=(3, 6))

            slot = FleetSlot(self, cfg, card, canvas, status, perf)
            self.slots.append(slot)
            slot.kind_label = kind_label
            btn = tk.Button(header, text=('竖屏' if slot.rotation else '横屏'),
                            font=('Microsoft YaHei UI', 8), bg='#163956', fg='#BAE6FD',
                            activebackground='#245A80', activeforeground=TEXT, relief='flat', bd=0,
                            padx=4, pady=1, cursor='hand2',
                            command=lambda s=slot: self.toggle_slot_orientation(s))
            btn.pack(side=tk.RIGHT, padx=(2, 2))
            slot.orientation_button = btn
            slot._update_orientation_button()
            zoom_btn = tk.Button(header, text='大屏',
                                 font=('Microsoft YaHei UI', 8), bg='#163956', fg='#BAE6FD',
                                 activebackground='#245A80', activeforeground=TEXT, relief='flat', bd=0,
                                 padx=4, pady=1, cursor='hand2',
                                 command=lambda s=slot: self.toggle_large_view(s))
            zoom_btn.pack(side=tk.RIGHT, padx=(2, 2))
            slot.zoom_button = zoom_btn
            # 点击格子标题/角色名也能“选中放大”（不会占用画面点击，画面点击仍是真实触控）。
            for clickable in (header, node_label, info_label):
                clickable.configure(cursor='hand2')
                clickable.bind('<Button-1>', lambda event, s=slot: self.toggle_large_view(s))
            try:
                slot.build_components()
            except Exception as exc:
                slot.preflight_error = slot.preflight_error or str(exc)
                slot.mark_error(slot.preflight_error)
            # 画布的通用 <KeyPress> 会吞掉按键（并送给设备）；给 FleetWindow 的
            # Esc / F11 更具体的画布绑定，保证放大后按 Esc 能返回，而不是发给板子。
            slot.canvas.bind('<Escape>', self._on_escape)
            slot.canvas.bind('<F11>', self._toggle_fullscreen)

        self._layout_grid()

    def _layout_grid(self) -> None:
        """普通视图按实际方向选 5 列/3 列；大屏视图只把选中的一格铺满窗口。"""
        if self.grid_frame is None:
            return
        n = len(self.slots)
        if n == 0:
            return
        if self.large_slot is not None:
            cols, rows = 1, 1
            key = ('large', self.large_slot.node_id)
        else:
            cols, rows = self._grid_dimensions(n)
            key = ('grid', cols, rows)
        if key == self._layout_key:
            return
        # Clear old weights before applying new layout.
        for c in range(0, 8):
            self.grid_frame.grid_columnconfigure(c, weight=0, uniform='')
        for r in range(0, 4):
            self.grid_frame.grid_rowconfigure(r, weight=0, uniform='')
        for c in range(cols):
            self.grid_frame.grid_columnconfigure(c, weight=1, uniform='fleet')
        for r in range(rows):
            self.grid_frame.grid_rowconfigure(r, weight=1, uniform='fleet')
        if self.large_slot is not None:
            for slot in self.slots:
                if slot is self.large_slot:
                    slot.card.grid(row=0, column=0, sticky='nsew', padx=4, pady=4)
                else:
                    slot.card.grid_remove()
        else:
            for index, slot in enumerate(self.slots):
                slot.card.grid(row=index // cols, column=index % cols, sticky='nsew', padx=4, pady=4)
        self.cols, self.rows = cols, rows
        self._layout_key = key

    def _grid_dimensions(self, n: int) -> tuple[int, int]:
        # 以“实际显示方向”而不是 rotation==0 决定布局：源流本身可能是横屏
        # （例如用户/系统把某块板转成 1280x800），必须按显示方向排。
        all_portrait = all(not s._display_is_landscape() for s in self.slots)
        if n == 5:
            cols = 5 if (all_portrait and self.width >= 1500) else 3
        elif n == 4:
            cols = 4 if (all_portrait and self.width >= 1500) else 2
        elif n <= 3:
            cols = n
        else:
            cols = 3
        rows = max(1, math.ceil(n / cols))
        return cols, rows

    def _build_footer(self) -> None:
        bar = tk.Frame(self.root, bg='#071827', height=24)
        bar.pack(fill=tk.X, side=tk.BOTTOM)
        tk.Label(bar, text='真实设备投屏 · 单格可点击/拖动操作 · 板块掉线只影响本格（黑屏“连接不上”）· 关闭窗口结束本窗口启动的五个投屏服务',
                 font=('Microsoft YaHei UI', 8), fg=MUTED, bg='#071827').pack(side=tk.LEFT, padx=10)

    def schedule(self, fn, *args) -> None:
        if self._closing:
            return
        try:
            self.root.after(0, fn, *args)
        except Exception:
            pass

    def update_summary(self) -> None:
        n = sum(1 for s in self.slots if s.connected)
        total = len(self.slots)
        color = GREEN if n == total else (AMBER if n else MUTED)
        self.summary_label.configure(text=f'已连接 {n}/{total}', fg=color)

    def apply_slot_state(self, slot: FleetSlot, state: str) -> None:
        if self._closing:
            return
        if state == ConnectionState.CONNECTED:
            slot.activate()
        elif state == ConnectionState.CONNECTING:
            if not slot.connected:
                slot.status_label.configure(text='连接中…', fg=AMBER)
        elif state == ConnectionState.DISCONNECTED and slot.connected:
            slot.mark_disconnected('连接不上', '视频流中断')
        self.update_summary()

    # ---- per-slot independent workers ----
    def _start_slot_worker(self, slot: FleetSlot) -> None:
        if self._closing or slot.node_id in self._active_nodes:
            return
        if slot.connection_manager is None:
            slot.mark_error(slot.preflight_error or '投屏组件未初始化')
            return
        self._active_nodes.add(slot.node_id)
        slot.last_error = ''
        t = threading.Thread(target=self._connect_slot_worker, args=(slot,), daemon=True)
        self._workers.append(t)
        t.start()

    def _connect_slot_worker(self, slot: FleetSlot) -> None:
        self.schedule(self._set_connecting, slot)
        try:
            slot.connect_blocking()
            self.schedule(self._after_connect_ok, slot)
        except Exception as exc:
            message = str(exc).strip().splitlines()[0]
            print_log(LogLevel.ERROR, '五机同屏', f'{slot.node_id} 连接失败: {exc}')
            self.schedule(self._after_connect_error, slot, message)
        finally:
            self.schedule(self._slot_worker_done, slot)

    def _slot_worker_done(self, slot: FleetSlot) -> None:
        self._active_nodes.discard(slot.node_id)

    def _set_connecting(self, slot: FleetSlot) -> None:
        slot.last_error = ''
        slot.status_label.configure(text=f'连接中 · {slot.device_id}…', fg=AMBER)

    def _after_connect_ok(self, slot: FleetSlot) -> None:
        if self._closing:
            return
        if slot.connection_manager and slot.connection_manager.is_connected:
            slot.activate()
        self.update_summary()

    def _after_connect_error(self, slot: FleetSlot, message: str) -> None:
        if self._closing:
            return
        slot.mark_error(message)

    # ---- orientation ----
    def toggle_slot_orientation(self, slot: FleetSlot) -> None:
        slot.toggle_display_orientation()
        self._layout_grid()
        self._update_orientation_ui()

    def toggle_all_orientation(self) -> None:
        target_landscape = not all(s._display_is_landscape() for s in self.slots)
        for slot in self.slots:
            slot.set_display_landscape(target_landscape)
        self._layout_grid()
        self._update_orientation_ui()

    def _update_orientation_ui(self) -> None:
        all_landscape = all(s._display_is_landscape() for s in self.slots)
        self.orientation_button.configure(text=('全部转竖屏' if all_landscape else '全部转横屏'))

    # ---- single-tile large view ----
    def _update_zoom_buttons(self) -> None:
        for slot in self.slots:
            if slot.zoom_button is not None:
                slot.zoom_button.configure(text=('返回' if self.large_slot is slot else '大屏'))

    def enter_large_view(self, slot: FleetSlot) -> None:
        """把选中的那一格铺满五宫格窗口，仍使用原来的 canvas 与触控控制器。"""
        if self.large_slot is slot:
            return
        self.large_slot = slot
        self._update_zoom_buttons()
        self._layout_grid()
        self._update_orientation_ui()
        self.root.title(f'DroneRescue · 大屏 {slot.node_id}  |  点“返回”或按 Esc 回五宫格')
        try:
            slot.canvas.focus_set()
        except Exception:
            pass

    def exit_large_view(self) -> None:
        if self.large_slot is None:
            return
        self.large_slot = None
        self._update_zoom_buttons()
        self._layout_grid()
        self._update_orientation_ui()
        self.root.title(self._base_title)

    def toggle_large_view(self, slot: FleetSlot) -> None:
        if self.large_slot is slot:
            self.exit_large_view()
        else:
            self.enter_large_view(slot)

    def refresh_layout_ui(self) -> None:
        if self._closing:
            return
        self._layout_grid()
        self._update_orientation_ui()

    # ---- retry ----
    def retry_failed(self, event=None) -> None:
        if self._closing:
            return
        for slot in self.slots:
            if slot.connected or slot.node_id in self._active_nodes:
                continue
            if not slot.device_id or slot.connection_manager is None:
                continue
            slot.preflight_error = ''
            slot.last_error = ''
            slot.mark_disconnected('等待重试…')
            self._start_slot_worker(slot)
        self.update_summary()

    def _start(self) -> None:
        self.update_summary()
        self._layout_grid()
        self._update_orientation_ui()
        for slot in self.slots:
            if slot.preflight_error:
                # Preflight failure stays local to this slot.  Do not try to bring it
                # up until user retries (a missing board might be plugged in later).
                slot.mark_error(slot.preflight_error)
                continue
            self._start_slot_worker(slot)

    # ---- no-frame watchdog (resolution-change/server reset must not freeze silently) ----
    def _watchdog_tick(self) -> None:
        if self._closing:
            return
        now = time.monotonic()
        for slot in self.slots:
            if not slot.connected or slot.video_display is None:
                continue
            if now - slot.video_display.last_frame_time > 8.0:
                print_log(LogLevel.WARN, '五机同屏', f'{slot.node_id} 超过 8 秒没有新帧，本格标记连接不上')
                slot.mark_disconnected('连接不上', '视频流超时（请点击重试）')
        try:
            self.root.after(1500, self._watchdog_tick)
        except Exception:
            pass

    # ---- all-tiles-failed auto retry (devices still booting after a reboot, etc.) ----
    def _auto_retry_tick(self) -> None:
        if self._closing:
            return
        try:
            if not self._active_nodes and not any(s.connected for s in self.slots):
                failed = [s for s in self.slots
                          if s.device_id and s.connection_manager is not None and not s.connected]
                if failed:
                    print_log(LogLevel.INFO, '五机同屏',
                              f'当前没有已连接格子，自动重试 {len(failed)} 格（HDC 目标可能还在启动）…')
                    for slot in failed:
                        slot.preflight_error = ''
                        slot.last_error = ''
                        self._start_slot_worker(slot)
        finally:
            try:
                self.root.after(10000, self._auto_retry_tick)
            except Exception:
                pass

    def _toggle_fullscreen(self, event=None) -> str:
        cur = bool(self.root.attributes('-fullscreen'))
        self.root.attributes('-fullscreen', not cur)
        return 'break'

    def _exit_fullscreen(self, event=None) -> None:
        if self.root.attributes('-fullscreen'):
            self.root.attributes('-fullscreen', False)

    def _on_escape(self, event=None) -> str:
        if self.large_slot is not None:
            self.exit_large_view()
            return 'break'
        self._exit_fullscreen(event)
        return 'break'

    def _on_closing(self) -> None:
        if self._closing:
            return
        self._closing = True
        try:
            self.root.withdraw()
        except Exception:
            pass
        for slot in self.slots:
            slot.shutdown()
        try:
            self.root.destroy()
        except Exception:
            pass

    def run(self) -> None:
        self.root.after(200, self._start)
        self.root.after(1800, self._watchdog_tick)
        self.root.after(10000, self._auto_retry_tick)
        self.root.mainloop()


__all__ = ['FleetSlot', 'FleetWindow']
