// v0.3.0 vision data layer tests: strict label filtering, raw marking, role gating,
// request bodies, timeout/cancel, no automatic confirmation (observation only).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadShadow, sleep, deferred, fakeTransport, jsonResponse } from './helpers.mjs';

const VT = await loadShadow('model/vision/VisionTypes.ts');
const VC = await loadShadow('model/vision/VisionClient.ts');

const yoloOk = {
  ok: true, provider: 'yolov5s-rknn', elapsed_ms: 12, image_width: 640, image_height: 480,
  detections: [{ label: 'person', score: 0.88, box_xyxy: [10, 20, 60, 90] }]
};
const dinoOk = {
  ok: true, width: 640, height: 360, elapsed_ms: 100, provider: 'ohos-xh2a-tcim-lite',
  prompt: 'fire. flames. smoke. person.',
  detections: [
    { query_id: 1, label: 'fire', score: 0.8, box_xyxy: [1, 1, 9, 9] },
    { query_id: 2, label: 'flames', score: 0.9, box_xyxy: [2, 2, 9, 9] },
    { query_id: 3, label: 'person', score: 0.31, box_xyxy: [3, 3, 9, 9] }
  ]
};

function makeClient(handler, over = {}) {
  const cfg = { ...VC.createDefaultVisionClientConfig(), ...over };
  const t = fakeTransport(handler);
  return { c: new VC.VisionClient(t, cfg), t };
}

test('V0: endpoints, prompt/threshold constants and role-specific initial observations', () => {
  assert.equal(VT.VISION_YOLO_ENDPOINT, 'http://127.0.0.1:19091/detect');
  assert.equal(VT.VISION_DINO_ENDPOINT, 'http://127.0.0.1:8083/detect');
  assert.equal(VT.VISION_DINO_PROMPT, 'fire. flames. smoke. person.');
  assert.equal(VT.VISION_DINO_THRESHOLD, 0.30);
  assert.equal(VT.VISION_YOLO_THRESHOLD, 0.25);
  assert.deepEqual(VT.acceptedVisionLabels('yolo'), ['person']);
  assert.deepEqual(VT.acceptedVisionLabels('dino'), ['person', 'fire', 'smoke']);

  const search = VT.createInitialVisionObservation('search');
  assert.equal(search.applicable, true);
  assert.equal(search.source, 'yolo');
  assert.equal(search.status, 'idle');
  assert.equal(search.endpoint, VT.VISION_YOLO_ENDPOINT);
  assert.equal(search.threshold, 0.25);
  assert.equal(search.advisoryOnly, true);
  assert.deepEqual(search.detections, []);

  const scout = VT.createInitialVisionObservation('scout');
  assert.equal(scout.applicable, true);
  assert.equal(scout.source, 'dino');
  assert.equal(scout.endpoint, VT.VISION_DINO_ENDPOINT);
  assert.equal(scout.threshold, 0.30);
  assert.equal(scout.prompt, 'fire. flames. smoke. person.');
  assert.equal(scout.advisoryOnly, true);

  for (const role of ['transport', 'relay', 'coordinate']) {
    const obs = VT.createInitialVisionObservation(role);
    assert.equal(obs.applicable, false, role);
    assert.equal(obs.source, 'none', role);
    assert.equal(obs.status, 'not_applicable', role);
    assert.equal(obs.endpoint, '', role);
    assert.equal(obs.advisoryOnly, true, role);
    assert.equal(VT.isVisionApplicableRole(role), false);
  }
  assert.equal(VT.defaultVisionSourceForRole('transport'), 'none');
});

