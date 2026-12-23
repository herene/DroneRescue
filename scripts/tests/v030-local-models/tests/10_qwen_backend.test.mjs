// v0.3.0 QwenLocalModelBackend unit tests (injected ModelHttpTransport, no real network).
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  loadShadow, sleep, deferred, fakeTransport, jsonResponse, qwenSpec, healthOk, askOk
} from './helpers.mjs';

const Q = await loadShadow('model/ai/QwenLocalModelBackend.ts');
const RT = await loadShadow('model/ai/LocalModelRuntime.ts');
const SPEC = qwenSpec(Q);
const BASE_CFG = Q.createDefaultQwenServiceConfig();
const cfgs = (over = {}) => ({ ...BASE_CFG, healthTimeoutMs: 300, timeoutCooldownMs: 5000, ...over });

function qwenTransport(askHandler, healthBody) {
  return fakeTransport((req, rec, idx) => {
    if (req.method === 'GET' && req.url.endsWith('/health')) {
      return jsonResponse(healthBody === undefined ? healthOk(Q) : healthBody);
    }
    if (req.method === 'POST' && req.url.endsWith('/api/ask')) {
      return askHandler(req, rec, idx);
    }
    return jsonResponse({ ok: false, error: 'not found' }, 404);
  });
}

function genReq(over = {}) {
  return {
    requestId: 'req-1', spec: SPEC, role: 'transport', promptVersion: 'delivery-v1',
    systemPrompt: '系统指令SYS', userPrompt: '用户请求USER', maxOutputTokens: 128, timeoutMs: 500,
    ...over
  };
}

async function loadedBackend(transport, config = cfgs()) {
  const b = new Q.QwenLocalModelBackend(transport, config);
  await b.load({ spec: SPEC, role: 'transport' });
  return b;
}

const asks = (t) => t.calls.filter((c) => c.request.method === 'POST' && c.request.url.endsWith('/api/ask'));

test('Q0: real spec matches the C board Qwen3-0.6B-Q8_0 identity and passes existing runtime validation', () => {
  assert.equal(Q.QWEN_SPEC_SHA256, '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb031');
  assert.equal(Q.QWEN_SPEC_PATH, '/data/local/tmp/llama_model/Qwen3-0.6B-Q8_0.gguf');
  assert.equal(Q.QWEN_SPEC_MODEL_ID, 'Qwen3-0.6B-Q8_0.gguf');
  assert.equal(Q.QWEN_ANSWER_MODEL, 'Qwen3-0.6B-Q8_0.gguf');
  assert.equal(Q.QWEN_ANSWER_MODEL, Q.QWEN_HEALTH_MODEL_FILE);
  assert.equal(Q.QWEN_ALLOWED_ROLE, 'transport');
  assert.equal(Q.QWEN_SPEC_QUANTIZATION, 'Q8_0');
  assert.equal(SPEC.format, 'gguf', 'LocalModelSpec.format stays gguf for the text advisor');
  assert.equal(Q.QWEN_PROVIDER, 'qwen3-0.6b-q8-cpu');
  assert.deepEqual(RT.validateLocalModelSpec(SPEC), []);
  assert.equal(Q.QWEN_MAX_QUESTION_CHARS, 12000);
  assert.equal(Q.QWEN_MAX_OUTPUT_TOKENS_LIMIT, 256);
});

test('Q1: question is plain system+user text (no ChatML markers); backend asks C /health then /api/ask', async () => {
  const q = Q.buildQwenQuestion('系统SYS', '用户USER');
  assert.ok(q.includes('系统SYS') && q.includes('用户USER'));
  assert.ok(q.indexOf('系统SYS') < q.indexOf('用户USER'));
  assert.equal(q.includes('<|im_start|>'), false);
  assert.equal(q.includes('<|im_end|>'), false);

  const t = qwenTransport(() => jsonResponse(askOk(Q, '{"decision":"continue_search"}')));
  const b = new Q.QwenLocalModelBackend(t, cfgs());
  await b.load({ spec: SPEC, role: 'transport' });
  assert.equal(t.calls.length, 1);
  assert.equal(t.calls[0].request.method, 'GET');
  assert.equal(t.calls[0].request.url, Q.QWEN_SERVICE_BASE_URL + '/health');
  assert.equal(t.calls[0].request.body, '');
  assert.equal(b.isLoaded(), true);

  const res = await b.generate(genReq());
  assert.equal(typeof res.rawText, 'string');
  assert.equal(res.rawText, '{"decision":"continue_search"}');
  const a = asks(t);
  assert.equal(a.length, 1);
  const req = a[0].request;
  assert.equal(req.url, Q.QWEN_SERVICE_BASE_URL + '/api/ask');
  assert.equal(req.header['Content-Type'], 'application/json');
  const body = JSON.parse(req.body);
  assert.equal(body.max_tokens, 128);
  assert.ok(body.question.includes('系统指令SYS'));
  assert.ok(body.question.includes('用户请求USER'));
  assert.ok(body.question.indexOf('系统指令SYS') < body.question.indexOf('用户请求USER'));
  assert.equal(body.question.includes('<|im_start|>'), false, 'C server wraps question in one user ChatML itself');

  // max_tokens is clamped to the server hard limit (256) and minimum 1.
  await b.generate(genReq({ requestId: 'req-clamp', maxOutputTokens: 999 }));
  await b.generate(genReq({ requestId: 'req-min', maxOutputTokens: 0.2 }));
  const bodies = asks(t).map((c) => JSON.parse(c.request.body));
  assert.equal(bodies[1].max_tokens, 256);
  assert.equal(bodies[2].max_tokens, 1);
});

