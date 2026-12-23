import test from 'node:test';
import assert from 'node:assert/strict';
import { load, sleep, validSpec, baseInput, FakeBackend } from './helpers.mjs';

const T = await load('AiTypes');
const RT = await load('LocalModelRuntime');
const RA = await load('RoleAdvisor');

async function waitTerminal(adv, label = '', timeoutMs = 2000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = adv.getDisplayState();
    if (['ready', 'rule_fallback', 'cancelled', 'not_applicable'].includes(s.phase)) return s;
    await sleep(8);
  }
  assert.fail('等待终态超时：' + label + ' phase=' + adv.getDisplayState().phase);
}

test('运行时01：默认规格是明确占位——无真实权重路径、无编造哈希，校验必须指出这两项', () => {
  const spec = T.createReservedLocalModelSpec();
  assert.equal(spec.format, 'gguf');
  assert.equal(spec.path, '');
  assert.equal(spec.expectedSha256, '');
  assert.equal(spec.modelVersion, '');
  assert.equal(spec.modelId, '');
  assert.equal(spec.quantization, '');
  const errors = RT.validateLocalModelSpec(spec);
  assert.ok(errors.some((e) => e.includes('path') && e.includes('不能为空')), errors.join('；'));
  assert.ok(errors.some((e) => e.includes('expectedSha256') && e.includes('64')), errors.join('；'));
  assert.equal(RT.isValidLocalModelSpec(spec), false);
  const json = JSON.stringify(spec);
  assert.equal(/\.gguf|ggml|[\\/]data[\\/]|[\\/]models[\\/]/i.test(json), false, json);
});

test('运行时02：规格校验覆盖合法形态与每项非法边界', () => {
  assert.deepEqual(RT.validateLocalModelSpec(validSpec()), []);
  assert.equal(RT.isValidLocalModelSpec(validSpec({ path: 'C:\\models\\x.gguf' })), true);
  assert.equal(RT.isValidLocalModelSpec(validSpec({ path: 'D:/models/x.gguf' })), true);
  assert.equal(RT.isValidLocalModelSpec(validSpec({ path: '/data/local/x.gguf', threads: 1, contextSize: 1, maxOutputTokens: 1 })), true);
  const bads = [
    [{ modelId: '' }, 'modelId'], [{ modelId: '   ' }, 'modelId'], [{ modelVersion: '' }, 'modelVersion'], [{ format: 'onnx' }, 'format'],
    [{ path: '' }, 'path'], [{ path: 'models/x.gguf' }, '绝对路径'], [{ path: './x.gguf' }, '绝对路径'], [{ path: 'C:x.gguf' }, '绝对路径'], [{ path: ' /data/x.gguf' }, '空白'],
    [{ expectedSha256: '' }, 'expectedSha256'], [{ expectedSha256: 'a'.repeat(63) }, 'expectedSha256'], [{ expectedSha256: 'g'.repeat(64) }, 'expectedSha256'], [{ expectedSha256: 123 }, 'expectedSha256'],
    [{ quantization: 8 }, 'quantization'], [{ threads: 0 }, 'threads'], [{ threads: -1 }, 'threads'], [{ threads: 1.5 }, 'threads'], [{ threads: NaN }, 'threads'], [{ threads: Infinity }, 'threads'], [{ threads: '2' }, 'threads'],
    [{ contextSize: 0 }, 'contextSize'], [{ contextSize: -128 }, 'contextSize'], [{ contextSize: NaN }, 'contextSize'], [{ maxOutputTokens: 0 }, 'maxOutputTokens'], [{ maxOutputTokens: -1 }, 'maxOutputTokens'], [{ maxOutputTokens: Infinity }, 'maxOutputTokens'], [{ promptVersion: 1 }, 'promptVersion']
  ];
  for (const [patch, needle] of bads) {
    const errors = RT.validateLocalModelSpec(validSpec(patch));
    assert.ok(errors.some((e) => e.includes(needle)), JSON.stringify(patch) + ' → ' + JSON.stringify(errors));
  }
  assert.deepEqual(RT.validateLocalModelSpec(null), ['规格对象缺失']);
});

