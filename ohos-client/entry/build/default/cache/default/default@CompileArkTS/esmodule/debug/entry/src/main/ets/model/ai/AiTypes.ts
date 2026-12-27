/**
 * DroneRescue v0.2.0 —— RoboPi 本地 AI 研判：公共类型与纯展示标签。
 *
 * 诚实边界：
 * - 本模块只有“接口预留 + 规则兜底”。真实的 Qwen/GGUF 本地推理没有接入 HAP；
 * - 规则模板生成的内容永远标 rule_fallback，不冒充模型输出；
 * - 04 relay / 05 coordinate 不加载模型，不产生 AI 研判。
 * 本文件不 import @kit.* / common / service，可被 Node 直接转译做纯逻辑测试。
 */
export type NodeRole = 'search' | 'scout' | 'transport' | 'relay' | 'coordinate';
export type AdvisorMode = 'local_llm' | 'rule_fallback';
export type AdvisorPhase = 'not_applicable' | 'idle' | 'loading' | 'thinking' | 'ready' | 'rule_fallback' | 'cancelled';
export type AdvisorTrigger = 'search_candidate' | 'fire_observation' | 'delivery_order' | 'delivery_result';
export interface PointLike {
    x: number;
    y: number;
}
/** 给 UI 的只读研判视图；由 createInitialAdvisorState(role) 得到初始值。 */
export interface AdvisorDisplayState {
    role: NodeRole;
    applicable: boolean;
    phase: AdvisorPhase;
    mode: AdvisorMode | 'none';
    statusLabel: string;
    modeLabel: string;
    decision: string;
    decisionLabel: string;
    advice: string;
    summary: string;
    evidence: Array<string>;
    warnings: Array<string>;
    modelLabel: string;
    promptVersion: string;
    latencyMs: number;
    fallbackReason: string;
    requestId: string;
    missionId: string;
    taskId: string;
    ruleOutcome: string;
    ruleOutcomeLabel: string;
    conflict: boolean;
    auditCount: number;
    rawOutput: string;
    validatedOutput: string;
}
/**
 * TaskSimulator 只传仿真遥测（progress/battery/position/targetPosition）。
 * progress 是 0–100 的仿真进度，规则据此推导带 simulated 标记的观测，不读取真实传感器。
 * observation 为可选的显式观测注入口（自动化测试 / 未来检测器适配）；不传时按 progress 推导。
 */
