// Shared helpers for verifier-v020 independent tests.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const repoRoot = path.resolve(process.env.DR_REPO || path.join(here, '..', '..', '..', '..', '..'));
export const shadowDir = path.resolve(process.env.DR_SHADOW_DIR || 'D:\\AChe_s_PersonalFile\\工作台\\tmp\\drone-rescue-v020\\verifier\\shadow');

export function etsPath(rel) { return path.join(repoRoot, 'ohos-client', 'entry', 'src', 'main', 'ets', rel); }
export function etsText(rel) { return fs.readFileSync(etsPath(rel), 'utf8'); }
export function existsEts(rel) { return fs.existsSync(etsPath(rel)); }
export function shadowPath(rel) { return path.join(shadowDir, rel); }

export async function loadShadow(rel) {
  const p = shadowPath(rel);
  if (!fs.existsSync(p)) { throw new Error('shadow module missing: ' + rel + ' (source landed? shadow rebuilt?)'); }
  return import(pathToFileURL(p).href + '?t=' + Date.now() + Math.random().toString(36).slice(2));
}

export function sha256File(p) { return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex'); }
export function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

// Deterministic fake timers: monkeypatch globalThis.setInterval/clearInterval and
// capture callbacks + delays so tests can advance simulated ticks synchronously.
export function installFakeIntervals() {
  const original = { setInterval: globalThis.setInterval, clearInterval: globalThis.clearInterval };
  const timers = new Map();
  let nextId = 1;
  globalThis.setInterval = ((fn, delay, ...args) => {
    const id = nextId++;
    timers.set(id, { fn, delay, args, active: true });
    return id;
  });
  globalThis.clearInterval = ((id) => {
    const t = timers.get(id);
    if (t) { t.active = false; }
    timers.delete(id);
  });
  return {
    timers,
    activeDelays() { return [...timers.values()].map((t) => t.delay).sort((a, b) => a - b); },
    tick(delay) {
      // Fire every active timer registered with this delay exactly once, like one interval period.
      for (const [id, t] of [...timers.entries()]) {
        if (t.active && t.delay === delay) {
          // Re-check still active: callback may clear itself.
          if (timers.get(id) === t) { t.fn(...t.args); }
        }
      }
    },
    restore() { globalThis.setInterval = original.setInterval; globalThis.clearInterval = original.clearInterval; timers.clear(); }
  };
}

// A configurable fake local-model backend for RoleAdvisor tests.
export function makeBackend(opts = {}) {
  const calls = { load: [], generate: [], cancel: [], unload: [] };
  let genCount = 0;
  const backend = {
    backendId: opts.backendId || 'fake-backend-v020',
    calls,
    async load(req) {
      calls.load.push(structuredCloneSafe(req));
      if (opts.loadImpl) { return opts.loadImpl(req, calls); }
    },
    generate(req) {
      calls.generate.push(structuredCloneSafe(req));
      const idx = genCount++;
      if (opts.generateImpl) { return opts.generateImpl(req, idx, calls); }
      const handler = opts.responses && (opts.responses[idx] || opts.responses[opts.responses.length - 1]);
      if (typeof handler === 'function') { return handler(req, idx, calls); }
      if (typeof handler === 'string') { return Promise.resolve({ rawText: handler }); }
      return Promise.resolve({ rawText: '{}' });
    },
    cancel(requestId) { calls.cancel.push(requestId); if (opts.cancelImpl) { opts.cancelImpl(requestId, calls); } },
    async unload() { calls.unload.push(true); if (opts.unloadImpl) { return opts.unloadImpl(calls); } }
  };
  return backend;
}

export function structuredCloneSafe(v) {
  if (v === undefined) { return undefined; }
  try { return structuredClone(v); } catch { return JSON.parse(JSON.stringify(v)); }
}

export function validSpec(over = {}) {
  return {
    modelId: 'qwen-test-local',
    modelVersion: 'v-test',
    format: 'gguf',
    quantization: 'Q4_K_M',
    path: 'D:/fake/weights/test.gguf',
    expectedSha256: 'a'.repeat(64),
    contextSize: 2048,
    threads: 2,
    maxOutputTokens: 256,
    promptVersion: 'test-v1',
    ...over
  };
}
