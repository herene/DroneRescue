// verifier-v020 independent harness: builds a Node-runnable shadow copy of the
// production ArkTS pure modules. The shadow lives in our own tmp directory and
// is never written back into ohos-client. Native kits and the socket/relay/preferences
// boundaries are replaced with recording stubs so behaviour can be driven from tests.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(process.env.DR_REPO || path.join(here, '..', '..', '..', '..', '..'));
const shadowDir = path.resolve(process.env.DR_SHADOW_DIR || 'D:\\AChe_s_PersonalFile\\工作台\\tmp\\drone-rescue-v020\\verifier\\shadow');
const srcEts = path.join(repoRoot, 'ohos-client', 'entry', 'src', 'main', 'ets');
const kitUrl = pathToFileURL(path.join(here, 'stubs', 'kit.mjs')).href;

function assert(p, msg) { if (!p) { throw new Error(msg); } }
assert(repoRoot.toLowerCase().endsWith('dronerescue-v0.1.0-minimal-demo'), 'unexpected repo root: ' + repoRoot);
assert(shadowDir.toLowerCase().includes('drone-rescue-v020'), 'refusing shadow dir outside task tmp: ' + shadowDir);

fs.rmSync(shadowDir, { recursive: true, force: true });
fs.mkdirSync(shadowDir, { recursive: true });

const roots = ['model', 'common', 'service'];
const manifest = { generatedAt: new Date().toISOString(), repoRoot, shadowDir, files: [] };

function walk(dir, out) {
  if (!fs.existsSync(dir)) { return; }
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) { walk(p, out); } else { out.push(p); }
  }
}

// Collect every named import used anywhere in the copied pure modules. ArkTS erases
// type-only imports (and its structural typing tolerates a type imported from a sibling
// file); Node's ESM linker needs the binding to exist on the target module, so each
// shadow module gets `undefined` placeholders for imported names it does not itself
// export as a real value. Placeholders are never read by production logic.
const allImportedNames = new Set();
for (const r of roots) {
  const fs0 = [];
  walk(path.join(srcEts, r), fs0);
  for (const f of fs0) {
    if (!f.toLowerCase().endsWith('.ets')) { continue; }
    const src = fs.readFileSync(f, 'utf8');
    for (const im of src.matchAll(/^import\s*\{([\s\S]*?)\}\s*from\s*['"][^'"]+['"]/gm)) {
      for (const part of im[1].split(',')) {
        const nm = part.trim().split(/\s+as\s+/).pop();
        if (/^[A-Za-z_$][\w$]*$/.test(nm)) { allImportedNames.add(nm); }
      }
    }
  }
}

for (const r of roots) {
  const files = [];
  walk(path.join(srcEts, r), files);
  for (const f of files) {
    if (!f.toLowerCase().endsWith('.ets')) { continue; }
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
    // Rewrite module specifiers for Node ESM.
    text = text.replace(/(\b(?:from|import)\s*['"])([^'"]+)(['"])/g, (m, pre, spec, post) => {
      if (spec.startsWith('@kit.') || spec.startsWith('@ohos.')) {
        return pre + kitUrl + post;
      }
      if (spec.startsWith('./') || spec.startsWith('../')) {
        if (!/\.(ts|js|mjs|json)$/.test(spec)) {
          return pre + spec + '.ts' + post;
        }
      }
      return m;
    });
    // ArkTS imports interfaces/types without the `type` keyword. Node's type stripping
    // erases them, so give each exported type a runtime placeholder binding to satisfy
    // ESM named-import linking. They are never read as values by the tests.
    const typeNames = new Set();
    for (const tm of text.matchAll(/^export\s+(?:interface|type)\s+([A-Za-z_$][\w$]*)/gm)) {
      typeNames.add(tm[1]);
    }
    const existingValue = new Set();
    for (const vm of text.matchAll(/^export\s+(?:declare\s+)?(?:const|let|var|function|class|enum|abstract\s+class)\s+([A-Za-z_$][\w$]*)/gm)) {
      existingValue.add(vm[1]);
    }
    // A name this module itself imports (type or value) is already a local binding;
    // never redeclare it. Names it neither declares nor imports get placeholders so
    // that other modules' erased type-imports can still link in Node ESM.
    const placeholders = new Set();
    for (const n of [...typeNames, ...allImportedNames]) {
      if (!existingValue.has(n) && !ownImported.has(n) && !placeholders.has(n)) { placeholders.add(n); }
    }
    if (placeholders.size) {
      text += '\n// [verifier-v020 shadow] runtime placeholders for erased type imports/exports\n';
      for (const n of placeholders) {
        if (n === 'default' || n === 'type') { continue; }
        text += 'export const ' + n + ' = undefined as any;\n';
      }
    }
    fs.writeFileSync(dst, text, 'utf8');
    const sha256 = crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
    manifest.files.push({ rel: 'ets/' + rel, shadow: rel.replace(/\.ets$/i, '.ts'), bytes: Buffer.byteLength(fs.readFileSync(f)), sha256, stubbed: false });
  }
}

// Overlay our boundary stubs for native/non-pure modules.
const stubMap = [
  ['common/ConfigStore.ts', 'ConfigStore.ts'],
  ['service/RescueSocket.ts', 'RescueSocket.ts'],
  ['service/DistributedRelay.ts', 'DistributedRelay.ts']
];
for (const [shadowRel, stubName] of stubMap) {
  const dst = path.join(shadowDir, shadowRel);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.copyFileSync(path.join(here, 'stubs', stubName), dst);
  manifest.files.push({ rel: 'stub/' + stubName, shadow: shadowRel, stubbed: true });
}

fs.writeFileSync(path.join(shadowDir, 'package.json'), JSON.stringify({ name: 'dr-v020-verifier-shadow', private: true, type: 'module' }), 'utf8');
manifest.files.sort((a, b) => a.shadow.localeCompare(b.shadow));
fs.writeFileSync(path.join(shadowDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

console.log('SHADOW_BUILD ' + shadowDir);
console.log('SHADOW_FILES ' + manifest.files.length + ' (stubbed: ' + manifest.files.filter((f) => f.stubbed).length + ')');
for (const f of manifest.files) {
  console.log((f.stubbed ? 'STUB ' : 'COPY ') + f.shadow + (f.stubbed ? '' : ' ' + f.sha256.slice(0, 12) + ' ' + f.bytes + 'B'));
}