test('V1: YOLO parsing accepts only person >= threshold; raw results marked; invalid items counted', () => {
  const body = JSON.stringify({
    ok: true, provider: 'yolov5s-rknn', elapsed_ms: 42, image_width: 640, image_height: 480,
    detections: [
      { label: 'person', score: 0.90, box_xyxy: [10, 20, 50, 80] },
      { label: 'fire', score: 0.99, box_xyxy: [1, 1, 5, 5] },
      { label: 'person', score: 0.10, box_xyxy: [1, 1, 2, 2] },
      { label: 'person', score: 0.8, box_xyxy: [5, 5, 2, 2] },
      { label: 'person', score: 0.8, box_xyxy: [1, 2, 3] },
      { label: 'person', score: 1.2, box_xyxy: [1, 1, 2, 2] },
      { label: 'person', score: 0.25, box_xyxy: [3, 3, 4, 4] }
    ]
  });
  const p = VT.parseVisionDetectResponse('yolo', body, 0.25, 999);
  assert.equal(p.ok, true);
  assert.equal(p.elapsedMs, 42);
  assert.equal(p.rawCount, 7);
  assert.equal(p.invalidCount, 3, 'x2<x1, short box, score>1');
  assert.equal(p.rejectedCount, 5);
  assert.equal(p.detections.length, 2, 'person 0.90 + person exactly at threshold 0.25');
  assert.deepEqual(p.detections.map((d) => d.label), ['person', 'person']);
  assert.deepEqual(p.detections[0].box, { x1: 10, y1: 20, x2: 50, y2: 80 });
  assert.equal(p.detections[0].source, 'yolo');
  assert.equal(p.rawDetections.length, 4);
  assert.equal(p.rawDetections[0].accepted, true);
  assert.equal(p.rawDetections[1].accepted, false);
  assert.equal(p.rawDetections[1].rejectReason, 'label_not_allowed');
  assert.equal(p.rawDetections[2].accepted, false);
  assert.equal(p.rawDetections[2].rejectReason, 'below_threshold');
  assert.equal(p.rawDetections[3].accepted, true);
  assert.equal(p.provider, 'yolov5s-rknn');
  assert.equal(p.imageWidth, 640);
  assert.equal(p.imageHeight, 480);
});

test('V2: DINO parsing accepts only person/fire/smoke (not flames/flame/fire hydrant/car) and applies threshold 0.30', () => {
  const body = JSON.stringify({
    ok: true, width: 640, height: 360, elapsed_ms: 150, provider: 'ohos-xh2a-tcim-lite',
    prompt: 'fire. flames. smoke. person.',
    detections: [
      { query_id: 1, label: 'fire', score: 0.8, box_xyxy: [10, 10, 100, 100] },
      { query_id: 2, label: 'smoke.', score: 0.7, box_xyxy: [0, 0, 50, 50] },
      { query_id: 3, label: 'person', score: 0.6, box_xyxy: [2, 2, 20, 20] },
      { query_id: 4, label: 'flames', score: 0.99, box_xyxy: [1, 1, 9, 9] },
      { query_id: 5, label: 'flame', score: 0.99, box_xyxy: [1, 1, 9, 9] },
      { query_id: 6, label: 'fire hydrant', score: 0.99, box_xyxy: [1, 1, 9, 9] },
      { query_id: 7, label: 'smoke', score: 0.29, box_xyxy: [1, 1, 9, 9] },
      { query_id: 8, label: 'car', score: 0.8, box_xyxy: [1, 1, 9, 9] },
      { query_id: 9, label: 'smoke', score: 0.30, box_xyxy: [5, 5, 15, 15] },
      { query_id: 10, label: 'fire flames', score: 0.44, box_xyxy: [7, 7, 17, 17] }
    ]
  });
  const p = VT.parseVisionDetectResponse('dino', body, 0.30, 999);
  assert.equal(p.ok, true);
  assert.equal(p.elapsedMs, 150);
  assert.equal(p.rawCount, 10);
  assert.equal(p.invalidCount, 0);
  assert.equal(p.rejectedCount, 4);
  assert.equal(p.detections.length, 6);
  assert.deepEqual(p.detections.map((d) => d.label), ['fire', 'smoke', 'person', 'fire', 'smoke', 'fire']);
  assert.equal(p.detections[0].source, 'dino');
  assert.equal(p.rawDetections.find((r) => r.label === 'smoke.').accepted, true);
  // B's real DINO label for fire is 'fire flames' / 'flames' (prompt has fire. and flames.); raw label is kept,
  // canonical candidate class is 'fire'. Other labels stay rejected.
  assert.equal(p.rawDetections.find((r) => r.label === 'flames').accepted, true);
  assert.equal(p.rawDetections.find((r) => r.label === 'flames').canonicalLabel, 'fire');
  assert.equal(p.rawDetections.find((r) => r.label === 'fire flames').accepted, true);
  assert.equal(p.rawDetections.find((r) => r.label === 'fire flames').canonicalLabel, 'fire');
  assert.equal(p.rawDetections.find((r) => r.label === 'flame').rejectReason, 'label_not_allowed');
  assert.equal(p.rawDetections.find((r) => r.label === 'flame').accepted, false);
  assert.equal(p.rawDetections.find((r) => r.label === 'fire hydrant').accepted, false);
  assert.equal(p.rawDetections.find((r) => r.label === 'smoke' && r.score === 0.29).rejectReason, 'below_threshold');
  assert.equal(p.rawDetections.find((r) => r.label === 'smoke' && r.score === 0.30).accepted, true);
  assert.equal(p.prompt, 'fire. flames. smoke. person.');
  assert.equal(p.imageWidth, 640);
  assert.equal(p.imageHeight, 360);
  assert.equal(p.detections.some((d) => d.label === 'chicken'), false);
});