test('Q2: only 03 transport may load/generate; 01/02/04/05 are rejected with zero HTTP', async () => {
  for (const role of ['search', 'scout', 'relay', 'coordinate']) {
    const t = qwenTransport(() => jsonResponse(askOk(Q, 'SHOULD NOT')));
    const b = new Q.QwenLocalModelBackend(t, cfgs());
    await assert.rejects(() => b.load({ spec: SPEC, role }), (e) => e.code === 'QWEN_ROLE_NOT_ALLOWED');
    assert.equal(t.calls.length, 0, role + ' load must not send HTTP');
    assert.equal(b.isLoaded(), false);
  }
  const t = qwenTransport(() => jsonResponse(askOk(Q, 'SHOULD NOT')));
  const b = await loadedBackend(t);
  for (const role of ['search', 'scout', 'relay', 'coordinate']) {
    await assert.rejects(() => b.generate(genReq({ role })), (e) => e.code === 'QWEN_ROLE_NOT_ALLOWED');
  }
  assert.equal(asks(t).length, 0);
  assert.equal(t.calls.length, 1, 'only the initial health GET');
});

test('Q3: load rejects mismatched spec (hash/path/model/version/quantization/format) before any network', async () => {
  const cases = [
    { expectedSha256: '0'.repeat(64) },
    { expectedSha256: '9465e63a22add5354d9bb4b99e90117043c7124007664907259bd16d043bb030' },
    { path: '/data/local/tmp/llama_model/Qwen3.5-0.8B.gguf' },
    { modelId: 'qwen3.5-0.8b' },
    { modelVersion: 'other-version' },
    { quantization: 'Q4_K_M' },
    { format: 'rknn' }
  ];
  for (const over of cases) {
    const t = qwenTransport(() => jsonResponse(askOk(Q, 'x')));
    const b = new Q.QwenLocalModelBackend(t, cfgs());
    await assert.rejects(() => b.load({ spec: { ...SPEC, ...over }, role: 'transport' }),
      (e) => e.code === 'QWEN_SPEC_MISMATCH', JSON.stringify(over));
    assert.equal(t.calls.length, 0);
  }
  // Uppercase SHA-256 is still the same real hash.
  const tOk = qwenTransport(() => jsonResponse(askOk(Q, 'x')));
  const bOk = new Q.QwenLocalModelBackend(tOk, cfgs());
  await bOk.load({ spec: { ...SPEC, expectedSha256: SPEC.expectedSha256.toUpperCase() }, role: 'transport' });
  assert.equal(bOk.isLoaded(), true);
});

test('Q4: load rejects unhealthy / wrong-identity / malformed / timing-out health responses', async () => {
  const bad = [
    jsonResponse({ ...healthOk(Q), ok: false }),
    jsonResponse({ ...healthOk(Q), ready: false }),
    jsonResponse({ ...healthOk(Q), model: 'Qwen3.5-0.8B-Q4_K_M.gguf' }),
    jsonResponse({ ...healthOk(Q), provider: 'other-provider' }),
    jsonResponse({ ok: true, ready: true }, 500),
    jsonResponse('not-json-at-all'),
    jsonResponse({ ok: true, ready: true, provider: Q.QWEN_PROVIDER, model: Q.QWEN_HEALTH_MODEL_FILE, busy: true }, 429)
  ];
  for (const health of bad) {
    const t = qwenTransport(() => jsonResponse(askOk(Q, 'x')), health);
    const b = new Q.QwenLocalModelBackend(t, cfgs());
    await assert.rejects(() => b.load({ spec: SPEC, role: 'transport' }), (e) => e.code === 'QWEN_LOAD_FAILED');
    assert.equal(b.isLoaded(), false);
  }
  // /health hanging beyond healthTimeoutMs -> QWEN_TIMEOUT and abort.
  let aborted = false;
  const d = deferred();
  const t = fakeTransport(() => ({ promise: d.promise, abort() { aborted = true; } }));
  const b = new Q.QwenLocalModelBackend(t, cfgs({ healthTimeoutMs: 30 }));
  await assert.rejects(() => b.load({ spec: SPEC, role: 'transport' }), (e) => e.code === 'QWEN_TIMEOUT');
  assert.equal(aborted, true);
  assert.equal(b.isLoaded(), false);
});

