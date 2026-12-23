/**
 * DroneRescue v0.3.0 —— 本地 Qwen 顾问接入开关与真实规格（仅 03 transport）。
 *
 * 本轮分板（lead 确认的硬边界）：
 *   A / 01 search     → 只接 YOLO 视觉，不注入/预热 Qwen，不向 19092 发请求（规则兜底）
 *   B / 02 scout      → 只接 DINO 视觉，不注入/预热 Qwen，不向 19092 发请求（规则兜底）
 *   C / 03 transport  → 唯一接 Qwen 文本顾问的角色
 *   04 relay / 05 coordinate → 不加载任何模型，永不发请求
 * RoleAdvisor/LocalModelRuntime 对 01–03 的 isAiCapableRole 允许范围仍是上界，不因本版收紧而放宽；
 * 本 bootstrap 与 QwenLocalModelBackend 都把 Qwen 收紧到 role === 'transport'。
 *
 * 用法（生产 TaskSimulator，仅默认 roleAdvisor 单例）：
 *   applyLocalAdvisorForRole(roleAdvisor, role, { transport: new OhosModelHttpTransport() });
 *   prewarmLocalAdvisor(roleAdvisor, role);   // 仅 transport 通过 /health 校验后异步预热，不阻塞任务定时器
 *
 * 安全边界：
 * - LOCAL_MODELS_ENABLED=false 时完全保持 v0.2 默认：ReservedLocalModelBackend + 空 spec → 永远 rule_fallback；
 * - 即使开启，只有 transport 角色会被注入；load 还会 GET C 服务 /health 校验 ok/ready/provider/model
 *   与真实 Qwen3-0.6B-Q8_0 规格；服务不可达/超时/忙/输出非法时，RoleAdvisor 仍走现有 2500ms 超时 +
 *   规则兜底，阈值/策略一字不改；
 * - 01/02 没有 Qwen backend，不会发 19092 请求；04/05 同样永不发。
 *
 * 本文件不 import @kit.*；真实 HTTP transport 由调用方注入（platform/OhosModelHttpTransport.ets）。
 */
import {
  LocalModelSpec,
  NodeRole,
  cloneLocalModelSpec,
  createReservedLocalModelSpec
} from './AiTypes';
import { RoleAdvisor } from './RoleAdvisor';
import { ReservedLocalModelBackend } from './LocalModelRuntime';
import { ModelHttpTransport } from './ModelHttpTransport';
import {
  QWEN_SPEC_MODEL_ID,
  QWEN_SPEC_MODEL_VERSION,
  QWEN_SPEC_QUANTIZATION,
  QWEN_SPEC_PATH,
  QWEN_SPEC_SHA256,
  QwenLocalModelBackend,
  QwenServiceConfig,
  createDefaultQwenServiceConfig
} from './QwenLocalModelBackend';

/**
 * 明显总开关：设为 false 恢复 v0.2 默认（不注入 Qwen backend / 真实 spec，规则兜底）；
 * 为 true 时仍需 role === 'transport' 且 load 的 /health 校验通过才会真正进入模型生成。
 * 2026-12-23：model-services 已在 A/B/C 部署三套服务，C 的 Qwen3-0.6B-Q8_0 服务在线。
 */
export const LOCAL_MODELS_ENABLED: boolean = true;

/** 本版唯一允许 Qwen 的角色（03 transport）。 */
export const LOCAL_QWEN_ALLOWED_ROLE: NodeRole = 'transport';

export function isQwenAllowedRole(role: string): boolean {
  return role === 'transport';
}

/** 与 C 服务实际 llama-completion 参数一致：-c 4096 -t 2 -tb 2 -ngl 0 --temp 0。 */
export const LOCAL_QWEN_CONTEXT_SIZE: number = 4096;
export const LOCAL_QWEN_THREADS: number = 2;
/** 与 C 服务 max_tokens 硬上限一致，足够容纳严格 JSON 输出；服务端会再钳制。 */
export const LOCAL_QWEN_MAX_OUTPUT_TOKENS: number = 256;
export const LOCAL_QWEN_PROMPT_VERSION: string = 'ai-advisor-v1';

/**
 * 真实 Qwen3-0.6B-Q8_0.gguf 规格：路径/哈希来自 C 板实测（权重 639,446,688 B，
 * SHA-256 9465e63a...bb031）；modelId 与服务 /health、/api/ask 的 model 字段一致（带扩展名）。
 * 不是占位，也没有把模型写成 3.5-0.8B。
 */
export function createLocalQwenModelSpec(): LocalModelSpec {
  return {
    modelId: QWEN_SPEC_MODEL_ID,
    modelVersion: QWEN_SPEC_MODEL_VERSION,
    format: 'gguf',
    quantization: QWEN_SPEC_QUANTIZATION,
    path: QWEN_SPEC_PATH,
    expectedSha256: QWEN_SPEC_SHA256,
    contextSize: LOCAL_QWEN_CONTEXT_SIZE,
    threads: LOCAL_QWEN_THREADS,
    maxOutputTokens: LOCAL_QWEN_MAX_OUTPUT_TOKENS,
    promptVersion: LOCAL_QWEN_PROMPT_VERSION
  };
}

