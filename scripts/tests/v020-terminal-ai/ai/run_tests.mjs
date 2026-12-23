// DroneRescue v0.2.0 ai-core：零依赖纯逻辑测试入口（只用 Node 24 内置能力）。
// 做两件事：1) 把生产 .ets 原样复制到临时构建目录（仅把相对 import 补上 .ts 扩展名，交给 Node 24 原生 type stripping）；
//         2) 用 node --test 运行本目录 *.test.mjs。不改仓库依赖、不改已有文件、不写仓库内生成物。
// 用法：<Node24绝对路径> scripts/tests/v020-terminal-ai/ai/run_tests.mjs [--build-dir <dir>]
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const repoRoot = resolve(here, '..', '..', '..', '..');
const srcDir = join(repoRoot, 'ohos-client', 'entry', 'src', 'main', 'ets', 'model', 'ai');
const args = process.argv.slice(2);
let buildDir = process.env.AI_BUILD_DIR ||
  'D:\\AChe_s_PersonalFile\\工作台\\tmp\\drone-rescue-v020\\ai-core\\build';
const idx = args.indexOf('--build-dir');
if (idx >= 0 && args[idx + 1]) {
  buildDir = resolve(args[idx + 1]);
}

if (!existsSync(srcDir)) {
  console.error('生产源码目录不存在：' + srcDir);
  process.exit(2);
}
mkdirSync(buildDir, { recursive: true });
for (const name of readdirSync(buildDir)) {
  if (name.endsWith('.ts') || name.endsWith('.mjs') || name.endsWith('.js')) {
    rmSync(join(buildDir, name), { force: true });
  }
}
const etsFiles = readdirSync(srcDir).filter((n) => n.endsWith('.ets')).sort();
if (etsFiles.length === 0) {
  console.error('没有找到生产 .ets 文件：' + srcDir);
  process.exit(2);
}
// Node 24 的 type stripping 只擦除类型注解，不会像完整 tsc 那样擦掉“仅作类型使用的具名导入”。
// 因此测试副本里把指向本目录的 import 列表按目标模块真正的运行时导出（const/let/var/function/class）过滤：
// interface / type 别名在副本中从 import 列表剔除。这一步只改临时副本，不改生产 .ets 源码。
const raw = new Map();
const runtimeExports = new Map();
for (const name of etsFiles) {
  const text = readFileSync(join(srcDir, name), 'utf8');
  raw.set(name, text);
  const mod = name.replace(/\.ets$/, '');
  const names = new Set();
  const re = /^export\s+(?:async\s+)?(?:const|let|var|function|class)\s+([A-Za-z0-9_]+)/gm;
  let m;
  while ((m = re.exec(text)) !== null) names.add(m[1]);
  runtimeExports.set(mod, names);
}
for (const name of etsFiles) {
  let text = raw.get(name);
  text = text.replace(/import\s*\{([^}]*)\}\s*from\s*'\.\/([A-Za-z0-9_]+)';/g, (whole, list, target) => {
    const exports = runtimeExports.get(target);
    if (!exports) throw new Error('未知的相对导入目标：' + target + ' in ' + name);
    const kept = list.split(',').map((s) => s.trim()).filter((s) => s.length > 0 && exports.has(s));
    if (kept.length === 0) return '// [test copy] type-only import elided: ' + target;
    return "import { " + kept.join(', ') + " } from './" + target + ".ts';";
  });
  writeFileSync(join(buildDir, name.replace(/\.ets$/, '.ts')), text, 'utf8');
}
const testFiles = readdirSync(here).filter((n) => n.endsWith('.test.mjs')).sort()
  .map((n) => join(here, n));
if (testFiles.length === 0) {
  console.error('没有找到测试文件 *.test.mjs');
  process.exit(2);
}
console.log('[ai-core tests] node=' + process.execPath + ' (' + process.version + ')');
console.log('[ai-core tests] source=' + srcDir);
console.log('[ai-core tests] transpiled copies=' + buildDir + ' files=' + etsFiles.join(','));
const env = { ...process.env, AI_BUILD_DIR: buildDir, AI_REPO_ROOT: repoRoot };
const res = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...testFiles], {
  stdio: 'inherit',
  env,
  cwd: here
});
if (res.error) {
  console.error(res.error);
  process.exit(1);
}
process.exit(typeof res.status === 'number' ? res.status : 1);
