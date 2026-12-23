// verifier-v020 independent runner: build shadow, run every independent node:test file,
// capture raw TAP output and a machine-readable summary in our tmp evidence directory.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(process.env.DR_REPO || path.join(here, '..', '..', '..', '..'));
const tmpRoot = path.resolve(process.env.DR_TMP || 'D:\\AChe_s_PersonalFile\\工作台\\tmp\\drone-rescue-v020\\verifier');
const shadowDir = path.join(tmpRoot, 'shadow');
const logsDir = path.join(tmpRoot, 'logs');
fs.mkdirSync(logsDir, { recursive: true });
const nodeBin = process.execPath;
const env = { ...process.env, DR_REPO: repoRoot, DR_SHADOW_DIR: shadowDir, DR_TMP: tmpRoot };

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const results = [];

function run(label, args, extraEnv = {}) {
  const r = spawnSync(nodeBin, args, { cwd: repoRoot, env: { ...env, ...extraEnv }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return { status: r.status, stdout: r.stdout || '', stderr: r.stderr || '', error: r.error ? String(r.error) : null };
}

// 1. build shadow
const build = run('build', [path.join(here, 'harness', 'build-shadow.mjs')]);
fs.writeFileSync(path.join(logsDir, 'shadow-build.log'), build.stdout + '\n--- stderr ---\n' + build.stderr, 'utf8');
console.log(build.stdout.trim());
if (build.status !== 0) {
  console.error(build.stderr);
  process.exit(1);
}

// 2. discover test files
const testsDir = path.join(here, 'tests');
const testFiles = fs.existsSync(testsDir) ? fs.readdirSync(testsDir).filter((f) => /\.test\.mjs$/.test(f)).sort() : [];
const filter = process.argv[2] || '';
for (const f of testFiles) {
  if (filter && !f.includes(filter)) { continue; }
  const start = Date.now();
  const r = run(f, ['--experimental-transform-types', '--test', '--test-reporter=tap', path.join(testsDir, f)]);
  const logRel = path.join('logs', 'tap-' + f.replace(/\.test\.mjs$/, '') + '.log');
  fs.writeFileSync(path.join(tmpRoot, logRel), r.stdout + '\n--- stderr ---\n' + r.stderr, 'utf8');
  const pass = Number((r.stdout.match(/^# pass (\d+)/m) || [])[1] || 0);
  const fail = Number((r.stdout.match(/^# fail (\d+)/m) || [])[1] || 0);
  const cancelled = Number((r.stdout.match(/^# cancelled (\d+)/m) || [])[1] || 0);
  const skipped = Number((r.stdout.match(/^# skipped (\d+)/m) || [])[1] || 0);
  results.push({ file: f, exit: r.status, pass, fail, cancelled, skipped, durationMs: Date.now() - start, log: logRel, error: r.error });
  console.log(`${r.status === 0 && fail === 0 && cancelled === 0 ? 'OK  ' : 'FAIL'} ${f}: pass=${pass} fail=${fail} cancelled=${cancelled} skipped=${skipped} exit=${r.status} (${Date.now() - start}ms)`);
  if (r.stderr && r.stderr.trim()) {
    const lines = r.stderr.trim().split(/\r?\n/).filter((l) => !/ExperimentalWarning|--trace-warnings/.test(l));
    if (lines.length) { console.log('  stderr: ' + lines.slice(0, 6).join(' | ')); }
  }
}
const summary = { at: new Date().toISOString(), node: process.version, repoRoot, shadowDir, files: results };
fs.writeFileSync(path.join(logsDir, 'node-test-summary-' + stamp + '.json'), JSON.stringify(summary, null, 2), 'utf8');
fs.writeFileSync(path.join(logsDir, 'node-test-summary-latest.json'), JSON.stringify(summary, null, 2), 'utf8');
const failedFiles = results.filter((r) => r.exit !== 0 || r.fail > 0 || r.cancelled > 0);
console.log(`SUMMARY files=${results.length} pass=${results.reduce((a, r) => a + r.pass, 0)} fail=${results.reduce((a, r) => a + r.fail, 0)} cancelled=${results.reduce((a, r) => a + r.cancelled, 0)} failedFiles=${failedFiles.length}`);
process.exit(failedFiles.length ? 1 : 0);