test('Q5: generate before load and invalid request shape are rejected', async () => {
  const t = qwenTransport(() => jsonResponse(askOk(Q, 'x')));
  const fresh = new Q.QwenLocalModelBackend(t, cfgs());
  await assert.rejects(() => fresh.generate(genReq()), (e) => e.code === 'QWEN_NOT_LOADED');
  assert.equal(t.calls.length, 0);

  const b = await loadedBackend(t);
  await assert.rejects(() => b.generate(genReq({ systemPrompt: '' })), (e) => e.code === 'QWEN_INVALID_REQUEST');
  await assert.rejects(() => b.generate(genReq({ userPrompt: '' })), (e) => e.code === 'QWEN_INVALID_REQUEST');
  await assert.rejects(() => b.generate(genReq({ timeoutMs: 0 })), (e) => e.code === 'QWEN_INVALID_REQUEST');
  await assert.rejects(() => b.generate(genReq({ maxOutputTokens: 0 })), (e) => e.code === 'QWEN_INVALID_REQUEST');
  await assert.rejects(() => b.generate(genReq({ systemPrompt: 'x'.repeat(Q.QWEN_MAX_QUESTION_CHARS + 10) })),
    (e) => e.code === 'QWEN_INVALID_REQUEST');
  assert.equal(asks(t).length, 0);
});

test('Q6: non-string / empty answer and bad response envelopes never resolve; HTTP errors reject', async () => {
  const bad = [
    [{ ok: true, answer: 123, model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, answer: { text: 'x' }, model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, answer: ['x'], model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, answer: null, model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, answer: true, model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, answer: '   ', model: Q.QWEN_ANSWER_MODEL }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: true, answer: '{"a":1}', model: 'some-other-model' }, 'QWEN_INVALID_RESPONSE'],
    [{ ok: false, error: 'llama-completion failed' }, 'QWEN_REMOTE_ERROR'],
    [{ ok: false, error: 'busy' }, 'QWEN_BUSY']
  ];
  for (const [body, code] of bad) {
    const t = qwenTransport(() => jsonResponse(body));
    const b = await loadedBackend(t);
    await assert.rejects(() => b.generate(genReq()), (e) => e.code === code, JSON.stringify(body));
  }
  // HTTP 500, malformed 200 JSON, and transport rejection.
  const t500 = qwenTransport(() => jsonResponse({ ok: false, error: 'boom' }, 500));
  const b500 = await loadedBackend(t500);
  await assert.rejects(() => b500.generate(genReq()), (e) => e.code === 'QWEN_HTTP_ERROR');
  const tBadJson = qwenTransport(() => jsonResponse('not-json'));
  const bBadJson = await loadedBackend(tBadJson);
  await assert.rejects(() => bBadJson.generate(genReq()), (e) => e.code === 'QWEN_INVALID_RESPONSE');
  const tReject = qwenTransport(() => Promise.reject(new Error('connection reset')));
  const bReject = await loadedBackend(tReject);
  await assert.rejects(() => bReject.generate(genReq()), (e) => e.code === 'QWEN_HTTP_ERROR');
  // HTTP 429 busy -> QWEN_BUSY and subsequent requests are throttled (no extra HTTP) during cooldown.
  const t429 = qwenTransport(() => jsonResponse({ ok: false, error: 'busy: previous question is still being answered' }, 429));
  const b429 = await loadedBackend(t429, cfgs({ timeoutCooldownMs: 60000 }));
  await assert.rejects(() => b429.generate(genReq({ requestId: 'busy-1' })), (e) => e.code === 'QWEN_BUSY');
  await assert.rejects(() => b429.generate(genReq({ requestId: 'busy-2' })), (e) => e.code === 'QWEN_COOLDOWN');
  assert.equal(asks(t429).length, 1, 'cooldown prevents hammering the single-flight C service');
});