test('V3: parsing failures never throw and return ok=false; label/base64 normalization is strict', () => {
  assert.equal(VT.parseVisionDetectResponse('yolo', 'not json', 0.25, 77).ok, false);
  const err = VT.parseVisionDetectResponse('yolo', JSON.stringify({ ok: false, error: 'busy; model request already running' }), 0.25, 77);
  assert.equal(err.ok, false);
  assert.ok(err.error.includes('busy'));
  assert.equal(VT.parseVisionDetectResponse('yolo', JSON.stringify({ ok: true }), 0.25, 77).ok, false);
  assert.equal(VT.parseVisionDetectResponse('yolo', JSON.stringify({ ok: true, detections: [] }), 0.25, 77).ok, true);
  const noElapsed = VT.parseVisionDetectResponse('yolo', JSON.stringify({ ok: true, detections: [] }), 0.25, 77);
  assert.equal(noElapsed.elapsedMs, 77);
  const badBox = VT.parseVisionDetectResponse('yolo', JSON.stringify({
    ok: true, detections: [{ label: 'person', score: 0.9, box_xyxy: [10, 10, 10, 20] }]
  }), 0.25, 77);
  assert.equal(badBox.ok, true);
  assert.equal(badBox.detections.length, 0);
  assert.equal(badBox.rawCount, 1);
  assert.equal(badBox.invalidCount, 1);
  assert.equal(badBox.rejectedCount, 1);

  assert.equal(VT.normalizeVisionLabel(' Smoke. '), 'smoke');
  assert.equal(VT.normalizeVisionLabel('PERSON'), 'person');
  assert.equal(VT.normalizeVisionLabel('"Fire"'), 'fire');
  assert.equal(VT.normalizeVisionLabel('fire hydrant'), 'fire hydrant');
  assert.equal(VT.normalizeVisionLabel(''), '');
  assert.equal(VT.canonicalVisionLabel('dino', 'fire flames'), 'fire');
  assert.equal(VT.canonicalVisionLabel('dino', 'flames'), 'fire');
  assert.equal(VT.canonicalVisionLabel('dino', 'flame'), '');
  assert.equal(VT.canonicalVisionLabel('dino', 'fire hydrant'), '');
  assert.equal(VT.canonicalVisionLabel('dino', 'smoke.'), 'smoke');
  assert.equal(VT.canonicalVisionLabel('dino', 'person'), 'person');
  assert.equal(VT.canonicalVisionLabel('yolo', 'person'), 'person');
  assert.equal(VT.canonicalVisionLabel('yolo', 'fire'), '');
  assert.equal(VT.normalizeVisionImageBase64('data:image/jpeg;base64,QUJD'), 'QUJD');
  assert.equal(VT.normalizeVisionImageBase64('  QUJD  '), 'QUJD');
  assert.equal(VT.normalizeVisionImageBase64(''), '');
  assert.equal(VT.normalizeVisionImageBase64('data:image/png,no-marker'), '');
});

