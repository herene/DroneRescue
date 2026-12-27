import type { AdvisorRequestInput, PointLike, SearchObservation, SearchCandidate, SearchCoverage, FireObservation, TransportObservation, TransportInventoryItem, TransportConstraints, HazardZone, AdvisorObservation } from './AiTypes';
/* ------------------------------------------------------------------ */
/* 通用数值工具                                                        */
/* ------------------------------------------------------------------ */
export function roundTo(value: number, digits: number): number {
    if (!Number.isFinite(value)) {
        return value;
    }
    const factor: number = Math.pow(10, digits);
    return Math.round(value * factor) / factor;
}
/** 把数值显示成去掉多余尾零的字符串；非有限值显示为“非法值”。 */
export function formatNumber(value: number, digits: number = 2): string {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
        return '非法值';
    }
    let text: string = value.toFixed(digits);
    if (text.indexOf('.') >= 0) {
        while (text.endsWith('0')) {
            text = text.substring(0, text.length - 1);
        }
        if (text.endsWith('.')) {
            text = text.substring(0, text.length - 1);
        }
    }
    return text;
}
export function clampProgress(progress: number): number {
    if (typeof progress !== 'number' || !Number.isFinite(progress)) {
        return 0;
    }
    if (progress < 0) {
        return 0;
    }
    if (progress > 100) {
        return 100;
    }
    return progress;
}
function readFinite(value: number, fallback: number): number {
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
function readPoint(point: PointLike | undefined | null): PointLike {
    if (point === undefined || point === null) {
        return { x: NaN, y: NaN };
    }
    return {
        x: typeof point.x === 'number' ? point.x : NaN,
        y: typeof point.y === 'number' ? point.y : NaN
    };
}
export function formatPoint(point: PointLike): string {
    return '(' + formatNumber(point.x) + ',' + formatNumber(point.y) + ')';
}
/* ------------------------------------------------------------------ */
/* 01 人员搜索                                                         */
/* ------------------------------------------------------------------ */
/** 原件 §3.3：personCount>=1、confidence>=0.70、persistentFrames>=3、insideSearchZone=true。 */
export const SEARCH_MIN_PERSON_COUNT: number = 1;
export const SEARCH_MIN_CONFIDENCE: number = 0.70;
export const SEARCH_MIN_PERSISTENT_FRAMES: number = 3;
/** 仿真场景常量（起点 A 区人员候选点，与既有终端仿真人物点一致；不是传感器实测）。 */
export const SIM_SEARCH_CANDIDATE_X: number = 30;
export const SIM_SEARCH_CANDIDATE_Y: number = 45;
export const SIM_SEARCH_ZONE: string = 'A';
export const SIM_SEARCH_TOTAL_CELLS: number = 60;
export const SIM_SEARCH_MAX_CONFIDENCE: number = 0.88;
export interface SearchAdvice {
    priority: string;
    needsHint: Array<string>;
    handoffNote: string;
}
export interface SearchRuleResult {
    ruleOutcome: string;
    advice: SearchAdvice;
    summary: string;
    evidence: Array<string>;
    warnings: Array<string>;
    evidenceSufficient: boolean;
}
/** 由仿真进度推导“模拟检测证据”（simulated=true）。progress 每 10% 增加一帧，60% 时 5 帧、置信度 0.88。 */
export function deriveSearchObservation(input: AdvisorRequestInput): SearchObservation {
    const progress: number = clampProgress(input.progress);
    const frames: number = Math.min(9, Math.max(0, Math.floor(progress / 10) - 1));
    const detected: boolean = frames >= 1;
    const confidence: number = detected ? roundTo(Math.min(SIM_SEARCH_MAX_CONFIDENCE, 0.40 + 0.096 * frames), 3) : 0;
    const searched: number = Math.round((progress / 100) * SIM_SEARCH_TOTAL_CELLS);
    return {
        simulated: true,
        zone: SIM_SEARCH_ZONE,
        detectorSource: 'simulated_vision',
        coverage: { searchedCells: searched, totalCells: SIM_SEARCH_TOTAL_CELLS },
        candidate: {
            detected: detected,
            personCount: detected ? 1 : 0,
            confidence: confidence,
            persistentFrames: frames,
            position: { x: SIM_SEARCH_CANDIDATE_X, y: SIM_SEARCH_CANDIDATE_Y },
            insideSearchZone: true
        }
    };
}
/** 01 规则评估：只认确定性证据门槛，不信任何模型自报的置信度。 */
export function evaluateSearchRules(obs: SearchObservation): SearchRuleResult {
    const candidate = obs.candidate;
    const detected: boolean = candidate.detected === true;
    const count: number = readFinite(candidate.personCount, 0);
    const confidence: number = readFinite(candidate.confidence, 0);
    const frames: number = readFinite(candidate.persistentFrames, 0);
    const inside: boolean = candidate.insideSearchZone === true;
    const zone: string = typeof obs.zone === 'string' && obs.zone.length > 0 ? obs.zone : SIM_SEARCH_ZONE;
    const source: string = typeof obs.detectorSource === 'string' && obs.detectorSource.length > 0
        ? obs.detectorSource : 'simulated_vision';
    const reasons: Array<string> = [];
    if (!detected) {
        reasons.push('未检测到人员候选');
    }
    if (detected && count < SEARCH_MIN_PERSON_COUNT) {
        reasons.push('候选人数不足（需≥' + SEARCH_MIN_PERSON_COUNT + '）');
    }
    if (detected && confidence < SEARCH_MIN_CONFIDENCE) {
        reasons.push('检测置信度 ' + formatNumber(confidence, 3) + ' 低于 ' + formatNumber(SEARCH_MIN_CONFIDENCE, 2) + ' 门槛');
    }
    if (detected && frames < SEARCH_MIN_PERSISTENT_FRAMES) {
        reasons.push('持续帧数 ' + formatNumber(frames) + ' 少于 ' + SEARCH_MIN_PERSISTENT_FRAMES + ' 帧');
    }
    if (detected && !inside) {
        reasons.push('候选位于 ' + zone + ' 区搜索范围之外');
    }
    const sufficient: boolean = detected && count >= SEARCH_MIN_PERSON_COUNT && confidence >= SEARCH_MIN_CONFIDENCE &&
        frames >= SEARCH_MIN_PERSISTENT_FRAMES && inside;
    const evidence: Array<string> = [];
    const simulatedTag: string = obs.simulated === true ? '模拟' : '外部';
    if (detected) {
        evidence.push(simulatedTag + '视觉候选 ' + formatNumber(count) + ' 人');
        evidence.push('检测置信度 ' + formatNumber(confidence, 3) + '（来源：' + source + '，检测器/规则证据，非模型自评）');
        evidence.push('连续出现 ' + formatNumber(frames) + ' 帧');
        evidence.push(inside ? '位于 ' + zone + ' 区搜索范围内' : '位于 ' + zone + ' 区搜索范围外');
    }
    else {
        const coverage: SearchCoverage | undefined = obs.coverage;
        const searchedCells: number = coverage !== undefined && coverage !== null ? readFinite(coverage.searchedCells, 0) : 0;
        const totalCells: number = coverage !== undefined && coverage !== null
            ? readFinite(coverage.totalCells, SIM_SEARCH_TOTAL_CELLS) : SIM_SEARCH_TOTAL_CELLS;
        evidence.push(simulatedTag + '视觉暂未检测到人员候选');
        evidence.push('已覆盖 ' + formatNumber(searchedCells) + '/' + formatNumber(totalCells) + ' 个搜索网格');
    }
    if (sufficient) {
        const pos: PointLike = readPoint(candidate.position);
        const advice: SearchAdvice = {
            priority: 'high',
            needsHint: ['first_aid', 'water'],
            handoffNote: zone + ' 区 ' + formatPoint(pos) + ' 模拟候选 ' + formatNumber(count) +
                ' 人，连续 ' + formatNumber(frames) + ' 帧证据达标，建议携带急救包和饮用水前往复核。'
        };
        return {
            ruleOutcome: 'confirmed',
            advice: advice,
            summary: zone + ' 区模拟检测到 ' + formatNumber(count) + ' 名人员候选：置信度 ' + formatNumber(confidence, 3) +
                '，连续 ' + formatNumber(frames) + ' 帧，位于搜索区内，证据达到规则门槛；建议确认上报并交由 UAV-03 评估投送。',
            evidence: evidence,
            warnings: [],
            evidenceSufficient: true
        };
    }
    if (detected && count >= 1) {
        const advice: SearchAdvice = {
            priority: 'normal',
            needsHint: [],
            handoffNote: zone + ' 区人员候选证据未达确认门槛，仅作疑似提示，请复核，暂不派发投送。'
        };
        return {
            ruleOutcome: 'suspected',
            advice: advice,
            summary: zone + ' 区模拟视觉发现疑似人员候选，但证据未达确认门槛（' + reasons.join('；') +
                '）；仅列疑似，建议复核，不触发人员上报。',
            evidence: evidence,
            warnings: reasons.slice(),
            evidenceSufficient: false
        };
    }
    const advice: SearchAdvice = {
        priority: 'low',
        needsHint: [],
        handoffNote: zone + ' 区尚未获得有效人员候选，建议继续搜索并保持正常遥测。'
    };
    return {
        ruleOutcome: 'continue_search',
        advice: advice,
        summary: zone + ' 区暂未形成有效人员候选（' + reasons.join('；') + '）；规则结论为继续搜索。',
        evidence: evidence,
        warnings: reasons.slice(),
        evidenceSufficient: false
    };
}
/* ------------------------------------------------------------------ */
/* 02 火情侦察                                                         */
/* ------------------------------------------------------------------ */
/**
 * 原件 §4.3 只说“阈值由组内标定”。组内默认：高危=烟雾评分≥0.70 且 火点评分≥0.50 且 连续帧≥3。
 * 原件 AI-04 示例（烟 0.82、火 0.64、连续 6 帧、增长 18%/min）达标本门槛；AI-05 单帧轻烟/低分不达标。
 */
export const FIRE_SMOKE_HIGH_THRESHOLD: number = 0.70;
export const FIRE_FLAME_HIGH_THRESHOLD: number = 0.50;
export const FIRE_MIN_HIGH_FRAMES: number = 3;
/** 证据不足时：低于高危，但有轻烟/低分或≥2 帧 → recheck；否则 continue_recon。 */
export const FIRE_SUSPECT_SMOKE: number = 0.25;
export const FIRE_SUSPECT_FLAME: number = 0.12;
export const FIRE_SUSPECT_MIN_FRAMES: number = 2;
/** 原件 §4.3 / §5.2：半径范围 [10,20]，默认 14；P0 演示固定 high / 14 / C 区 (75,68)。 */
export const FIRE_RADIUS_MIN: number = 10;
export const FIRE_RADIUS_MAX: number = 20;
export const FIRE_RADIUS_DEFAULT: number = 14;
export const SIM_FIRE_ZONE: string = 'C';
export const SIM_FIRE_X: number = 75;
export const SIM_FIRE_Y: number = 68;
export interface FireAdvice {
    severity: string;
    recommendedRadius: number;
    trend: string;
}
export interface FireRuleResult {
    ruleOutcome: string;
    advice: FireAdvice;
    summary: string;
    evidence: Array<string>;
    warnings: Array<string>;
    highRisk: boolean;
}
/**
 * 由仿真进度推导“模拟烟火观测”（simulated=true）。
 * progress<45：轻烟爬升阶段（烟评分 0→0.293，火点评分 0→0.147，帧数 floor(p/10)，增长率 0→17.6%/min），未达高危。
 * progress≥45：进入高危观测序列（烟 0.82、火 0.64、热区 120、增长 18%/min、帧数 floor(p/10)+1，50% 时 6 帧），
 * 与原件 §4.2 示例在 50% 处的数值一致。这是仿真图形参数，不是真实传感器读数。
 */
export function deriveFireObservation(input: AdvisorRequestInput): FireObservation {
    const progress: number = clampProgress(input.progress);
    let smoke: number = 0;
    let flame: number = 0;
    let growth: number = 0;
    let frames: number = 0;
    let area: number = 0;
    if (progress >= 45) {
        smoke = 0.82;
        flame = 0.64;
        growth = 18;
        frames = Math.min(8, Math.floor(progress / 10) + 1);
        area = 120;
    }
    else {
        smoke = roundTo(0.30 * progress / 45, 3);
        flame = roundTo(0.15 * progress / 45, 3);
        growth = roundTo(18 * progress / 45, 1);
        frames = Math.floor(progress / 10);
        area = roundTo(120 * progress / 45, 1);
    }
    return {
        simulated: true,
        zone: SIM_FIRE_ZONE,
        sensorSource: 'simulated',
        smokeScore: smoke,
        flameScore: flame,
        hotspotArea: area,
        growthRatePctPerMin: growth,
        persistentFrames: frames,
        wind: { speed: 3.2, direction: '东南风' }
    };
}
function fireScoresText(obs: FireObservation): string {
    return '烟雾评分 ' + formatNumber(obs.smokeScore, 3) + '，火点评分 ' + formatNumber(obs.flameScore, 3) +
        '，连续 ' + formatNumber(obs.persistentFrames) + ' 帧，热区增长 ' + formatNumber(obs.growthRatePctPerMin, 1) +
        '%/min，热区面积 ' + formatNumber(obs.hotspotArea, 1) + '（仿真单位）';
}
/** 02 规则评估：高危证据达标即固定 high/14/growing/report_fire，模型无权降级或取消。 */
export function evaluateFireRules(obs: FireObservation): FireRuleResult {
    const smoke: number = readFinite(obs.smokeScore, 0);
    const flame: number = readFinite(obs.flameScore, -1);
    const frames: number = readFinite(obs.persistentFrames, 0);
    const growth: number = readFinite(obs.growthRatePctPerMin, 0);
    const area: number = readFinite(obs.hotspotArea, 0);
    const zone: string = typeof obs.zone === 'string' && obs.zone.length > 0 ? obs.zone : SIM_FIRE_ZONE;
    const source: string = obs.simulated === true ? '模拟烟热观测（simulated）' : '外部烟热观测（来源未验证）';
    const high: boolean = typeof obs.smokeScore === 'number' && Number.isFinite(smoke) && smoke >= FIRE_SMOKE_HIGH_THRESHOLD &&
        typeof obs.flameScore === 'number' && Number.isFinite(flame) && flame >= FIRE_FLAME_HIGH_THRESHOLD &&
        frames >= FIRE_MIN_HIGH_FRAMES;
    const evidence: Array<string> = [];
    evidence.push(source + '：烟雾评分 ' + formatNumber(smoke, 3) + '，火点评分 ' + formatNumber(flame, 3));
    evidence.push('连续观测 ' + formatNumber(frames) + ' 帧');
    evidence.push('热区增长率 ' + formatNumber(growth, 1) + '%/min（仿真观测，不等同真实温度或风速测量）');
    if (high) {
        const advice: FireAdvice = { severity: 'high', recommendedRadius: FIRE_RADIUS_DEFAULT, trend: 'growing' };
        return {
            ruleOutcome: 'report_fire',
            advice: advice,
            summary: zone + ' 区' + source + '：' + fireScoresText(obs) + '。烟雾、火点评分与持续帧均达到高危门槛，' +
                '规则判定为高危火情，建议上报并建议警戒半径 ' + FIRE_RADIUS_DEFAULT + '（模拟）。',
            evidence: evidence,
            warnings: [],
            highRisk: true
        };
    }
    const warnings: Array<string> = [];
    if (smoke < FIRE_SMOKE_HIGH_THRESHOLD) {
        warnings.push('烟雾评分 ' + formatNumber(smoke, 3) + ' 低于高危阈值 ' + formatNumber(FIRE_SMOKE_HIGH_THRESHOLD, 2));
    }
    if (flame < FIRE_FLAME_HIGH_THRESHOLD) {
        warnings.push('火点评分 ' + formatNumber(flame, 3) + ' 低于高危阈值 ' + formatNumber(FIRE_FLAME_HIGH_THRESHOLD, 2));
    }
    if (frames < FIRE_MIN_HIGH_FRAMES) {
        warnings.push('连续帧 ' + formatNumber(frames) + ' 少于高危所需 ' + FIRE_MIN_HIGH_FRAMES + ' 帧');
    }
    const suspect: boolean = smoke >= FIRE_SUSPECT_SMOKE || flame >= FIRE_SUSPECT_FLAME || frames >= FIRE_SUSPECT_MIN_FRAMES;
    if (suspect) {
        const advice: FireAdvice = { severity: 'low', recommendedRadius: FIRE_RADIUS_MIN, trend: 'uncertain' };
        return {
            ruleOutcome: 'recheck',
            advice: advice,
            summary: zone + ' 区' + source + '：' + fireScoresText(obs) + '。证据未达高危门槛，不发布高危告警；建议先复核观测。',
            evidence: evidence,
            warnings: warnings,
            highRisk: false
        };
    }
    const advice: FireAdvice = { severity: 'low', recommendedRadius: FIRE_RADIUS_MIN, trend: 'uncertain' };
    return {
        ruleOutcome: 'continue_recon',
        advice: advice,
        summary: zone + ' 区' + source + '：' + fireScoresText(obs) + '。目前仅有极弱或单帧信号，证据不足，不发布高危告警；建议继续侦察。',
        evidence: evidence,
        warnings: warnings,
        highRisk: false
    };
}
/* ------------------------------------------------------------------ */
/* 03 物资运输                                                         */
/* ------------------------------------------------------------------ */
/** 原件 §3.3/§5.2 预定义物资枚举；kitIds 只能取 simulated 库存白名单里的 id。 */
export const KNOWN_KIT_IDS: Array<string> = ['first_aid', 'water', 'blanket'];
/** 原件 §5.2/§5.3 硬约束：电量≥25%、总重≤8kg、目标不能在危险圈内、不能重复投送。 */
export const TRANSPORT_MIN_BATTERY: number = 25;
export const TRANSPORT_MAX_PAYLOAD_KG: number = 8;
export const COORD_MIN: number = 0;
export const COORD_MAX: number = 100;
/** 目标点与危险圈边界重合也算“在危险区内”（保守取 <=）。 */
export const SIM_TRANSPORT_ZONE: string = 'A';
export function kitName(id: string): string {
    if (id === 'first_aid') {
        return '急救包';
    }
    if (id === 'water') {
        return '饮用水';
    }
    if (id === 'blanket') {
        return '保暖毯';
    }
    return id;
}
/** 模拟机载库存（仅存在于 AI 模块，标 simulated；不改真实协议库存）。数值取自原件 §5.2 示例。 */
export function createSimulatedInventory(): Array<TransportInventoryItem> {
    return [
        { id: 'first_aid', name: '急救包', qty: 1, weightKg: 1.2 },
        { id: 'water', name: '饮用水', qty: 2, weightKg: 0.3 },
        { id: 'blanket', name: '保暖毯', qty: 1, weightKg: 0.8 }
    ];
}
/** 默认仿真需求：1 名被困人员，需要 first_aid + water（原件 §5.2 示例）。 */
export function createSimulatedTransportObservation(input: AdvisorRequestInput): TransportObservation {
    const battery: number = typeof input.battery === 'number' ? input.battery : NaN;
    const target: PointLike = readPoint(input.targetPosition);
    const zones: Array<HazardZone> = [{ center: { x: SIM_FIRE_X, y: SIM_FIRE_Y }, radius: FIRE_RADIUS_DEFAULT }];
    const constraints: TransportConstraints = {
        battery: battery,
        minBattery: TRANSPORT_MIN_BATTERY,
        maxPayloadKg: TRANSPORT_MAX_PAYLOAD_KG,
        duplicateDelivery: false,
        hazardZones: zones
    };
    return {
        simulated: true,
        orderSource: 'person_found',
        peopleCount: 1,
        targetPosition: { x: target.x, y: target.y },
        needsHint: ['first_aid', 'water'],
        inventory: createSimulatedInventory(),
        constraints: constraints
    };
}
export interface TransportCheck {
    item: string;
    pass: boolean;
    reason: string;
}
/**
 * 03 建议包：kitIds 每个元素代表 1 件（原件类型没有单独数量字段）。
 * 同一 id 允许重复出现表达多件（例如 ["first_aid","water","water"] = 急救包×1 + 饮用水×2 = 1.2+0.3+0.3 = 1.8kg）；
 * 出现次数不得超过库存 qty；未知 id 直接判废。
 */
export interface TransportAdvice {
    kitIds: Array<string>;
    totalWeightKg: number;
    checks: Array<TransportCheck>;
}
export interface KitWeightResult {
    totalWeightKg: number;
    unknownIds: Array<string>;
    exceededIds: Array<string>;
    valid: boolean;
}
/** 纯规则算重：按每次出现累加 weightKg，完全不信模型自报的合计。 */
export function computeKitWeight(kitIds: Array<string>, inventory: Array<TransportInventoryItem>): KitWeightResult {
    const byId: Map<string, TransportInventoryItem> = new Map();
    for (let i = 0; i < inventory.length; i++) {
        const item: TransportInventoryItem = inventory[i];
        if (item !== undefined && item !== null && typeof item.id === 'string' && !byId.has(item.id)) {
            byId.set(item.id, item);
        }
    }
    const counts: Map<string, number> = new Map();
    const keys: Array<string> = [];
    for (let i = 0; i < kitIds.length; i++) {
        const id: string = kitIds[i];
        if (!counts.has(id)) {
            keys.push(id);
            counts.set(id, 1);
        }
        else {
            counts.set(id, (counts.get(id) as number) + 1);
        }
    }
    let total: number = 0;
    const unknown: Array<string> = [];
    const exceeded: Array<string> = [];
    for (let i = 0; i < keys.length; i++) {
        const id: string = keys[i];
        const count: number = counts.get(id) as number;
        const item: TransportInventoryItem | undefined = byId.get(id);
        if (item === undefined || item === null) {
            unknown.push(id);
            continue;
        }
        const qty: number = typeof item.qty === 'number' && Number.isFinite(item.qty) ? item.qty : 0;
        const weight: number = typeof item.weightKg === 'number' && Number.isFinite(item.weightKg) ? item.weightKg : NaN;
        if (!Number.isFinite(weight) || weight < 0) {
            unknown.push(id);
            continue;
        }
        if (count > qty) {
            exceeded.push(id);
        }
        total = total + weight * count;
    }
    const valid: boolean = unknown.length === 0 && exceeded.length === 0;
    return { totalWeightKg: roundTo(total, 3), unknownIds: unknown, exceededIds: exceeded, valid: valid };
}
/** 把 kitIds 规范成“名称×数量”的中文清单，例如 急救包×1、饮用水×2。 */
export function formatKitList(kitIds: Array<string>, inventory: Array<TransportInventoryItem>): string {
    if (kitIds.length === 0) {
        return '无';
    }
    const names: Map<string, string> = new Map();
    for (let i = 0; i < inventory.length; i++) {
        if (inventory[i] !== undefined && !names.has(inventory[i].id)) {
            names.set(inventory[i].id, inventory[i].name);
        }
    }
    const order: Array<string> = [];
    const counts: Map<string, number> = new Map();
    for (let i = 0; i < kitIds.length; i++) {
        const id: string = kitIds[i];
        if (!counts.has(id)) {
            order.push(id);
            counts.set(id, 1);
        }
        else {
            counts.set(id, (counts.get(id) as number) + 1);
        }
    }
    const parts: Array<string> = [];
    for (let i = 0; i < order.length; i++) {
        const id: string = order[i];
        const name: string = names.has(id) ? (names.get(id) as string) : kitName(id);
        parts.push(name + '×' + ((counts.get(id) as number).toString()));
    }
    return parts.join('、');
}
export interface TransportRuleResult {
    ruleOutcome: string;
    advice: TransportAdvice;
    summary: string;
    evidence: Array<string>;
    warnings: Array<string>;
    /** 规则按 needsHint 每项 1 件给出的建议包（未必满足库存）。 */
    planKitIds: Array<string>;
}
function inventoryItemById(inventory: Array<TransportInventoryItem>, id: string): TransportInventoryItem | undefined {
    for (let i = 0; i < inventory.length; i++) {
        const item: TransportInventoryItem = inventory[i];
        if (item !== undefined && item !== null && item.id === id) {
            return item;
        }
    }
    return undefined;
}
function stockAvailable(item: TransportInventoryItem | undefined): boolean {
    if (item === undefined) {
        return false;
    }
    const qty: number = typeof item.qty === 'number' && Number.isFinite(item.qty) ? item.qty : 0;
    const weight: number = typeof item.weightKg === 'number' && Number.isFinite(item.weightKg) ? item.weightKg : NaN;
    return qty >= 1 && Number.isFinite(weight) && weight >= 0;
}
interface HardCheckComputation {
    checks: Array<TransportCheck>;
    batteryOk: boolean;
    payloadOk: boolean;
    coordOk: boolean;
    hazardOk: boolean;
    duplicateOk: boolean;
    sourceOk: boolean;
    inventoryOk: boolean;
    missingReasons: Array<string>;
    insideHazard: boolean;
}
function describeHazardZones(zones: Array<HazardZone>): string {
    if (zones === undefined || zones === null || zones.length === 0) {
        return '当前无已知危险区';
    }
    const parts: Array<string> = [];
    for (let i = 0; i < zones.length; i++) {
        const zone: HazardZone = zones[i];
        if (zone === undefined || zone === null) {
            continue;
        }
        parts.push('圆心 ' + formatPoint(readPoint(zone.center)) + '、半径 ' + formatNumber(zone.radius) + '（模拟）');
    }
    return parts.join('；');
}
/**
 * 逐项核算硬约束。kitIds 为被核算的建议包（规则包或通过白名单校验的模型包）；
 * checks 的 pass/reason 全部来自本函数，绝不由模型填写。
 */
function computeHardChecks(obs: TransportObservation, kitIds: Array<string>, inventoryOkOverride: boolean, missingReasons: Array<string>): HardCheckComputation {
    const c: TransportConstraints = obs.constraints;
    const checks: Array<TransportCheck> = [];
    const battery: number = c.battery;
    const minBattery: number = readFinite(c.minBattery, TRANSPORT_MIN_BATTERY);
    const batteryOk: boolean = typeof battery === 'number' && Number.isFinite(battery) && battery >= minBattery;
    checks.push({
        item: 'battery',
        pass: batteryOk,
        reason: batteryOk ? '电量 ' + formatNumber(battery, 1) + '%，不低于 ' + formatNumber(minBattery, 1) + '% 阈值'
            : '电量 ' + formatNumber(battery, 1) + '% 低于 ' + formatNumber(minBattery, 1) + '% 阈值'
    });
    const weightResult: KitWeightResult = computeKitWeight(kitIds, obs.inventory);
    const maxPayload: number = c.maxPayloadKg;
    const payloadOk: boolean = weightResult.valid && typeof maxPayload === 'number' && Number.isFinite(maxPayload) &&
        weightResult.totalWeightKg <= maxPayload;
    let payloadReason: string = '';
    if (!weightResult.valid) {
        payloadReason = '建议物资含库存不存在的 id 或数量超库存，无法按库存表核算合法重量';
    }
    else if (!(typeof maxPayload === 'number' && Number.isFinite(maxPayload))) {
        payloadReason = '最大载重上限无效，不能判为可投送';
    }
    else {
        payloadReason = '规则按库存表核算载重 ' + formatNumber(weightResult.totalWeightKg, 3) + 'kg，' +
            (payloadOk ? '不超过 ' : '超过 ') + formatNumber(maxPayload, 2) + 'kg 上限';
    }
    checks.push({ item: 'payload', pass: payloadOk, reason: payloadReason });
    const target: PointLike = readPoint(obs.targetPosition);
    const coordOk: boolean = Number.isFinite(target.x) && Number.isFinite(target.y) &&
        target.x >= COORD_MIN && target.x <= COORD_MAX && target.y >= COORD_MIN && target.y <= COORD_MAX;
    checks.push({
        item: 'coordinates',
        pass: coordOk,
        reason: coordOk ? '目标点 ' + formatPoint(target) + ' 在 ' + COORD_MIN + '–' + COORD_MAX + ' 逻辑坐标范围内'
            : '目标点 ' + formatPoint(target) + ' 非法或超出 ' + COORD_MIN + '–' + COORD_MAX + ' 逻辑坐标范围'
    });
    const zones: Array<HazardZone> = c.hazardZones !== undefined && c.hazardZones !== null ? c.hazardZones : [];
    let insideHazard: boolean = false;
    let insideZoneText: string = '';
    if (coordOk) {
        for (let i = 0; i < zones.length; i++) {
            const zone: HazardZone = zones[i];
            if (zone === undefined || zone === null) {
                continue;
            }
            const center: PointLike = readPoint(zone.center);
            const radius: number = typeof zone.radius === 'number' && Number.isFinite(zone.radius) && zone.radius >= 0
                ? zone.radius : NaN;
            if (!Number.isFinite(center.x) || !Number.isFinite(center.y) || !Number.isFinite(radius)) {
                continue;
            }
            const distance: number = Math.sqrt((target.x - center.x) * (target.x - center.x) +
                (target.y - center.y) * (target.y - center.y));
            if (distance <= radius) {
                insideHazard = true;
                insideZoneText = '目标点 ' + formatPoint(target) + ' 在危险圈内（' + describeHazardZones([zone]) + '，距离 ' +
                    formatNumber(distance, 2) + '）';
                break;
            }
        }
    }
    const hazardOk: boolean = coordOk && !insideHazard;
    let hazardReason: string = '';
    if (!coordOk) {
        hazardReason = '目标坐标无效，无法排除危险区，按不通过处理';
    }
    else if (insideHazard) {
        hazardReason = insideZoneText;
    }
    else {
        hazardReason = '目标点 ' + formatPoint(target) + ' 不在已知危险区内（' + describeHazardZones(zones) + '）';
    }
    checks.push({ item: 'hazard', pass: hazardOk, reason: hazardReason });
    const duplicate: boolean = c.duplicateDelivery === true;
    checks.push({
        item: 'duplicate',
        pass: !duplicate,
        reason: duplicate ? '该目标本轮已投送过，重复投送被拦截' : '本轮尚未向该目标投送'
    });
    const sourceOk: boolean = computeSourceOk(obs);
    checks.push({ item: 'source', pass: sourceOk, reason: describeSourceCheck(obs) });
    checks.push({
        item: 'inventory',
        pass: inventoryOkOverride,
        reason: inventoryOkOverride ? '需求物资 ' + obs.needsHint.join('、') + ' 均在模拟库存白名单内且库存充足'
            : (missingReasons.length > 0 ? missingReasons.join('；') : '需求物资与模拟库存不匹配')
    });
    return {
        checks: checks,
        batteryOk: batteryOk,
        payloadOk: payloadOk,
        coordOk: coordOk,
        hazardOk: hazardOk,
        duplicateOk: !duplicate,
        sourceOk: sourceOk,
        inventoryOk: inventoryOkOverride,
        missingReasons: missingReasons,
        insideHazard: insideHazard
    };
}
function computeSourceOk(obs: TransportObservation): boolean {
    if (typeof obs.orderSource !== 'string' || obs.orderSource.trim().length === 0) {
        return false;
    }
    if (obs.commandSource !== undefined && obs.commandSource !== obs.orderSource) {
        return false;
    }
    if (obs.commandPeopleCount !== undefined && obs.commandPeopleCount !== obs.peopleCount) {
        return false;
    }
    if (obs.commandTargetPosition !== undefined) {
        const a: PointLike = readPoint(obs.commandTargetPosition);
        const b: PointLike = readPoint(obs.targetPosition);
        if (!(Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(b.x) && Number.isFinite(b.y))) {
            return false;
        }
        if (Math.abs(a.x - b.x) > 1e-9 || Math.abs(a.y - b.y) > 1e-9) {
            return false;
        }
    }
    return true;
}
function describeSourceCheck(obs: TransportObservation): string {
    const reasons: Array<string> = [];
    if (typeof obs.orderSource !== 'string' || obs.orderSource.trim().length === 0) {
        reasons.push('订单来源缺失');
    }
    if (obs.commandSource !== undefined && obs.commandSource !== obs.orderSource) {
        reasons.push('救援卡来源 ' + obs.orderSource + ' 与 PC 指令来源 ' + obs.commandSource + ' 不一致');
    }
    if (obs.commandPeopleCount !== undefined && obs.commandPeopleCount !== obs.peopleCount) {
        reasons.push('人数变化：救援卡 ' + formatNumber(obs.peopleCount) + ' 人，PC 指令 ' +
            formatNumber(obs.commandPeopleCount) + ' 人');
    }
    if (obs.commandTargetPosition !== undefined) {
        const a: PointLike = readPoint(obs.commandTargetPosition);
        const b: PointLike = readPoint(obs.targetPosition);
        const same: boolean = Number.isFinite(a.x) && Number.isFinite(a.y) && Number.isFinite(b.x) && Number.isFinite(b.y) &&
            Math.abs(a.x - b.x) <= 1e-9 && Math.abs(a.y - b.y) <= 1e-9;
        if (!same) {
            reasons.push('目标点变化：救援卡 ' + formatPoint(b) + '，PC 指令 ' + formatPoint(a));
        }
    }
    return reasons.length === 0 ? '救援卡来源 ' + obs.orderSource + ' 与指令信息一致，未重复派单'
        : reasons.join('；') + '，需人工确认';
}
/** 03 规则评估：核查电量、载重、坐标、危险区、重复投送、来源一致性，并给出规则建议包。 */
export function evaluateTransportRules(obs: TransportObservation): TransportRuleResult {
    const inventory: Array<TransportInventoryItem> = obs.inventory !== undefined && obs.inventory !== null ? obs.inventory : [];
    const needs: Array<string> = obs.needsHint !== undefined && obs.needsHint !== null ? obs.needsHint : [];
    const uniqueNeeds: Array<string> = [];
    const missingReasons: Array<string> = [];
    for (let i = 0; i < needs.length; i++) {
        const id: string = needs[i];
        if (uniqueNeeds.indexOf(id) >= 0) {
            continue;
        }
        uniqueNeeds.push(id);
        if (KNOWN_KIT_IDS.indexOf(id) < 0) {
            missingReasons.push('需求物资 ' + id + ' 不在预定义物资枚举（first_aid/water/blanket）内，需求不明');
            continue;
        }
        const item: TransportInventoryItem | undefined = inventoryItemById(inventory, id);
        if (item === undefined) {
            missingReasons.push('库存无 ' + kitName(id) + '（' + id + '）');
        }
        else if (!stockAvailable(item)) {
            missingReasons.push(kitName(id) + '（' + id + '）库存数量不足或重量数据无效');
        }
    }
    if (uniqueNeeds.length === 0) {
        missingReasons.push('需求提示为空，需求不明');
    }
    const inventoryOk: boolean = missingReasons.length === 0;
    const planKit: Array<string> = [];
    if (inventoryOk) {
        for (let i = 0; i < uniqueNeeds.length; i++) {
            planKit.push(uniqueNeeds[i]);
        }
    }
    const hard: HardCheckComputation = computeHardChecks(obs, planKit, inventoryOk, missingReasons);
    const rejectReasons: Array<string> = [];
    const holdReasons: Array<string> = [];
    for (let i = 0; i < hard.checks.length; i++) {
        const check: TransportCheck = hard.checks[i];
        if (check.pass) {
            continue;
        }
        if (check.item === 'duplicate') {
            holdReasons.push(check.reason);
        }
        else if (check.item === 'source') {
            holdReasons.push(check.reason);
        }
        else if (check.item === 'inventory') {
            holdReasons.push(check.reason);
        }
        else {
            rejectReasons.push(check.reason);
        }
    }
    let outcome: string = 'proceed';
    if (rejectReasons.length > 0) {
        outcome = 'reject';
    }
    else if (holdReasons.length > 0) {
        outcome = 'hold_for_confirmation';
    }
    const weightResult: KitWeightResult = computeKitWeight(planKit, inventory);
    const advice: TransportAdvice = { kitIds: planKit.slice(), totalWeightKg: weightResult.totalWeightKg, checks: hard.checks };
    const evidence: Array<string> = [];
    evidence.push('模拟库存（simulated）：' + describeInventory(inventory));
    evidence.push('目标 ' + formatPoint(readPoint(obs.targetPosition)) + '，目标人数 ' + formatNumber(obs.peopleCount));
    evidence.push('规则建议包（simulated）：' + formatKitList(planKit, inventory) + '，规则核算总重 ' +
        formatNumber(weightResult.totalWeightKg, 3) + 'kg');
    evidence.push('每项物资按 1 件计，重量 = Σ 库存单件 weightKg × 出现次数；模型自报合计不采用');
    let summary: string = '';
    const warnings: Array<string> = [];
    if (outcome === 'proceed') {
        summary = '规则核查通过（模拟库存与遥测）：建议向 ' + formatPoint(readPoint(obs.targetPosition)) + ' 投送 ' +
            formatKitList(planKit, inventory) + '，规则核算总重 ' + formatNumber(weightResult.totalWeightKg, 3) + 'kg；' +
            '电量、载重、坐标、危险区、重复投送与来源核查全部通过。';
    }
    else if (outcome === 'hold_for_confirmation') {
        for (let i = 0; i < holdReasons.length; i++) {
            warnings.push(holdReasons[i]);
        }
        summary = '规则结论：暂缓投送（需人工确认）。原因：' + holdReasons.join('；') + '。';
    }
    else {
        for (let i = 0; i < rejectReasons.length; i++) {
            warnings.push(rejectReasons[i]);
        }
        for (let i = 0; i < holdReasons.length; i++) {
            warnings.push(holdReasons[i]);
        }
        summary = '规则结论：拒绝投送。硬约束未通过：' + rejectReasons.join('；') + '。';
    }
    return {
        ruleOutcome: outcome,
        advice: advice,
        summary: summary,
        evidence: evidence,
        warnings: warnings,
        planKitIds: planKit
    };
}
function describeInventory(inventory: Array<TransportInventoryItem>): string {
    if (inventory.length === 0) {
        return '库存为空';
    }
    const parts: Array<string> = [];
    for (let i = 0; i < inventory.length; i++) {
        const item: TransportInventoryItem = inventory[i];
        if (item === undefined || item === null) {
            continue;
        }
        parts.push((typeof item.name === 'string' ? item.name : kitName(item.id)) + '（' + item.id + '）×' +
            formatNumber(item.qty) + '，每件 ' + formatNumber(item.weightKg, 3) + 'kg');
    }
    return parts.join('；');
}
export interface DeliveryResultRuleResult {
    ruleOutcome: string;
    decision: string;
    advice: TransportAdvice;
    summary: string;
    evidence: Array<string>;
    warnings: Array<string>;
}
/**
 * 03 完成摘要触发（原件 §5.4）：只有仿真进度达到 100%（规则确认投送成功）才允许 report_success。
 * 完成与否由模拟器/规则决定，模型只能组织摘要文字。
 */
export function evaluateDeliveryResultRules(obs: TransportObservation, progress: number): DeliveryResultRuleResult {
    const orderRules: TransportRuleResult = evaluateTransportRules(obs);
    const normalized: number = clampProgress(progress);
    const evidence: Array<string> = [];
    evidence.push('任务进度 ' + formatNumber(normalized, 1) + '%（仿真遥测）');
    evidence.push('目标 ' + formatPoint(readPoint(obs.targetPosition)) + '，目标人数 ' + formatNumber(obs.peopleCount));
    evidence.push('规则记录的建议投送物资：' + formatKitList(orderRules.advice.kitIds, obs.inventory));
    if (typeof progress === 'number' && Number.isFinite(progress) && progress >= 100) {
        return {
            ruleOutcome: 'report_success',
            decision: 'report_success',
            advice: orderRules.advice,
            summary: '模拟投送已按规则确认完成：' + formatKitList(orderRules.advice.kitIds, obs.inventory) +
                ' 已投送至目标 ' + formatPoint(readPoint(obs.targetPosition)) + ' 的 ' + formatNumber(obs.peopleCount) +
                ' 名被困人员点，任务进度 100%。（规则摘要，未调用本地模型）',
            evidence: evidence,
            warnings: []
        };
    }
    return {
        ruleOutcome: 'incomplete',
        decision: 'incomplete',
        advice: orderRules.advice,
        summary: '规则未确认投送完成：当前仿真进度 ' + formatNumber(normalized, 1) + '%，未达到 100%，不能生成成功结论。',
        evidence: evidence,
        warnings: ['投送尚未完成，不得报告成功']
    };
}
/* ------------------------------------------------------------------ */
/* 03 建议包核算（供策略层对模型建议包重新核算，checks 永远来自规则）     */
/* ------------------------------------------------------------------ */
export interface NeedsAvailability {
    ok: boolean;
    reasons: Array<string>;
}
/** 需求枚举是否明确、对应库存是否每项至少有 1 件。 */
export function computeNeedsAvailability(obs: TransportObservation): NeedsAvailability {
    const inventory: Array<TransportInventoryItem> = obs.inventory !== undefined && obs.inventory !== null ? obs.inventory : [];
    const needs: Array<string> = obs.needsHint !== undefined && obs.needsHint !== null ? obs.needsHint : [];
    const uniqueNeeds: Array<string> = [];
    const reasons: Array<string> = [];
    for (let i = 0; i < needs.length; i++) {
        const id: string = needs[i];
        if (uniqueNeeds.indexOf(id) >= 0) {
            continue;
        }
        uniqueNeeds.push(id);
        if (KNOWN_KIT_IDS.indexOf(id) < 0) {
            reasons.push('需求物资 ' + id + ' 不在预定义物资枚举（first_aid/water/blanket）内，需求不明');
            continue;
        }
        const item: TransportInventoryItem | undefined = inventoryItemById(inventory, id);
        if (item === undefined) {
            reasons.push('库存无 ' + kitName(id) + '（' + id + '）');
        }
        else if (!stockAvailable(item)) {
            reasons.push(kitName(id) + '（' + id + '）库存数量不足或重量数据无效');
        }
    }
    if (uniqueNeeds.length === 0) {
        reasons.push('需求提示为空，需求不明');
    }
    return { ok: reasons.length === 0, reasons: reasons };
}
/**
 * 对任意一份白名单内的建议包（可能是模型建议）按库存表与硬约束重新核算。
 * 返回的 checks / totalWeightKg 全部是规则计算值；模型自报的 checks 一律不采用。
 */
export function buildTransportAdvice(obs: TransportObservation, kitIds: Array<string>): TransportAdvice {
    const availability: NeedsAvailability = computeNeedsAvailability(obs);
    const hard: HardCheckComputation = computeHardChecks(obs, kitIds, availability.ok, availability.reasons);
    const weightResult: KitWeightResult = computeKitWeight(kitIds, obs.inventory);
    return { kitIds: kitIds.slice(), totalWeightKg: weightResult.totalWeightKg, checks: hard.checks };
}
/** 取某项核查是否通过；缺失视为不通过（失败关闭）。 */
export function transportCheckPassed(advice: TransportAdvice, item: string): boolean {
    for (let i = 0; i < advice.checks.length; i++) {
        if (advice.checks[i].item === item) {
            return advice.checks[i].pass === true;
        }
    }
    return false;
}
/** 某一建议包是否覆盖全部 needsHint（每项至少 1 件）。 */
export function kitCoversNeeds(obs: TransportObservation, kitIds: Array<string>): boolean {
    const needs: Array<string> = obs.needsHint !== undefined && obs.needsHint !== null ? obs.needsHint : [];
    for (let i = 0; i < needs.length; i++) {
        if (kitIds.indexOf(needs[i]) < 0) {
            return false;
        }
    }
    return needs.length > 0;
}
/* ------------------------------------------------------------------ */
/* 可选显式观测注入口的解析                                            */
/* ------------------------------------------------------------------ */
/**
 * 请求里的 observation 为可选。仅接受结构匹配的观测对象；缺失/不匹配时回退到 progress 推导的模拟观测。
 * 返回 matched 标记，便于审计记录数据来源。
 */
export function resolveObservation(input: AdvisorRequestInput, role: string): AdvisorObservation | undefined {
    const override: AdvisorObservation | undefined = input.observation;
    if (override === undefined || override === null || role === 'relay' || role === 'coordinate') {
        return undefined;
    }
    if (role === 'search') {
        const search: SearchObservation = override as SearchObservation;
        const candidate: SearchCandidate | undefined = search.candidate;
        if (candidate !== undefined && candidate !== null && typeof candidate === 'object') {
            return search;
        }
        return undefined;
    }
    if (role === 'scout') {
        const fire: FireObservation = override as FireObservation;
        if (typeof fire.smokeScore === 'number' && typeof fire.flameScore === 'number') {
            return fire;
        }
        return undefined;
    }
    if (role === 'transport') {
        const transport: TransportObservation = override as TransportObservation;
        if (transport.constraints !== undefined && transport.constraints !== null && Array.isArray(transport.inventory)) {
            return transport;
        }
        return undefined;
    }
    return undefined;
}
