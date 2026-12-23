// 测试公共工具：从 run_tests.mjs 生成的临时目录加载生产 .ets 的 .ts 副本。
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';

export const BUILD_DIR = process.env.AI_BUILD_DIR;
export const REPO_ROOT = process.env.AI_REPO_ROOT;

export async function load(name) {
  return import(pathToFileURL(join(BUILD_DIR, name + '.ts')).href);
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function validSpec(overrides = {}) {
  return {
    modelId: 'test-qwen3-0.6b-q8',
    modelVersion: '0.6b-q8-test',
    format: 'gguf',
    quantization: 'Q8_0',
    path: '/data/local/test/models/qwen3-0.6b-q8_0.gguf',
    expectedSha256: 'a'.repeat(64),
    contextSize: 1024,
    threads: 2,
    maxOutputTokens: 96,
    promptVersion: 'test-v1',
    ...overrides
  };
}

export function baseInput(role, trigger, progress, extra = {}) {
  return {
    role,
    missionId: 'm_test_1',
    taskId: 'task_' + role + '_1',
    trigger,
    progress,
    battery: 92,
    position: { x: 12, y: 82 },
    targetPosition: role === 'transport' ? { x: 30, y: 45 } : { x: 75, y: 68 },
    ...extra
  };
}

// 假后端只用于自动化测试注入，不代表真实推理；生产默认不加载它。
export class FakeBackend {
  constructor(handler) {
    this.backendId = 'fake-test-backend';
    this.handler = handler;
    this.loadCalls = [];
    this.generateCalls = [];
    this.cancelCalls = [];
    this.unloadCalls = 0;
    this.active = 0;
    this.maxActive = 0;
  }
  async load(req) {
    this.loadCalls.push(req);
    if (this.onLoad) return this.onLoad(req);
  }
  async generate(req) {
    this.generateCalls.push(req);
    this.active += 1;
    this.maxActive = Math.max(this.maxActive, this.active);
    try {
      return await this.handler(req);
    } finally {
      this.active -= 1;
    }
  }
  cancel(requestId) {
    this.cancelCalls.push(requestId);
    if (this.onCancel) this.onCancel(requestId);
  }
  async unload() {
    this.unloadCalls += 1;
  }
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

export function modelJson(ctx, role, decision, advice, extra = {}) {
  return JSON.stringify({
    requestId: ctx.requestId,
    schemaVersion: 'ai-advisor-v1',
    role,
    mode: 'local_llm',
    model: ctx.spec.modelId,
    promptVersion: ctx.promptVersion,
    decision,
    advice,
    summary: '模拟本地模型给出的研判摘要',
    evidence: ['依据来自输入数据'],
    warnings: [],
    ...extra
  });
}
