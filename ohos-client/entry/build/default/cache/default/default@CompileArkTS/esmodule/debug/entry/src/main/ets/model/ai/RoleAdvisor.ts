import { createInitialAdvisorState, cloneAdvisorDisplayState, cloneAuditEntry, cloneLocalModelSpec, getPromptVersion, isAiCapableRole, isValidNodeRole, isValidTrigger, isTriggerAllowedForRole, advisorPhaseLabel, advisorModeLabel, advisorDecisionLabel, ruleOutcomeLabel, modelLabelFor } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import type { NodeRole, AdvisorMode, AdvisorPhase, AdvisorTrigger, AdvisorDisplayState, AdvisorDisplayListener, AdvisorRequestInput, PointLike, AdvisorObservation, LocalModelSpec, LocalModelBackend, LocalModelGenerateRequest, LocalModelGenerateResult, AiAuditEntry } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiTypes";
import { LocalModelRuntime, ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED, ERR_MODEL_SPEC_INVALID, ERR_ROLE_NOT_AI_CAPABLE } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/LocalModelRuntime";
import { applySearchPolicy, applyFirePolicy, applyTransportOrderPolicy, applyTransportResultPolicy, searchRuleOnlyOutcome, fireRuleOnlyOutcome, transportOrderRuleOnlyOutcome, transportResultRuleOnlyOutcome, serializeAdoptedOutput, stableStringify, hashText } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiPolicy";
import type { PolicyContext, PolicyOutcome, AdoptedOutput } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiPolicy";
import { buildSearchSystemPrompt, buildSearchUserPrompt, buildFireSystemPrompt, buildFireUserPrompt, buildTransportSystemPrompt, buildTransportUserPrompt, buildDeliveryResultSystemPrompt, buildDeliveryResultUserPrompt, resolveSearchObservationFor, resolveFireObservationFor, resolveTransportObservationFor } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiPrompts";
export const DEFAULT_ADVISOR_TIMEOUT_MS: number = 2500;
export const MAX_AUDIT_ENTRIES: number = 30;
export const DEFAULT_MAX_OUTPUT_TOKENS: number = 128;
interface ActiveRequest {
    requestId: string;
    role: NodeRole;
    trigger: AdvisorTrigger;
    missionId: string;
    taskId: string;
    input: AdvisorRequestInput;
    epoch: number;
    signature: string;
    inputHash: string;
    promptVersion: string;
    startedAt: number;
    timerId: number;
    expired: boolean;
    settled: boolean;
    invalidReason: string;
}
interface BuiltPrompt {
    systemPrompt: string;
    userPrompt: string;
}
function normalizePoint(point: PointLike | undefined | null): PointLike {
    if (point === undefined || point === null) {
        return { x: NaN, y: NaN };
    }
    return {
        x: typeof point.x === 'number' ? point.x : NaN,
        y: typeof point.y === 'number' ? point.y : NaN
    };
}
function cloneObservation(observation: AdvisorObservation | undefined): AdvisorObservation | undefined {
    if (observation === undefined || observation === null) {
        return undefined;
    }
    try {
        return JSON.parse(JSON.stringify(observation)) as AdvisorObservation;
    }
    catch (err) {
        return undefined;
    }
}
function normalizeInput(input: AdvisorRequestInput): AdvisorRequestInput {
    const progress: number = typeof input.progress === 'number' && Number.isFinite(input.progress) ? input.progress : 0;
    const battery: number = typeof input.battery === 'number' ? input.battery : NaN;
    const normalized: AdvisorRequestInput = {
        role: input.role,
        missionId: typeof input.missionId === 'string' ? input.missionId : '',
        taskId: typeof input.taskId === 'string' ? input.taskId : '',
        trigger: input.trigger,
        progress: progress,
        battery: battery,
        position: normalizePoint(input.position),
        targetPosition: normalizePoint(input.targetPosition),
        observation: cloneObservation(input.observation)
    };
    return normalized;
}
export class RoleAdvisor {
    private runtime: LocalModelRuntime;
    private timeoutMs: number;
    private role: NodeRole = 'search';
    private display: AdvisorDisplayState = createInitialAdvisorState('search');
    private listener: AdvisorDisplayListener | undefined = undefined;
    private audits: Array<AiAuditEntry> = [];
    private running: ActiveRequest | undefined = undefined;
    private pending: ActiveRequest | undefined = undefined;
    private seq: number = 0;
    /** 角色代际：每次 initializeRole / cancelAll 自增，旧代际的一切回调与待办作废。 */
    private epoch: number = 0;
    constructor(backend?: LocalModelBackend, spec?: LocalModelSpec, timeoutMs?: number) {
        this.runtime = new LocalModelRuntime(backend, spec);
        this.timeoutMs = typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0
            ? timeoutMs : DEFAULT_ADVISOR_TIMEOUT_MS;
        this.display = createInitialAdvisorState(this.role);
        this.display.modelLabel = modelLabelFor(this.runtime.getSpec());
    }
    /** 注册展示监听；注册时立即同步推送一次当前快照。单监听者（重复调用替换旧的）。 */
    onUpdate(listener: AdvisorDisplayListener): void {
        this.listener = listener;
        this.notify();
    }
    /** 解除监听（teardown 用）；不会改变当前展示与审计。 */
    clearListener(): void {
        this.listener = undefined;
    }
    /** 更换可注入后端（自动化测试假后端 / 未来真实推理适配器）。 */
    setBackend(backend: LocalModelBackend): void {
        if (backend === undefined || backend === null) {
            return;
        }
        this.runtime.setBackend(backend);
        this.refreshModelLabel();
    }
    /** 注入真实模型规格（路径/哈希等由接入方提供；本模块不内置任何本机敏感路径）。 */
    setModelSpec(spec: LocalModelSpec): void {
        if (spec === undefined || spec === null) {
            return;
        }
        this.runtime.setSpec(spec);
        this.refreshModelLabel();
    }
    getTimeoutMs(): number {
        return this.timeoutMs;
    }
    isModelLoaded(): boolean {
        return this.runtime.isLoaded();
    }
    getRuntime(): LocalModelRuntime {
        return this.runtime;
    }
    /** 显式卸载本地模型（释放后端资源）；不改变当前展示与审计。 */
    async unloadModel(): Promise<void> {
        await this.runtime.unload();
    }
    private refreshModelLabel(): void {
        if (!this.display.applicable) {
            return;
        }
        const next: AdvisorDisplayState = cloneAdvisorDisplayState(this.display);
        next.modelLabel = modelLabelFor(this.runtime.getSpec());
        this.display = next;
        this.notify();
    }
    /**
     * 按当前角色重置：取消在飞请求与待办、清空旧结论与展示，按适用性给 idle / not_applicable。
     * 不清审计历史；04/05 不加载模型、不调用后端。会同步 notify 一次。
     */
    initializeRole(role: NodeRole): void {
        if (typeof role !== 'string' || !isValidNodeRole(role)) {
            return;
        }
        this.epoch = this.epoch + 1;
        this.cancelRunningForReset('请求已取消：角色初始化/切换，不发布结果');
        this.pending = undefined;
        this.role = role;
        const fresh: AdvisorDisplayState = createInitialAdvisorState(role);
        fresh.auditCount = this.audits.length;
        if (fresh.applicable) {
            fresh.modelLabel = modelLabelFor(this.runtime.getSpec());
        }
        this.display = fresh;
        this.notify();
    }
    /**
     * 取消全部在飞请求与待办，并把当前展示清为“已取消、无结论”（审计保留）。
     * 适用角色显示 cancelled；04/05 保持 not_applicable。会同步 notify 一次。
     */
    cancelAll(): void {
        this.epoch = this.epoch + 1;
        this.cancelRunningForReset('请求已取消：reset/dispose/cancelAll，不发布结果');
        this.pending = undefined;
        if (!this.display.applicable) {
            const freshNA: AdvisorDisplayState = createInitialAdvisorState(this.role);
            freshNA.auditCount = this.audits.length;
            this.display = freshNA;
            return;
        }
        const fresh: AdvisorDisplayState = createInitialAdvisorState(this.role);
        fresh.phase = 'cancelled';
        fresh.statusLabel = advisorPhaseLabel('cancelled');
        fresh.mode = 'none';
        fresh.modeLabel = advisorModeLabel('none', true);
        fresh.modelLabel = modelLabelFor(this.runtime.getSpec());
        fresh.auditCount = this.audits.length;
        this.display = fresh;
        this.notify();
    }
    private cancelRunningForReset(reason: string): void {
        const active: ActiveRequest | undefined = this.running;
        this.running = undefined;
        if (active === undefined) {
            return;
        }
        if (!active.settled) {
            active.settled = true;
            if (active.timerId !== -1) {
                clearTimeout(active.timerId);
                active.timerId = -1;
            }
            this.runtime.cancel(active.requestId);
            const latency: number = active.startedAt > 0 ? Math.max(0, Date.now() - active.startedAt) : 0;
            this.pushAudit(active, 'none', '', '', [], latency, reason, false, '');
        }
    }
    /**
     * 提交一次研判请求：完全非阻塞（立即返回 void），内部异步加载/推理/校验/兜底。
     * - input.role 必须是当前 initializeRole 的角色，否则视为过期/串台请求丢弃；
     * - 04/05 永不请求后端，保持 not_applicable；
     * - 同一时刻在飞请求的完全相同重复触发会被合并；更新请求会取代旧的 running/pending，旧结果不发布。
     */
    request(input: AdvisorRequestInput): void {
        try {
            this.acceptRequest(input);
        }
        catch (err) {
            // 入口绝不向 TaskSimulator 的 onStep/定时器抛异常。
        }
    }
    private acceptRequest(input: AdvisorRequestInput): void {
        if (input === undefined || input === null) {
            return;
        }
        const roleValue: string = typeof input.role === 'string' ? input.role : '';
        if (!isValidNodeRole(roleValue)) {
            return;
        }
        if (roleValue !== this.role) {
            return;
        }
        if (!isAiCapableRole(this.role)) {
            return;
        }
        if (!this.display.applicable) {
            return;
        }
        const normalized: AdvisorRequestInput = normalizeInput(input);
        const triggerValue: string = typeof normalized.trigger === 'string' ? normalized.trigger : '';
        let invalidReason: string = '';
        if (!isValidTrigger(triggerValue)) {
            invalidReason = '非法触发原因（' + triggerValue + '）：已拒绝调用本地模型，直接采用规则兜底';
        }
        else if (!isTriggerAllowedForRole(this.role, triggerValue)) {
            invalidReason = '触发原因 ' + triggerValue + ' 与当前角色 ' + this.role + ' 不匹配：已拒绝调用本地模型，直接采用规则兜底';
        }
        const canonical: string = stableStringify(normalized as Object);
        const inputHash: string = hashText(canonical);
        const signature: string = inputHash + '|' + this.role + '|' + triggerValue;
        if (this.pending !== undefined && this.pending.signature === signature) {
            return;
        }
        if (this.running !== undefined && this.pending === undefined && !this.running.expired && this.running.signature === signature) {
            return;
        }
        this.seq = this.seq + 1;
        const missionTag: string = normalized.missionId.trim().length > 0 ? normalized.missionId.trim() : 'm0';
        const requestId: string = 'ai_' + this.role + '_' + missionTag + '_' + this.seq.toString();
        const req: ActiveRequest = {
            requestId: requestId,
            role: this.role,
            trigger: normalized.trigger,
            missionId: normalized.missionId,
            taskId: normalized.taskId,
            input: normalized,
            epoch: this.epoch,
            signature: signature,
            inputHash: inputHash,
            promptVersion: getPromptVersion(this.role),
            startedAt: Date.now(),
            timerId: -1,
            expired: false,
            settled: false,
            invalidReason: invalidReason
        };
        const active: ActiveRequest | undefined = this.running;
        if (active === undefined) {
            this.dispatch(req);
            return;
        }
        // 新请求取代旧 running：旧请求标过期并尽力取消，它的迟到结果一律不发布；只保留最新 pending。
        if (!active.settled) {
            active.expired = true;
            this.runtime.cancel(active.requestId);
        }
        this.pending = req;
        // 等待期间展示也应对应最新请求身份（尚未有结论）。
        this.publishWaiting(req);
    }
    private dispatch(req: ActiveRequest): void {
        if (req.epoch !== this.epoch || req.settled) {
            return;
        }
        this.running = req;
        req.startedAt = Date.now();
        if (req.invalidReason.length > 0) {
            const outcome: PolicyOutcome = this.ruleOnlyOutcome(req);
            this.finishRuleFallback(req, req.invalidReason, [], '', outcome);
            return;
        }
        req.timerId = setTimeout(() => {
            this.onTimeout(req);
        }, this.timeoutMs);
        this.publishInProgress(req, 'loading', 0);
        this.execute(req);
    }
    private startNext(): void {
        if (this.running !== undefined) {
            return;
        }
        const next: ActiveRequest | undefined = this.pending;
        this.pending = undefined;
        if (next === undefined) {
            return;
        }
        if (next.epoch !== this.epoch || next.settled) {
            return;
        }
        this.dispatch(next);
    }
    private async execute(req: ActiveRequest): Promise<void> {
        if (req.settled || this.running !== req || req.epoch !== this.epoch) {
            return;
        }
        try {
            try {
                await this.runtime.load(req.role);
            }
            catch (err) {
                if (req.settled) {
                    return;
                }
                if (!this.isCurrent(req)) {
                    this.handleStale(req, '');
                    return;
                }
                this.finishRuleFallback(req, this.reasonFromError(err as Object, '加载本地模型'), [], '', this.ruleOnlyOutcome(req));
                return;
            }
            if (req.settled) {
                return;
            }
            if (!this.isCurrent(req)) {
                this.handleStale(req, '');
                return;
            }
            this.publishInProgress(req, 'thinking', Date.now() - req.startedAt);
            if (req.settled || !this.isCurrent(req)) {
                return;
            }
            const spec: LocalModelSpec = this.runtime.getSpec();
            const built: BuiltPrompt = this.buildPrompt(req);
            const maxTokens: number = typeof spec.maxOutputTokens === 'number' && Number.isFinite(spec.maxOutputTokens) &&
                spec.maxOutputTokens > 0 ? spec.maxOutputTokens : DEFAULT_MAX_OUTPUT_TOKENS;
            const generateRequest: LocalModelGenerateRequest = {
                requestId: req.requestId,
                spec: cloneLocalModelSpec(spec),
                role: req.role,
                promptVersion: req.promptVersion,
                systemPrompt: built.systemPrompt,
                userPrompt: built.userPrompt,
                maxOutputTokens: maxTokens,
                timeoutMs: this.timeoutMs
            };
            let result: LocalModelGenerateResult;
            try {
                result = await this.runtime.generate(generateRequest);
            }
            catch (err) {
                if (req.settled) {
                    return;
                }
                if (!this.isCurrent(req)) {
                    this.handleStale(req, '');
                    return;
                }
                this.finishRuleFallback(req, this.reasonFromError(err as Object, '本地模型生成'), [], '', this.ruleOnlyOutcome(req));
                return;
            }
            let rawText: string = '';
            let shapeOk: boolean = false;
            if (result !== undefined && result !== null && typeof result === 'object' && typeof result.rawText === 'string') {
                rawText = result.rawText;
                shapeOk = true;
            }
            if (req.settled) {
                return;
            }
            if (!this.isCurrent(req)) {
                this.handleStale(req, rawText);
                return;
            }
            if (!shapeOk) {
                this.finishRuleFallback(req, '本地模型返回格式非法（rawText 必须是字符串）：已采用规则兜底', ['后端返回结果缺少字符串 rawText'], '', this.ruleOnlyOutcome(req));
                return;
            }
            if (rawText.length > 16384) {
                this.finishRuleFallback(req, '模型输出超长（超过 16384 字符），已丢弃并采用规则兜底', ['rawText 超长'], rawText.slice(0, 16384), this.ruleOnlyOutcome(req));
                return;
            }
            const outcome: PolicyOutcome = this.applyModelPolicy(req, rawText);
            if (req.settled) {
                return;
            }
            if (!this.isCurrent(req)) {
                this.handleStale(req, rawText);
                return;
            }
            if (outcome.ok) {
                this.finishLocal(req, rawText, outcome);
            }
            else {
                const errorsText: string = outcome.errors.length > 0 ? outcome.errors.join('；') : '未知校验错误';
                this.finishRuleFallback(req, '模型输出未通过严格校验，已采用规则兜底：' + errorsText, outcome.errors, rawText, outcome);
            }
        }
        catch (err) {
            if (req.settled) {
                return;
            }
            if (!this.isCurrent(req)) {
                this.handleStale(req, '');
                return;
            }
            this.finishRuleFallback(req, '本地模型处理发生异常，已采用规则兜底：' + this.reasonFromError(err as Object, '研判流程'), [], '', this.ruleOnlyOutcome(req));
        }
    }
    private isCurrent(req: ActiveRequest): boolean {
        return !req.settled && !req.expired && req.epoch === this.epoch && this.running === req && this.role === req.role;
    }
    private buildPrompt(req: ActiveRequest): BuiltPrompt {
        if (req.role === 'search') {
            return { systemPrompt: buildSearchSystemPrompt(), userPrompt: buildSearchUserPrompt(req.input, req.requestId) };
        }
        if (req.role === 'scout') {
            return { systemPrompt: buildFireSystemPrompt(), userPrompt: buildFireUserPrompt(req.input, req.requestId) };
        }
        if (req.trigger === 'delivery_result') {
            return {
                systemPrompt: buildDeliveryResultSystemPrompt(),
                userPrompt: buildDeliveryResultUserPrompt(req.input, req.requestId)
            };
        }
        return { systemPrompt: buildTransportSystemPrompt(), userPrompt: buildTransportUserPrompt(req.input, req.requestId) };
    }
    private policyContext(req: ActiveRequest): PolicyContext {
        return {
            requestId: req.requestId,
            role: req.role,
            missionId: req.missionId,
            taskId: req.taskId,
            trigger: req.trigger,
            promptVersion: req.promptVersion,
            spec: this.runtime.getSpec()
        };
    }
    private applyModelPolicy(req: ActiveRequest, rawText: string): PolicyOutcome {
        const ctx: PolicyContext = this.policyContext(req);
        if (req.role === 'search') {
            return applySearchPolicy(rawText, ctx, resolveSearchObservationFor(req.input));
        }
        if (req.role === 'scout') {
            return applyFirePolicy(rawText, ctx, resolveFireObservationFor(req.input));
        }
        const transportObs = resolveTransportObservationFor(req.input);
        if (req.trigger === 'delivery_result') {
            return applyTransportResultPolicy(rawText, ctx, transportObs, req.input.progress);
        }
        return applyTransportOrderPolicy(rawText, ctx, transportObs);
    }
    private ruleOnlyOutcome(req: ActiveRequest): PolicyOutcome {
        if (req.role === 'search') {
            return searchRuleOnlyOutcome(resolveSearchObservationFor(req.input));
        }
        if (req.role === 'scout') {
            return fireRuleOnlyOutcome(resolveFireObservationFor(req.input));
        }
        const transportObs = resolveTransportObservationFor(req.input);
        if (req.trigger === 'delivery_result') {
            return transportResultRuleOnlyOutcome(transportObs, req.input.progress);
        }
        return transportOrderRuleOnlyOutcome(transportObs);
    }
    private readErrorField(err: Object | undefined, field: string): string {
        if (err === undefined || err === null) {
            return '';
        }
        try {
            const rec: Record<string, Object> = err as Record<string, Object>;
            const value: Object = rec[field];
            if (typeof value === 'string') {
                return value as string;
            }
        }
        catch (e) {
            return '';
        }
        return '';
    }
    private reasonFromError(err: Object | undefined, stage: string): string {
        const code: string = this.readErrorField(err, 'code');
        let message: string = this.readErrorField(err, 'message');
        if (message.length === 0 && err !== undefined && err !== null) {
            try {
                message = String(err);
            }
            catch (e) {
                message = '';
            }
        }
        if (code === ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED) {
            return '本地模型运行时未接入（LOCAL_MODEL_RUNTIME_NOT_INTEGRATED）：当前仅预留加载接口与规则兜底，未执行真实推理';
        }
        if (code === ERR_MODEL_SPEC_INVALID) {
            return '本地模型规格未配置或不合法（MODEL_SPEC_INVALID）：' + message + '；已采用规则兜底';
        }
        if (code === ERR_ROLE_NOT_AI_CAPABLE) {
            return '本角色不加载本地模型（ROLE_NOT_AI_CAPABLE）；已采用规则兜底';
        }
        if (code.length > 0) {
            return stage + '失败（' + code + '）：' + (message.length > 0 ? message : '后端异常') + '；已采用规则兜底';
        }
        return stage + '失败：' + (message.length > 0 ? message : '未知异常') + '；已采用规则兜底';
    }
    private onTimeout(req: ActiveRequest): void {
        if (req.settled) {
            return;
        }
        req.timerId = -1;
        const wasCurrent: boolean = this.isCurrent(req);
        const latency: number = req.startedAt > 0 ? Math.max(0, Date.now() - req.startedAt) : this.timeoutMs;
        req.settled = true;
        req.expired = true;
        if (this.running === req) {
            this.running = undefined;
        }
        this.runtime.cancel(req.requestId);
        if (wasCurrent) {
            const reason: string = '本地模型响应超时（超过 ' + this.timeoutMs.toString() + 'ms），已取消并采用规则兜底';
            const outcome: PolicyOutcome = this.ruleOnlyOutcome(req);
            this.pushAudit(req, 'rule_fallback', '', serializeAdoptedOutput(outcome.output), [], latency, reason, false, outcome.ruleOutcome);
            this.display = this.buildTerminalView(req, outcome, 'rule_fallback', 'rule_fallback', latency, reason, '', false);
            this.notify();
        }
        else {
            this.pushAudit(req, 'none', '', '', [], latency, '请求已被更新请求取代或已取消，超时结果不发布', false, '');
        }
        this.startNext();
    }
    private handleStale(req: ActiveRequest, rawText: string): void {
        if (req.settled) {
            return;
        }
        req.settled = true;
        if (req.timerId !== -1) {
            clearTimeout(req.timerId);
            req.timerId = -1;
        }
        if (this.running === req) {
            this.running = undefined;
        }
        const latency: number = req.startedAt > 0 ? Math.max(0, Date.now() - req.startedAt) : 0;
        this.pushAudit(req, 'none', rawText, '', [], latency, '请求已被更新的请求取代，迟到输出丢弃不发布', false, '');
        this.startNext();
    }
    private finishLocal(req: ActiveRequest, rawText: string, outcome: PolicyOutcome): void {
        if (req.settled) {
            return;
        }
        req.settled = true;
        if (req.timerId !== -1) {
            clearTimeout(req.timerId);
            req.timerId = -1;
        }
        if (this.running === req) {
            this.running = undefined;
        }
        const latency: number = req.startedAt > 0 ? Math.max(0, Date.now() - req.startedAt) : 0;
        const publishable: boolean = req.epoch === this.epoch && !req.expired && req.role === this.role;
        if (!publishable) {
            this.pushAudit(req, 'none', rawText, '', [], latency, '请求已过期，模型输出丢弃不发布', false, outcome.ruleOutcome);
            this.startNext();
            return;
        }
        this.pushAudit(req, 'local_llm', rawText, serializeAdoptedOutput(outcome.output), [], latency, '', outcome.conflict, outcome.ruleOutcome);
        this.display = this.buildTerminalView(req, outcome, 'ready', 'local_llm', latency, '', rawText, outcome.conflict);
        this.notify();
        this.startNext();
    }
    private finishRuleFallback(req: ActiveRequest, reason: string, validationErrors: Array<string>, rawText: string, outcome: PolicyOutcome): void {
        if (req.settled) {
            return;
        }
        req.settled = true;
        if (req.timerId !== -1) {
            clearTimeout(req.timerId);
            req.timerId = -1;
        }
        if (this.running === req) {
            this.running = undefined;
        }
        const latency: number = req.startedAt > 0 ? Math.max(0, Date.now() - req.startedAt) : 0;
        const publishable: boolean = req.epoch === this.epoch && !req.expired && req.role === this.role;
        if (!publishable) {
            this.pushAudit(req, 'none', rawText, '', validationErrors, latency, '请求已过期，规则兜底结果丢弃不发布', false, outcome.ruleOutcome);
            this.startNext();
            return;
        }
        this.pushAudit(req, 'rule_fallback', rawText, serializeAdoptedOutput(outcome.output), validationErrors, latency, reason, false, outcome.ruleOutcome);
        this.display = this.buildTerminalView(req, outcome, 'rule_fallback', 'rule_fallback', latency, reason, rawText, false);
        this.notify();
        this.startNext();
    }
    private pushAudit(req: ActiveRequest, mode: AdvisorMode | 'none', rawOutput: string, validatedOutput: string, validationErrors: Array<string>, latencyMs: number, fallbackReason: string, conflict: boolean, ruleOutcome: string): void {
        const spec: LocalModelSpec = this.runtime.getSpec();
        const entry: AiAuditEntry = {
            requestId: req.requestId,
            role: req.role,
            missionId: req.missionId,
            taskId: req.taskId,
            modelId: spec.modelId,
            modelHash: spec.expectedSha256,
            promptVersion: req.promptVersion,
            inputHash: req.inputHash,
            rawOutput: rawOutput,
            validatedOutput: validatedOutput,
            validationErrors: validationErrors.slice(),
            mode: mode,
            latencyMs: latencyMs,
            fallbackReason: fallbackReason,
            timestampMs: Date.now(),
            conflict: conflict,
            ruleOutcome: ruleOutcome
        };
        this.audits.push(entry);
        while (this.audits.length > MAX_AUDIT_ENTRIES) {
            this.audits.shift();
        }
    }
    private publishInProgress(req: ActiveRequest, phase: AdvisorPhase, latencyMs: number): void {
        if (!this.isPublishableWaiting(req)) {
            return;
        }
        const view: AdvisorDisplayState = createInitialAdvisorState(req.role);
        view.phase = phase;
        view.statusLabel = advisorPhaseLabel(phase);
        view.mode = 'local_llm';
        view.modeLabel = advisorModeLabel('local_llm', true);
        view.modelLabel = modelLabelFor(this.runtime.getSpec());
        view.promptVersion = req.promptVersion;
        view.latencyMs = latencyMs > 0 ? latencyMs : 0;
        view.requestId = req.requestId;
        view.missionId = req.missionId;
        view.taskId = req.taskId;
        view.auditCount = this.audits.length;
        this.display = view;
        this.notify();
    }
    private publishWaiting(req: ActiveRequest): void {
        this.publishInProgress(req, 'loading', 0);
    }
    private isPublishableWaiting(req: ActiveRequest): boolean {
        return req.epoch === this.epoch && req.role === this.role && !req.expired && this.display.applicable;
    }
    private buildTerminalView(req: ActiveRequest, outcome: PolicyOutcome, phase: AdvisorPhase, mode: AdvisorMode, latencyMs: number, fallbackReason: string, rawOutput: string, conflict: boolean): AdvisorDisplayState {
        const out: AdoptedOutput = outcome.output;
        const view: AdvisorDisplayState = createInitialAdvisorState(req.role);
        view.phase = phase;
        view.statusLabel = advisorPhaseLabel(phase);
        view.mode = mode;
        view.modeLabel = advisorModeLabel(mode, true);
        view.decision = out.decision;
        view.decisionLabel = advisorDecisionLabel(out.decision);
        view.advice = out.adviceText;
        view.summary = out.summary;
        view.evidence = out.evidence.slice();
        view.warnings = out.warnings.slice();
        view.modelLabel = modelLabelFor(this.runtime.getSpec());
        view.promptVersion = req.promptVersion;
        view.latencyMs = latencyMs;
        view.fallbackReason = fallbackReason;
        view.requestId = req.requestId;
        view.missionId = req.missionId;
        view.taskId = req.taskId;
        view.ruleOutcome = outcome.ruleOutcome;
        view.ruleOutcomeLabel = ruleOutcomeLabel(outcome.ruleOutcome);
        view.conflict = conflict;
        view.auditCount = this.audits.length;
        view.rawOutput = rawOutput;
        view.validatedOutput = serializeAdoptedOutput(out);
        return view;
    }
    private notify(): void {
        const listener: AdvisorDisplayListener | undefined = this.listener;
        if (listener === undefined) {
            return;
        }
        const snapshot: AdvisorDisplayState = cloneAdvisorDisplayState(this.display);
        try {
            listener(snapshot);
        }
        catch (err) {
            // 监听者异常不得中断研判流程或影响兜底。
        }
    }
    /** 当前展示快照的深拷贝。 */
    getDisplayState(): AdvisorDisplayState {
        return cloneAdvisorDisplayState(this.display);
    }
    /** 审计记录拷贝，按时间从旧到新，最多最近 30 条。 */
    getAuditEntries(): Array<AiAuditEntry> {
        const out: Array<AiAuditEntry> = [];
        for (let i = 0; i < this.audits.length; i++) {
            out.push(cloneAuditEntry(this.audits[i]));
        }
        return out;
    }
}
/** 默认门面单例：ReservedLocalModelBackend（明确未接入）＋空占位规格；默认角色 search、idle。 */
export const roleAdvisor: RoleAdvisor = new RoleAdvisor();