export interface AdvisorRequestInput {
    role: NodeRole;
    missionId: string;
    taskId: string;
    trigger: AdvisorTrigger;
    progress: number;
    battery: number;
    position: PointLike;
    targetPosition: PointLike;
    observation?: AdvisorObservation;
}
export type AdvisorObservation = SearchObservation | FireObservation | TransportObservation;
/** 01 人员搜索的模拟候选观测（原件 §3.2；字段值与原件同义）。 */
export interface SearchCandidate {
    detected: boolean;
    personCount: number;
    confidence: number;
    persistentFrames: number;
    position: PointLike;
    insideSearchZone: boolean;
}
export interface SearchCoverage {
    searchedCells: number;
    totalCells: number;
}
export interface SearchObservation {
    simulated: boolean;
    zone: string;
    detectorSource: string;
    coverage: SearchCoverage;
    candidate: SearchCandidate;
}
/** 02 火情侦察的模拟烟热观测（原件 §4.2；字段值与原件同义）。 */
export interface FireWind {
    speed: number;
    direction: string;
}
export interface FireObservation {
    simulated: boolean;
    zone: string;
    sensorSource: string;
    smokeScore: number;
    flameScore: number;
    hotspotArea: number;
    growthRatePctPerMin: number;
    persistentFrames: number;
    wind: FireWind;
}
/** 03 物资运输的模拟机载库存（只存在于 AI 模块，不改真实协议库存）。 */
export interface TransportInventoryItem {
    id: string;
    name: string;
    qty: number;
    weightKg: number;
}
export interface TransportConstraints {
    battery: number;
    minBattery: number;
    maxPayloadKg: number;
    duplicateDelivery: boolean;
    hazardZones: Array<HazardZone>;
}
export interface HazardZone {
    center: PointLike;
    radius: number;
}
export interface TransportObservation {
    simulated: boolean;
    /** 救援卡来源，例如 person_found。 */
    orderSource: string;
    peopleCount: number;
    targetPosition: PointLike;
    needsHint: Array<string>;
    inventory: Array<TransportInventoryItem>;
    constraints: TransportConstraints;
    /** 可选的 PC command 侧来源；与 orderSource 不一致即来源冲突 → 待确认。 */
    commandSource?: string;
    /** 可选的 PC command 侧人数；与 peopleCount 不一致即人数变化 → 待确认。 */
    commandPeopleCount?: number;
    /** 可选的 PC command 侧目标点；与 targetPosition 不一致即目标变化 → 待确认。 */
    commandTargetPosition?: PointLike;
}
/** 本地模型规格：真实路径/哈希由接入时注入，默认占位为空，不编造权重。 */
export interface LocalModelSpec {
    modelId: string;
    modelVersion: string;
    format: 'gguf';
    quantization: string;
    path: string;
    expectedSha256: string;
    contextSize: number;
    threads: number;
    maxOutputTokens: number;
    promptVersion: string;
}
export interface LocalModelLoadRequest {
    spec: LocalModelSpec;
    role: NodeRole;
}
export interface LocalModelGenerateRequest {
    requestId: string;
    spec: LocalModelSpec;
    role: NodeRole;
    promptVersion: string;
    systemPrompt: string;
    userPrompt: string;
    maxOutputTokens: number;
    timeoutMs: number;
}
export interface LocalModelGenerateResult {
    rawText: string;
}
/**
 * 未来 RoboPi 本地推理库（Qwen / llama.cpp / MediaPipe 等）要实现的加载边界。
 * 本轮只有 ReservedLocalModelBackend 这个“明确未接入”的实现；测试可注入假后端。
 */
