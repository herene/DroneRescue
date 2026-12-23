// v0.3.0 real HTTP smoke for the production ArkTS logic (shadow-compiled).
// PC → hdc fport → board loopback: A 19091 YOLO, B 8083 DINO, C 19092 Qwen.
// Usage:
//   node scripts/tests/v030-local-models/real_http_smoke.mjs \
//     --yolo-url http://127.0.0.1:19094/detect --dino-url http://127.0.0.1:19095/detect \
//     --qwen-base http://127.0.0.1:19093 --yolo-image A_bus.jpg --dino-image B_frame_000.png --out out.json
// The script never starts/stops board services; it only sends HTTP calls through dev-only hdc fport.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

process.env.V030_SHADOW_DIR = process.env.V030_SHADOW_DIR ||
  path.join(os.tmpdir(), 'drone-v030-local-models', 'shadow');
const { loadShadow, sleep, qwenSpec } = await import('./tests/helpers.mjs');

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a.startsWith('--')) { args[a.slice(2)] = process.argv[i + 1]; i++; }
}
const yoloUrl = args['yolo-url'] || 'http://127.0.0.1:19094/detect';
const dinoUrl = args['dino-url'] || 'http://127.0.0.1:19095/detect';
const qwenBase = args['qwen-base'] || 'http://127.0.0.1:19093';
const outPath = args['out'] || path.join(os.tmpdir(), 'drone-v030-real-http-smoke.json');

