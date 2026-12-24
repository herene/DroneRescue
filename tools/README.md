# tools

本目录存放项目配套的 PC 端工具工程。

| 目录 | 用途 | 入口 |
|---|---|---|
| `oh-scrcpy-tool/` | 五机统一投屏（五宫格）工具：在同一 Tk 窗口查看/操作五块真机，支持一键启动、自动 HDC 映射、大屏与重试 | [FIVE_GRID.md](./oh-scrcpy-tool/FIVE_GRID.md) |

五机统一投屏的 `devices.json`、启动脚本、客户端/服务端源码、测试与设备端二进制都在 `oh-scrcpy-tool/` 内；首次运行需按说明创建 `.venv` 并安装 `requirements.txt`。`scripts/` 是模型服务、部署与回归脚本；`tools/` 是 PC 端辅助展示工具，二者不同。
