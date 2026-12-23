// Shared helpers for v0.3 local model app tests.
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const shadowDir = process.env.V030_SHADOW_DIR;

export async function loadShadow(rel) {
  return import(pathToFileURL(path.join(shadowDir, rel)).href + '?t=' + Date.now() + Math.random().toString(36).slice(2));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

export async function waitFor(pred, timeoutMs = 1500, label = 'condition') {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (pred()) { return; }
    await sleep(3);
  }
  throw new Error('waitFor timeout: ' + label);
}

/**
 * Fake ModelHttpTransport. handler(req) may return:
 *   - a response object {status, body} (wrapped in resolved promise),
 *   - a Promise<response>,
 *   - or {promise, abort} for a manually-controlled request.
 * Records every call + whether abort() was invoked.
 */
export function fakeTransport(handler) {
  const calls = [];
  const transport = {
    calls,
    send(request) {
      const rec = { request, aborted: false };
      calls.push(rec);
      let out;
      try {
        out = handler(request, rec, calls.length - 1);
      } catch (err) {
        return { promise: Promise.reject(err), abort() { rec.aborted = true; } };
      }
      if (out && typeof out.then === 'function') {
        return { promise: out, abort() { rec.aborted = true; } };
      }
      if (out && out.promise) {
        const inner = out;
        return {
          promise: inner.promise,
          abort() { rec.aborted = true; if (typeof inner.abort === 'function') { inner.abort(); } }
        };
      }
      return { promise: Promise.resolve(out), abort() { rec.aborted = true; } };
    }
  };
  return transport;
}

export function jsonResponse(obj, status = 200) {
  return { status, body: typeof obj === 'string' ? obj : JSON.stringify(obj) };
}

export function qwenSpec(Q) {
  return {
    modelId: Q.QWEN_SPEC_MODEL_ID,
    modelVersion: Q.QWEN_SPEC_MODEL_VERSION,
    format: 'gguf',
    quantization: Q.QWEN_SPEC_QUANTIZATION,
    path: Q.QWEN_SPEC_PATH,
    expectedSha256: Q.QWEN_SPEC_SHA256,
    contextSize: 4096,
    threads: 2,
    maxOutputTokens: 256,
    promptVersion: 'ai-advisor-v1'
  };
}

export const healthOk = (Q) => ({
  ok: true, ready: true, provider: Q.QWEN_PROVIDER, model: Q.QWEN_HEALTH_MODEL_FILE, busy: false, context: 4096
});
export const askOk = (Q, answer, model) => ({
  ok: true, answer, model: model === undefined ? Q.QWEN_ANSWER_MODEL : model, elapsed_s: 1.23, prompt_tokens: 100
});
