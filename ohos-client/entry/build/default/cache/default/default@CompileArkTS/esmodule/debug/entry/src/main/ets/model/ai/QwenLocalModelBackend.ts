import type { LocalModelBackend, LocalModelLoadRequest, LocalModelGenerateRequest, LocalModelGenerateResult, LocalModelSpec, NodeRole } from './AiTypes';
import { AdvisorError } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/LocalModelRuntime";
import { modelErrorText } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/ModelHttpTransport";
import type { ModelHttpCall, ModelHttpRequest, ModelHttpResponse, ModelHttpTransport } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/ModelHttpTransport";
export const QWEN_BACKEND_ID: string = 'qwen3-0.6b-q8-cpu-http';
/** 真实权重身份（来自 C 板 Qwen3-0.6B-Q8_0.gguf 的实测 SHA-256 / GGUF 头）。 */
export const QWEN_SPEC_MODEL_ID: string = 'Qwen3-0.6B-Q8_0.gguf';
export const QWEN_SPEC_MODEL_VERSION: string = 'Qwen3-0.6B-Instruct-Q8_0';
export const QWEN_SPEC_QUANTIZATION: string = 'Q8_0';
export const QWEN_SPEC_PATH: string = '/data/local/tmp/llama_model/Qwen3-0.6B-Q8_0.gguf';
export const QWEN_SPEC_SHA256: string = '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031';
/** C 服务的固定 loopback 地址与健康校验值。 */
export const QWEN_SERVICE_BASE_URL: string = 'http://127.0.0.1:19092';
export const QWEN_HEALTH_PATH: string = '/health';
export const QWEN_ASK_PATH: string = '/api/ask';
export const QWEN_HEALTH_MODEL_FILE: string = 'Qwen3-0.6B-Q8_0.gguf';
/** C 服务最终 README：/api/ask 回显的 model 统一为带扩展名的文件名。 */
export const QWEN_ANSWER_MODEL: string = 'Qwen3-0.6B-Q8_0.gguf';
export const QWEN_PROVIDER: string = 'qwen3-0.6b-q8-cpu';
/** 本版 App 只给 03 transport 接 Qwen；01/02 只走 YOLO/DINO 视觉观测 + 规则兜底。 */
export const QWEN_ALLOWED_ROLE: NodeRole = 'transport';
/** 与 C 服务 README/实现一致的硬上限：question ≤ 12000 字符，max_tokens ≤ 256。 */
export const QWEN_MAX_QUESTION_CHARS: number = 12000;
export const QWEN_MAX_OUTPUT_TOKENS_LIMIT: number = 256;
export const QWEN_DEFAULT_HEALTH_TIMEOUT_MS: number = 1200;
export const QWEN_DEFAULT_TIMEOUT_COOLDOWN_MS: number = 3000;
export const QWEN_MAX_ANSWER_CHARS: number = 16384;
export const ERR_QWEN_NOT_LOADED: string = 'QWEN_NOT_LOADED';
export const ERR_QWEN_ROLE_NOT_ALLOWED: string = 'QWEN_ROLE_NOT_ALLOWED';
export const ERR_QWEN_SPEC_MISMATCH: string = 'QWEN_SPEC_MISMATCH';
export const ERR_QWEN_LOAD_FAILED: string = 'QWEN_LOAD_FAILED';
export const ERR_QWEN_UNLOADED: string = 'QWEN_UNLOADED';
export const ERR_QWEN_INVALID_REQUEST: string = 'QWEN_INVALID_REQUEST';
export const ERR_QWEN_BUSY: string = 'QWEN_BUSY';
export const ERR_QWEN_COOLDOWN: string = 'QWEN_COOLDOWN';
export const ERR_QWEN_TIMEOUT: string = 'QWEN_TIMEOUT';
export const ERR_QWEN_CANCELLED: string = 'QWEN_CANCELLED';
export const ERR_QWEN_HTTP: string = 'QWEN_HTTP_ERROR';
export const ERR_QWEN_REMOTE_ERROR: string = 'QWEN_REMOTE_ERROR';
export const ERR_QWEN_INVALID_RESPONSE: string = 'QWEN_INVALID_RESPONSE';
export interface QwenServiceConfig {
    baseUrl: string;
    expectedModelFile: string;
    expectedAnswerModel: string;
    expectedProvider: string;
    maxOutputTokensLimit: number;
    maxQuestionChars: number;
    healthTimeoutMs: number;
    /** 超时/取消后短暂不再发请求：服务端无 cancel API，仍占用单飞锁。 */
    timeoutCooldownMs: number;
}
export function createDefaultQwenServiceConfig(): QwenServiceConfig {
    return {
        baseUrl: QWEN_SERVICE_BASE_URL,
        expectedModelFile: QWEN_HEALTH_MODEL_FILE,
        expectedAnswerModel: QWEN_ANSWER_MODEL,
        expectedProvider: QWEN_PROVIDER,
        maxOutputTokensLimit: QWEN_MAX_OUTPUT_TOKENS_LIMIT,
        maxQuestionChars: QWEN_MAX_QUESTION_CHARS,
        healthTimeoutMs: QWEN_DEFAULT_HEALTH_TIMEOUT_MS,
        timeoutCooldownMs: QWEN_DEFAULT_TIMEOUT_COOLDOWN_MS
    };
}
export function cloneQwenServiceConfig(config: QwenServiceConfig): QwenServiceConfig {
    return {
        baseUrl: config.baseUrl,
        expectedModelFile: config.expectedModelFile,
        expectedAnswerModel: config.expectedAnswerModel,
        expectedProvider: config.expectedProvider,
        maxOutputTokensLimit: config.maxOutputTokensLimit,
        maxQuestionChars: config.maxQuestionChars,
        healthTimeoutMs: config.healthTimeoutMs,
        timeoutCooldownMs: config.timeoutCooldownMs
    };
}
/** /health 的期望形状（多余字段忽略）。 */
export interface QwenHealthPayload {
    ok?: boolean;
    ready?: boolean;
    provider?: string;
    model?: string;
    busy?: boolean;
    context?: number;
    error?: string;
}
/** /api/ask 的请求形状（question 由服务端包单条 user ChatML）。 */
export interface QwenAskRequest {
    question: string;
    max_tokens: number;
}
/** /api/ask 的期望形状。 */
export interface QwenAskPayload {
    ok?: boolean;
    answer?: string;
    error?: string;
    model?: string;
    elapsed_s?: number;
    prompt_tokens?: number;
}
interface ActiveQwenRequest {
    requestId: string;
    session: number;
    settled: boolean;
    timerId: number;
    call: ModelHttpCall | undefined;
    abort: () => void;
}
/**
 * 把系统指令与用户请求拼成 C 服务的 question 普通文本。
 * 服务端会把它放进单条 user ChatML 并预填空 think；这里绝不能拼 <|im_start|> 等特殊 token。
 */
