// DroneRescue v0.3.0 local-model app tests: build a Node-runnable shadow copy of the
// production ArkTS model/ + common/ modules and TaskSimulator, in a temp directory.
// Native @kit imports are redirected to a recording stub; socket/relay/config-store
// boundaries are overlaid with the same stubs the v0.2 independent harness uses.
// The shadow is NEVER written back into ohos-client.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(process.env.V030_REPO || path.join(here, '..', '..', '..', '..'));
const shadowDir = path.resolve(process.env.V030_SHADOW_DIR || path.join(os.tmpdir(), 'drone-v030-local-models', 'shadow'));
const srcEts = path.join(repoRoot, 'ohos-client', 'entry', 'src', 'main', 'ets');
const kitUrl = pathToFileURL(path.join(here, 'stubs', 'kit.mjs')).href;

if (!fs.existsSync(path.join(srcEts, 'model', 'ai', 'QwenLocalModelBackend.ets'))) {
  throw new Error('repo root does not contain the v0.3 local model sources: ' + repoRoot);
}
if (shadowDir.toLowerCase().includes(path.resolve(repoRoot).toLowerCase())) {
  throw new Error('refusing to build shadow inside the repo: ' + shadowDir);
}

fs.rmSync(shadowDir, { recursive: true, force: true });
fs.mkdirSync(shadowDir, { recursive: true });

function walk(dir, out) {
  if (!fs.existsSync(dir)) { return; }
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(p, out); } else if (ent.name.toLowerCase().endsWith('.ets')) { out.push(p); }
  }
}

const sourceFiles = [];
walk(path.join(srcEts, 'model'), sourceFiles);
walk(path.join(srcEts, 'common'), sourceFiles);
const simSrc = path.join(srcEts, 'service', 'TaskSimulator.ets');
if (fs.existsSync(simSrc)) { sourceFiles.push(simSrc); }

// Collect every named import used anywhere in the copied modules so Node's ESM linker
// can satisfy imports of ArkTS type-only names (Node type stripping does not erase them).
const allImportedNames = new Set();
for (const f of sourceFiles) {
  const src = fs.readFileSync(f, 'utf8');
  for (const im of src.matchAll(/^import\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"]/gm)) {
    for (const part of im[1].split(',')) {
      const nm = part.trim().split(/\s+as\s+/).pop();
      if (/^[A-Za-z_$][\w$]*$/.test(nm)) { allImportedNames.add(nm); }
    }
  }
}

const manifest = { generatedAt: new Date().toISOString(), repoRoot, shadowDir, files: [] };
for (const f of sourceFiles) {
  const rel = path.relative(srcEts, f).split(path.sep).join('/');
  const dst = path.join(shadowDir, rel.replace(/\.ets$/i, '.ts'));
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  let text = fs.readFileSync(f, 'utf8');
  const ownImported = new Set();
  for (const im of text.matchAll(/^import\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"]/gm)) {
    for (const part of im[1].split(',')) {
      const nm = part.trim().split(/\s+as\s+/).pop();
      if (/^[A-Za-z_$][\w$]*$/.test(nm)) { ownImported.add(nm); }
    }
  }
  text = text.replace(/(\b(?:from|import)\s*['"])([^'"]+)(['"])/g, (m, pre, spec, post) => {
    if (spec.startsWith('@kit.') || spec.startsWith('@ohos.')) { return pre + kitUrl + post; }
    if (spec.startsWith('./') || spec.startsWith('../')) {
      if (!/\.(ts|js|mjs|json)$/.test(spec)) { return pre + spec + '.ts' + post; }
    }
    return m;
  });
  const typeNames = new Set();
  for (const tm of text.matchAll(/^export\s+(?:interface|type)\s+([A-Za-z_$][\w$]*)/gm)) { typeNames.add(tm[1]); }
  const existingValue = new Set();
  for (const vm of text.matchAll(/^export\s+(?:declare\s+)?(?:async\s+)?(?:const|let|var|function|class|enum|abstract\s+class)\s+([A-Za-z_$][\w$]*)/gm)) {
    existingValue.add(vm[1]);
  }
  const placeholders = new Set();
  for (const n of [...typeNames, ...allImportedNames]) {
    if (!existingValue.has(n) && !ownImported.has(n) && !placeholders.has(n) && n !== 'default' && n !== 'type') {
      placeholders.add(n);
    }
  }
  if (placeholders.size) {
    text += '\n// [v030-local-models shadow] runtime placeholders for erased ArkTS type imports/exports\n';
    for (const n of placeholders) { text += 'export const ' + n + ' = undefined as any;\n'; }
  }
  fs.writeFileSync(dst, text, 'utf8');
  manifest.files.push({ rel: rel.replace(/\.ets$/i, '.ts'), bytes: Buffer.byteLength(fs.readFileSync(f)) });
}

// Boundary stubs (same shape as v0.2 verifier's; copied into this harness so it is self-contained).
const stubMap = [
  ['common/ConfigStore.ts', 'ConfigStore.ts'],
  ['service/RescueSocket.ts', 'RescueSocket.ts'],
  ['service/DistributedRelay.ts', 'DistributedRelay.ts']
];
for (const [shadowRel, stubName] of stubMap) {
  const dst = path.join(shadowDir, shadowRel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(path.join(here, 'stubs', stubName), dst);
  manifest.files.push({ rel: shadowRel, stubbed: true });
}

fs.writeFileSync(path.join(shadowDir, 'package.json'), JSON.stringify({ name: 'dr-v030-local-models-shadow', private: true, type: 'module' }), 'utf8');
fs.writeFileSync(path.join(shadowDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');
console.log('SHADOW_BUILD ' + shadowDir);
console.log('SHADOW_FILES ' + manifest.files.length);