test('Q7: generate obeys timeoutMs, aborts HTTP, cools down, and drops late results', async () => {
  let aborted = false;
  const d = deferred();
  const t = qwenTransport(() => ({ promise: d.promise, abort() { aborted = true; } }));
  const b = await loadedBackend(t, cfgs({ timeoutCooldownMs: 60000 }));
  const start = Date.now();
  await assert.rejects(() => b.generate(genReq({ timeoutMs: 40 })), (e) => e.code === 'QWEN_TIMEOUT');
  const elapsed = Date.now() - start;
  assert.ok(elapsed >= 25 && elapsed < 1000, 'timeout elapsed ' + elapsed);
  assert.equal(aborted, true);
  assert.equal(asks(t)[0].aborted, true);
  await assert.rejects(() => b.generate(genReq({ requestId: 'after-timeout' })), (e) => e.code === 'QWEN_COOLDOWN');
  assert.equal(asks(t).length, 1);
  // Late answer after the timeout must not be observable anywhere.
  d.resolve(jsonResponse(askOk(Q, 'LATE')));
  await sleep(10);
  assert.equal(await b.isLoaded(), true);

  // Separate backend: cooldown disabled -> a later request works; an old late response cannot overwrite it.
  const ds = [deferred(), deferred()];
  let i = 0;
  const t2 = qwenTransport(() => { const cur = ds[i++]; return { promise: cur.promise, abort() {} }; });
  const b2 = await loadedBackend(t2, cfgs({ timeoutCooldownMs: 0 }));
  await assert.rejects(() => b2.generate(genReq({ requestId: 't1', timeoutMs: 25 })), (e) => e.code === 'QWEN_TIMEOUT');
  const p2 = b2.generate(genReq({ requestId: 't2', timeoutMs: 500 }));
  await sleep(5);
  ds[0].resolve(jsonResponse(askOk(Q, 'OLD-LATE')));
  await sleep(5);
  ds[1].resolve(jsonResponse(askOk(Q, 'NEW')));
  const r2 = await p2;
  assert.equal(r2.rawText, 'NEW');
});

test('Q8: cancel(requestId) aborts only the matching in-flight call; a subsequent request succeeds; late result dropped', async () => {
  let aborted = false;
  const d = deferred();
  let asksSeen = 0;
  const t = qwenTransport(() => {
    asksSeen += 1;
    if (asksSeen === 1) {
      return { promise: d.promise, abort() { aborted = true; } };
    }
    return jsonResponse(askOk(Q, 'AFTER-CANCEL'));
  });
  const b = await loadedBackend(t, cfgs({ timeoutCooldownMs: 0 }));
  const p = b.generate(genReq({ requestId: 'cancel-me', timeoutMs: 5000 }));
  b.cancel('some-other-id');
  assert.equal(aborted, false, 'wrong requestId must not abort');
  b.cancel('cancel-me');
  await assert.rejects(p, (e) => e.code === 'QWEN_CANCELLED');
  assert.equal(aborted, true);
  // Resolve the late HTTP after cancellation: must be ignored.
  d.resolve(jsonResponse(askOk(Q, 'LATE-AFTER-CANCEL')));
  await sleep(5);
  const r = await b.generate(genReq({ requestId: 'after-cancel', timeoutMs: 500 }));
  assert.equal(r.rawText, 'AFTER-CANCEL');
  b.cancel('after-cancel'); // already settled -> no-op
  b.cancel('after-cancel');
});

test('Q9: single-flight rejects a concurrent generate without sending a second HTTP request', async () => {
  let firstResolve;
  let asksSeen = 0;
  const t = qwenTransport(() => {
    asksSeen += 1;
    if (asksSeen === 1) {
      const d = deferred();
      firstResolve = d.resolve;
      return { promise: d.promise, abort() {} };
    }
    return jsonResponse(askOk(Q, 'SECOND'));
  });
  const b = await loadedBackend(t, cfgs({ timeoutCooldownMs: 0 }));
  const p = b.generate(genReq({ requestId: 'first', timeoutMs: 5000 }));
  await assert.rejects(() => b.generate(genReq({ requestId: 'second' })), (e) => e.code === 'QWEN_BUSY');
  assert.equal(asks(t).length, 1);
  firstResolve(jsonResponse(askOk(Q, 'FIRST')));
  const r = await p;
  assert.equal(r.rawText, 'FIRST');
  const r2 = await b.generate(genReq({ requestId: 'third' }));
  assert.equal(r2.rawText, 'SECOND');
});

test('Q10: unload aborts in-flight generation, clears loaded state, and discards late results', async () => {
  let aborted = false;
  const d = deferred();
  const t = qwenTransport(() => ({ promise: d.promise, abort() { aborted = true; } }));
  const b = await loadedBackend(t, cfgs({ timeoutCooldownMs: 0 }));
  const p = b.generate(genReq({ timeoutMs: 5000 }));
  await b.unload();
  await assert.rejects(p, (e) => e.code === 'QWEN_CANCELLED');
  assert.equal(aborted, true);
  assert.equal(b.isLoaded(), false);
  await assert.rejects(() => b.generate(genReq()), (e) => e.code === 'QWEN_NOT_LOADED');
  d.resolve(jsonResponse(askOk(Q, 'LATE-AFTER-UNLOAD')));
  await sleep(10);
  assert.equal(b.isLoaded(), false);
});
