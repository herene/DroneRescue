import { createReservedLocalModelSpec, cloneLocalModelSpec, isAiCapableRole } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import type { NodeRole, LocalModelSpec, LocalModelLoadRequest, LocalModelGenerateRequest, LocalModelGenerateResult, LocalModelBackend } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
export const RESERVED_BACKEND_ID: string = 'reserved-local-runtime-not-integrated';
export const ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED: string = 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED';
export const ERR_ROLE_NOT_AI_CAPABLE: string = 'ROLE_NOT_AI_CAPABLE';
export const ERR_MODEL_SPEC_INVALID: string = 'MODEL_SPEC_INVALID';
export const ERR_MODEL_NOT_LOADED: string = 'MODEL_NOT_LOADED';
export const ERR_INVALID_GENERATE_REQUEST: string = 'INVALID_GENERATE_REQUEST';
export const ERR_BACKEND_RESULT_INVALID: string = 'LOCAL_MODEL_BACKEND_RESULT_INVALID';
export const NOT_INTEGRATED_MESSAGE: string = '本地模型运行时未接入：当前仅预留加载接口与规则兜底，未加载任何 GGUF 权重、未执行真实推理';
export class AdvisorError extends Error {
    code: string;
    constructor(code: string, message: string) {
        super(message);
        this.name = 'AdvisorError';
        this.code = code;
    }
}
/** 本地模型规格校验：modelId/version 非空、format=gguf、绝对路径（/ 开头或盘符）、64 位十六进制 SHA-256、线程≥1、上下文与输出 token 数为正。 */
export function validateLocalModelSpec(spec: LocalModelSpec): Array<string> {
    const errors: Array<string> = [];
    if (spec === undefined || spec === null || typeof spec !== 'object') {
        errors.push('规格对象缺失');
        return errors;
    }
    if (typeof spec.modelId !== 'string' || spec.modelId.trim().length === 0) {
        errors.push('modelId 不能为空');
    }
    if (typeof spec.modelVersion !== 'string' || spec.modelVersion.trim().length === 0) {
        errors.push('modelVersion 不能为空');
    }
    if (spec.format !== 'gguf') {
        errors.push('format 必须是 gguf');
    }
    if (typeof spec.path !== 'string' || spec.path.length === 0) {
        errors.push('path 不能为空（默认预留不指向任何真实权重）');
    }
    else {
        const isUnixAbsolute: boolean = spec.path.startsWith('/');
        const isDriveAbsolute: boolean = /^[A-Za-z]:[\\/]/.test(spec.path);
        if (!isUnixAbsolute && !isDriveAbsolute) {
            errors.push('path 必须是绝对路径（以 / 开头或盘符开头）');
        }
        if (spec.path.indexOf('\u0000') >= 0 || spec.path.trim() !== spec.path) {
            errors.push('path 含非法控制字符或首尾空白');
        }
    }
    if (typeof spec.expectedSha256 !== 'string' || !/^[0-9a-fA-F]{64}$/.test(spec.expectedSha256)) {
        errors.push('expectedSha256 必须是 64 位十六进制字符串');
    }
    if (typeof spec.quantization !== 'string') {
        errors.push('quantization 必须是字符串');
    }
    if (typeof spec.threads !== 'number' || !Number.isFinite(spec.threads) || spec.threads < 1 ||
        Math.floor(spec.threads) !== spec.threads) {
        errors.push('threads 必须是 ≥1 的整数');
    }
    if (typeof spec.contextSize !== 'number' || !Number.isFinite(spec.contextSize) || spec.contextSize <= 0) {
        errors.push('contextSize 必须是正数');
    }
    if (typeof spec.maxOutputTokens !== 'number' || !Number.isFinite(spec.maxOutputTokens) || spec.maxOutputTokens <= 0) {
        errors.push('maxOutputTokens 必须是正数');
    }
    if (typeof spec.promptVersion !== 'string') {
        errors.push('promptVersion 必须是字符串');
    }
    return errors;
}
export function isValidLocalModelSpec(spec: LocalModelSpec): boolean {
    return validateLocalModelSpec(spec).length === 0;
}
/** 默认“未接入”后端：不执行任何推理，所有调用都明确拒绝；unload/cancel 是安全的空操作。 */
export class ReservedLocalModelBackend implements LocalModelBackend {
    readonly backendId: string = RESERVED_BACKEND_ID;
    async load(req: LocalModelLoadRequest): Promise<void> {
        throw new AdvisorError(ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED, NOT_INTEGRATED_MESSAGE);
    }
    async generate(req: LocalModelGenerateRequest): Promise<LocalModelGenerateResult> {
        throw new AdvisorError(ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED, NOT_INTEGRATED_MESSAGE);
    }
    cancel(requestId: string): void {
        // 未接入任何真实推理进程，没有可取消的任务。
    }
    async unload(): Promise<void> {
        // 没有加载过任何权重。
    }
}
/**
 * 持有 backend 与 spec，负责按角色懒加载、卸载、取消与生成转发。
 * 同一时刻只推理一个请求由上层 RoleAdvisor 的串行队列保证。
 */
