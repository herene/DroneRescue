import { common } from '@kit.AbilityKit';
import { http } from '@kit.NetworkKit';
import { fileIo } from '@kit.CoreFileKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import { BusinessError } from '@kit.BasicServicesKit';
import {
  CaseDef, TrialDef, TrialResult, LocalYoloResponse, BridgeResponse, PersonFlag
} from './Models';

const TAG: string = 'YoloBench';
const LOG_DOMAIN: number = 0x2027;
const LOCAL_BASE: string = 'http://127.0.0.1:19001';
const PC_BASE: string = 'http://127.0.0.1:19102';
const HTTP_CONNECT_TIMEOUT: number = 5000;
const HTTP_READ_TIMEOUT: number = 120000;

export class BenchRunner {
  private static instance: BenchRunner | undefined = undefined;
  private started: boolean = false;
  private status: string = '准备启动';
  private progress: string = '';
  private summary: string = '';

  static getInstance(): BenchRunner {
    if (BenchRunner.instance === undefined) {
      BenchRunner.instance = new BenchRunner();
    }
    return BenchRunner.instance;
  }

  getStatus(): string {
    return this.status;
  }

  getProgress(): string {
    return this.progress;
  }

  getSummary(): string {
    return this.summary;
  }

  start(context: common.UIAbilityContext): void {
    if (this.started) {
      return;
    }
    this.started = true;
    this.run(context).catch((err: BusinessError) => {
      this.status = '启动失败';
      this.summary = '错误：' + this.errText(err as Object);
      hilog.error(LOG_DOMAIN, TAG, 'RUN_FATAL %{public}s', this.errText(err as Object));
    });
  }

  private errText(err: Object): string {
    try {
      const e: BusinessError = err as BusinessError;
      if (e.message !== undefined) {
        return e.message;
      }
    } catch (inner) {
      // ignore
    }
    return JSON.stringify(err);
  }

