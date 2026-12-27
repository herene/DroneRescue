import type { NodeRole } from '../ai/AiTypes';
export type VisionSource = 'yolo' | 'dino';
export type VisionObservationStatus = 'not_applicable' | 'idle' | 'loading' | 'ready' | 'error' | 'busy' | 'cancelled';
/** 像素坐标框（输入原图像素，x1<x2、y1<y2）。 */
export interface VisionBox {
    x1: number;
    y1: number;
    x2: number;
    y2: number;
}
/** 前端接受的候选（只作观测，不代表确认）。 */
export interface VisionDetection {
    source: VisionSource;
    /** 归一化后的标签：person / fire / smoke */
    label: string;
    score: number;
    box: VisionBox;
}
/** 原始检测结果逐条保留并标记是否被前端接受。 */
export interface VisionRawDetection {
    label: string;
    score: number;
    box: VisionBox;
    /** 归一化后的候选类：person / fire / smoke；不允许的标签为空串。 */
    canonicalLabel: string;
    accepted: boolean;
    /** 'label_not_allowed' / 'below_threshold'；accepted 时为空串 */
    rejectReason: string;
}
/**
 * DroneState.visionObservation 的形状：UI 只读。
 * 注意：lastFrameAt 是本次观测完成时刻（本机 ms），elapsedMs 是服务端 elapsed_ms（缺失时客户端耗时）。
 */
export interface VisionObservation {
    role: NodeRole;
    applicable: boolean;
    source: VisionSource | 'none';
    status: VisionObservationStatus;
    endpoint: string;
    provider: string;
    model: string;
    prompt: string;
    threshold: number;
    lastFrameAt: number;
    elapsedMs: number;
    detections: Array<VisionDetection>;
    rawDetections: Array<VisionRawDetection>;
    rawCount: number;
    rejectedCount: number;
    invalidCount: number;
    imageWidth: number;
    imageHeight: number;
    error: string;
    /** 恒为 true：视觉候选只供展示/审计，不自动确认人员或火警。 */
    advisoryOnly: boolean;
}
export const VISION_YOLO_ENDPOINT: string = 'http://127.0.0.1:19091/detect';
export const VISION_DINO_ENDPOINT: string = 'http://127.0.0.1:8083/detect';
export const VISION_YOLO_THRESHOLD: number = 0.25;
export const VISION_DINO_THRESHOLD: number = 0.30;
export const VISION_DINO_PROMPT: string = 'fire. flames. smoke. person.';
export const VISION_YOLO_PROVIDER: string = 'yolov5s-rknn';
export const VISION_DINO_PROVIDER: string = 'ohos-xh2a-tcim-lite';
export const VISION_YOLO_MODEL: string = 'yolov5s-640-640.rknn';
export const VISION_DINO_MODEL: string = 'GroundingDINO-tiny-360p';
/** 请求 body 上限 512 KiB（服务端约束），这里留足余量拒绝超大帧。 */
export const VISION_MAX_IMAGE_BASE64_CHARS: number = 12 * 1024 * 1024;
const VISION_YOLO_LABELS: Array<string> = ['person'];
const VISION_DINO_LABELS: Array<string> = ['person', 'fire', 'smoke'];
export function isVisionApplicableRole(role: string): boolean {
    return role === 'search' || role === 'scout';
}
/** search → yolo；scout → dino；其余角色 none（不适用）。 */
export function defaultVisionSourceForRole(role: string): VisionSource | 'none' {
    if (role === 'search') {
        return 'yolo';
    }
    if (role === 'scout') {
        return 'dino';
    }
    return 'none';
}
export function visionSourceForRoleIsAllowed(role: string, source: VisionSource | 'none'): boolean {
    if (source === 'none') {
        return false;
    }
    return defaultVisionSourceForRole(role) === source;
}
/** 允许的候选类（canonical）：A 只有 person；B 有 person / fire / smoke。 */
export function acceptedVisionLabels(source: VisionSource): Array<string> {
    return source === 'yolo' ? VISION_YOLO_LABELS.slice() : VISION_DINO_LABELS.slice();
}
/**
 * 把服务端原始 label 映射为允许的候选类；不允许返回空串（调用方记 label_not_allowed）。
 * - YOLO 只接受 person（COCO 80 类；fire hydrant 等一律拒绝）；
 * - DINO 是开放词表，真实原始 label 常是 'fire flames'（因为 prompt 同时有 fire. 和 flames.）。
 *   只接受 person / smoke，以及完全由 prompt 中 fire/flames 词组成的标签（映射为 'fire'）；
 *   'fire hydrant'、'car'、'flame' 等都不接受。原始 label 仍完整保留在 rawDetections。
 */
