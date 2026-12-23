# AI 在线模式配置说明（M1 `server/aiAgent.js`）

> 更新时间：2026-12-23 12:24（Asia/Shanghai）
> 结论先说：**在线模式需要电脑能访问一个 OpenAI 兼容的 `/chat/completions` 接口，并配置接口 URL、API Key 和模型名；当前电脑没有配置任何 LLM 凭据，也没有本地大模型服务在运行，所以现在只能运行离线 `rule_fallback`。** 给齐下面 3 个配置（以及网络）即可在线实测，不需要改五块板或重新打包 HAP。

## 1. 需要什么

| 配置 | 是否必需 | 说明 |
|---|---|---|
| `LLM_API_URL` | 必需 | **完整的** OpenAI 兼容 chat completions 接口地址，不是 base URL。M1 直接 `fetch(cfg.url)`，不会自动拼 `/v1/chat/completions`。 |
| `LLM_API_KEY` | 必需 | 服务商 API Key。只在 PC 服务端进程环境里使用，不写入板端、不写进仓库、不发到设备。 |
| `LLM_MODEL` | 建议配置 | 未配置时默认 `gpt-4o-mini`。只有名称为空才用默认；若你的服务商没有该模型，必须改填实际可用的模型名。 |
| 外网可达 | 必需 | PC 可直接访问该 HTTPS 接口；如使用代理，需确保 Node `fetch` 能走通。 |
| 响应速度 <3 秒 | 必需（当前实现） | `LLM_TIMEOUT_MS=3000`；单次请求（规划或报告）超过 3 秒即中止并自动降级离线规则，不会阻塞主流程。 |

示例（仅示例，实际以你的服务商账号与文档为准）：

```powershell
# DeepSeek 示例（OpenAI 兼容）
$env:LLM_API_URL = 'https://api.deepseek.com/chat/completions'
$env:LLM_MODEL   = 'deepseek-chat'
$env:LLM_API_KEY = '你的-key'   # 不要把真实 key 写进脚本/仓库/截图

# 或 OpenAI 示例
# $env:LLM_API_URL = 'https://api.openai.com/v1/chat/completions'
# $env:LLM_MODEL   = 'gpt-4o-mini'
```

> 不要用只看 `base URL` 的服务方式（如只写 `https://api.deepseek.com` 或 `https://api.openai.com/v1`）；当前 M1 要求的是完整 `/chat/completions` 地址。

## 2. 请求与响应契约（M1 实际实现）

- 请求：`POST $LLM_API_URL`，`Content-Type: application/json`、`Authorization: Bearer $LLM_API_KEY`；body 为 `{model, messages, temperature:0.2, stream:false}`。
- 响应必须是 OpenAI 兼容格式：`choices[0].message.content` 为字符串，且该字符串能被解析为 M1 提示词要求的 **JSON 对象**（不带 Markdown 围栏时最稳）。
  - 规划阶段 JSON：`summary`、`taskReasons`（5 个 nodeId 的理由）、`priorities`（`high/normal/standby` 等）。
  - 报告阶段 JSON：`aiSummary`、`recommendations` 数组。
  - 若返回不在合法 JSON/缺少内容，M1 会降级离线规则并在 `fallbackReason` 中说明（`llm_invalid_json`/`llm_empty_result`/`llm_timeout`/`llm_error`）。
- **AI 只提供摘要/理由/建议，不改固定分工、坐标、安全护栏**；实际任务分发仍由 M1 规则与协议决定。
- 超时、HTTP 错误、网络异常都会自动回退到 `rule_fallback` 模板，主流程仍能完成。

## 3. 启动方式（PowerShell）

1. 先停止当前占用 8080 的 `node server.js`（否则新进程端口冲突）。
2. 在**同一个** PowerShell 进程里配置环境变量并启动：

```powershell
cd F:\work\OpenHarmony\20261223\DroneRescue\DroneRescue\server
$env:LLM_API_URL = 'https://api.deepseek.com/chat/completions'
$env:LLM_MODEL   = 'deepseek-chat'
$secureKey = Read-Host 'LLM API Key' -AsSecureString
$env:LLM_API_KEY = [System.Net.NetworkCredential]::new('', $secureKey).Password
node server.js
```

3. 另开终端检查健康状态，`aiConfigured` 应为 `true`：

```powershell
(Invoke-RestMethod http://127.0.0.1:8080/api/health) | Select-Object ok, aiConfigured, wsUrl, onlineCount
```

4. 大屏勾选“启用 AI 智能体调度”，触发灾情。成功时服务端日志/大屏 badge 显示 `AI 模式: llm`（或在线模式对应标志），报告 `mode`/`engine` 为 `llm` 并带 `model`/`latencyMs`；若超时/接口错误，会显示离线 `rule_fallback` 与 `fallbackReason`，这是预期降级不是崩溃。

> 注意：环境变量只在当前 shell 生效。关闭该 shell 后重启会回到无 Key 的离线模式；不要把 key 写入 `.env.example`、文档或源码。M1 当前**不自动读取 `.env` 文件**，必须在启动进程的环境里设置。

## 4. 当前本机核实结果（12:24）

- 当前进程环境里 `LLM_API_URL` / `LLM_API_KEY` / `LLM_MODEL` 均未设置（只检查变量名，不输出敏感值）。
- 本机没有 `ollama`/`lmstudio` 可执行文件或本地常见模型端口在监听；没有可用的本地大模型可直接借用。
- 因此当前 `health.aiConfigured=false`，12:18–12:19 的真实五板流程仍是离线 `rule_fallback`；**在线 LLM 仍未做真实外呼验证**。需要用户提供一个可用 Key/URL/模型后才能切在线模式并留下 `mode=llm` 的实测记录。
