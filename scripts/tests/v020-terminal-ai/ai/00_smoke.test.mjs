import test from 'node:test';
import assert from 'node:assert/strict';
import { load } from './helpers.mjs';

test('生产模块可被 Node 24 type stripping 加载，导出齐全', async () => {
  const T = await load('AiTypes');
  const R = await load('RoleAdvisor');
  const L = await load('LocalModelRuntime');
  const P = await load('AiPolicy');
  const PR = await load('AiPrompts');
  const RU = await load('AiRules');
  assert.equal(typeof R.RoleAdvisor, 'function');
  assert.ok(R.roleAdvisor instanceof R.RoleAdvisor);
  assert.equal(typeof R.roleAdvisor.request, 'function');
  assert.equal(typeof R.roleAdvisor.initializeRole, 'function');
  assert.equal(typeof R.roleAdvisor.onUpdate, 'function');
  assert.equal(typeof L.ReservedLocalModelBackend, 'function');
  assert.equal(typeof L.LocalModelRuntime, 'function');
  for (const fn of ['createInitialAdvisorState', 'cloneAdvisorDisplayState', 'getPromptVersion', 'isAiCapableRole']) {
    assert.equal(typeof T[fn], 'function', fn);
  }
  assert.equal(typeof P.applySearchPolicy, 'function');
  assert.equal(typeof PR.buildSearchSystemPrompt, 'function');
  assert.equal(typeof RU.evaluateTransportRules, 'function');
});