export class LocalModelRuntime {
    private backend: LocalModelBackend;
    private spec: LocalModelSpec;
    private loaded: boolean = false;
    private loadedModelId: string = '';
    private loadedRole: string = '';
    constructor(backend?: LocalModelBackend, spec?: LocalModelSpec) {
        this.backend = backend !== undefined && backend !== null ? backend : new ReservedLocalModelBackend();
        this.spec = spec !== undefined && spec !== null ? cloneLocalModelSpec(spec) : createReservedLocalModelSpec();
    }
    getBackend(): LocalModelBackend {
        return this.backend;
    }
    getBackendId(): string {
        return this.backend.backendId;
    }
    getSpec(): LocalModelSpec {
        return cloneLocalModelSpec(this.spec);
    }
    isLoaded(): boolean {
        return this.loaded;
    }
    getLoadedRole(): string {
        return this.loadedRole;
    }
    /** 更换后端：清空已加载标记；真实旧实例的资源释放由原后端持有者负责（可先 await runtime.unload()）。 */
    setBackend(backend: LocalModelBackend): void {
        if (backend === undefined || backend === null) {
            return;
        }
        this.backend = backend;
        this.loaded = false;
        this.loadedModelId = '';
        this.loadedRole = '';
    }
    /** 更换规格：旧规格的加载标记作废，下次请求重新走 backend.load。 */
    setSpec(spec: LocalModelSpec): void {
        if (spec === undefined || spec === null) {
            return;
        }
        this.spec = cloneLocalModelSpec(spec);
        this.loaded = false;
        this.loadedModelId = '';
        this.loadedRole = '';
    }
    isReservedBackend(): boolean {
        return this.backend instanceof ReservedLocalModelBackend || this.backend.backendId === RESERVED_BACKEND_ID;
    }
    /**
     * 懒加载：04/05 直接拒绝 ROLE_NOT_AI_CAPABLE，永远不触碰 backend；
     * 默认预留后端直接拒绝 LOCAL_MODEL_RUNTIME_NOT_INTEGRATED；
     * 自定义后端先校验规格（MODEL_SPEC_INVALID），再调用 backend.load；同一 modelId 已加载则复用，不重复加载。
     */
    async load(role: NodeRole): Promise<void> {
        if (!isAiCapableRole(role)) {
            throw new AdvisorError(ERR_ROLE_NOT_AI_CAPABLE, '本角色（' + role + '）不加载本地 AI 模型，仅使用规则状态机');
        }
        if (this.isReservedBackend()) {
            throw new AdvisorError(ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED, NOT_INTEGRATED_MESSAGE);
        }
        const errors: Array<string> = validateLocalModelSpec(this.spec);
        if (errors.length > 0) {
            throw new AdvisorError(ERR_MODEL_SPEC_INVALID, '本地模型规格无效：' + errors.join('；'));
        }
        if (this.loaded && this.loadedModelId === this.spec.modelId) {
            return;
        }
        const loadSpec: LocalModelSpec = cloneLocalModelSpec(this.spec);
        const request: LocalModelLoadRequest = { spec: loadSpec, role: role };
        await this.backend.load(request);
        this.loaded = true;
        this.loadedModelId = this.spec.modelId;
        this.loadedRole = role;
    }
    async unload(): Promise<void> {
        try {
            await this.backend.unload();
        }
        finally {
            this.loaded = false;
            this.loadedModelId = '';
            this.loadedRole = '';
        }
    }
    /** 取消转发给后端；后端 cancel 抛错也不会影响规则兜底。 */
    cancel(requestId: string): void {
        try {
            this.backend.cancel(requestId);
        }
        catch (err) {
            // 取消只是尽力而为；超时兜底仍会执行。
        }
    }
    async generate(req: LocalModelGenerateRequest): Promise<LocalModelGenerateResult> {
        if (!isAiCapableRole(req.role)) {
            throw new AdvisorError(ERR_ROLE_NOT_AI_CAPABLE, '本角色（' + req.role + '）不加载本地 AI 模型');
        }
        if (this.isReservedBackend()) {
            throw new AdvisorError(ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED, NOT_INTEGRATED_MESSAGE);
        }
        const errors: Array<string> = validateLocalModelSpec(req.spec);
        if (errors.length > 0) {
            throw new AdvisorError(ERR_MODEL_SPEC_INVALID, '本地模型规格无效：' + errors.join('；'));
        }
        if (!this.loaded) {
            throw new AdvisorError(ERR_MODEL_NOT_LOADED, '本地模型尚未加载成功，不能生成');
        }
        if (typeof req.systemPrompt !== 'string' || req.systemPrompt.length === 0 || typeof req.userPrompt !== 'string' ||
            req.userPrompt.length === 0) {
            throw new AdvisorError(ERR_INVALID_GENERATE_REQUEST, '提示词不能为空');
        }
        if (!(typeof req.maxOutputTokens === 'number' && req.maxOutputTokens > 0) ||
            !(typeof req.timeoutMs === 'number' && req.timeoutMs > 0)) {
            throw new AdvisorError(ERR_INVALID_GENERATE_REQUEST, 'maxOutputTokens 与 timeoutMs 必须为正数');
        }
        const copied: LocalModelGenerateRequest = {
            requestId: req.requestId,
            spec: cloneLocalModelSpec(req.spec),
            role: req.role,
            promptVersion: req.promptVersion,
            systemPrompt: req.systemPrompt,
            userPrompt: req.userPrompt,
            maxOutputTokens: req.maxOutputTokens,
            timeoutMs: req.timeoutMs
        };
        const result: LocalModelGenerateResult = await this.backend.generate(copied);
        if (result === undefined || result === null || typeof result !== 'object' || Array.isArray(result)) {
            throw new AdvisorError(ERR_BACKEND_RESULT_INVALID, '本地模型后端返回了空结果或非对象结果');
        }
        return result;
    }
}
