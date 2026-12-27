/**
 * DroneRescue v0.3.0 —— 本机模型 HTTP 的纯接口（不依赖 @kit.*，可被 Node 直接测试）。
 *
 * 设计目的：
 * - Qwen 文本顾问（POST /api/ask）与视觉检测（POST /detect）都需要本机 loopback HTTP；
 * - 把“怎么发 HTTP”与“怎么构造/校验模型请求”分开：本文件只定义传输接口，
 *   真实 OpenHarmony 实现位于 ./platform/OhosModelHttpTransport.ets；
 * - 测试通过注入假 transport 验证超时、取消、迟到结果丢弃和角色边界，不需要真实网络。
 *
 * 约束：
 * - 本文件不 import @kit.*，也不直接引用任何网络/UI 能力；
 * - transport.send 同步返回 call；调用方负责 timeoutMs 计时与 abort，并可自行丢弃迟到结果。
 */
export interface ModelHttpRequest {
    /** 'GET' 或 'POST' */
    method: string;
    url: string;
    header: Record<string, string>;
    /** 仅 POST 使用；GET 传空串 */
    body: string;
    connectTimeoutMs: number;
    readTimeoutMs: number;
}
export interface ModelHttpResponse {
    status: number;
    body: string;
}
export interface ModelHttpCall {
    promise: Promise<ModelHttpResponse>;
    /** 尽力中止当前 HTTP 请求（幂等、不抛异常）；迟到结果由调用方丢弃。 */
    abort(): void;
}
export interface ModelHttpTransport {
    send(request: ModelHttpRequest): ModelHttpCall;
}
/** 统一的错误文本提取（不把对象直接拼进用户可见文本）。 */
export function modelErrorText(err: Object | undefined | null): string {
    if (err === undefined || err === null) {
        return '未知错误';
    }
    const e: Error = err as Error;
    if (e.message !== undefined && e.message !== null && typeof e.message === 'string' && e.message.length > 0) {
        return e.message;
    }
    return '未知错误';
}