export function cloneLocalQwenModelSpec(): LocalModelSpec {
  return cloneLocalModelSpec(createLocalQwenModelSpec());
}

export interface LocalAdvisorInstallOptions {
  /** 覆盖 LOCAL_MODELS_ENABLED（仅测试/显式回退使用）。 */
  enabled?: boolean;
  /** 真实 HTTP 由 OpenHarmony transport 注入；缺省时不安装，保持 v0.2 规则兜底。 */
  transport?: ModelHttpTransport;
  serviceConfig?: QwenServiceConfig;
}

/**
 * 把真实 Qwen backend + spec 注入 RoleAdvisor。返回是否已安装。
 * - 仅 role === 'transport'（03）会被注入；01/02/04/05 一律返回 false 且不修改 advisor；
 * - 关闭开关/无 transport/异常：不修改 advisor，保持原 v0.2 默认；
 * - 成功：后续 RoleAdvisor 仍按角色懒加载、单飞、2500ms 超时、严格校验与规则兜底。
 */
export function installLocalAdvisor(advisor: RoleAdvisor, role: NodeRole,
  options?: LocalAdvisorInstallOptions): boolean {
  if (advisor === undefined || advisor === null || !isQwenAllowedRole(role)) {
    return false;
  }
  const enabled: boolean = options !== undefined && options.enabled !== undefined
    ? options.enabled : LOCAL_MODELS_ENABLED;
  if (!enabled) {
    return false;
  }
  const transport: ModelHttpTransport | undefined = options !== undefined ? options.transport : undefined;
  if (transport === undefined || transport === null) {
    return false;
  }
  const config: QwenServiceConfig = options !== undefined && options.serviceConfig !== undefined
    ? options.serviceConfig : createDefaultQwenServiceConfig();
  try {
    advisor.setModelSpec(createLocalQwenModelSpec());
    advisor.setBackend(new QwenLocalModelBackend(transport, config));
    return true;
  } catch (err) {
    return false;
  }
}

/**
 * 恢复 v0.2 默认 Reserved backend + 空 spec（幂等）。用于切离 transport 角色/关闭开关时立即断开 Qwen：
 * 之后该 advisor 的任何请求都只会得到 LOCAL_MODEL_RUNTIME_NOT_INTEGRATED → 规则兜底，不会发 HTTP。
 */
export function restoreReservedLocalAdvisor(advisor: RoleAdvisor): void {
  if (advisor === undefined || advisor === null) {
    return;
  }
  try {
    const runtime = advisor.getRuntime();
    if (runtime.isReservedBackend() && runtime.getSpec().modelId === '') {
      return;
    }
    advisor.setModelSpec(createReservedLocalModelSpec());
    advisor.setBackend(new ReservedLocalModelBackend());
  } catch (err) {
    // 回退到预留后端失败也不会抛出到任务主流程。
  }
}

/**
 * 按当前角色同步 Qwen 注入（TaskSimulator 角色初始化/切换时调用）：
 *   transport → enabled + transport 存在时注入并返回 true；
 *   其他角色/关闭开关/无 transport → 恢复 Reserved backend 并返回 false。
 * 这样 01/02 永远不持有 Qwen backend，绝不会向 19092 发请求。
 */
export function applyLocalAdvisorForRole(advisor: RoleAdvisor, role: NodeRole,
  options?: LocalAdvisorInstallOptions): boolean {
  if (advisor === undefined || advisor === null) {
    return false;
  }
  const enabled: boolean = options !== undefined && options.enabled !== undefined
    ? options.enabled : LOCAL_MODELS_ENABLED;
  const transport: ModelHttpTransport | undefined = options !== undefined ? options.transport : undefined;
  if (!enabled || !isQwenAllowedRole(role) || transport === undefined || transport === null) {
    restoreReservedLocalAdvisor(advisor);
    return false;
  }
  return installLocalAdvisor(advisor, role, options);
}

/**
 * 异步预热/健康校验（不阻塞任务定时器）：仅 03 transport；01/02/04/05 与默认预留后端直接返回 false 且不发请求。
 * 失败不抛出（RoleAdvisor 的 load 失败仍会安全回退规则）。
 */
export function prewarmLocalAdvisor(advisor: RoleAdvisor, role: NodeRole): Promise<boolean> {
  if (advisor === undefined || advisor === null || !isQwenAllowedRole(role)) {
    return Promise.resolve(false);
  }
  try {
    const runtime = advisor.getRuntime();
    if (runtime.isReservedBackend()) {
      return Promise.resolve(false);
    }
    // 注意：保持普通 function 导出（非 export async function），兼容 v0.2 影子测试的声明识别。
    return runtime.load(role).then((): boolean => {
      return true;
    }).catch((): boolean => {
      return false;
    });
  } catch (err) {
    return Promise.resolve(false);
  }
}