export function buildQwenQuestion(systemPrompt: string, userPrompt: string): string {
    return '【系统指令】\n' + systemPrompt + '\n\n【用户请求】\n' + userPrompt;
}
function toQwenError(err: Object | undefined | null, fallbackCode: string): AdvisorError {
    if (err instanceof AdvisorError) {
        return err;
    }
    return new AdvisorError(fallbackCode, modelErrorText(err));
}
/** 真实 Qwen 文本顾问：实现 v0.2 LocalModelBackend 接口，只返回字符串 rawText。 */
export class QwenLocalModelBackend implements LocalModelBackend {
    readonly backendId: string = QWEN_BACKEND_ID;
    private transport: ModelHttpTransport;
    private config: QwenServiceConfig;
    private loaded: boolean = false;
    private loadSeq: number = 0;
    private session: number = 0;
    private active: ActiveQwenRequest | undefined = undefined;
    private cooldownUntilMs: number = 0;
    constructor(transport: ModelHttpTransport, config?: QwenServiceConfig) {
        this.transport = transport;
        this.config = config !== undefined && config !== null
            ? cloneQwenServiceConfig(config) : createDefaultQwenServiceConfig();
    }
    getConfig(): QwenServiceConfig {
        return cloneQwenServiceConfig(this.config);
    }
    isLoaded(): boolean {
        return this.loaded;
    }
    /** 仅校验 spec 是否指向本后端支持的 Qwen3-0.6B-Q8_0 权重；返回错误列表。 */
    private describeSpecMismatch(spec: LocalModelSpec): string {
        const problems: Array<string> = [];
        if (spec.format !== 'gguf') {
            problems.push('format 必须是 gguf');
        }
        if (spec.modelId !== QWEN_SPEC_MODEL_ID) {
            problems.push('modelId 必须是 ' + QWEN_SPEC_MODEL_ID);
        }
        if (spec.modelVersion !== QWEN_SPEC_MODEL_VERSION) {
            problems.push('modelVersion 必须是 ' + QWEN_SPEC_MODEL_VERSION);
        }
        if (spec.quantization !== QWEN_SPEC_QUANTIZATION) {
            problems.push('quantization 必须是 ' + QWEN_SPEC_QUANTIZATION);
        }
        if (spec.path !== QWEN_SPEC_PATH) {
            problems.push('path 必须是 ' + QWEN_SPEC_PATH);
        }
        if (typeof spec.expectedSha256 !== 'string' ||
            spec.expectedSha256.toLowerCase() !== QWEN_SPEC_SHA256) {
            problems.push('expectedSha256 与 C 板 Qwen3-0.6B-Q8_0.gguf 实测 SHA-256 不一致');
        }
        return problems.join('；');
    }
    /**
     * 加载校验：
     * - 只接受 01/02/03 角色（04/05 永不发请求）；
     * - spec 必须精确指向 Qwen3-0.6B-Q8_0 真实路径/哈希/量化/版本；
     * - GET /health 必须 200 且 ok=true、ready=true、provider/model 与真实服务一致。
     * 应用沙箱不直接读取 /data/local 权重，字节级 SHA-256 以板端部署证据为准，这里校验注入的 spec 与
     * 健康返回的服务身份。
     */
    async load(req: LocalModelLoadRequest): Promise<void> {
        if (req === undefined || req === null || req.spec === undefined || req.spec === null) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen 加载请求缺失 spec');
        }
        if (req.role !== QWEN_ALLOWED_ROLE) {
            throw new AdvisorError(ERR_QWEN_ROLE_NOT_ALLOWED, '本角色（' + req.role + '）不加载本地 Qwen 顾问：v0.3.0 仅 03 transport 接 Qwen，' +
                '01/02 只走视觉观测 + 规则兜底，04/05 仅使用规则状态机');
        }
        if (this.active !== undefined) {
            throw new AdvisorError(ERR_QWEN_BUSY, 'Qwen 顾问正忙，不能同时加载');
        }
        const mismatch: string = this.describeSpecMismatch(req.spec);
        if (mismatch.length > 0) {
            throw new AdvisorError(ERR_QWEN_SPEC_MISMATCH, 'Qwen 模型规格与真实权重/服务不一致：' + mismatch);
        }
        const seq: number = this.loadSeq + 1;
        this.loadSeq = seq;
        this.loaded = false;
        let response: ModelHttpResponse;
        try {
            response = await this.fetchWithTimeout('GET', QWEN_HEALTH_PATH, '', this.config.healthTimeoutMs);
        }
        catch (err) {
            throw toQwenError(err as Object, ERR_QWEN_LOAD_FAILED);
        }
        if (seq !== this.loadSeq) {
            throw new AdvisorError(ERR_QWEN_UNLOADED, 'Qwen 加载已因 unload/重新加载作废');
        }
        if (response.status < 200 || response.status >= 300) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 返回 HTTP ' + response.status + this.detailSuffix(response.body));
        }
        let health: QwenHealthPayload;
        try {
            health = JSON.parse(response.body) as QwenHealthPayload;
        }
        catch (err) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 返回非 JSON 文本');
        }
        if (health === null || health === undefined || typeof health !== 'object') {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 返回的不是 JSON 对象');
        }
        if (health.ok !== true) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 报告服务未就绪（ok 不为 true）');
        }
        if (health.ready !== true) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 报告模型未 ready');
        }
        if (typeof health.provider !== 'string' || health.provider !== this.config.expectedProvider) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 的 provider 与期望不一致：' + (typeof health.provider === 'string' ? health.provider : '缺失'));
        }
        if (typeof health.model !== 'string' || health.model !== this.config.expectedModelFile) {
            throw new AdvisorError(ERR_QWEN_LOAD_FAILED, 'Qwen /health 的 model 与期望不一致：' + (typeof health.model === 'string' ? health.model : '缺失'));
        }
        this.loaded = true;
    }
    /**
     * 生成：单飞；遵守 req.timeoutMs；超时/取消即 abort HTTP 并 reject（绝不返回非字符串 rawText）。
     * 只有 HTTP 200、ok=true、answer 为非空字符串、返回 model 若存在必须一致时才 resolve。
     */
    async generate(req: LocalModelGenerateRequest): Promise<LocalModelGenerateResult> {
        if (req.role !== QWEN_ALLOWED_ROLE) {
            throw new AdvisorError(ERR_QWEN_ROLE_NOT_ALLOWED, '本角色（' + req.role + '）不调用本地 Qwen 顾问：v0.3.0 仅 03 transport 接 Qwen，其他角色永不发 19092 请求');
        }
        if (!this.loaded) {
            throw new AdvisorError(ERR_QWEN_NOT_LOADED, 'Qwen 顾问尚未通过 load 健康校验');
        }
        if (this.active !== undefined) {
            throw new AdvisorError(ERR_QWEN_BUSY, 'Qwen 顾问已有请求在处理，拒绝并发调用');
        }
        const now: number = Date.now();
        if (now < this.cooldownUntilMs) {
            throw new AdvisorError(ERR_QWEN_COOLDOWN, 'Qwen 顾问在超时/取消后的冷却期（服务端单飞仍在推理），本轮不重试、直接回退规则');
        }
        if (typeof req.systemPrompt !== 'string' || req.systemPrompt.length === 0 ||
            typeof req.userPrompt !== 'string' || req.userPrompt.length === 0) {
            throw new AdvisorError(ERR_QWEN_INVALID_REQUEST, 'systemPrompt/userPrompt 必须为非空字符串');
        }
        if (typeof req.timeoutMs !== 'number' || !Number.isFinite(req.timeoutMs) || req.timeoutMs <= 0) {
            throw new AdvisorError(ERR_QWEN_INVALID_REQUEST, 'timeoutMs 必须为正数');
        }
        if (typeof req.maxOutputTokens !== 'number' || !Number.isFinite(req.maxOutputTokens) ||
            req.maxOutputTokens <= 0) {
            throw new AdvisorError(ERR_QWEN_INVALID_REQUEST, 'maxOutputTokens 必须为正数');
        }
        let maxTokens: number = Math.floor(req.maxOutputTokens);
        if (maxTokens < 1) {
            maxTokens = 1;
        }
        if (maxTokens > this.config.maxOutputTokensLimit) {
            maxTokens = this.config.maxOutputTokensLimit;
        }
        const question: string = buildQwenQuestion(req.systemPrompt, req.userPrompt);
        if (question.length > this.config.maxQuestionChars) {
            throw new AdvisorError(ERR_QWEN_INVALID_REQUEST, '拼装后的 question 超过服务上限 ' + this.config.maxQuestionChars + ' 字符');
        }
        let body: string = '';
        try {
            const ask: QwenAskRequest = { question: question, max_tokens: maxTokens };
            body = JSON.stringify(ask);
        }
        catch (err) {
            throw new AdvisorError(ERR_QWEN_INVALID_REQUEST, '无法序列化 Qwen 请求');
        }
        const timeoutMs: number = req.timeoutMs;
        const active: ActiveQwenRequest = {
            requestId: req.requestId,
            session: this.session,
            settled: false,
            timerId: -1,
            call: undefined,
            abort: (): void => {
                // 由下方 Promise executor 覆盖为真实实现。
            }
        };
        this.active = active;
        return await new Promise<LocalModelGenerateResult>((resolve, reject) => {
            const settle = (error: AdvisorError | null, result?: LocalModelGenerateResult): void => {
                if (active.settled) {
                    return;
                }
                active.settled = true;
                if (active.timerId !== -1) {
                    clearTimeout(active.timerId);
                    active.timerId = -1;
                }
                if (this.active === active) {
                    this.active = undefined;
                }
                if (error !== null) {
                    reject(error);
                }
                else if (result !== undefined && result !== null && typeof result.rawText === 'string') {
                    resolve(result);
                }
                else {
                    reject(new AdvisorError(ERR_QWEN_INVALID_RESPONSE, 'Qwen 后端内部结果无效'));
                }
            };
            active.abort = (): void => {
                if (active.settled) {
                    return;
                }
                this.cooldownUntilMs = Date.now() + this.config.timeoutCooldownMs;
                const current: ModelHttpCall | undefined = active.call;
                if (current !== undefined) {
                    try {
                        current.abort();
                    }
                    catch (err) {
                        // abort 是尽力而为；settled 保证迟到结果仍被丢弃。
                    }
                }
                settle(new AdvisorError(ERR_QWEN_CANCELLED, 'Qwen 本地模型请求已取消，迟到结果丢弃'));
            };
            active.timerId = setTimeout((): void => {
                if (active.settled) {
                    return;
                }
                this.cooldownUntilMs = Date.now() + this.config.timeoutCooldownMs;
                const current: ModelHttpCall | undefined = active.call;
                if (current !== undefined) {
                    try {
                        current.abort();
                    }
                    catch (err) {
                        // 同上：abort 失败也不影响本轮 fallback。
                    }
                }
                settle(new AdvisorError(ERR_QWEN_TIMEOUT, 'Qwen 本地模型超时（' + timeoutMs + ' ms），已取消并交给规则兜底'));
            }, timeoutMs);
            let call: ModelHttpCall;
            try {
                const header: Record<string, string> = { 'Content-Type': 'application/json' };
                const request: ModelHttpRequest = {
                    method: 'POST',
                    url: this.config.baseUrl + QWEN_ASK_PATH,
                    header: header,
                    body: body,
                    connectTimeoutMs: timeoutMs,
                    readTimeoutMs: timeoutMs
                };
                call = this.transport.send(request);
            }
            catch (err) {
                settle(new AdvisorError(ERR_QWEN_HTTP, 'Qwen HTTP 发送失败：' + modelErrorText(err as Object)));
                return;
            }
            active.call = call;
            if (active.settled) {
                try {
                    call.abort();
                }
                catch (err) {
                    // 已经 settle，迟到的 HTTP 由 settled 丢弃。
                }
                return;
            }
            call.promise.then((response: ModelHttpResponse): void => {
                if (active.settled) {
                    return;
                }
                try {
                    const rawText: string = this.readAnswer(response);
                    settle(null, { rawText: rawText });
                }
                catch (err) {
                    settle(toQwenError(err as Object, ERR_QWEN_INVALID_RESPONSE));
                }
            }).catch((err: Object): void => {
                if (active.settled) {
                    return;
                }
                settle(new AdvisorError(ERR_QWEN_HTTP, 'Qwen 服务连接失败：' + modelErrorText(err)));
            });
        });
    }
    /** 取消指定 requestId（幂等、不抛异常）；非当前请求忽略。 */
    cancel(requestId: string): void {
        try {
            const active: ActiveQwenRequest | undefined = this.active;
            if (active !== undefined && active.requestId === requestId) {
                active.abort();
            }
        }
        catch (err) {
            // cancel 只是尽力而为，不能影响规则兜底。
        }
    }
    /** 释放：中止在飞 HTTP、清 loaded、作废在飞加载/生成；迟到结果全部丢弃。 */
    async unload(): Promise<void> {
        this.loaded = false;
        this.loadSeq = this.loadSeq + 1;
        this.session = this.session + 1;
        const active: ActiveQwenRequest | undefined = this.active;
        this.active = undefined;
        if (active !== undefined) {
            try {
                active.abort();
            }
            catch (err) {
                // 已经清空 active，异常不影响卸载。
            }
        }
        this.cooldownUntilMs = 0;
    }
    /** 读取并严格校验 /api/ask 响应；任何非字符串 answer 都抛错而不是返回给上层。 */
    private readAnswer(response: ModelHttpResponse): string {
        if (response.status === 429) {
            this.cooldownUntilMs = Date.now() + this.config.timeoutCooldownMs;
            throw new AdvisorError(ERR_QWEN_BUSY, 'Qwen 服务忙（HTTP 429）' + this.detailSuffix(response.body));
        }
        if (response.status < 200 || response.status >= 300) {
            throw new AdvisorError(ERR_QWEN_HTTP, 'Qwen 服务返回 HTTP ' + response.status + this.detailSuffix(response.body));
        }
        let payload: QwenAskPayload;
        try {
            payload = JSON.parse(response.body) as QwenAskPayload;
        }
        catch (err) {
            throw new AdvisorError(ERR_QWEN_INVALID_RESPONSE, 'Qwen /api/ask 返回非 JSON 文本');
        }
        if (payload === null || payload === undefined || typeof payload !== 'object') {
            throw new AdvisorError(ERR_QWEN_INVALID_RESPONSE, 'Qwen /api/ask 返回的不是 JSON 对象');
        }
        if (payload.ok !== true) {
            const detail: string = typeof payload.error === 'string' && payload.error.length > 0
                ? payload.error : 'ok 不为 true';
            if (detail.toLowerCase().indexOf('busy') >= 0) {
                this.cooldownUntilMs = Date.now() + this.config.timeoutCooldownMs;
                throw new AdvisorError(ERR_QWEN_BUSY, 'Qwen 服务忙：' + detail);
            }
            throw new AdvisorError(ERR_QWEN_REMOTE_ERROR, 'Qwen 服务未返回成功：' + detail);
        }
        if (typeof payload.answer !== 'string') {
            throw new AdvisorError(ERR_QWEN_INVALID_RESPONSE, 'Qwen 返回的 answer 不是字符串，已拒绝');
        }
        if (payload.answer.trim().length === 0) {
            throw new AdvisorError(ERR_QWEN_INVALID_RESPONSE, 'Qwen 返回空 answer，已拒绝');
        }
        if (typeof payload.model === 'string' && payload.model.length > 0 &&
            payload.model !== this.config.expectedAnswerModel) {
            throw new AdvisorError(ERR_QWEN_INVALID_RESPONSE, 'Qwen 返回的 model（' + payload.model + '）与期望不一致');
        }
        return payload.answer;
    }
    /** 从错误响应 body 中提取 error 文本（最多保留 200 字符），避免把整段 HTML 塞进提示。 */
    private detailSuffix(body: string): string {
        let detail: string = '';
        if (typeof body === 'string' && body.length > 0) {
            try {
                const obj: QwenAskPayload = JSON.parse(body) as QwenAskPayload;
                if (obj !== null && obj !== undefined && typeof obj.error === 'string') {
                    detail = obj.error;
                }
            }
            catch (err) {
                detail = body;
            }
        }
        if (detail.length > 200) {
            detail = detail.slice(0, 200);
        }
        return detail.length > 0 ? '：' + detail : '';
    }
    /** load 用的一次性 HTTP（带自己的总超时，不占用 generate 的 active）。 */
    private async fetchWithTimeout(method: string, path: string, body: string, timeoutMs: number): Promise<ModelHttpResponse> {
        let call: ModelHttpCall;
        try {
            const header: Record<string, string> = { 'Content-Type': 'application/json' };
            const request: ModelHttpRequest = {
                method: method,
                url: this.config.baseUrl + path,
                header: header,
                body: body,
                connectTimeoutMs: timeoutMs,
                readTimeoutMs: timeoutMs
            };
            call = this.transport.send(request);
        }
        catch (err) {
            throw new AdvisorError(ERR_QWEN_HTTP, 'Qwen HTTP 发送失败：' + modelErrorText(err as Object));
        }
        let settled: boolean = false;
        let timerId: number = -1;
        try {
            return await new Promise<ModelHttpResponse>((resolve, reject) => {
                timerId = setTimeout((): void => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    try {
                        call.abort();
                    }
                    catch (err) {
                        // 忽略 abort 失败
                    }
                    reject(new AdvisorError(ERR_QWEN_TIMEOUT, 'Qwen 服务响应超时（' + timeoutMs + ' ms）'));
                }, timeoutMs);
                call.promise.then((response: ModelHttpResponse): void => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    resolve(response);
                }).catch((err: Object): void => {
                    if (settled) {
                        return;
                    }
                    settled = true;
                    reject(new AdvisorError(ERR_QWEN_HTTP, 'Qwen 服务连接失败：' + modelErrorText(err)));
                });
            });
        }
        finally {
            if (timerId !== -1) {
                clearTimeout(timerId);
            }
        }
    }
}
