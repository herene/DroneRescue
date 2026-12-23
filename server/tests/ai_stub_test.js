'use strict';

/**
 * AI 双模本地 stub 验证：全程只访问 127.0.0.1 临时端口，不请求任何外部 API，不写真实密钥。
 * 覆盖：离线立即返回 / useAi=false 不请求 / 假成功 LLM 计划 / HTTP 500 降级 / 响应非 JSON 降级 /
 *       planWithAi 3 秒超时降级 / generateRescueReport 假成功 / 报告 HTTP 500 与慢响应超时保留离线模板。
 */

const http = require('http');
const assert = require('assert');
const aiAgent = require('../aiAgent');
const stateModule = require('../state');

const FAKE_KEY = 'test-local-key-not-a-real-secret';
const savedEnv = {
  LLM_API_URL: process.env.LLM_API_URL,
  LLM_API_KEY: process.env.LLM_API_KEY,
  LLM_MODEL: process.env.LLM_MODEL,
};

function setEnv(name, value) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

function restoreEnv() {
  for (const k of Object.keys(savedEnv)) setEnv(k, savedEnv[k]);
}

const results = [];
async function test(name, fn) {
  const started = Date.now();
  try {
    await fn();
    const ms = Date.now() - started;
    results.push({ name, ok: true, ms });
    console.log(`PASS [${name}] (${ms}ms)`);
  } catch (e) {
    const ms = Date.now() - started;
    results.push({ name, ok: false, ms, error: e });
    console.log(`FAIL [${name}] (${ms}ms): ${e && e.stack ? e.stack : e}`);
  }
}

