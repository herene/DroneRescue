/**
 * DroneRescue v0.3.0 —— OpenHarmony HTTP 传输实现（只发 loopback 本机请求）。
 *
 * 由 TaskSimulator 在进程内创建并注入 QwenLocalModelBackend / VisionClient；
 * 本文件依赖 @kit.NetworkKit，保持“平台适配层”职责单一：
 *  - 每次 send 新建 http.createHttp()，结束/abort 一定 destroy()；
 *  - 只负责把 ModelHttpRequest 发出去并把 status/body 原样交回；超时计时、重试/冷却、
 *    角色门、响应校验都在纯逻辑层完成，便于 Node 测试；
 *  - 连接/读取超时沿用调用方传入的 timeoutMs；abort 后调用方仍以 settled 丢弃迟到结果。
 */
import { http } from '@kit.NetworkKit';
import {
  ModelHttpCall,
  ModelHttpRequest,
  ModelHttpResponse,
  ModelHttpTransport
} from '../ModelHttpTransport';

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
          } catch (err) {
            // 响应已取得，destroy 失败不影响结果。
          }
        }).catch((err: Object): void => {
          finished = true;
          reject(err as Error);
          try {
            httpRequest.destroy();
          } catch (err2) {
            // 忽略重复 destroy。
          }
        });
      } catch (err) {
        finished = true;
        reject(err as Error);
        try {
          httpRequest.destroy();
        } catch (err2) {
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
      } catch (err) {
        // abort 幂等、不抛；调用方的 settled 标记会丢弃迟到结果。
      }
    };
    return new OhosModelHttpCall(promise, abortFn);
  }
}