test('运行时03：ReservedLocalModelBackend 不推理，load/generate 一律以声明 code 拒绝，cancel/unload 安全', async () => {
  const reserved = new RT.ReservedLocalModelBackend();
  assert.equal(reserved.backendId, RT.RESERVED_BACKEND_ID);
  assert.equal(RT.RESERVED_BACKEND_ID, 'reserved-local-runtime-not-integrated');
  const req = { requestId: 'r1', spec: validSpec(), role: 'search', promptVersion: 'search-v1', systemPrompt: 's', userPrompt: 'u', maxOutputTokens: 96, timeoutMs: 2500 };
  for (const call of [() => reserved.load({ spec: validSpec(), role: 'search' }), () => reserved.generate(req)]) {
    await assert.rejects(call, (err) => {
      assert.equal(err.name, 'AdvisorError');
      assert.equal(err.code, RT.ERR_LOCAL_MODEL_RUNTIME_NOT_INTEGRATED);
      assert.equal(err.code, 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED');
      assert.ok(err.message.includes('未接入') && err.message.includes('未执行真实推理'), err.message);
      return true;
    });
  }
  assert.equal(reserved.cancel('r1'), undefined);
  assert.equal(await reserved.unload(), undefined);
  assert.ok(RT.NOT_INTEGRATED_MESSAGE.includes('未加载任何 GGUF 权重'));

  const runtime = new RT.LocalModelRuntime();
  assert.equal(runtime.isReservedBackend(), true);
  assert.equal(runtime.isLoaded(), false);
  assert.equal(runtime.getBackendId(), RT.RESERVED_BACKEND_ID);
  await assert.rejects(() => runtime.load('search'), { code: 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED' });
  await assert.rejects(() => runtime.generate(req), { code: 'LOCAL_MODEL_RUNTIME_NOT_INTEGRATED' });
  await assert.rejects(() => runtime.load('relay'), { code: 'ROLE_NOT_AI_CAPABLE' });
  await assert.rejects(() => runtime.load('coordinate'), { code: 'ROLE_NOT_AI_CAPABLE' });
});

test('运行时04：只有01–03可加载；懒加载校验规格、复用已加载模型、卸载/换后端/失败均正确重置', async () => {
  for (const role of ['relay', 'coordinate']) {
    const fake = new FakeBackend(async () => ({ rawText: '{}' }));
    const runtime = new RT.LocalModelRuntime(fake, validSpec());
    await assert.rejects(() => runtime.load(role), { code: 'ROLE_NOT_AI_CAPABLE', name: 'AdvisorError' });
    await assert.rejects(() => runtime.generate({ requestId: 'r', spec: validSpec(), role, promptVersion: 'v', systemPrompt: 's', userPrompt: 'u', maxOutputTokens: 10, timeoutMs: 100 }),
      { code: 'ROLE_NOT_AI_CAPABLE' });
    assert.equal(fake.loadCalls.length + fake.generateCalls.length, 0);
    assert.equal(runtime.isLoaded(), false);
  }
  const badRuntime = new RT.LocalModelRuntime(new FakeBackend(async () => ({ rawText: '{}' })), T.createReservedLocalModelSpec());
  assert.equal(badRuntime.isReservedBackend(), false);
  await assert.rejects(() => badRuntime.load('search'), { code: 'MODEL_SPEC_INVALID' });
  assert.equal(badRuntime.isLoaded(), false);

  const fake = new FakeBackend(async (req) => ({ rawText: 'echo:' + req.requestId }));
  const runtime = new RT.LocalModelRuntime(fake, validSpec());
  await assert.rejects(() => runtime.generate({ requestId: 'r0', spec: validSpec(), role: 'search', promptVersion: 'v', systemPrompt: 's', userPrompt: 'u', maxOutputTokens: 10, timeoutMs: 100 }), { code: 'MODEL_NOT_LOADED' });
  await runtime.load('search');
  assert.equal(runtime.isLoaded(), true);
  assert.equal(runtime.getLoadedRole(), 'search');
  assert.equal(fake.loadCalls.length, 1);
  assert.equal(fake.loadCalls[0].role, 'search');
  assert.notEqual(fake.loadCalls[0].spec, runtime.getSpec());
  await runtime.load('scout');
  assert.equal(fake.loadCalls.length, 1, '同模型已加载应复用，不重复 load');
  const inspect = runtime.getSpec();
  inspect.modelId = 'mutated-outside';
  assert.equal(runtime.getSpec().modelId, validSpec().modelId, 'getSpec 返回拷贝');
  const req = { requestId: 'g1', spec: validSpec(), role: 'search', promptVersion: 'search-v1', systemPrompt: 'system', userPrompt: 'user', maxOutputTokens: 96, timeoutMs: 2000 };
  const result = await runtime.generate(req);
  assert.deepEqual(result, { rawText: 'echo:g1' });
  assert.equal(fake.generateCalls.length, 1);
  assert.notEqual(fake.generateCalls[0], req);
  req.systemPrompt = 'caller-mutated';
  assert.equal(fake.generateCalls[0].systemPrompt, 'system', '后端收到的是拷贝');
  runtime.cancel('g1');
  assert.deepEqual(fake.cancelCalls, ['g1']);
  await runtime.unload();
  assert.equal(fake.unloadCalls, 1);
  assert.equal(runtime.isLoaded(), false);
  await assert.rejects(() => runtime.generate(req), { code: 'MODEL_NOT_LOADED' });

  await runtime.load('search');
  fake.onLoad = async () => { throw new Error('load boom'); };
  runtime.setSpec(validSpec({ modelId: 'another-model' }));
  await assert.rejects(() => runtime.load('scout'), /load boom/);
  assert.equal(runtime.isLoaded(), false);
  fake.onLoad = undefined;
  await runtime.load('scout');
  assert.equal(runtime.isLoaded(), true);
  runtime.setBackend(new FakeBackend(async () => ({ rawText: 'new' })));
  assert.equal(runtime.isLoaded(), false);
  assert.equal(runtime.isReservedBackend(), false);
});

test('运行时05：generate 校验提示词/参数/后端返回形状，cancel 抛错被吞掉不破坏兜底', async () => {
  let nextResult = { rawText: 'ok' };
  const fake = new FakeBackend(async () => nextResult);
  fake.onCancel = () => { throw new Error('cancel backend exploded'); };
  const runtime = new RT.LocalModelRuntime(fake, validSpec());
  await runtime.load('transport');
  const good = { requestId: 'g2', spec: validSpec(), role: 'transport', promptVersion: 'delivery-v1', systemPrompt: 'sys', userPrompt: 'usr', maxOutputTokens: 64, timeoutMs: 300 };
  for (const patch of [{ systemPrompt: '' }, { userPrompt: '' }, { systemPrompt: 1 }, { maxOutputTokens: 0 }, { maxOutputTokens: -3 }, { maxOutputTokens: NaN }, { timeoutMs: 0 }, { timeoutMs: -1 }]) {
    await assert.rejects(() => runtime.generate({ ...good, ...patch }), { code: 'INVALID_GENERATE_REQUEST' }, JSON.stringify(patch));
  }
  await assert.rejects(() => runtime.generate({ ...good, spec: validSpec({ expectedSha256: 'short' }) }), { code: 'MODEL_SPEC_INVALID' });
  assert.equal(fake.generateCalls.length, 0);
  for (const invalid of [null, undefined, 'text', 42, []]) {
    nextResult = invalid;
    await assert.rejects(() => runtime.generate(good), { code: 'LOCAL_MODEL_BACKEND_RESULT_INVALID' });
  }
  nextResult = { other: 'missing rawText' };
  assert.deepEqual(await runtime.generate(good), { other: 'missing rawText' }, '运行时只验对象形状，rawText严格校验交由门面');
  assert.doesNotThrow(() => runtime.cancel('g2'));
  assert.deepEqual(fake.cancelCalls, ['g2']);
});