export function canonicalVisionLabel(source: VisionSource, rawLabel: string): string {
    const label: string = normalizeVisionLabel(rawLabel);
    if (label.length === 0) {
        return '';
    }
    if (source === 'yolo') {
        return label === 'person' ? 'person' : '';
    }
    if (label === 'person' || label === 'smoke') {
        return label;
    }
    const spaced: string = label.replace(/,/g, ' ').replace(/;/g, ' ').replace(/:/g, ' ');
    const parts: Array<string> = spaced.split(' ');
    let sawFireWord: boolean = false;
    for (let i = 0; i < parts.length; i++) {
        const part: string = parts[i];
        if (part.length === 0) {
            continue;
        }
        if (part !== 'fire' && part !== 'flames') {
            return '';
        }
        sawFireWord = true;
    }
    return sawFireWord ? 'fire' : '';
}
/** 标签归一化：trim + 小写 + 去掉首尾句点/逗号/分号/冒号/引号；不做子串匹配。 */
export function normalizeVisionLabel(label: string): string {
    if (typeof label !== 'string') {
        return '';
    }
    let s: string = label.trim().toLowerCase();
    let changed: boolean = true;
    while (changed && s.length > 0) {
        changed = false;
        const last: string = s.charAt(s.length - 1);
        if (last === '.' || last === ',' || last === ';' || last === ':' || last === '"' || last === '\'') {
            s = s.slice(0, s.length - 1).trim();
            changed = true;
        }
    }
    while (s.length > 0) {
        const first: string = s.charAt(0);
        if (first === '"' || first === '\'') {
            s = s.slice(1).trim();
        }
        else {
            break;
        }
    }
    return s;
}
/** 接受裸 base64 或 data URL；不合法/空返回空串（调用方不发送 HTTP）。 */
export function normalizeVisionImageBase64(input: string): string {
    if (typeof input !== 'string') {
        return '';
    }
    let s: string = input.trim();
    if (s.length === 0) {
        return '';
    }
    if (s.startsWith('data:')) {
        const marker: string = 'base64,';
        const idx: number = s.indexOf(marker);
        if (idx < 0) {
            return '';
        }
        s = s.slice(idx + marker.length).trim();
    }
    return s;
}
/** 默认角色专属观测（只读初值）。 */
export function createInitialVisionObservation(role: NodeRole): VisionObservation {
    const source: VisionSource | 'none' = defaultVisionSourceForRole(role);
    const applicable: boolean = isVisionApplicableRole(role) && source !== 'none';
    let endpoint: string = '';
    let provider: string = '';
    let model: string = '';
    let prompt: string = '';
    let threshold: number = 0;
    if (source === 'yolo') {
        endpoint = VISION_YOLO_ENDPOINT;
        provider = VISION_YOLO_PROVIDER;
        model = VISION_YOLO_MODEL;
        threshold = VISION_YOLO_THRESHOLD;
    }
    else if (source === 'dino') {
        endpoint = VISION_DINO_ENDPOINT;
        provider = VISION_DINO_PROVIDER;
        model = VISION_DINO_MODEL;
        prompt = VISION_DINO_PROMPT;
        threshold = VISION_DINO_THRESHOLD;
    }
    return {
        role: role,
        applicable: applicable,
        source: source,
        status: applicable ? 'idle' : 'not_applicable',
        endpoint: endpoint,
        provider: provider,
        model: model,
        prompt: prompt,
        threshold: threshold,
        lastFrameAt: 0,
        elapsedMs: 0,
        detections: [],
        rawDetections: [],
        rawCount: 0,
        rejectedCount: 0,
        invalidCount: 0,
        imageWidth: 0,
        imageHeight: 0,
        error: '',
        advisoryOnly: true
    };
}
function cloneVisionBox(box: VisionBox): VisionBox {
    return { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 };
}
/** 深拷贝：UI 拿到的观测快照改动不会污染模拟器内部状态。 */
export function cloneVisionObservation(obs: VisionObservation): VisionObservation {
    const detections: Array<VisionDetection> = [];
    for (let i = 0; i < obs.detections.length; i++) {
        const d: VisionDetection = obs.detections[i];
        detections.push({ source: d.source, label: d.label, score: d.score, box: cloneVisionBox(d.box) });
    }
    const raw: Array<VisionRawDetection> = [];
    for (let i = 0; i < obs.rawDetections.length; i++) {
        const r: VisionRawDetection = obs.rawDetections[i];
        raw.push({
            label: r.label,
            score: r.score,
            box: cloneVisionBox(r.box),
            canonicalLabel: r.canonicalLabel,
            accepted: r.accepted,
            rejectReason: r.rejectReason
        });
    }
    return {
        role: obs.role,
        applicable: obs.applicable,
        source: obs.source,
        status: obs.status,
        endpoint: obs.endpoint,
        provider: obs.provider,
        model: obs.model,
        prompt: obs.prompt,
        threshold: obs.threshold,
        lastFrameAt: obs.lastFrameAt,
        elapsedMs: obs.elapsedMs,
        detections: detections,
        rawDetections: raw,
        rawCount: obs.rawCount,
        rejectedCount: obs.rejectedCount,
        invalidCount: obs.invalidCount,
        imageWidth: obs.imageWidth,
        imageHeight: obs.imageHeight,
        error: obs.error,
        advisoryOnly: obs.advisoryOnly
    };
}
interface RawDetectItem {
    label?: string;
    score?: number;
    box_xyxy?: Array<number>;
}
interface RawDetectPayload {
    ok?: boolean;
    ready?: boolean;
    error?: string;
    provider?: string;
    model?: string;
    elapsed_ms?: number;
    detections?: Array<RawDetectItem>;
    prompt?: string;
    width?: number;
    height?: number;
    image_width?: number;
    image_height?: number;
}
export interface VisionParseResult {
    ok: boolean;
    error: string;
    elapsedMs: number;
    detections: Array<VisionDetection>;
    rawDetections: Array<VisionRawDetection>;
    rawCount: number;
    rejectedCount: number;
    invalidCount: number;
    provider: string;
    model: string;
    prompt: string;
    imageWidth: number;
    imageHeight: number;
}
function parseVisionBox(value: Array<number> | undefined | null): VisionBox | null {
    if (value === undefined || value === null || !Array.isArray(value) || value.length !== 4) {
        return null;
    }
    const x1: number = value[0];
    const y1: number = value[1];
    const x2: number = value[2];
    const y2: number = value[3];
    if (typeof x1 !== 'number' || typeof y1 !== 'number' || typeof x2 !== 'number' || typeof y2 !== 'number') {
        return null;
    }
    if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) {
        return null;
    }
    if (!(x2 > x1) || !(y2 > y1)) {
        return null;
    }
    return { x1: x1, y1: y1, x2: x2, y2: y2 };
}
/** 从响应 body 中提取 error 文本（用于忙/失败状态展示）；不抛异常。 */
export function extractVisionErrorText(body: string): string {
    if (typeof body !== 'string' || body.length === 0) {
        return '';
    }
    let detail: string = '';
    try {
        const payload: RawDetectPayload = JSON.parse(body) as RawDetectPayload;
        if (payload !== null && payload !== undefined && typeof payload.error === 'string') {
            detail = payload.error;
        }
    }
    catch (err) {
        detail = body;
    }
    if (detail.length > 200) {
        detail = detail.slice(0, 200);
    }
    return detail;
}
/**
 * 解析 YOLO / DINO 的 /detect 响应并做前端过滤。
 * - 结构合法的每条原始检测都进 rawDetections（accepted/rejectReason 标记）；
 * - detections 只保留：标签精确属于 source 允许集合且 score >= threshold 的候选；
 * - 非法条目（缺 label、score 非 [0,1] 数值、box 不是 4 元有序数）只计入 invalidCount/rejectedCount。
 * 失败时返回 ok=false（调用方据此产生 error 观测），绝不抛异常。
 */
