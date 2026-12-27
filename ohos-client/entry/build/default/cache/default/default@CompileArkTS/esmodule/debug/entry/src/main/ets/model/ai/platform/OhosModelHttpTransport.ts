import http from "@ohos:net.http";
import type { ModelHttpCall, ModelHttpRequest, ModelHttpResponse, ModelHttpTransport } from '../ModelHttpTransport';
class OhosModelHttpCall implements ModelHttpCall {
    promise: Promise<ModelHttpResponse>;
    private abortFn: () => void;
    constructor(promise: Promise<ModelHttpResponse>, abortFn: () => void) {
        this.promise = promise;
        this.abortFn = abortFn;
    }
    abort(): void {
        this.abortFn();
    }
}
export class OhosModelHttpTransport implements ModelHttpTransport {
    send(request: ModelHttpRequest): ModelHttpCall {
        const httpRequest: http.HttpRequest = http.createHttp();
        let finished: boolean = false;
        const isPost: boolean = request.method === 'POST';
        const options: http.HttpRequestOptions = {
            method: isPost ? http.RequestMethod.POST : http.RequestMethod.GET,
            header: request.header,
            connectTimeout: request.connectTimeoutMs,
            readTimeout: request.readTimeoutMs,
            expectDataType: http.HttpDataType.STRING
        };
        if (isPost) {
            options.extraData = request.body;
        }
        const promise: Promise<ModelHttpResponse> = new Promise<ModelHttpResponse>((resolve, reject) => {
            try {
                httpRequest.request(request.url, options).then((response: http.HttpResponse): void => {
                    finished = true;
                    let body: string = '';
                    if (typeof response.result === 'string') {
                        body = response.result;
                    }
                    const status: number = typeof response.responseCode === 'number' ? response.responseCode : 0;
                    const result: ModelHttpResponse = { status: status, body: body };
                    resolve(result);
                    try {
                        httpRequest.destroy();
                    }
                    catch (err) {
                        // 响应已取得，destroy 失败不影响结果。
                    }
                }).catch((err: Object): void => {
                    finished = true;
                    reject(err as Error);
                    try {
                        httpRequest.destroy();
                    }
                    catch (err2) {
                        // 忽略重复 destroy。
                    }
                });
            }
            catch (err) {
                finished = true;
                reject(err as Error);
                try {
                    httpRequest.destroy();
                }
                catch (err2) {
                    // 忽略。
                }
            }
        });
        const abortFn: () => void = (): void => {
            if (finished) {
                return;
            }
            finished = true;
            try {
                httpRequest.destroy();
            }
            catch (err) {
                // abort 幂等、不抛；调用方的 settled 标记会丢弃迟到结果。
            }
        };
        return new OhosModelHttpCall(promise, abortFn);
    }
}