// Node ModelHttpTransport implementation (same interface the OpenHarmony transport implements).
function nodeHttpTransport() {
  return {
    send(request) {
      let aborted = false;
      let req = undefined;
      const promise = new Promise((resolve, reject) => {
        const u = new URL(request.url);
        const headers = { ...request.header };
        if (request.method === 'POST') { headers['Content-Length'] = Buffer.byteLength(request.body); }
        req = http.request({
          hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: request.method, headers,
          timeout: Math.max(1, Math.min(request.connectTimeoutMs, 2147483647))
        }, (res) => {
          const chunks = [];
          res.on('data', (c) => chunks.push(c));
          res.on('end', () => {
            if (aborted) { return; }
            resolve({ status: res.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') });
          });
        });
        req.on('timeout', () => { try { req.destroy(new Error('socket timeout')); } catch (e) {} });
        req.on('error', (err) => { if (!aborted) { reject(err); } });
        if (request.method === 'POST' && request.body) { req.write(request.body); }
        req.end();
      });
      return { promise, abort() { if (aborted) { return; } aborted = true; try { req?.destroy(); } catch (e) {} } };
    }
  };
}

const VC = await loadShadow('model/vision/VisionClient.ts');
const B = await loadShadow('model/ai/LocalAdvisorBootstrap.ts');
const Q = await loadShadow('model/ai/QwenLocalModelBackend.ts');
const RA = await loadShadow('model/ai/RoleAdvisor.ts');

const rawHttp = nodeHttpTransport();
const evidence = { at: new Date().toISOString(), endpoints: { yoloUrl, dinoUrl, qwenBase },
  vision: {}, qwen: {} };

// ---------- A / YOLO and B / DINO through the production VisionClient/parsers ----------
const vc = new VC.VisionClient(rawHttp, {
  ...VC.createDefaultVisionClientConfig(), yoloEndpoint: yoloUrl, dinoEndpoint: dinoUrl, timeoutMs: 20000
});
{
  const b64 = fs.readFileSync(args['yolo-image']).toString('base64');
  const t0 = Date.now();
  const obs = await vc.detectForRole('search', b64);
  evidence.vision.searchYolo = {
    clientElapsedMs: Date.now() - t0, status: obs.status, error: obs.error, provider: obs.provider,
    model: obs.model, elapsedMs: obs.elapsedMs, rawCount: obs.rawCount, rejectedCount: obs.rejectedCount,
    invalidCount: obs.invalidCount, advisoryOnly: obs.advisoryOnly,
    detections: obs.detections, rawDetections: obs.rawDetections
  };
}
{
  const b64 = fs.readFileSync(args['dino-image']).toString('base64');
  const t0 = Date.now();
  const obs = await vc.detectForRole('scout', b64);
  evidence.vision.scoutDino = {
    clientElapsedMs: Date.now() - t0, status: obs.status, error: obs.error, provider: obs.provider,
    model: obs.model, prompt: obs.prompt, threshold: obs.threshold, elapsedMs: obs.elapsedMs,
    imageWidth: obs.imageWidth, imageHeight: obs.imageHeight, rawCount: obs.rawCount,
    rejectedCount: obs.rejectedCount, invalidCount: obs.invalidCount, advisoryOnly: obs.advisoryOnly,
    detections: obs.detections, rawDetections: obs.rawDetections
  };
}
// 04/05 must stay zero-HTTP; this is also asserted in unit tests. Here just record not_applicable.
{
  const obs = await vc.detectForRole('relay', 'QUJD');
  evidence.vision.relayNoHttp = { status: obs.status, applicable: obs.applicable, detections: obs.detections.length };
}

// ---------- C / Qwen through RoleAdvisor with the production default 2500ms timeout ----------
const qcfg = { ...Q.createDefaultQwenServiceConfig(), baseUrl: qwenBase };
const advisor = new RA.RoleAdvisor(); // default 2500ms — never raised
evidence.qwen.timeoutMs = advisor.getTimeoutMs();
{
  const t0 = Date.now();
  const installed = B.installLocalAdvisor(advisor, 'transport', { enabled: true, transport: rawHttp, serviceConfig: qcfg });
  const warm = installed ? await B.prewarmLocalAdvisor(advisor, 'transport') : false;
  evidence.qwen.install = { installed, prewarm: warm, healthElapsedMs: Date.now() - t0, modelLoaded: advisor.isModelLoaded() };
  advisor.initializeRole('transport');
  const startedAt = Date.now();
  advisor.request({
    role: 'transport', missionId: 'smoke_model_app', taskId: 'smoke_qwen_1', trigger: 'delivery_order',
    progress: 50, battery: 100, position: { x: 12, y: 82 }, targetPosition: { x: 30, y: 45 }
  });
  // Do not send another Qwen request while this one is running (C service is single-flight, no cancel API).
  const end = Date.now() + 12000;
  while (Date.now() < end) {
    const phase = advisor.getDisplayState().phase;
    if (phase === 'rule_fallback' || phase === 'ready') { break; }
    await sleep(10);
  }
  const fin = advisor.getDisplayState();
  const lastAudit = advisor.getAuditEntries().slice(-1)[0] || {};
  evidence.qwen.roleAdvisor = {
    wallMs: Date.now() - startedAt, phase: fin.phase, mode: fin.mode, decision: fin.decision,
    rawOutput: fin.rawOutput, fallbackReason: fin.fallbackReason, promptVersion: fin.promptVersion,
    modelLabel: fin.modelLabel, auditMode: lastAudit.mode, auditModelId: lastAudit.modelId,
    auditModelHash: lastAudit.modelHash, auditFallbackReason: lastAudit.fallbackReason
  };
}

// Wait for C's llama-completion subprocess to finish (server keeps its single-flight lock after client abort).
async function waitQwenIdle(maxMs) {
  const end = Date.now() + maxMs;
  let last = null;
  while (Date.now() < end) {
    try {
      const res = await fetch(qwenBase + '/health');
      last = await res.json();
      if (last && last.busy === false && last.ok === true) { return { idle: true, health: last }; }
    } catch (e) { last = { error: String(e) }; }
    await sleep(1500);
  }
  return { idle: false, health: last };
}
{
  const t0 = Date.now();
  const idle = await waitQwenIdle(220000);
  evidence.qwen.idleAfterRoleAdvisorCall = { waitedMs: Date.now() - t0, ...idle };
}

// After the timed-out real request finishes and C is idle again, exercise the positive backend path
// with a short prompt and a relaxed client timeout (NOT the RoleAdvisor budget) to prove answer parsing.
{
  const backend = new Q.QwenLocalModelBackend(rawHttp, qcfg);
  const spec = B.createLocalQwenModelSpec();
  const t0 = Date.now();
  try {
    await backend.load({ spec, role: 'transport' });
    const res = await backend.generate({
      requestId: 'smoke-short-1', spec, role: 'transport', promptVersion: 'delivery-v1',
      systemPrompt: 'You are a concise assistant. Reply with exactly one short sentence.',
      userPrompt: 'What is 2 + 2? Answer with one number.', maxOutputTokens: 32, timeoutMs: 60000
    });
    evidence.qwen.directShortAsk = {
      ok: true, wallMs: Date.now() - t0, rawTextType: typeof res.rawText,
      rawTextPreview: res.rawText.slice(0, 200), rawTextLength: res.rawText.length
    };
  } catch (err) {
    evidence.qwen.directShortAsk = { ok: false, wallMs: Date.now() - t0, code: err?.code, message: String(err?.message || err) };
  }
  const idle = await waitQwenIdle(30000);
  evidence.qwen.idleAfterShortAsk = idle;
}

fs.mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2) + '\n', 'utf8');
console.log(JSON.stringify({
  out: outPath,
  yolo: { status: evidence.vision.searchYolo.status, n: evidence.vision.searchYolo.detections.length, ms: evidence.vision.searchYolo.elapsedMs, clientMs: evidence.vision.searchYolo.clientElapsedMs },
  dino: { status: evidence.vision.scoutDino.status, n: evidence.vision.scoutDino.detections.length, labels: evidence.vision.scoutDino.detections.map((d) => d.label), raw: evidence.vision.scoutDino.rawCount, ms: evidence.vision.scoutDino.elapsedMs, clientMs: evidence.vision.scoutDino.clientElapsedMs },
  qwenRoleAdvisor: evidence.qwen.roleAdvisor && { phase: evidence.qwen.roleAdvisor.phase, mode: evidence.qwen.roleAdvisor.mode, wallMs: evidence.qwen.roleAdvisor.wallMs, fallbackReason: evidence.qwen.roleAdvisor.fallbackReason },
  qwenIdleWaitMs: evidence.qwen.idleAfterRoleAdvisorCall.waitedMs,
  directShortAsk: evidence.qwen.directShortAsk
}, null, 2));
