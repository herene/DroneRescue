import type { NodeRole } from '../ai/AiTypes';
import { modelErrorText } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/ModelHttpTransport";
import type { ModelHttpCall, ModelHttpRequest, ModelHttpResponse, ModelHttpTransport } from "@bundle:com.ache.aeromesh/entry/ets/model/ai/ModelHttpTransport";
import { VISION_DINO_ENDPOINT, VISION_DINO_MODEL, VISION_DINO_PROMPT, VISION_DINO_PROVIDER, VISION_DINO_THRESHOLD, VISION_MAX_IMAGE_BASE64_CHARS, VISION_YOLO_ENDPOINT, VISION_YOLO_MODEL, VISION_YOLO_PROVIDER, VISION_YOLO_THRESHOLD, cloneVisionObservation, createInitialVisionObservation, defaultVisionSourceForRole, extractVisionErrorText, isVisionApplicableRole, normalizeVisionImageBase64, parseVisionDetectResponse } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
import type { VisionObservation, VisionObservationStatus, VisionSource } from "@bundle:com.ache.aeromesh/entry/ets/model/vision/VisionTypes";
export interface VisionClientConfig {
    yoloEndpoint: string;
    dinoEndpoint: string;
    yoloThreshold: number;
    dinoThreshold: number;
    dinoPrompt: string;
    /** 客户端总超时（包含排队/首次加载后的推理）；不阻塞任务定时器，只是异步等待上限。 */
    timeoutMs: number;
}
export const DEFAULT_VISION_TIMEOUT_MS: number = 30000;
export function createDefaultVisionClientConfig(): VisionClientConfig {
    return {
        yoloEndpoint: VISION_YOLO_ENDPOINT,
        dinoEndpoint: VISION_DINO_ENDPOINT,
        yoloThreshold: VISION_YOLO_THRESHOLD,
        dinoThreshold: VISION_DINO_THRESHOLD,
        dinoPrompt: VISION_DINO_PROMPT,
        timeoutMs: DEFAULT_VISION_TIMEOUT_MS
    };
}
export function cloneVisionClientConfig(config: VisionClientConfig): VisionClientConfig {
    return {
        yoloEndpoint: config.yoloEndpoint,
        dinoEndpoint: config.dinoEndpoint,
        yoloThreshold: config.yoloThreshold,
        dinoThreshold: config.dinoThreshold,
        dinoPrompt: config.dinoPrompt,
        timeoutMs: config.timeoutMs
    };
}
interface VisionDetectRequest {
    image_base64: string;
    prompt?: string;
    threshold: number;
}
interface ActiveVisionRequest {
    abort: () => void;
}
export class VisionClient {
    private transport: ModelHttpTransport;
    private config: VisionClientConfig;
    private active: Array<ActiveVisionRequest> = [];
    constructor(transport: ModelHttpTransport, config?: VisionClientConfig) {
        this.transport = transport;
        this.config = config !== undefined && config !== null
            ? cloneVisionClientConfig(config) : createDefaultVisionClientConfig();
    }
    getConfig(): VisionClientConfig {
        return cloneVisionClientConfig(this.config);
    }
    getActiveCount(): number {
        return this.active.length;
    }
    /** 中止全部在飞视觉请求；对应 Promise 以 status='cancelled' 结束，迟到响应丢弃。 */
    cancelActive(): void {
        const snapshot: Array<ActiveVisionRequest> = this.active.slice();
        for (let i = snapshot.length - 1; i >= 0; i--) {
            try {
                snapshot[i].abort();
            }
            catch (err) {
                // 取消只是尽力而为，不能影响任务主流程。
            }
        }
    }
    /**
     * M4 UI 入口：按角色提交一帧。search→YOLO；scout→DINO；其余角色直接 not_applicable（零 HTTP）。
     * source 可选，但必须与角色默认源一致，否则返回 error 且不发请求（防止把 DINO 塞给 search 等串用）。
     */
    detectForRole(role: NodeRole, imageBase64: string, source?: VisionSource): Promise<VisionObservation> {
        const initial: VisionObservation = createInitialVisionObservation(role);
        if (!isVisionApplicableRole(role)) {
            return Promise.resolve(initial);
        }
        const expected: VisionSource | 'none' = defaultVisionSourceForRole(role);
        const chosen: VisionSource | 'none' = source === undefined ? expected : source;
        if (chosen === 'none' || chosen !== expected) {
            const rejected: VisionObservation = cloneVisionObservation(initial);
            rejected.status = 'error';
            rejected.error = '视觉源与当前角色不匹配（01 search 只用 YOLO，02 scout 只用 DINO）';
            rejected.lastFrameAt = Date.now();
            return Promise.resolve(rejected);
        }
        return this.detect(chosen, imageBase64);
    }
    /**
     * 低层调用：source='yolo'/'dino'。成功返回 status='ready' 的观测（detections 可能为空），
     * 失败/超时/取消返回对应 status，永不 reject、永不抛异常。
     */
    detect(source: VisionSource, imageBase64: string): Promise<VisionObservation> {
        const role: NodeRole = source === 'yolo' ? 'search' : 'scout';
        const base: VisionObservation = this.baseObservation(role, source);
        const startedAt: number = Date.now();
        const frame: string = normalizeVisionImageBase64(imageBase64);
        if (frame.length === 0) {
            return Promise.resolve(this.errorObservation(base, 'error', '图像帧为空或 base64 无效，未发送请求', startedAt));
        }
        if (frame.length > VISION_MAX_IMAGE_BASE64_CHARS) {
            return Promise.resolve(this.errorObservation(base, 'error', '图像帧过大，超过本机 HTTP 安全上限', startedAt));
        }
        const endpoint: string = source === 'yolo' ? this.config.yoloEndpoint : this.config.dinoEndpoint;
        let requestBody: VisionDetectRequest;
        if (source === 'yolo') {
            requestBody = { image_base64: frame, threshold: this.config.yoloThreshold };
        }
        else {
            requestBody = {
                image_base64: frame,
                prompt: this.config.dinoPrompt,
                threshold: this.config.dinoThreshold
            };
        }
        let bodyText: string = '';
        try {
            bodyText = JSON.stringify(requestBody);
        }
        catch (err) {
            return Promise.resolve(this.errorObservation(base, 'error', '无法序列化视觉请求', startedAt));
        }
        const header: Record<string, string> = { 'Content-Type': 'application/json' };
        return new Promise<VisionObservation>((resolve) => {
            let settled: boolean = false;
            let timerId: number = -1;
            let activeCall: ModelHttpCall | undefined = undefined;
            let finish: (obs: VisionObservation) => void = (obs: VisionObservation): void => {
                // 由下方赋值覆盖；仅用于消除“先声明后赋值”的闭包顺序问题。
            };
            const active: ActiveVisionRequest = {
                abort: (): void => {
                    if (settled) {
                        return;
                    }
                    const current: ModelHttpCall | undefined = activeCall;
                    if (current !== undefined) {
                        try {
                            current.abort();
                        }
                        catch (err) {
                            // abort 失败也仍以 cancelled 结束并丢弃迟到结果。
                        }
                    }
                    finish(this.errorObservation(base, 'cancelled', '视觉推理已取消，迟到结果丢弃', startedAt));
                }
            };
            finish = (obs: VisionObservation): void => {
                if (settled) {
                    return;
                }
                settled = true;
                if (timerId !== -1) {
                    clearTimeout(timerId);
                    timerId = -1;
                }
                const idx: number = this.active.indexOf(active);
                if (idx >= 0) {
                    this.active.splice(idx, 1);
                }
                resolve(obs);
            };
            this.active.push(active);
            timerId = setTimeout((): void => {
                if (settled) {
                    return;
                }
                const current: ModelHttpCall | undefined = activeCall;
                if (current !== undefined) {
                    try {
                        current.abort();
                    }
                    catch (err) {
                        // 忽略 abort 失败。
                    }
                }
                finish(this.errorObservation(base, 'error', '视觉服务超时（' + this.config.timeoutMs + ' ms），结果丢弃', startedAt));
            }, this.config.timeoutMs);
            const request: ModelHttpRequest = {
                method: 'POST',
                url: endpoint,
                header: header,
                body: bodyText,
                connectTimeoutMs: this.config.timeoutMs,
                readTimeoutMs: this.config.timeoutMs
            };
            let call: ModelHttpCall;
            try {
                call = this.transport.send(request);
            }
            catch (err) {
                finish(this.errorObservation(base, 'error', '视觉服务 HTTP 发送失败：' + modelErrorText(err as Object), startedAt));
                return;
            }
            activeCall = call;
            if (settled) {
                try {
                    call.abort();
                }
                catch (err) {
                    // 已 settle，迟到响应由 settled 丢弃。
                }
                return;
            }
            call.promise.then((response: ModelHttpResponse): void => {
                if (settled) {
                    return;
                }
                finish(this.interpretResponse(source, base, response, startedAt));
            }).catch((err: Object): void => {
                if (settled) {
                    return;
                }
                finish(this.errorObservation(base, 'error', '视觉服务连接失败：' + modelErrorText(err), startedAt));
            });
        });
    }
    private baseObservation(role: NodeRole, source: VisionSource): VisionObservation {
        const base: VisionObservation = createInitialVisionObservation(role);
        base.applicable = true;
        base.source = source;
        base.status = 'idle';
        if (source === 'yolo') {
            base.endpoint = this.config.yoloEndpoint;
            base.provider = VISION_YOLO_PROVIDER;
            base.model = VISION_YOLO_MODEL;
            base.prompt = '';
            base.threshold = this.config.yoloThreshold;
        }
        else {
            base.endpoint = this.config.dinoEndpoint;
            base.provider = VISION_DINO_PROVIDER;
            base.model = VISION_DINO_MODEL;
            base.prompt = this.config.dinoPrompt;
            base.threshold = this.config.dinoThreshold;
        }
        return base;
    }
    private errorObservation(base: VisionObservation, status: VisionObservationStatus, error: string, startedAt: number): VisionObservation {
        const obs: VisionObservation = cloneVisionObservation(base);
        const now: number = Date.now();
        obs.status = status;
        obs.error = error;
        obs.lastFrameAt = now;
        obs.elapsedMs = startedAt > 0 && now >= startedAt ? now - startedAt : 0;
        obs.detections = [];
        obs.rawDetections = [];
        obs.rawCount = 0;
        obs.rejectedCount = 0;
        obs.invalidCount = 0;
        obs.advisoryOnly = true;
        return obs;
    }
    private interpretResponse(source: VisionSource, base: VisionObservation, response: ModelHttpResponse, startedAt: number): VisionObservation {
        if (response.status === 429) {
            const detail: string = extractVisionErrorText(response.body);
            return this.errorObservation(base, 'busy', '视觉服务忙（HTTP 429）' + (detail.length > 0 ? '：' + detail : ''), startedAt);
        }
        if (response.status < 200 || response.status >= 300) {
            const detail: string = extractVisionErrorText(response.body);
            return this.errorObservation(base, 'error', '视觉服务返回 HTTP ' + response.status + (detail.length > 0 ? '：' + detail : ''), startedAt);
        }
        const fallbackElapsed: number = startedAt > 0 && Date.now() >= startedAt ? Date.now() - startedAt : 0;
        const parsed = parseVisionDetectResponse(source, response.body, base.threshold, fallbackElapsed);
        if (!parsed.ok) {
            return this.errorObservation(base, 'error', parsed.error, startedAt);
        }
        const obs: VisionObservation = cloneVisionObservation(base);
        obs.status = 'ready';
        obs.provider = parsed.provider;
        obs.model = parsed.model;
        obs.prompt = source === 'dino' ? this.config.dinoPrompt : '';
        obs.lastFrameAt = Date.now();
        obs.elapsedMs = parsed.elapsedMs;
        obs.detections = parsed.detections;
        obs.rawDetections = parsed.rawDetections;
        obs.rawCount = parsed.rawCount;
        obs.rejectedCount = parsed.rejectedCount;
        obs.invalidCount = parsed.invalidCount;
        obs.imageWidth = parsed.imageWidth;
        obs.imageHeight = parsed.imageHeight;
        obs.error = '';
        obs.advisoryOnly = true;
        return obs;
    }
}