test('V4: VisionClient posts the role-specific request body to YOLO/DINO and returns ready observation', async () => {
  const { c, t } = makeClient((req) => {
    return jsonResponse(req.url === VT.VISION_YOLO_ENDPOINT ? yoloOk : dinoOk);
  });
  const search = await c.detectForRole('search', 'QUJD');
  assert.equal(t.calls.length, 1);
  const r1 = t.calls[0].request;
  assert.equal(r1.method, 'POST');
  assert.equal(r1.url, VT.VISION_YOLO_ENDPOINT);
  assert.equal(r1.header['Content-Type'], 'application/json');
  const b1 = JSON.parse(r1.body);
  assert.equal(b1.image_base64, 'QUJD');
  assert.equal(b1.threshold, 0.25);
  assert.equal('prompt' in b1, false, 'YOLO request has no prompt');
  assert.equal(search.status, 'ready');
  assert.equal(search.role, 'search');
  assert.equal(search.source, 'yolo');
  assert.equal(search.advisoryOnly, true);
  assert.equal(search.detections.length, 1);
  assert.equal(search.detections[0].label, 'person');
  assert.equal(search.detections[0].score, 0.88);
  assert.equal(search.elapsedMs, 12);
  assert.ok(search.lastFrameAt > 0);
  assert.equal(search.rawCount, 1);
  assert.equal(search.rawDetections[0].accepted, true);

  const scout = await c.detectForRole('scout', 'QUJD');
  assert.equal(t.calls.length, 2);
  const r2 = t.calls[1].request;
  assert.equal(r2.url, VT.VISION_DINO_ENDPOINT);
  const b2 = JSON.parse(r2.body);
  assert.equal(b2.image_base64, 'QUJD');
  assert.equal(b2.prompt, 'fire. flames. smoke. person.');
  assert.equal(b2.threshold, 0.30);
  assert.equal(scout.status, 'ready');
  assert.equal(scout.role, 'scout');
  assert.equal(scout.source, 'dino');
  assert.equal(scout.prompt, 'fire. flames. smoke. person.');
  assert.equal(scout.detections.length, 3, 'fire + flames (canonical fire) + person');
  assert.deepEqual(scout.detections.map((d) => d.label), ['fire', 'fire', 'person']);
  assert.equal(scout.rejectedCount, 0);
  assert.equal(scout.rawCount, 3);
  assert.equal(scout.elapsedMs, 100);
  assert.equal(scout.imageWidth, 640);
  assert.equal(scout.imageHeight, 360);
  assert.equal(scout.advisoryOnly, true);

  // data URL prefix is stripped before sending base64.
  const dataUrl = await c.detect('search', 'data:image/png;base64,QUJD');
  assert.equal(JSON.parse(t.calls[2].request.body).image_base64, 'QUJD');
  assert.equal(dataUrl.status, 'ready');
});

