#!/usr/bin/env node
'use strict';

/**
 * SELF-TEST ONLY - proves scripts/verify_e2e.js passes the happy path and
 * fails correctly on injected protocol defects.
 *
 * Every scenario starts an in-process contract mock on an OS-assigned ephemeral
 * loopback port (never 8080), spawns the real CLI in verify_e2e.js, and checks
 * its exit code, stdout and stderr. A green run here says NOTHING about the
 * DroneRescue production backend.
 */

const path = require('node:path');
const { spawn } = require('node:child_process');
const { createMockContractServer } = require('./mock_contract_server.js');

const VERIFY = path.resolve(__dirname, '..', '..', 'verify_e2e.js');
const REPO_ROOT = path.resolve(__dirname, '..', '..', '..');
const SUCCESS_LINE = 'ALL 6 E2E CHECKS PASSED';
const CHILD_TIMEOUT_MS = 30000;
const VERBOSE = process.argv.includes('--verbose');

function tail(text, maxChars = 4000) {
  if (!text) return '(empty)';
  return text.length > maxChars ? `...${text.slice(-maxChars)}` : text;
}

function runVerify(args) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, args, {
      cwd: REPO_ROOT,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let finished = false;
    const timer = setTimeout(() => {
      timedOut = true;
      try { child.kill(); } catch { /* ignore */ }
    }, CHILD_TIMEOUT_MS);

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (err) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ code: null, signal: null, stdout, stderr: `${stderr}\nspawn error: ${err.message}`, timedOut });
    });
    child.on('close', (code, signal) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve({ code, signal, stdout, stderr, timedOut });
    });
  });
}

const SCENARIOS = [
  {
    name: 'happy path against the contract mock',
    fault: null,
    verifyArgs: ['--timeout', '5000', '--duplicate-window', '800'],
    validate(result) {
      if (result.timedOut) return 'verify_e2e.js did not exit before the selftest watchdog';
      if (result.code !== 0) return `expected exit code 0, got ${result.code}${result.signal ? ` (signal ${result.signal})` : ''}`;
      const lines = result.stdout.trim().split(/\r?\n/);
      if (lines.length !== 1 || lines[0] !== SUCCESS_LINE) {
        return `stdout must contain exactly one line ${JSON.stringify(SUCCESS_LINE)}, got ${JSON.stringify(result.stdout)}`;
      }
      for (let check = 1; check <= 6; check += 1) {
        if (!result.stderr.includes(`[${check}/6] PASS`)) return `stderr is missing the PASS line for check ${check}`;
      }
      return null;
    },
  },
  {
    name: 'fault: duplicate-deliver must fail check 4 with a clear diagnostic',
    fault: 'duplicate-deliver',
    verifyArgs: ['--timeout', '2500', '--duplicate-window', '600'],
    validate(result) {
      if (result.timedOut) return 'verify_e2e.js did not exit before the selftest watchdog';
      if (result.code !== 1) return `expected exit code 1, got ${result.code}${result.signal ? ` (signal ${result.signal})` : ''}`;
      if (result.stdout.includes(SUCCESS_LINE)) return 'success line must not be printed on a failed check';
      if (!result.stderr.includes('E2E CHECK 4/6 FAILED')) return 'stderr is missing "E2E CHECK 4/6 FAILED"';
      if (!result.stderr.includes('action=deliver')) return 'stderr does not show the unexpected deliver command';
      return null;
    },
  },
  {
    name: 'fault: empty-report must fail check 5 with a clear diagnostic',
    fault: 'empty-report',
    verifyArgs: ['--timeout', '2500', '--duplicate-window', '600'],
    validate(result) {
      if (result.timedOut) return 'verify_e2e.js did not exit before the selftest watchdog';
      if (result.code !== 1) return `expected exit code 1, got ${result.code}${result.signal ? ` (signal ${result.signal})` : ''}`;
      if (result.stdout.includes(SUCCESS_LINE)) return 'success line must not be printed on a failed check';
      if (!result.stderr.includes('E2E CHECK 5/6 FAILED')) return 'stderr is missing "E2E CHECK 5/6 FAILED"';
      if (!result.stderr.includes('report is empty')) return 'stderr does not show the empty report diagnostic';
      return null;
    },
  },
  {
    name: 'fault: drop-reset must fail check 6 with a clear diagnostic',
    fault: 'drop-reset',
    verifyArgs: ['--timeout', '2500', '--duplicate-window', '600'],
    validate(result) {
      if (result.timedOut) return 'verify_e2e.js did not exit before the selftest watchdog';
      if (result.code !== 1) return `expected exit code 1, got ${result.code}${result.signal ? ` (signal ${result.signal})` : ''}`;
      if (result.stdout.includes(SUCCESS_LINE)) return 'success line must not be printed on a failed check';
      if (!result.stderr.includes('E2E CHECK 6/6 FAILED')) return 'stderr is missing "E2E CHECK 6/6 FAILED"';
      if (!result.stderr.includes('reset')) return 'stderr does not mention the missing reset';
      return null;
    },
  },
  {
    name: '--help documents options without starting a check',
    fault: null,
    withMock: false,
    verifyArgs: ['--help'],
    validate(result) {
      if (result.timedOut) return 'verify_e2e.js --help did not exit';
      if (result.code !== 0) return `expected exit code 0 for --help, got ${result.code}`;
      if (!result.stdout.includes('--url <ws-url>')) return '--help output does not document --url';
      if (!result.stdout.includes('--duplicate-window <ms>')) return '--help output does not document --duplicate-window';
      if (result.stdout.split(/\r?\n/).some((line) => line.trim() === SUCCESS_LINE)) {
        return '--help must not print the success line as if the checks had run';
      }
      return null;
    },
  },
];