export interface LocalModelBackend {
    readonly backendId: string;
    load(req: LocalModelLoadRequest): Promise<void>;
    generate(req: LocalModelGenerateRequest): Promise<LocalModelGenerateResult>;
    cancel(requestId: string): void;
    unload(): Promise<void>;
}
/** 01/02/03 才允许加载与请求研判；04/05 只用规则状态机。 */
export function isAiCapableRole(role: string): boolean {
    return role === 'search' || role === 'scout' || role === 'transport';
}
export function isValidNodeRole(role: string): boolean {
    return role === 'search' || role === 'scout' || role === 'transport' || role === 'relay' || role === 'coordinate';
}
export function isValidTrigger(trigger: string): boolean {
    return trigger === 'search_candidate' || trigger === 'fire_observation' ||
        trigger === 'delivery_order' || trigger === 'delivery_result';
}
/** 角色与触发原因的合法对应关系（原件 §3.4 / §4.4 / §5.5）。 */
export function isTriggerAllowedForRole(role: string, trigger: string): boolean {
    if (role === 'search') {
        return trigger === 'search_candidate';
    }
    if (role === 'scout') {
        return trigger === 'fire_observation';
    }
    if (role === 'transport') {
        return trigger === 'delivery_order' || trigger === 'delivery_result';
    }
    return false;
}
export const DEFAULT_MODEL_LABEL: string = '本地模型未配置';
/** 默认预留规格：字段齐全但刻意不合法（空 modelId/空路径/空哈希），绝不指向任何本机权重。 */
export function createReservedLocalModelSpec(): LocalModelSpec {
    return {
        modelId: '',
        modelVersion: '',
        format: 'gguf',
        quantization: '',
        path: '',
        expectedSha256: '',
        contextSize: 0,
        threads: 2,
        maxOutputTokens: 0,
        promptVersion: ''
    };
}
export function cloneLocalModelSpec(spec: LocalModelSpec): LocalModelSpec {
    return {
        modelId: spec.modelId,
        modelVersion: spec.modelVersion,
        format: spec.format,
        quantization: spec.quantization,
        path: spec.path,
        expectedSha256: spec.expectedSha256,
        contextSize: spec.contextSize,
        threads: spec.threads,
        maxOutputTokens: spec.maxOutputTokens,
        promptVersion: spec.promptVersion
    };
}
export function advisorPhaseLabel(phase: AdvisorPhase): string {
    if (phase === 'not_applicable') {
        return '本角色不加载模型';
    }
    if (phase === 'idle') {
        return '等待研判';
    }
    if (phase === 'loading') {
        return '加载本地模型';
    }
    if (phase === 'thinking') {
        return '本地模型研判中';
    }
    if (phase === 'ready') {
        return '本地研判已完成';
    }
    if (phase === 'rule_fallback') {
        return '规则兜底';
    }
    return '已取消';
}
export function advisorModeLabel(mode: AdvisorMode | 'none', applicable: boolean): string {
    if (mode === 'local_llm') {
        return '本地模型';
    }
    if (mode === 'rule_fallback') {
        return '规则兜底（非模型输出）';
    }
    return applicable ? '未运行模型' : '不适用';
}
export function modelLabelFor(spec: LocalModelSpec): string {
    const id: string = typeof spec.modelId === 'string' ? spec.modelId.trim() : '';
    return id.length > 0 ? id : DEFAULT_MODEL_LABEL;
}
/** 各角色规则/模型决定的统一中文标签；未知决定原样返回。 */
export function advisorDecisionLabel(decision: string): string {
    if (decision === 'confirmed') {
        return '确认发现';
    }
    if (decision === 'suspected') {
        return '疑似（证据不足）';
    }
    if (decision === 'false_alarm') {
        return '疑似误报';
    }
    if (decision === 'continue_search') {
        return '继续搜索';
    }
    if (decision === 'report_fire') {
        return '上报火情';
    }
    if (decision === 'recheck') {
        return '需要复核';
    }
    if (decision === 'continue_recon') {
        return '继续侦察';
    }
    if (decision === 'proceed') {
        return '建议投送';
    }
    if (decision === 'hold_for_confirmation') {
        return '暂缓投送（待确认）';
    }
    if (decision === 'reject') {
        return '拒绝投送';
    }
    if (decision === 'report_success') {
        return '投送完成摘要';
    }
    if (decision === 'incomplete') {
        return '投送尚未完成';
    }
    return decision;
}
/** 确定性规则结论（ruleOutcome）的中文解释。 */
export function ruleOutcomeLabel(outcome: string): string {
    if (outcome === 'confirmed') {
        return '规则门槛通过：确认发现';
    }
    if (outcome === 'suspected') {
        return '规则门槛未全过：疑似候选';
    }
    if (outcome === 'continue_search') {
        return '规则门槛未过：继续搜索';
    }
    if (outcome === 'report_fire') {
        return '规则判定高危：应上报火情';
    }
    if (outcome === 'recheck') {
        return '规则判定证据不足：需要复核';
    }
    if (outcome === 'continue_recon') {
        return '规则判定证据不足：继续侦察';
    }
    if (outcome === 'proceed') {
        return '规则核查通过：可投送';
    }
    if (outcome === 'hold_for_confirmation') {
        return '规则要求暂缓：待人工确认';
    }
    if (outcome === 'reject') {
        return '规则硬约束不通过：拒绝投送';
    }
    if (outcome === 'report_success') {
        return '规则确认投送完成';
    }
    if (outcome === 'incomplete') {
        return '规则未确认投送完成';
    }
    return outcome;
}
export function getPromptVersion(role: NodeRole): string {
    if (role === 'search') {
        return 'search-v1';
    }
    if (role === 'scout') {
        return 'fire-v1';
    }
    if (role === 'transport') {
        return 'delivery-v1';
    }
    return '';
}
/** 为指定角色生成干净的只读展示初值（04/05 为 not_applicable）。 */
export function createInitialAdvisorState(role: NodeRole): AdvisorDisplayState {
    const applicable: boolean = isAiCapableRole(role);
    const phase: AdvisorPhase = applicable ? 'idle' : 'not_applicable';
    return {
        role: role,
        applicable: applicable,
        phase: phase,
        mode: 'none',
        statusLabel: advisorPhaseLabel(phase),
        modeLabel: advisorModeLabel('none', applicable),
        decision: '',
        decisionLabel: '',
        advice: '',
        summary: '',
        evidence: [],
        warnings: [],
        modelLabel: DEFAULT_MODEL_LABEL,
        promptVersion: applicable ? getPromptVersion(role) : '',
        latencyMs: 0,
        fallbackReason: '',
        requestId: '',
        missionId: '',
        taskId: '',
        ruleOutcome: '',
        ruleOutcomeLabel: '',
        conflict: false,
        auditCount: 0,
        rawOutput: '',
        validatedOutput: ''
    };
}
/** 展示快照深拷贝：外部拿到的数组/对象改了也不会污染 Advisor 内部状态。 */
export function cloneAdvisorDisplayState(view: AdvisorDisplayState): AdvisorDisplayState {
    return {
        role: view.role,
        applicable: view.applicable,
        phase: view.phase,
        mode: view.mode,
        statusLabel: view.statusLabel,
        modeLabel: view.modeLabel,
        decision: view.decision,
        decisionLabel: view.decisionLabel,
        advice: view.advice,
        summary: view.summary,
        evidence: view.evidence.slice(),
        warnings: view.warnings.slice(),
        modelLabel: view.modelLabel,
        promptVersion: view.promptVersion,
        latencyMs: view.latencyMs,
        fallbackReason: view.fallbackReason,
        requestId: view.requestId,
        missionId: view.missionId,
        taskId: view.taskId,
        ruleOutcome: view.ruleOutcome,
        ruleOutcomeLabel: view.ruleOutcomeLabel,
        conflict: view.conflict,
        auditCount: view.auditCount,
        rawOutput: view.rawOutput,
        validatedOutput: view.validatedOutput
    };
}
/** 审计记录（原件 §7）；只存模型原文/规则摘要与哈希，不存任何密钥。 */
export interface AiAuditEntry {
    requestId: string;
    role: NodeRole;
    missionId: string;
    taskId: string;
    modelId: string;
    modelHash: string;
    promptVersion: string;
    inputHash: string;
    rawOutput: string;
    validatedOutput: string;
    validationErrors: Array<string>;
    mode: AdvisorMode | 'none';
    latencyMs: number;
    fallbackReason: string;
    timestampMs: number;
    /** 扩展：本次是否发生“可信模型建议被硬规则覆盖”。 */
    conflict: boolean;
    /** 扩展：本次最终采用的规则结论，便于回放。 */
    ruleOutcome: string;
}
export function cloneAuditEntry(entry: AiAuditEntry): AiAuditEntry {
    return {
        requestId: entry.requestId,
        role: entry.role,
        missionId: entry.missionId,
        taskId: entry.taskId,
        modelId: entry.modelId,
        modelHash: entry.modelHash,
        promptVersion: entry.promptVersion,
        inputHash: entry.inputHash,
        rawOutput: entry.rawOutput,
        validatedOutput: entry.validatedOutput,
        validationErrors: entry.validationErrors.slice(),
        mode: entry.mode,
        latencyMs: entry.latencyMs,
        fallbackReason: entry.fallbackReason,
        timestampMs: entry.timestampMs,
        conflict: entry.conflict,
        ruleOutcome: entry.ruleOutcome
    };
}
export type AdvisorDisplayListener = (view: AdvisorDisplayState) => void;