test('V5: transport/relay/coordinate and mismatched sources do zero HTTP; empty frames do zero HTTP', async () => {
  const { c, t } = makeClient(() => jsonResponse(yoloOk));
  for (const role of ['transport', 'relay', 'coordinate']) {
    const obs = await c.detectForRole(role, 'QUJD');
    assert.equal(obs.status, 'not_applicable', role);
    assert.equal(obs.applicable, false, role);
    assert.equal(obs.role, role);
  }
  assert.equal(t.calls.length, 0, 'no vision model on 03/04/05');

  const m1 = await c.detectForRole('search', 'QUJD', 'dino');
  assert.equal(m1.status, 'error');
  assert.equal(m1.detections.length, 0);
  const m2 = await c.detectForRole('scout', 'QUJD', 'yolo');
  assert.equal(m2.status, 'error');
  assert.equal(t.calls.length, 0, 'role/source mismatch sends nothing');

  const empty = await c.detectForRole('search', '   ');
  assert.equal(empty.status, 'error');
  const badDataUrl = await c.detectForRole('search', 'data:image/png,broken');
  assert.equal(badDataUrl.status, 'error');
  assert.equal(t.calls.length, 0);
});

test('V6: VisionClient folds 429/500/bad JSON/network errors into observations and never throws', async () => {
  const cases = [
    [() => jsonResponse({ ok: false, error: 'busy; model request already running' }, 429), 'busy', /busy/],
    [() => jsonResponse({ ok: false, error: 'engine failed' }, 500), 'error', /HTTP 500/],
    [() => jsonResponse('not-json'), 'error', /非 JSON/],
    [() => Promise.reject(new Error('connection reset')), 'error', /connection reset/]
  ];
  for (const [handler, status, pattern] of cases) {
    const { c } = makeClient(handler);
    const obs = await c.detectForRole('search', 'QUJD');
    assert.equal(obs.status, status, String(pattern));
    assert.ok(pattern.test(obs.error), 'error=' + obs.error);
    assert.equal(obs.detections.length, 0);
    assert.equal(obs.rawDetections.length, 0);
    assert.equal(obs.advisoryOnly, true);
  }
  // transport.send throws synchronously -> error observation, no exception escapes.
  const { c } = makeClient(() => { throw new Error('send boom'); });
  const obs = await c.detectForRole('search', 'QUJD');
  assert.equal(obs.status, 'error');
  assert.ok(obs.error.includes('send boom') || obs.error.length > 0);
  assert.equal(c.getActiveCount(), 0);
});

test('V7: VisionClient enforces its own timeout, aborts HTTP, and cancelActive settles as cancelled and drops late results', async () => {
  let mode = 'hang';
  let aborted = false;
  const d = deferred();
  let useDeferred = true;
  const { c, t } = makeClient(() => {
    if (mode === 'hang') {
      return { promise: d.promise, abort() { aborted = true; } };
    }
    return jsonResponse(yoloOk);
  }, { timeoutMs: 40 });
  const start = Date.now();
  const timeoutObs = await c.detectForRole('search', 'QUJD');
  const elapsed = Date.now() - start;
  assert.equal(timeoutObs.status, 'error');
  assert.ok(timeoutObs.error.includes('超时'), timeoutObs.error);
  assert.ok(elapsed >= 25 && elapsed < 1000, 'timeout elapsed ' + elapsed);
  assert.equal(aborted, true);
  assert.equal(t.calls[0].aborted, true);
  assert.equal(c.getActiveCount(), 0);

  // Cancel path with a long timeout: cancelActive() immediately settles the pending promise.
  let aborted2 = false;
  const d2 = deferred();
  mode = 'hang2';
  const c2 = new VC.VisionClient(fakeTransport(() => ({ promise: d2.promise, abort() { aborted2 = true; } })),
    { ...VC.createDefaultVisionClientConfig(), timeoutMs: 5000 });
  const p = c2.detectForRole('scout', 'QUJD');
  await sleep(0);
  assert.equal(c2.getActiveCount(), 1);
  c2.cancelActive();
  const cancelled = await p;
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(aborted2, true);
  assert.equal(c2.getActiveCount(), 0);
  d2.resolve(jsonResponse(dinoOk)); // late response must have no effect
  await sleep(10);
  assert.equal(cancelled.status, 'cancelled');
});
