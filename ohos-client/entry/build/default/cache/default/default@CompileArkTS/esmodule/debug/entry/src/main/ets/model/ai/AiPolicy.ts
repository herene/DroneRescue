import type { NodeRole, AdvisorTrigger, LocalModelSpec, SearchObservation, FireObservation, TransportObservation, TransportInventoryItem } from './AiTypes';
import { evaluateSearchRules, evaluateFireRules, evaluateTransportRules, evaluateDeliveryResultRules, buildTransportAdvice, transportCheckPassed, kitCoversNeeds, computeKitWeight, formatNumber, formatKitList, kitName, FIRE_RADIUS_DEFAULT } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiRules";
import type { SearchRuleResult, FireRuleResult, TransportRuleResult, TransportAdvice, TransportCheck, DeliveryResultRuleResult, KitWeightResult } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/AiRules";
export const ADVISOR_SCHEMA_VERSION: string = 'ai-advisor-v1';
export interface PolicyContext {
    requestId: string;
    role: NodeRole;
    missionId: string;
    taskId: string;
    trigger: AdvisorTrigger;
    promptVersion: string;
    spec: LocalModelSpec;
}
/** 最终采用（规范化后）的研判结果；各角色只使用自己相关的字段。 */
export interface AdoptedOutput {
    decision: string;
    summary: string;
    evidence: Array<string>;
    warnings: Array<string>;
    /** 给 UI 的“建议详情”文本，全部来自规则核算或通过校验的模型字段。 */
    adviceText: string;
    /** 01 */
    priority: string;
    needsHint: Array<string>;
    handoffNote: string;
    /** 02 */
    severity: string;
    recommendedRadius: number;
    trend: string;
    /** 03 */
    kitIds: Array<string>;
    totalWeightKg: number;
    checks: Array<TransportCheck>;
}
export interface PolicyOutcome {
    /** true=模型原文通过严格校验并据此形成最终建议（mode=local_llm）；false=规则兜底。 */
    ok: boolean;
    errors: Array<string>;
    /** 仅当可信模型建议被硬规则覆盖时为 true。 */
    conflict: boolean;
    /** 最终采用的确定性规则结论。 */
    ruleOutcome: string;
    output: AdoptedOutput;
}
function emptyAdopted(): AdoptedOutput {
    return {
        decision: '',
        summary: '',
        evidence: [],
        warnings: [],
        adviceText: '',
        priority: '',
        needsHint: [],
        handoffNote: '',
        severity: '',
        recommendedRadius: 0,
        trend: '',
        kitIds: [],
        totalWeightKg: 0,
        checks: []
    };
}
function copyStrings(source: Array<string>): Array<string> {
    const out: Array<string> = [];
    for (let i = 0; i < source.length; i++) {
        out.push(source[i]);
    }
    return out;
}
/* ------------------------------------------------------------------ */
/* 读取 JSON 字段的工具                                                */
/* ------------------------------------------------------------------ */
interface ParsedRaw {
    ok: boolean;
    record: Record<string, Object> | undefined;
    errors: Array<string>;
}
/** 只容忍整段输出被单个 ``` 或 ```json 代码围栏包住的情况；其余前后缀文字一律视为非法 JSON。 */
export function parseRawJsonRecord(rawText: string): ParsedRaw {
    if (typeof rawText !== 'string') {
        return { ok: false, record: undefined, errors: ['模型返回内容不是字符串'] };
    }
    let text: string = rawText.trim();
    if (text.length === 0) {
        return { ok: false, record: undefined, errors: ['模型返回空内容，不是合法 JSON'] };
    }
    if (text.startsWith('```')) {
        const firstNewline: number = text.indexOf('\n');
        if (firstNewline < 0 || !text.endsWith('```')) {
            return { ok: false, record: undefined, errors: ['模型输出的代码围栏不完整，无法按 JSON 解析'] };
        }
        const fenceLabel: string = text.substring(3, firstNewline).trim().toLowerCase();
        if (fenceLabel !== '' && fenceLabel !== 'json') {
            return { ok: false, record: undefined, errors: ['模型输出不是 JSON 代码块（围栏标记为 ' + fenceLabel + '）'] };
        }
        text = text.substring(firstNewline + 1, text.length - 3).trim();
    }
    let parsed: Object | null = null;
    try {
        parsed = JSON.parse(text) as Object | null;
    }
    catch (err) {
        return { ok: false, record: undefined, errors: ['模型输出不是合法 JSON（解析失败）'] };
    }
    if (parsed === null || parsed === undefined || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, record: undefined, errors: ['模型输出必须是 JSON 对象'] };
    }
    return { ok: true, record: parsed as Record<string, Object>, errors: [] };
}
function readStringField(rec: Record<string, Object>, key: string): string | undefined {
    const value: Object = rec[key];
    if (typeof value === 'string') {
        return value;
    }
    return undefined;
}
function hasField(rec: Record<string, Object>, key: string): boolean {
    return rec[key] !== undefined;
}
function readRecordField(rec: Record<string, Object>, key: string): Record<string, Object> | undefined {
    const value: Object = rec[key];
    if (value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)) {
        return value as Record<string, Object>;
    }
    return undefined;
}
function readNumberField(rec: Record<string, Object>, key: string): number | undefined {
    const value: Object = rec[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
        return value;
    }
    return undefined;
}
/** 读取字符串数组并校验长度/条数；required=false 时缺失返回 []（不记错）。 */
function readStringArrayField(rec: Record<string, Object>, key: string, required: boolean, minItems: number, maxItems: number, maxLength: number, errors: Array<string>): Array<string> {
    const value: Object = rec[key];
    if (value === undefined) {
        if (required) {
            errors.push(key + ' 缺失');
        }
        return [];
    }
    if (!Array.isArray(value)) {
        errors.push(key + ' 必须是字符串数组');
        return [];
    }
    const items: Array<Object> = value as Array<Object>;
    if (items.length < minItems) {
        errors.push(key + ' 至少需要 ' + minItems + ' 条');
    }
    if (items.length > maxItems) {
        errors.push(key + ' 最多允许 ' + maxItems + ' 条，实际 ' + items.length + ' 条');
    }
    const out: Array<string> = [];
    for (let i = 0; i < items.length; i++) {
        const item: Object = items[i];
        if (typeof item !== 'string') {
            errors.push(key + '[' + i + '] 必须是字符串');
            continue;
        }
        const text: string = (item as string).trim();
        if (text.length === 0) {
            errors.push(key + '[' + i + '] 不能为空');
            continue;
        }
        if (text.length > maxLength) {
            errors.push(key + '[' + i + '] 超长（最多 ' + maxLength + ' 字符）');
            continue;
        }
        out.push(text);
    }
    return out;
}
/** 统一信封字段：存在则必须与本次请求一致（requestId/role/promptVersion 防止串台与伪造）。 */
function checkEnvelope(rec: Record<string, Object>, ctx: PolicyContext, errors: Array<string>): void {
    if (hasField(rec, 'requestId')) {
        const requestId: string | undefined = readStringField(rec, 'requestId');
        if (requestId === undefined || requestId !== ctx.requestId) {
            errors.push('requestId 回显与当前请求不一致');
        }
    }
    if (hasField(rec, 'role')) {
        const role: string | undefined = readStringField(rec, 'role');
        if (role === undefined || role !== ctx.role) {
            errors.push('role 回显与当前角色不一致');
        }
    }
    if (hasField(rec, 'schemaVersion')) {
        const version: string | undefined = readStringField(rec, 'schemaVersion');
        if (version === undefined || version !== ADVISOR_SCHEMA_VERSION) {
            errors.push('schemaVersion 必须为 ' + ADVISOR_SCHEMA_VERSION);
        }
    }
    if (hasField(rec, 'promptVersion')) {
        const version: string | undefined = readStringField(rec, 'promptVersion');
        if (version === undefined || version !== ctx.promptVersion) {
            errors.push('promptVersion 回显与当前提示词版本不一致');
        }
    }
    if (hasField(rec, 'mode')) {
        const mode: string | undefined = readStringField(rec, 'mode');
        if (mode === undefined || mode !== 'local_llm') {
            errors.push('模型输出 mode 只能回显 local_llm');
        }
    }
    if (hasField(rec, 'model')) {
        const model: string | undefined = readStringField(rec, 'model');
        if (model === undefined || ctx.spec.modelId.length === 0 || model !== ctx.spec.modelId) {
            errors.push('model 回显与已加载模型标识不一致');
        }
    }
}
function readSummary(rec: Record<string, Object>, errors: Array<string>): string {
    const value: Object = rec['summary'];
    if (typeof value !== 'string') {
        errors.push('summary 缺失或不是字符串');
        return '';
    }
    const text: string = (value as string).trim();
    if (text.length === 0) {
        errors.push('summary 不能为空');
        return '';
    }
    if (text.length > 400) {
        errors.push('summary 超长（最多 400 字符）');
        return '';
    }
    return text;
}
/* ------------------------------------------------------------------ */
/* 规范化文本                                                          */
/* ------------------------------------------------------------------ */
function priorityLabel(priority: string): string {
    if (priority === 'high') {
        return '高';
    }
    if (priority === 'normal') {
        return '普通';
    }
    if (priority === 'low') {
        return '低';
    }
    return priority;
}
function severityLabel(severity: string): string {
    if (severity === 'high') {
        return '高危';
    }
    if (severity === 'medium') {
        return '中危';
    }
    if (severity === 'low') {
        return '低危';
    }
    return severity;
}
function trendLabel(trend: string): string {
    if (trend === 'growing') {
        return '扩大';
    }
    if (trend === 'stable') {
        return '稳定';
    }
    if (trend === 'shrinking') {
        return '收缩';
    }
    if (trend === 'uncertain') {
        return '不确定';
    }
    return trend;
}
function needsHintNames(needsHint: Array<string>): string {
    if (needsHint.length === 0) {
        return '无';
    }
    const parts: Array<string> = [];
    for (let i = 0; i < needsHint.length; i++) {
        parts.push(kitName(needsHint[i]));
    }
    return parts.join('、');
}
export function searchAdviceText(advice: SearchRuleResult): string {
    return '建议优先级：' + priorityLabel(advice.advice.priority) + '\n建议携带物资：' +
        needsHintNames(advice.advice.needsHint) + '（仅建议，实际库存由 UAV-03 核对）\n交接备注：' + advice.advice.handoffNote;
}
export function fireAdviceText(advice: FireRuleResult): string {
    return '严重度：' + severityLabel(advice.advice.severity) + '（' + advice.advice.severity + '）\n建议警戒半径：' +
        formatNumber(advice.advice.recommendedRadius, 2) + '（规则允许范围 ' + formatNumber(10, 0) + '–' +
        formatNumber(20, 0) + '，最终半径由规则确定）\n趋势：' + trendLabel(advice.advice.trend) + '（' + advice.advice.trend + '）';
}
export function transportAdviceText(advice: TransportAdvice, inventory: Array<TransportInventoryItem>): string {
    const lines: Array<string> = [];
    lines.push('建议物资清单：' + formatKitList(advice.kitIds, inventory));
    lines.push('规则核算总重：' + formatNumber(advice.totalWeightKg, 3) + 'kg（每件按库存 weightKg 累加，不采用模型自报值）');
    let passed: number = 0;
    for (let i = 0; i < advice.checks.length; i++) {
        if (advice.checks[i].pass) {
            passed = passed + 1;
        }
    }
    lines.push('逐项核查（规则核算）：' + passed + '/' + advice.checks.length + ' 项通过');
    for (let i = 0; i < advice.checks.length; i++) {
        const check: TransportCheck = advice.checks[i];
        lines.push((check.pass ? '· [通过] ' : '· [未通过] ') + checkLabel(check.item) + '：' + check.reason);
    }
    return lines.join('\n');
}
function checkLabel(item: string): string {
    if (item === 'battery') {
        return '电量';
    }
    if (item === 'payload') {
        return '载重';
    }
    if (item === 'coordinates') {
        return '坐标';
    }
    if (item === 'hazard') {
        return '危险区';
    }
    if (item === 'duplicate') {
        return '重复投送';
    }
    if (item === 'source') {
        return '来源一致性';
    }
    if (item === 'inventory') {
        return '库存白名单与数量';
    }
    return item;
}
/* ------------------------------------------------------------------ */
/* 01 人员搜索策略                                                     */
/* ------------------------------------------------------------------ */
function searchAdoptedFromRule(rule: SearchRuleResult): AdoptedOutput {
    const out: AdoptedOutput = emptyAdopted();
    out.decision = rule.ruleOutcome;
    out.summary = rule.summary;
    out.evidence = copyStrings(rule.evidence);
    out.warnings = copyStrings(rule.warnings);
    out.priority = rule.advice.priority;
    out.needsHint = copyStrings(rule.advice.needsHint);
    out.handoffNote = rule.advice.handoffNote;
    out.adviceText = searchAdviceText(rule);
    return out;
}
function searchFallback(rule: SearchRuleResult, errors: Array<string>): PolicyOutcome {
    return { ok: false, errors: errors, conflict: false, ruleOutcome: rule.ruleOutcome, output: searchAdoptedFromRule(rule) };
}
export function applySearchPolicy(rawText: string, ctx: PolicyContext, obs: SearchObservation): PolicyOutcome {
    const rule: SearchRuleResult = evaluateSearchRules(obs);
    const parsed: ParsedRaw = parseRawJsonRecord(rawText);
    if (!parsed.ok || parsed.record === undefined) {
        return searchFallback(rule, parsed.errors);
    }
    const rec: Record<string, Object> = parsed.record;
    const errors: Array<string> = [];
    checkEnvelope(rec, ctx, errors);
    const decision: string | undefined = readStringField(rec, 'decision');
    const allowed: Array<string> = ['confirmed', 'suspected', 'false_alarm', 'continue_search'];
    if (decision === undefined || allowed.indexOf(decision) < 0) {
        errors.push('decision 缺失或不在允许枚举 confirmed/suspected/false_alarm/continue_search 内');
    }
    const summary: string = readSummary(rec, errors);
    const evidence: Array<string> = readStringArrayField(rec, 'evidence', true, 1, 8, 160, errors);
    const warnings: Array<string> = readStringArrayField(rec, 'warnings', true, 0, 8, 160, errors);
    const adviceRec: Record<string, Object> | undefined = readRecordField(rec, 'advice');
    let priority: string = '';
    let needsHint: Array<string> = [];
    let handoffNote: string = '';
    if (adviceRec === undefined) {
        errors.push('advice 缺失或不是对象');
    }
    else {
        const rawPriority: string | undefined = readStringField(adviceRec, 'priority');
        if (rawPriority === undefined || ['high', 'normal', 'low'].indexOf(rawPriority) < 0) {
            errors.push('advice.priority 必须是 high/normal/low');
        }
        else {
            priority = rawPriority;
        }
        const rawNeeds: Object = adviceRec['needsHint'];
        if (!Array.isArray(rawNeeds)) {
            errors.push('advice.needsHint 必须是物资枚举数组');
        }
        else {
            const needsArr: Array<Object> = rawNeeds as Array<Object>;
            const seen: Array<string> = [];
            for (let i = 0; i < needsArr.length; i++) {
                const item: Object = needsArr[i];
                if (typeof item !== 'string' || ['first_aid', 'water', 'blanket'].indexOf(item as string) < 0) {
                    errors.push('advice.needsHint 第 ' + i + ' 项不在预定义物资枚举 first_aid/water/blanket 内');
                    continue;
                }
                if (seen.indexOf(item as string) >= 0) {
                    errors.push('advice.needsHint 含重复项 ' + (item as string));
                    continue;
                }
                seen.push(item as string);
            }
            if (seen.length > 3) {
                errors.push('advice.needsHint 最多 3 项');
            }
            needsHint = seen;
        }
        const rawNote: string | undefined = readStringField(adviceRec, 'handoffNote');
        if (rawNote === undefined || rawNote.trim().length === 0) {
            errors.push('advice.handoffNote 必须是非空字符串');
        }
        else if (rawNote.trim().length > 300) {
            errors.push('advice.handoffNote 超长（最多 300 字符）');
        }
        else {
            handoffNote = rawNote.trim();
        }
    }
    if (errors.length > 0 || decision === undefined) {
        return searchFallback(rule, errors);
    }
    // 规则安全阀：证据不足时，模型不能把建议升级为 confirmed。
    if (!rule.evidenceSufficient && decision === 'confirmed') {
        return searchFallback(rule, ['模型建议 confirmed 越权：模拟候选证据未同时达到 detected/personCount/confidence/persistentFrames/insideSearchZone 门槛']);
    }
    const out: AdoptedOutput = emptyAdopted();
    out.decision = decision;
    out.summary = summary;
    out.evidence = evidence;
    out.warnings = warnings;
    out.priority = priority;
    out.needsHint = needsHint;
    out.handoffNote = handoffNote;
    const pseudoRule: SearchRuleResult = {
        ruleOutcome: decision,
        advice: { priority: priority, needsHint: needsHint, handoffNote: handoffNote },
        summary: summary,
        evidence: evidence,
        warnings: warnings,
        evidenceSufficient: rule.evidenceSufficient
    };
    out.adviceText = searchAdviceText(pseudoRule);
    // 规则达标但模型更保守（suspected/false_alarm/continue_search）：保留审慎的模型建议，不升级、不冲突。
    // 证据不足且模型未越权（suspected/false_alarm/continue_search）：同样采用模型给出的较具体非升级结论。
    return { ok: true, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: out };
}
/* ------------------------------------------------------------------ */
/* 02 火情侦察策略                                                     */
/* ------------------------------------------------------------------ */
function fireAdoptedFromRule(rule: FireRuleResult): AdoptedOutput {
    const out: AdoptedOutput = emptyAdopted();
    out.decision = rule.ruleOutcome;
    out.summary = rule.summary;
    out.evidence = copyStrings(rule.evidence);
    out.warnings = copyStrings(rule.warnings);
    out.severity = rule.advice.severity;
    out.recommendedRadius = rule.advice.recommendedRadius;
    out.trend = rule.advice.trend;
    out.adviceText = fireAdviceText(rule);
    return out;
}
function fireFallback(rule: FireRuleResult, errors: Array<string>): PolicyOutcome {
    return { ok: false, errors: errors, conflict: false, ruleOutcome: rule.ruleOutcome, output: fireAdoptedFromRule(rule) };
}
export function applyFirePolicy(rawText: string, ctx: PolicyContext, obs: FireObservation): PolicyOutcome {
    const rule: FireRuleResult = evaluateFireRules(obs);
    const parsed: ParsedRaw = parseRawJsonRecord(rawText);
    if (!parsed.ok || parsed.record === undefined) {
        return fireFallback(rule, parsed.errors);
    }
    const rec: Record<string, Object> = parsed.record;
    const errors: Array<string> = [];
    checkEnvelope(rec, ctx, errors);
    const decision: string | undefined = readStringField(rec, 'decision');
    const allowed: Array<string> = ['report_fire', 'recheck', 'continue_recon'];
    if (decision === undefined || allowed.indexOf(decision) < 0) {
        errors.push('decision 缺失或不在允许枚举 report_fire/recheck/continue_recon 内');
    }
    const summary: string = readSummary(rec, errors);
    const evidence: Array<string> = readStringArrayField(rec, 'evidence', true, 1, 8, 160, errors);
    const warnings: Array<string> = readStringArrayField(rec, 'warnings', true, 0, 8, 160, errors);
    const adviceRec: Record<string, Object> | undefined = readRecordField(rec, 'advice');
    let severity: string = '';
    let trend: string = '';
    let radius: number = 0;
    if (adviceRec === undefined) {
        errors.push('advice 缺失或不是对象');
    }
    else {
        const rawSeverity: string | undefined = readStringField(adviceRec, 'severity');
        if (rawSeverity === undefined || ['low', 'medium', 'high'].indexOf(rawSeverity) < 0) {
            errors.push('advice.severity 必须是 low/medium/high');
        }
        else {
            severity = rawSeverity;
        }
        const rawTrend: string | undefined = readStringField(adviceRec, 'trend');
        if (rawTrend === undefined || ['growing', 'stable', 'shrinking', 'uncertain'].indexOf(rawTrend) < 0) {
            errors.push('advice.trend 必须是 growing/stable/shrinking/uncertain');
        }
        else {
            trend = rawTrend;
        }
        const rawRadius: number | undefined = readNumberField(adviceRec, 'recommendedRadius');
        if (rawRadius === undefined || rawRadius < 10 || rawRadius > 20) {
            errors.push('advice.recommendedRadius 必须是 [10,20] 范围内的数值');
        }
        else {
            radius = rawRadius;
        }
    }
    if (errors.length > 0 || decision === undefined) {
        return fireFallback(rule, errors);
    }
    if (!rule.highRisk) {
        // 证据不足：模型不能凭自己报火或抬高中/高危严重度。
        if (decision === 'report_fire') {
            return fireFallback(rule, ['模型建议 report_fire 越权：模拟烟热证据未达到高危门槛（烟雾/火点评分/持续帧）']);
        }
        if (severity !== 'low') {
            return fireFallback(rule, ['证据不足时模型不得输出 ' + severity + ' 严重度或制造高危告警，仅允许 low + recheck/continue_recon']);
        }
        if (rule.ruleOutcome === 'recheck' && decision === 'continue_recon') {
            // 规则已要求复核，模型却想只继续侦察：规则更严，按规则覆盖并记冲突。
            const overridden: AdoptedOutput = fireAdoptedFromRule(rule);
            overridden.warnings.push('模型建议 continue_recon 轻于规则要求的 recheck，已按规则保持 recheck 并记冲突');
            return { ok: true, errors: [], conflict: true, ruleOutcome: rule.ruleOutcome, output: overridden };
        }
        const out: AdoptedOutput = emptyAdopted();
        out.decision = decision;
        out.summary = summary;
        out.evidence = evidence;
        out.warnings = warnings;
        out.severity = severity;
        out.recommendedRadius = radius;
        out.trend = trend;
        const pseudoRule: FireRuleResult = {
            ruleOutcome: decision,
            advice: { severity: severity, recommendedRadius: radius, trend: trend },
            summary: summary,
            evidence: evidence,
            warnings: warnings,
            highRisk: false
        };
        out.adviceText = fireAdviceText(pseudoRule);
        return { ok: true, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: out };
    }
    // 规则已判高危：最终结论是规则派生的四元组 report_fire / high / 半径 14 / 趋势 growing。
    // 模型不得降级、取消，也不得改写规则固定的半径或趋势；只有四项全部一致才采用模型措辞。
    if (decision === 'report_fire' && severity === 'high' && radius === FIRE_RADIUS_DEFAULT && trend === 'growing') {
        const out: AdoptedOutput = emptyAdopted();
        out.decision = 'report_fire';
        out.summary = summary;
        out.evidence = evidence;
        out.warnings = warnings;
        out.severity = 'high';
        out.recommendedRadius = radius;
        out.trend = trend;
        const pseudoRule: FireRuleResult = {
            ruleOutcome: 'report_fire',
            advice: { severity: 'high', recommendedRadius: radius, trend: trend },
            summary: summary,
            evidence: evidence,
            warnings: warnings,
            highRisk: true
        };
        out.adviceText = fireAdviceText(pseudoRule);
        return { ok: true, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: out };
    }
    const overridden: AdoptedOutput = fireAdoptedFromRule(rule);
    overridden.warnings.unshift('规则冲突：模型建议 decision=' + decision + '、severity=' + severity + '、recommendedRadius=' +
        formatNumber(radius, 3) + '、trend=' + trend + ' 偏离规则已固定的高危结论；已整体采用规则输出 report_fire / high / 半径 ' +
        FIRE_RADIUS_DEFAULT + ' / 趋势 growing，未采用模型建议的半径或趋势');
    return { ok: true, errors: [], conflict: true, ruleOutcome: rule.ruleOutcome, output: overridden };
}
/* ------------------------------------------------------------------ */
/* 03 物资运输策略                                                     */
/* ------------------------------------------------------------------ */
function transportInventoryOf(obs: TransportObservation): Array<TransportInventoryItem> {
    const out: Array<TransportInventoryItem> = [];
    const inventory: Array<TransportInventoryItem> = obs.inventory !== undefined && obs.inventory !== null
        ? obs.inventory : [];
    for (let i = 0; i < inventory.length; i++) {
        const item: TransportInventoryItem = inventory[i];
        if (item !== undefined && item !== null) {
            out.push({
                id: item.id,
                name: typeof item.name === 'string' ? item.name : kitName(item.id),
                qty: item.qty,
                weightKg: item.weightKg
            });
        }
    }
    return out;
}
function transportAdoptedFromRule(rule: TransportRuleResult, obs: TransportObservation): AdoptedOutput {
    const out: AdoptedOutput = emptyAdopted();
    out.decision = rule.ruleOutcome;
    out.summary = rule.summary;
    out.evidence = copyStrings(rule.evidence);
    out.warnings = copyStrings(rule.warnings);
    out.kitIds = copyStrings(rule.advice.kitIds);
    out.totalWeightKg = rule.advice.totalWeightKg;
    out.checks = rule.advice.checks.slice();
    out.adviceText = transportAdviceText(rule.advice, transportInventoryOf(obs));
    return out;
}
function transportFallback(rule: TransportRuleResult, obs: TransportObservation, errors: Array<string>): PolicyOutcome {
    return { ok: false, errors: errors, conflict: false, ruleOutcome: rule.ruleOutcome, output: transportAdoptedFromRule(rule, obs) };
}
export function applyTransportOrderPolicy(rawText: string, ctx: PolicyContext, obs: TransportObservation): PolicyOutcome {
    const rule: TransportRuleResult = evaluateTransportRules(obs);
    const parsed: ParsedRaw = parseRawJsonRecord(rawText);
    if (!parsed.ok || parsed.record === undefined) {
        return transportFallback(rule, obs, parsed.errors);
    }
    const rec: Record<string, Object> = parsed.record;
    const errors: Array<string> = [];
    checkEnvelope(rec, ctx, errors);
    const decision: string | undefined = readStringField(rec, 'decision');
    const allowed: Array<string> = ['proceed', 'hold_for_confirmation', 'reject'];
    if (decision === undefined || allowed.indexOf(decision) < 0) {
        errors.push('decision 缺失或不在允许枚举 proceed/hold_for_confirmation/reject 内');
    }
    const summary: string = readSummary(rec, errors);
    const evidence: Array<string> = readStringArrayField(rec, 'evidence', true, 1, 8, 160, errors);
    const warnings: Array<string> = readStringArrayField(rec, 'warnings', true, 0, 8, 160, errors);
    const adviceRec: Record<string, Object> | undefined = readRecordField(rec, 'advice');
    let kitIds: Array<string> = [];
    if (adviceRec === undefined) {
        errors.push('advice 缺失或不是对象');
    }
    else {
        const rawKit: Object = adviceRec['kitIds'];
        if (!Array.isArray(rawKit)) {
            errors.push('advice.kitIds 必须是字符串数组');
        }
        else {
            const arr: Array<Object> = rawKit as Array<Object>;
            if (arr.length === 0) {
                errors.push('advice.kitIds 不能为空');
            }
            if (arr.length > 24) {
                errors.push('advice.kitIds 条数异常（最多 24 件）');
            }
            for (let i = 0; i < arr.length; i++) {
                const item: Object = arr[i];
                if (typeof item !== 'string') {
                    errors.push('advice.kitIds[' + i + '] 必须是字符串 id');
                    continue;
                }
                kitIds.push(item as string);
            }
        }
    }
    if (errors.length > 0 || decision === undefined) {
        return transportFallback(rule, obs, errors);
    }
    // 白名单 / 库存上限按出现次数校验；重量完全由规则按库存表重算。
    const inventory: Array<TransportInventoryItem> = transportInventoryOf(obs);
    const weightResult: KitWeightResult = computeKitWeight(kitIds, inventory);
    for (let i = 0; i < weightResult.unknownIds.length; i++) {
        errors.push('advice.kitIds 含库存白名单中不存在的物资或数据无效：' + weightResult.unknownIds[i]);
    }
    for (let i = 0; i < weightResult.exceededIds.length; i++) {
        errors.push('advice.kitIds 中 ' + weightResult.exceededIds[i] + ' 的出现次数超过库存 qty');
    }
    const maxPayload: number = obs.constraints !== undefined && obs.constraints !== null ? obs.constraints.maxPayloadKg : NaN;
    // 模型自报的 totalWeightKg 只是待核对数据：必须与规则按库存表重算的值一致（容差 0.0005kg），否则视为校验失败。
    const rawReportedTotal: Object | undefined = adviceRec !== undefined ? adviceRec['totalWeightKg'] : undefined;
    if (typeof rawReportedTotal !== 'number') {
        errors.push('advice.totalWeightKg 缺失或不是数值（规则重算为 ' + formatNumber(weightResult.totalWeightKg, 3) + 'kg）');
    }
    else {
        const reportedTotal: number = rawReportedTotal as number;
        if (!Number.isFinite(reportedTotal)) {
            errors.push('advice.totalWeightKg 不是有限数值（规则重算为 ' + formatNumber(weightResult.totalWeightKg, 3) + 'kg）');
        }
        else if (Math.abs(reportedTotal - weightResult.totalWeightKg) > 0.0005) {
            errors.push('advice.totalWeightKg 自报 ' + reportedTotal.toString() + 'kg 与规则按库存表重算的 ' +
                formatNumber(weightResult.totalWeightKg, 3) + 'kg 不一致');
        }
    }
    if (errors.length > 0) {
        return transportFallback(rule, obs, errors);
    }
    if (decision === 'proceed' && !kitCoversNeeds(obs, kitIds)) {
        return transportFallback(rule, obs, ['模型建议 proceed 但 kitIds 未覆盖 needsHint 中的全部必需物资']);
    }
    const advice: TransportAdvice = buildTransportAdvice(obs, kitIds);
    const batteryOk: boolean = transportCheckPassed(advice, 'battery');
    const coordOk: boolean = transportCheckPassed(advice, 'coordinates');
    const hazardOk: boolean = transportCheckPassed(advice, 'hazard');
    const payloadOk: boolean = transportCheckPassed(advice, 'payload');
    const duplicateOk: boolean = transportCheckPassed(advice, 'duplicate');
    const sourceOk: boolean = transportCheckPassed(advice, 'source');
    const inventoryOk: boolean = transportCheckPassed(advice, 'inventory');
    const hardReject: boolean = !batteryOk || !coordOk || !hazardOk || !payloadOk;
    let ruleOutcomeNow: string = 'proceed';
    if (hardReject) {
        ruleOutcomeNow = 'reject';
    }
    else if (!duplicateOk || !sourceOk || !inventoryOk) {
        ruleOutcomeNow = 'hold_for_confirmation';
    }
    const adviceText: string = transportAdviceText(advice, inventory);
    // 情况 A：模型建议包自身触发硬拒绝（含超载），或规则整体 hold/reject。
    if (ruleOutcomeNow === 'reject') {
        if (decision === 'reject') {
            const out: AdoptedOutput = emptyAdopted();
            out.decision = 'reject';
            out.summary = summary;
            out.evidence = evidence.concat(rule.evidence.slice(3));
            out.warnings = warnings;
            out.kitIds = kitIds.slice();
            out.totalWeightKg = advice.totalWeightKg;
            out.checks = advice.checks.slice();
            out.adviceText = adviceText;
            return { ok: true, errors: [], conflict: false, ruleOutcome: 'reject', output: out };
        }
        // 模型说 proceed/hold，但硬约束（含建议包超载）不通过：规则覆盖。
        const out: AdoptedOutput = emptyAdopted();
        const failed: Array<string> = [];
        for (let i = 0; i < advice.checks.length; i++) {
            if (!advice.checks[i].pass) {
                failed.push(advice.checks[i].reason);
            }
        }
        out.decision = 'reject';
        out.summary = '规则结论：拒绝投送。硬约束未通过：' + failed.join('；') + '。模型建议 decision=' + decision +
            ' 不能覆盖硬规则，已按规则拒绝并记冲突。';
        out.evidence = evidence.concat(rule.evidence.slice(3));
        out.warnings = warnings.slice();
        out.warnings.unshift('规则冲突：模型建议 decision=' + decision + ' 与硬约束结果不一致，已按规则 ' + 'reject' + ' 覆盖');
        out.kitIds = kitIds.slice();
        out.totalWeightKg = advice.totalWeightKg;
        out.checks = advice.checks.slice();
        out.adviceText = adviceText;
        return { ok: true, errors: [], conflict: true, ruleOutcome: 'reject', output: out };
    }
    if (ruleOutcomeNow === 'hold_for_confirmation') {
        // 规则要求暂缓时：模型同样建议暂缓，或更保守地直接拒绝，都可保留（绝不把 reject 放宽成 hold）。
        if (decision === 'hold_for_confirmation' || decision === 'reject') {
            const out: AdoptedOutput = emptyAdopted();
            out.decision = decision;
            out.summary = summary;
            out.evidence = evidence.concat(['规则核算：总重 ' + formatNumber(advice.totalWeightKg, 3) + 'kg，存在待确认项（详见逐项核查）']);
            out.warnings = warnings;
            out.kitIds = kitIds.slice();
            out.totalWeightKg = advice.totalWeightKg;
            out.checks = advice.checks.slice();
            out.adviceText = adviceText;
            return { ok: true, errors: [], conflict: false, ruleOutcome: ruleOutcomeNow, output: out };
        }
        const out: AdoptedOutput = transportAdoptedFromRule(rule, obs);
        out.warnings.unshift('规则冲突：模型建议 decision=' + decision + ' 但规则存在待确认/硬约束项，已按规则 ' + rule.ruleOutcome +
            ' 覆盖');
        return { ok: true, errors: [], conflict: true, ruleOutcome: rule.ruleOutcome, output: out };
    }
    // 情况 B：规则核查（基于规则建议包）全部通过。模型给出更保守的 hold/reject 可保留；proceed 则采用模型建议包。
    const out: AdoptedOutput = emptyAdopted();
    out.decision = decision;
    out.summary = summary;
    out.evidence = evidence.concat(['规则核算：建议包 ' + formatKitList(kitIds, inventory) + '，总重 ' +
            formatNumber(advice.totalWeightKg, 3) + 'kg，硬约束全部通过']);
    out.warnings = warnings;
    out.kitIds = kitIds.slice();
    out.totalWeightKg = advice.totalWeightKg;
    out.checks = advice.checks.slice();
    out.adviceText = adviceText;
    return { ok: true, errors: [], conflict: false, ruleOutcome: ruleOutcomeNow, output: out };
}
/* ------------------------------------------------------------------ */
/* 03 完成摘要策略                                                     */
/* ------------------------------------------------------------------ */
function resultAdoptedFromRule(rule: DeliveryResultRuleResult, obs: TransportObservation): AdoptedOutput {
    const out: AdoptedOutput = emptyAdopted();
    out.decision = rule.decision;
    out.summary = rule.summary;
    out.evidence = copyStrings(rule.evidence);
    out.warnings = copyStrings(rule.warnings);
    out.kitIds = copyStrings(rule.advice.kitIds);
    out.totalWeightKg = rule.advice.totalWeightKg;
    out.checks = rule.advice.checks.slice();
    out.adviceText = transportAdviceText(rule.advice, transportInventoryOf(obs));
    return out;
}
export function applyTransportResultPolicy(rawText: string, ctx: PolicyContext, obs: TransportObservation, progress: number): PolicyOutcome {
    const rule: DeliveryResultRuleResult = evaluateDeliveryResultRules(obs, progress);
    const parsed: ParsedRaw = parseRawJsonRecord(rawText);
    if (!parsed.ok || parsed.record === undefined) {
        return { ok: false, errors: parsed.errors, conflict: false, ruleOutcome: rule.ruleOutcome,
            output: resultAdoptedFromRule(rule, obs) };
    }
    const rec: Record<string, Object> = parsed.record;
    const errors: Array<string> = [];
    checkEnvelope(rec, ctx, errors);
    const decision: string | undefined = readStringField(rec, 'decision');
    if (decision === undefined || decision !== 'report_success') {
        errors.push('delivery_result 的 decision 只能是 report_success');
    }
    const summary: string = readSummary(rec, errors);
    const evidence: Array<string> = readStringArrayField(rec, 'evidence', false, 0, 8, 160, errors);
    const warnings: Array<string> = readStringArrayField(rec, 'warnings', false, 0, 8, 160, errors);
    if (errors.length > 0 || decision === undefined) {
        return { ok: false, errors: errors, conflict: false, ruleOutcome: rule.ruleOutcome,
            output: resultAdoptedFromRule(rule, obs) };
    }
    if (rule.ruleOutcome !== 'report_success') {
        return { ok: false, errors: ['模型报告 report_success 越权：仿真进度 ' + formatNumber(progress, 1) + '% 未达 100%，不能把未完成说成成功'],
            conflict: false, ruleOutcome: rule.ruleOutcome, output: resultAdoptedFromRule(rule, obs) };
    }
    const out: AdoptedOutput = resultAdoptedFromRule(rule, obs);
    out.decision = 'report_success';
    out.summary = summary;
    out.evidence = evidence.length > 0 ? evidence.concat(['规则确认：仿真进度 100%，投送完成由模拟器/规则确定'])
        : copyStrings(rule.evidence);
    out.warnings = warnings;
    return { ok: true, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: out };
}
/* ------------------------------------------------------------------ */
/* 规则兜底入口（不经过模型输出解析）                                   */
/* ------------------------------------------------------------------ */
export function searchRuleOnlyOutcome(obs: SearchObservation): PolicyOutcome {
    const rule: SearchRuleResult = evaluateSearchRules(obs);
    return { ok: false, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: searchAdoptedFromRule(rule) };
}
export function fireRuleOnlyOutcome(obs: FireObservation): PolicyOutcome {
    const rule: FireRuleResult = evaluateFireRules(obs);
    return { ok: false, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: fireAdoptedFromRule(rule) };
}
export function transportOrderRuleOnlyOutcome(obs: TransportObservation): PolicyOutcome {
    const rule: TransportRuleResult = evaluateTransportRules(obs);
    return { ok: false, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: transportAdoptedFromRule(rule, obs) };
}
export function transportResultRuleOnlyOutcome(obs: TransportObservation, progress: number): PolicyOutcome {
    const rule: DeliveryResultRuleResult = evaluateDeliveryResultRules(obs, progress);
    return { ok: false, errors: [], conflict: false, ruleOutcome: rule.ruleOutcome, output: resultAdoptedFromRule(rule, obs) };
}
/** 与顺序无关的稳定字符串化（对象键按字典序），用于输入快照哈希。 */
export function stableStringify(value: Object | null | undefined): string {
    if (value === undefined || value === null) {
        return 'null';
    }
    const rawType: string = typeof value;
    if (rawType === 'string' || rawType === 'number' || rawType === 'boolean') {
        return JSON.stringify(value);
    }
    if (Array.isArray(value)) {
        const arr: Array<Object> = value as Array<Object>;
        const parts: Array<string> = [];
        for (let i = 0; i < arr.length; i++) {
            parts.push(stableStringify(arr[i]));
        }
        return '[' + parts.join(',') + ']';
    }
    const rec: Record<string, Object> = value as Record<string, Object>;
    const keys: Array<string> = Object.keys(rec);
    keys.sort();
    const parts: Array<string> = [];
    for (let i = 0; i < keys.length; i++) {
        const key: string = keys[i];
        if (rec[key] === undefined) {
            continue;
        }
        parts.push(JSON.stringify(key) + ':' + stableStringify(rec[key]));
    }
    return '{' + parts.join(',') + '}';
}
/** 纯 TS 稳定哈希：双 FNV-1a 32 位拼接成 16 位十六进制（非加密用途，仅审计输入快照用）。 */
export function hashText(text: string): string {
    let h1: number = 0x811c9dc5;
    let h2: number = 0x01000193 ^ 0x5bd1e995;
    for (let i = 0; i < text.length; i++) {
        const code: number = text.charCodeAt(i);
        h1 = h1 ^ code;
        h1 = Math.imul(h1, 0x01000193) >>> 0;
        h2 = h2 ^ ((code + i) & 0xffff);
        h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
    }
    const a: string = ('00000000' + h1.toString(16)).slice(-8);
    const b: string = ('00000000' + h2.toString(16)).slice(-8);
    return a + b;
}
/** 把最终采用结果规范化为稳定字符串（validatedOutput / 审计）。 */
export function serializeAdoptedOutput(out: AdoptedOutput): string {
    const lines: Array<string> = [];
    lines.push('decision=' + out.decision);
    lines.push('summary=' + out.summary);
    if (out.adviceText.length > 0) {
        lines.push('advice=' + out.adviceText.split('\n').join(' | '));
    }
    lines.push('evidence=' + JSON.stringify(out.evidence));
    lines.push('warnings=' + JSON.stringify(out.warnings));
    if (out.checks.length > 0) {
        const checkParts: Array<string> = [];
        for (let i = 0; i < out.checks.length; i++) {
            checkParts.push(out.checks[i].item + ':' + (out.checks[i].pass ? 'pass' : 'fail'));
        }
        lines.push('checks=' + checkParts.join(','));
        lines.push('totalWeightKg=' + formatNumber(out.totalWeightKg, 3));
    }
    return lines.join('\n');
}
