// Hvigor rejects non-ASCII project paths, including the real target of junctions.
// Build a verified, isolated input snapshot while keeping the project in its workspace.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const supported = value => /^([A-Za-z]:)(\\[a-zA-Z0-9_.() @-]+)*\\?$/.test(value);
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const inputFiles = [
  'build-profile.json5', 'hvigorfile.ts', 'oh-package.json5',
  'entry/build-profile.json5', 'entry/hvigorfile.ts', 'entry/oh-package.json5'
];
const inputTrees = ['AppScope', 'entry/src', 'hvigor'];
async function collectInputs() {
  const inputs = inputFiles.slice();
  async function walk(relative) {
    const entries = await readdir(path.join(root, relative), { withFileTypes: true });
    for (const entry of entries) {
      const next = relative + '/' + entry.name;
      assert.ok(!entry.isSymbolicLink(), 'Build inputs must not contain links: ' + next);
      if (entry.isDirectory()) await walk(next);
      else { assert.ok(entry.isFile(), 'Build input must be a regular file: ' + next); inputs.push(next); }
    }
  }
  for (const tree of inputTrees) await walk(tree);
  const records = [];
  for (const relative of inputs.sort()) records.push({ path: relative, sha256: hash(await readFile(path.join(root, relative))) });
  return records;
}
const inputs = await collectInputs();
let buildPath = root;
if (process.platform === 'win32' && !supported(root)) {
  let ancestor = path.dirname(root);
  while (!supported(ancestor) && path.dirname(ancestor) !== ancestor) ancestor = path.dirname(ancestor);
  const buildRoot = process.env.PAPERBOAT_BUILD_ROOT
    ? path.resolve(process.env.PAPERBOAT_BUILD_ROOT)
    : path.join(ancestor, '.paperboat-build');
  assert.ok(supported(buildRoot), 'PAPERBOAT_BUILD_ROOT must use an ASCII Windows path supported by Hvigor');
  await mkdir(buildRoot, { recursive: true });
  buildPath = await mkdtemp(path.join(buildRoot, 'paperboat-'));
  for (const input of inputs) {
    const destination = path.join(buildPath, input.path);
    await mkdir(path.dirname(destination), { recursive: true });
    await copyFile(path.join(root, input.path), destination);
    assert.equal(hash(await readFile(destination)), input.sha256, 'Snapshot changed during copy: ' + input.path);
  }
}
console.log('[PaperBoat] Source: ' + root);
console.log('[PaperBoat] Build path: ' + buildPath);
console.log('[PaperBoat] Verified build inputs: ' + inputs.length);
const deveco = process.env.DEVECO_HOME || 'D:\\DevEcoStudio';
function run(script, args) {
  const result = spawnSync(process.execPath, [script, ...args], { cwd: buildPath, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status > 0 && result.status <= 255 ? result.status : 1);
}
run(path.join(deveco, 'tools/ohpm/bin/pm-cli.js'), ['install', '--all']);
run(path.join(deveco, 'tools/hvigor/bin/hvigorw.js'), [
  '--mode', 'module', '-p', 'product=default', '-p', 'module=entry@default',
  '-p', 'buildMode=debug', 'assembleHap', '--no-daemon'
]);
assert.deepEqual(await collectInputs(), inputs, 'Source changed during build; refusing to publish stale output');
const outputs = 'entry/build/default/outputs/default';
if (buildPath !== root) {
  await mkdir(path.join(root, outputs), { recursive: true });
  for (const entry of await readdir(path.join(buildPath, outputs), { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink(), 'Unexpected linked build output: ' + entry.name);
    if (entry.isDirectory()) continue; // Optional debug mappings stay in the isolated build workspace.
    assert.ok(entry.isFile(), 'Unexpected build output: ' + entry.name);
    await copyFile(path.join(buildPath, outputs, entry.name), path.join(root, outputs, entry.name));
  }
}
const hap = await readFile(path.join(root, outputs, 'entry-default-unsigned.hap'));
const report = { builtAt: new Date().toISOString(), sourceRoot: root, buildPath,
  mode: buildPath === root ? 'direct' : 'verified-input-snapshot', inputs,
  hapSha256: hash(hap), hapBytes: hap.length, copiedBack: buildPath !== root };
await mkdir(path.join(root, 'tests/engine-output'), { recursive: true });
await writeFile(path.join(root, 'tests/engine-output/build-workspace.json'), JSON.stringify(report, null, 2) + '\n');
console.log('[PaperBoat] Source hashes rechecked; HAP: ' + report.hapBytes + ' bytes, SHA-256 ' + report.hapSha256);