async function main() {
  let mode = 'plan';
  const calls = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let body = null;
      try {
        body = JSON.parse(raw);
      } catch (e) {
        body = null;
      }
      calls.push({ method: req.method, url: req.url, authorization: req.headers.authorization || '', body });
      if (mode === 'slow') {
        // 故意不响应，等客户端 AbortController 中止
        return;
      }
      if (mode === 'http500') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'stub internal failure' } }));
        return;
      }
      if (mode === 'badjson') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: '这不是 JSON，只是普通文本。' } }] }));
        return;
      }
      let content;
      if (mode === 'plan') {
        content = JSON.stringify({
          summary: 'AI规划：优先搜索 A 区失联人员，同时侦察 C 区火情并保障通信。',
          taskReasons: { drone_01: 'A 区失联人员优先级最高', drone_04: '先保障 B 区通信链路' },
          priorities: { drone_01: '最高' },
        });
      } else {
        content = JSON.stringify({
          aiSummary: 'AI评估：五机协同完成搜索、侦察、中继与投送，流程闭环。',
          recommendations: ['建议持续监测 C 区火势', '建议复盘 B 区中继覆盖'],
        });
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ id: 'stub-chatcmpl-1', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const stubUrl = `http://127.0.0.1:${port}/v1/chat/completions`;

  const state = stateModule.createInitialState();
  state.missionId = 'm_ai_stub_fixture';
  state.disasterActive = true;
  state.scenarioText = 'C 区火情，A 区人员失联，B 区通信盲区，优先保障通信。';
  state.round.seq = 1;
  state.round.startedAt = Date.now() - 5200;
  state.round.endedAt = Date.now();
  state.markers.fire = { zone: 'C', position: { x: 75, y: 68 }, radius: 14, severity: 'high', manual: false };
  state.markers.relay = { zone: 'B', position: { x: 58, y: 25 }, radius: 18, manual: false };
  state.markers.person = { zone: 'A', position: { x: 30, y: 45 }, peopleCount: 1, confidence: 0.92, manual: false };
  state.round.deliveryCompleted = true;
  const nodes = stateModule.listPublicNodes(state);

  try {
    console.log('===== AI 本地 stub 测试（仅 127.0.0.1） =====');

    await test('未配置 Key 时 planWithAi 立即离线规则，返回 summary/taskReasons 且不发请求', async () => {
      restoreEnv();
      delete process.env.LLM_API_URL;
      delete process.env.LLM_API_KEY;
      delete process.env.LLM_MODEL;
      const t0 = Date.now();
      const r = await aiAgent.planWithAi('C 区突发火灾，A 区人员失联，B 区盲区优先保障通信', nodes, { useAi: true });
      const dt = Date.now() - t0;
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.ok(r.summary && r.summary.length > 0);
      assert.strictEqual(typeof r.taskReasons, 'object');
      assert.ok(r.taskReasons.drone_01 && r.taskReasons.drone_02 && r.taskReasons.drone_04);
      assert.ok(/未配置/.test(r.fallbackReason || ''));
      assert.ok(dt < 500, `离线应远快于 3 秒，实际 ${dt}ms`);
      assert.strictEqual(calls.length, 0);
      console.log(`  实测离线耗时 ${dt}ms，fallbackReason=${r.fallbackReason}`);
    });

    await test('配置了本地 stub 但 useAi=false 时不请求且立即离线', async () => {
      process.env.LLM_API_URL = stubUrl;
      process.env.LLM_API_KEY = FAKE_KEY;
      process.env.LLM_MODEL = 'local-stub-model';
      const before = calls.length;
      const t0 = Date.now();
      const r = await aiAgent.planWithAi('C 区火灾优先处理', nodes, { useAi: false });
      const dt = Date.now() - t0;
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.strictEqual(calls.length, before, 'useAi=false 不应发 HTTP 请求');
      assert.ok(dt < 200);
      console.log(`  useAi=false 耗时 ${dt}ms，未发起请求`);
    });

    await test('假成功响应：planWithAi 走 OpenAI 兼容接口并采用 AI 理由与优先级', async () => {
      mode = 'plan';
      const before = calls.length;
      const r = await aiAgent.planWithAi('A 区失联人员优先，C 区有火情，B 区盲区', nodes, { useAi: true });
      assert.strictEqual(r.mode, 'llm');
      assert.strictEqual(r.engine, 'llm');
      assert.strictEqual(r.model, 'local-stub-model');
      assert.strictEqual(r.summary, 'AI规划：优先搜索 A 区失联人员，同时侦察 C 区火情并保障通信。');
      assert.strictEqual(r.taskReasons.drone_01, 'A 区失联人员优先级最高');
      assert.strictEqual(r.taskReasons.drone_04, '先保障 B 区通信链路');
      assert.ok(r.taskReasons.drone_02, 'AI 未覆盖的节点理由沿用规则引擎');
      assert.strictEqual(r.priorities.drone_01, '最高');
      assert.strictEqual(calls.length, before + 1);
      const c = calls[calls.length - 1];
      assert.strictEqual(c.method, 'POST');
      assert.strictEqual(c.url, '/v1/chat/completions');
      assert.strictEqual(c.authorization, `Bearer ${FAKE_KEY}`);
      assert.strictEqual(c.body.model, 'local-stub-model');
      assert.strictEqual(c.body.stream, false);
      assert.ok(Array.isArray(c.body.messages) && c.body.messages.length >= 2);
      assert.ok(!JSON.stringify(r).includes(FAKE_KEY), '返回结果不应泄漏密钥');
      console.log(`  mode=${r.mode} model=${r.model} latencyMs=${r.latencyMs}`);
    });

    await test('HTTP 500 错误自动降级 rule_fallback，不抛错', async () => {
      mode = 'http500';
      const r = await aiAgent.planWithAi('A 区失联优先', nodes, { useAi: true });
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.ok(/llm_error/.test(r.fallbackReason || ''), `fallbackReason=${r.fallbackReason}`);
      assert.ok(/HTTP 500/.test(r.fallbackReason || ''));
      assert.ok(r.summary.length > 0);
      console.log(`  fallbackReason=${r.fallbackReason}`);
    });

    await test('AI 返回非 JSON 文本自动降级 rule_fallback', async () => {
      mode = 'badjson';
      const r = await aiAgent.planWithAi('A 区失联优先', nodes, { useAi: true });
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.ok(/llm_invalid_json/.test(r.fallbackReason || ''));
      console.log(`  fallbackReason=${r.fallbackReason}`);
    });

    await test('planWithAi 慢响应：约 3000ms 被 AbortController 中止并降级，不挂起主流程', async () => {
      mode = 'slow';
      const t0 = Date.now();
      const r = await aiAgent.planWithAi('C 区火灾，A 区人员失联优先', nodes, { useAi: true });
      const dt = Date.now() - t0;
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.ok(/llm_timeout/.test(r.fallbackReason || ''), `fallbackReason=${r.fallbackReason}`);
      assert.ok(dt >= 2700, `应等满约 3000ms 才中止，实际 ${dt}ms`);
      assert.ok(dt < 4800, `超时降级不应明显超过 3 秒，实际 ${dt}ms`);
      assert.ok(r.summary.length > 0 && r.taskReasons && r.taskReasons.drone_01);
      console.log(`  实测超时降级总耗时 ${dt}ms（timeout=${aiAgent.LLM_TIMEOUT_MS}ms），fallbackReason=${r.fallbackReason}`);
    });

    await test('generateRescueReport 假成功：离线模板 + AI 摘要与建议，四块结构齐全', async () => {
      mode = 'report';
      const before = calls.length;
      const r = await aiAgent.generateRescueReport(state);
      assert.strictEqual(calls.length, before + 1);
      assert.strictEqual(r.mode, 'llm');
      assert.strictEqual(r.engine, 'llm');
      assert.strictEqual(r.model, 'local-stub-model');
      assert.strictEqual(r.aiSummary, 'AI评估：五机协同完成搜索、侦察、中继与投送，流程闭环。');
      assert.ok(r.recommendations.includes('建议持续监测 C 区火势'));
      assert.ok(r.recommendations.includes('建议复盘 B 区中继覆盖'));
      assert.ok(Array.isArray(r.sections) && r.sections.length === 4);
      assert.ok(Array.isArray(r.workload) && r.workload.length === 5);
      assert.ok(Array.isArray(r.keyEvents));
      assert.ok(r.safety && r.safety.rules.length === 4);
      assert.ok(r.summary.length > 0, '离线模板摘要不被 AI 覆盖丢失');
      assert.ok(typeof r.llmLatencyMs === 'number');
      assert.ok(!JSON.stringify(r).includes(FAKE_KEY), '报告不应泄漏密钥');
      const sent = calls[calls.length - 1];
      assert.strictEqual(sent.url, '/v1/chat/completions');
      assert.ok(JSON.stringify(sent.body.messages).includes('m_ai_stub_fixture'));
      console.log(`  mode=${r.mode} aiSummary=${r.aiSummary} llmLatencyMs=${r.llmLatencyMs} sections=${r.sections.map((s) => s.title).join(' / ')}`);
    });

    await test('generateRescueReport HTTP 500：保留离线模板并记录降级原因', async () => {
      mode = 'http500';
      const r = await aiAgent.generateRescueReport(state);
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.strictEqual(r.engine, 'offline_template');
      assert.ok(/llm_error/.test(r.fallbackReason || ''));
      assert.ok(r.summary.length > 0 && r.aiSummary === r.summary);
      assert.strictEqual(r.sections.length, 4);
      console.log(`  fallbackReason=${r.fallbackReason}`);
    });

    await test('generateRescueReport 慢响应：约 3000ms 中止，保留离线结构化模板', async () => {
      mode = 'slow';
      const t0 = Date.now();
      const r = await aiAgent.generateRescueReport(state);
      const dt = Date.now() - t0;
      assert.strictEqual(r.mode, 'rule_fallback');
      assert.strictEqual(r.engine, 'offline_template');
      assert.ok(/llm_timeout/.test(r.fallbackReason || ''), `fallbackReason=${r.fallbackReason}`);
      assert.ok(dt >= 2700 && dt < 4800, `报告超时降级应约 3 秒，实际 ${dt}ms`);
      assert.ok(r.summary.length > 0 && r.aiSummary === r.summary);
      assert.strictEqual(r.sections.length, 4);
      assert.strictEqual(r.workload.length, 5);
      console.log(`  实测报告超时降级总耗时 ${dt}ms，fallbackReason=${r.fallbackReason}`);
    });
  } finally {
    restoreEnv();
    // 清理慢响应挂起连接：关闭所有连接后关闭 stub server
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`========== AI stub 测试汇总：共 ${results.length} 项，通过 ${results.length - failed.length} 项，失败 ${failed.length} 项 ==========`);
  if (failed.length) {
    for (const f of failed) console.log(`FAILED: ${f.name}`);
    process.exitCode = 1;
  } else {
    console.log('AI STUB TESTS PASSED');
    process.exitCode = 0;
  }
}

main().catch((e) => {
  restoreEnv();
  console.error('AI stub 测试运行异常：', e && e.stack ? e.stack : e);
  process.exitCode = 1;
});
