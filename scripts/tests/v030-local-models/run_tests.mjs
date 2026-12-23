// DroneRescue v0.3.0 local-model app tests runner (Node 24, zero external deps).
// 1) builds a shadow copy of production ArkTS under the OS temp dir;
// 2) runs every tests/*.test.mjs with node:test.
// Usage: node scripts/tests/v030-local-models/run_tests.mjs [name-filter]
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '..', '..', '..');
const shadowDir = path.resolve(process.env.V030_SHADOW_DIR || path.join(os.tmpdir(), 'drone-v030-local-models', 'shadow'));
const env = { ...process.env, V030_REPO: repoRoot, V030_SHADOW_DIR: shadowDir };
const filter = process.argv[2] || '';

const build = spawnSync(process.execPath, [path.join(here, 'harness', 'build-shadow.mjs')], {
  cwd: repoRoot, env, stdio: 'inherit'
});
if (build.error || build.status !== 0) {
  console.error('shadow build failed');
  process.exit(build.status || 1);
}

const testsDir = path.join(here, 'tests');
const files = fs.readdirSync(testsDir).filter((f) => f.endsWith('.test.mjs') && f.includes(filter))
  .sort().map((f) => path.join(testsDir, f));
if (files.length === 0) {
  console.error('no test files matched');
  process.exit(2);
}
const res = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...files], {
  cwd: testsDir, env, stdio: 'inherit'
});
if (res.error) {
  console.error(res.error);
  process.exit(1);
}
process.exit(typeof res.status === 'number' ? res.status : 1);