async function runScenario(def) {
  let mock = null;
  let result = null;
  let problem = null;
  try {
    let args;
    if (def.withMock === false) {
      args = [VERIFY, ...(def.verifyArgs || [])];
    } else {
      mock = await createMockContractServer({ port: 0, fault: def.fault || null, verbose: false });
      args = [VERIFY, '--url', mock.url, ...(def.verifyArgs || [])];
    }
    result = await runVerify(args);
    problem = def.validate(result);
  } catch (err) {
    problem = `scenario crashed: ${err && err.stack ? err.stack : err}`;
  } finally {
    if (mock) {
      try { await mock.close(); } catch { /* ignore cleanup error in selftest */ }
    }
  }
  return { def, result, problem };
}

async function main() {
  console.log('DroneRescue E2E SELF-TEST (contract mock only; NOT real-backend acceptance)');
  console.log(`Verifier under test: ${VERIFY}`);
  console.log(`Scenarios: ${SCENARIOS.length}; ports: OS-assigned ephemeral loopback ports (never 8080)`);
  console.log('');

  let failed = 0;
  for (let i = 0; i < SCENARIOS.length; i += 1) {
    const def = SCENARIOS[i];
    const outcome = await runScenario(def);
    if (outcome.problem) {
      failed += 1;
      console.log(`[FAIL] ${i + 1}/${SCENARIOS.length} ${def.name}`);
      console.log(`       ${outcome.problem}`);
      if (outcome.result) {
        console.log(`       exit=${outcome.result.code} signal=${outcome.result.signal} timedOut=${outcome.result.timedOut}`);
        console.log(`       stdout: ${tail(outcome.result.stdout, 1500)}`);
        console.log(`       stderr:\n${tail(outcome.result.stderr, 3000).split('\n').map((line) => `         ${line}`).join('\n')}`);
      }
    } else {
      console.log(`[PASS] ${i + 1}/${SCENARIOS.length} ${def.name} (exit=${outcome.result.code})`);
      console.log(`       stdout: ${JSON.stringify(outcome.result.stdout)}`);
      if (VERBOSE) {
        console.log(`       stderr:\n${(outcome.result.stderr || '(empty)').split('\n').map((line) => `         ${line}`).join('\n')}`);
      }
    }
  }

  console.log('');
  if (failed === 0) {
    console.log(`E2E SELFTEST PASSED - ${SCENARIOS.length}/${SCENARIOS.length} scenarios behaved as expected (mock only; real backend NOT tested)`);
    return 0;
  }
  console.log(`E2E SELFTEST FAILED - ${failed}/${SCENARIOS.length} scenario(s) did not behave as expected`);
  return 1;
}

if (require.main === module) {
  main().then(
    (code) => { process.exitCode = code; },
    (err) => {
      console.error(err && err.stack ? err.stack : String(err));
      process.exitCode = 1;
    },
  );
}