  private async getText(url: string): Promise<string> {
    const request: http.HttpRequest = http.createHttp();
    try {
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: HTTP_CONNECT_TIMEOUT,
        readTimeout: 30000
      };
      const response: http.HttpResponse = await request.request(url, options);
      const code: number = Number(response.responseCode);
      if (code < 200 || code >= 300) {
        throw new Error('HTTP ' + code);
      }
      if (typeof response.result === 'string') {
        return response.result as string;
      }
      throw new Error('响应不是文本');
    } finally {
      request.destroy();
    }
  }

  private async getBuffer(url: string): Promise<ArrayBuffer> {
    const request: http.HttpRequest = http.createHttp();
    try {
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.GET,
        expectDataType: http.HttpDataType.ARRAY_BUFFER,
        connectTimeout: HTTP_CONNECT_TIMEOUT,
        readTimeout: 30000
      };
      const response: http.HttpResponse = await request.request(url, options);
      const code: number = Number(response.responseCode);
      if (code < 200 || code >= 300) {
        throw new Error('HTTP ' + code);
      }
      if (response.result instanceof ArrayBuffer) {
        return response.result as ArrayBuffer;
      }
      throw new Error('响应不是图像字节');
    } finally {
      request.destroy();
    }
  }

  private async postImage(url: string, image: ArrayBuffer, trialId: string): Promise<string> {
    const request: http.HttpRequest = http.createHttp();
    try {
      const header: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
        'X-Request-Id': trialId
      };
      const options: http.HttpRequestOptions = {
        method: http.RequestMethod.POST,
        header: header,
        extraData: image,
        expectDataType: http.HttpDataType.STRING,
        connectTimeout: HTTP_CONNECT_TIMEOUT,
        readTimeout: HTTP_READ_TIMEOUT
      };
      const response: http.HttpResponse = await request.request(url, options);
      const code: number = Number(response.responseCode);
      if (code < 200 || code >= 300) {
        throw new Error('HTTP ' + code);
      }
      if (typeof response.result === 'string') {
        return response.result as string;
      }
      throw new Error('响应不是文本');
    } finally {
      request.destroy();
    }
  }

  private parseDshPerson(text: string): number {
    const start: number = text.indexOf('{');
    const end: number = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        const obj: PersonFlag = JSON.parse(text.substring(start, end + 1)) as PersonFlag;
        if (obj.person !== undefined) {
          return obj.person ? 1 : 0;
        }
      } catch (err) {
        // fall back to literal matching below
      }
    }
    if (text.indexOf('"person":true') >= 0 || text.indexOf('"person": true') >= 0) {
      return 1;
    }
    if (text.indexOf('"person":false') >= 0 || text.indexOf('"person": false') >= 0) {
      return 0;
    }
    return -1;
  }

  private async writeResults(context: common.UIAbilityContext, results: Array<TrialResult>): Promise<void> {
    try {
      const path: string = context.filesDir + '/yolo_bench_results.json';
      const file = fileIo.openSync(path,
        fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC);
      fileIo.writeSync(file.fd, JSON.stringify(results));
      fileIo.closeSync(file.fd);
    } catch (err) {
      hilog.error(LOG_DOMAIN, TAG, 'WRITE_RESULTS_FAIL %{public}s', this.errText(err as Object));
    }
  }

  private async run(context: common.UIAbilityContext): Promise<void> {
    this.status = '读取用例';
    this.progress = '';
    hilog.info(LOG_DOMAIN, TAG, 'RUN_START');

    const manifestText: string = await this.getText(LOCAL_BASE + '/manifest');
    const scheduleText: string = await this.getText(LOCAL_BASE + '/schedule');
    const cases: Array<CaseDef> = JSON.parse(manifestText) as Array<CaseDef>;
    const schedule: Array<TrialDef> = JSON.parse(scheduleText) as Array<TrialDef>;
    const caseById: Map<string, CaseDef> = new Map<string, CaseDef>();
    for (let i = 0; i < cases.length; i++) {
      caseById.set(cases[i].id, cases[i]);
    }

    this.status = '加载图像';
    const images: Map<string, ArrayBuffer> = new Map<string, ArrayBuffer>();
    for (let i = 0; i < cases.length; i++) {
      const c: CaseDef = cases[i];
      const buf: ArrayBuffer = await this.getBuffer(LOCAL_BASE + '/images/' + c.file);
      images.set(c.id, buf);
      this.progress = '图像 ' + (i + 1) + '/' + cases.length;
    }

    const results: Array<TrialResult> = [];
    let localTotal: number = 0;
    let localCorrect: number = 0;
    let dshTotal: number = 0;
    let dshCorrect: number = 0;

    for (let i = 0; i < schedule.length; i++) {
      const trial: TrialDef = schedule[i];
      const c: CaseDef | undefined = caseById.get(trial.case_id);
      const image: ArrayBuffer | undefined = images.get(trial.case_id);
      this.status = (trial.warmup ? '预热' : '正式试验') + ' ' + (i + 1) + '/' + schedule.length;
      this.progress = trial.condition + ' / ' + trial.case_id + (trial.warmup ? ' (warm)' : '');

      const result: TrialResult = {
        trialId: trial.trial_id,
        caseId: trial.case_id,
        condition: trial.condition,
        repeat: trial.repeat,
        warmup: trial.warmup,
        latencyMs: 0,
        networkOk: false,
        predictionKnown: false,
        prediction: false,
        label: c === undefined ? false : c.person,
        correct: false,
        error: '',
        response: '',
        timestamp: Date.now()
      };

      if (c === undefined || image === undefined) {
        result.error = 'manifest/image missing';
      } else {
        const url: string = trial.condition === 'local' ? (LOCAL_BASE + '/decide') :
          (trial.condition === 'dsh' ? (PC_BASE + '/decide') : (PC_BASE + '/echo'));
        const start: number = Date.now();
        try {
          const text: string = await this.postImage(url, image, trial.trial_id);
          result.latencyMs = Date.now() - start;
          result.networkOk = true;
          result.response = text.length > 1200 ? text.substring(0, 1200) : text;

          if (trial.condition === 'local') {
            const obj: LocalYoloResponse = JSON.parse(text) as LocalYoloResponse;
            result.networkOk = obj.ok === true;
            result.predictionKnown = obj.ok === true;
            result.prediction = obj.person === true;
          } else if (trial.condition === 'dsh') {
            const obj: BridgeResponse = JSON.parse(text) as BridgeResponse;
            result.networkOk = obj.ok === true;
            if (obj.ok === true) {
              const parsed: number = this.parseDshPerson(obj.text);
              result.predictionKnown = parsed >= 0;
              result.prediction = parsed === 1;
            }
          } else {
            result.networkOk = true;
          }

          if (result.predictionKnown && trial.condition !== 'echo') {
            result.correct = result.prediction === c.person;
          }
          if (!trial.warmup && trial.condition === 'local') {
            localTotal++;
            if (result.correct) {
              localCorrect++;
            }
          } else if (!trial.warmup && trial.condition === 'dsh') {
            dshTotal++;
            if (result.correct) {
              dshCorrect++;
            }
          }
        } catch (err) {
          result.latencyMs = Date.now() - start;
          result.error = this.errText(err as Object);
        }
      }

      results.push(result);
      this.progress = trial.condition + ' ' + trial.case_id + ' ' + result.latencyMs + 'ms';
      if (((i + 1) % 5 === 0) || i === schedule.length - 1) {
        await this.writeResults(context, results);
      }
    }

    await this.writeResults(context, results);
    this.summary = `本地3模型 ${localCorrect}/${localTotal}；DSH ${dshCorrect}/${dshTotal}；共 ${results.length} 条记录`;
    this.status = '完成';
    hilog.info(LOG_DOMAIN, TAG, 'RUN_COMPLETE %{public}s', this.summary);

    try {
      const request: http.HttpRequest = http.createHttp();
      try {
        const header: Record<string, string> = { 'Content-Type': 'application/json' };
        const options: http.HttpRequestOptions = {
          method: http.RequestMethod.POST,
          header: header,
          extraData: JSON.stringify(results),
          expectDataType: http.HttpDataType.STRING,
          connectTimeout: HTTP_CONNECT_TIMEOUT,
          readTimeout: HTTP_READ_TIMEOUT
        };
        await request.request(PC_BASE + '/results', options);
      } finally {
        request.destroy();
      }
    } catch (err) {
      hilog.warn(LOG_DOMAIN, TAG, 'POST_RESULTS_FAIL %{public}s', this.errText(err as Object));
    }
  }
}