export function parseVisionDetectResponse(source: VisionSource, body: string, threshold: number, elapsedFallbackMs: number): VisionParseResult {
    const prompt: string = source === 'dino' ? VISION_DINO_PROMPT : '';
    const providerDefault: string = source === 'yolo' ? VISION_YOLO_PROVIDER : VISION_DINO_PROVIDER;
    const modelDefault: string = source === 'yolo' ? VISION_YOLO_MODEL : VISION_DINO_MODEL;
    const fail = (error: string): VisionParseResult => {
        return {
            ok: false,
            error: error,
            elapsedMs: elapsedFallbackMs,
            detections: [],
            rawDetections: [],
            rawCount: 0,
            rejectedCount: 0,
            invalidCount: 0,
            provider: providerDefault,
            model: modelDefault,
            prompt: prompt,
            imageWidth: 0,
            imageHeight: 0
        };
    };
    let payload: RawDetectPayload;
    try {
        payload = JSON.parse(body) as RawDetectPayload;
    }
    catch (err) {
        return fail('视觉服务返回非 JSON 文本');
    }
    if (payload === null || payload === undefined || typeof payload !== 'object') {
        return fail('视觉服务返回的不是 JSON 对象');
    }
    if (payload.ok === false) {
        const msg: string = typeof payload.error === 'string' && payload.error.length > 0
            ? payload.error : '服务返回 ok=false';
        return fail(msg);
    }
    if (typeof payload.error === 'string' && payload.error.length > 0) {
        return fail(payload.error);
    }
    if (payload.detections === undefined || payload.detections === null || !Array.isArray(payload.detections)) {
        return fail('视觉服务响应缺少 detections 数组');
    }
    const elapsedMs: number = typeof payload.elapsed_ms === 'number' && Number.isFinite(payload.elapsed_ms) &&
        payload.elapsed_ms >= 0 ? payload.elapsed_ms : elapsedFallbackMs;
    const provider: string = typeof payload.provider === 'string' && payload.provider.length > 0
        ? payload.provider : providerDefault;
    const model: string = typeof payload.model === 'string' && payload.model.length > 0
        ? payload.model : modelDefault;
    let promptOut: string = '';
    if (source === 'dino') {
        promptOut = typeof payload.prompt === 'string' && payload.prompt.length > 0 ? payload.prompt : prompt;
    }
    let width: number = 0;
    if (typeof payload.width === 'number' && Number.isFinite(payload.width) && payload.width > 0) {
        width = payload.width;
    }
    else if (typeof payload.image_width === 'number' && Number.isFinite(payload.image_width) &&
        payload.image_width > 0) {
        width = payload.image_width;
    }
    let height: number = 0;
    if (typeof payload.height === 'number' && Number.isFinite(payload.height) && payload.height > 0) {
        height = payload.height;
    }
    else if (typeof payload.image_height === 'number' && Number.isFinite(payload.image_height) &&
        payload.image_height > 0) {
        height = payload.image_height;
    }
    const allowed: Array<string> = acceptedVisionLabels(source);
    const list: Array<RawDetectItem> = payload.detections;
    const detections: Array<VisionDetection> = [];
    const rawDetections: Array<VisionRawDetection> = [];
    let invalidCount: number = 0;
    for (let i = 0; i < list.length; i++) {
        const item: RawDetectItem = list[i];
        if (item === undefined || item === null || typeof item !== 'object') {
            invalidCount++;
            continue;
        }
        const labelRaw: string = typeof item.label === 'string' ? item.label : '';
        const scoreRaw: number = typeof item.score === 'number' ? item.score : NaN;
        const box: VisionBox | null = parseVisionBox(item.box_xyxy);
        if (labelRaw.trim().length === 0 || !Number.isFinite(scoreRaw) || scoreRaw < 0 || scoreRaw > 1 || box === null) {
            invalidCount++;
            continue;
        }
        const label: string = canonicalVisionLabel(source, labelRaw);
        let accepted: boolean = true;
        let reason: string = '';
        if (allowed.indexOf(label) < 0) {
            accepted = false;
            reason = 'label_not_allowed';
        }
        else if (!(scoreRaw >= threshold)) {
            accepted = false;
            reason = 'below_threshold';
        }
        rawDetections.push({
            label: labelRaw,
            score: scoreRaw,
            box: box,
            canonicalLabel: label,
            accepted: accepted,
            rejectReason: reason
        });
        if (accepted) {
            detections.push({
                source: source,
                label: label,
                score: scoreRaw,
                box: { x1: box.x1, y1: box.y1, x2: box.x2, y2: box.y2 }
            });
        }
    }
    return {
        ok: true,
        error: '',
        elapsedMs: elapsedMs,
        detections: detections,
        rawDetections: rawDetections,
        rawCount: list.length,
        rejectedCount: list.length - detections.length,
        invalidCount: invalidCount,
        provider: provider,
        model: model,
        prompt: promptOut,
        imageWidth: width,
        imageHeight: height
    };
}
