// Verify the built binary against the exact shipped sources; no SDK mutation.
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { unzipSync } from '../entry/src/main/resources/rawfile/reader/vendor/fflate.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hapPath = path.resolve(root, process.argv[2] || 'entry/build/default/outputs/default/entry-default-unsigned.hap');
const bytes = await readFile(hapPath);
const files = unzipSync(bytes);
const names = Object.keys(files);
assert.ok(files['ets/modules.abc']?.length > 1000, 'Compiled ArkTS bytecode is packaged');
assert.ok(files['resources.index']?.length, 'Native resource index is packaged');
assert.ok(files['module.json'], 'Module metadata is packaged');
const module = JSON.parse(new TextDecoder().decode(files['module.json']));
assert.equal(module.app.bundleName, 'com.example.harmonyreader');
assert.equal(module.module.name, 'entry');
assert.ok(module.module.deviceTypes.includes('phone'));
assert.ok(!module.module.requestPermissions?.some(p => p.name === 'ohos.permission.INTERNET'));
assert.equal(module.app.label, '$string:app_name');
assert.equal(module.module.abilities.find(item => item.name === 'EntryAbility')?.labelId, module.app.labelId);
const appNames = { base: '纸舟', en: 'PaperBoat' };
for (const [locale, expected] of Object.entries(appNames)) {
  const strings = JSON.parse(await readFile(path.join(root, 'AppScope/resources', locale, 'element/string.json'), 'utf8'));
  assert.equal(strings.string.find(item => item.name === 'app_name')?.value, expected);
  assert.ok(Buffer.from(files['resources.index']).includes(Buffer.from(expected, 'utf8')), 'Compiled app name: ' + locale);
}
assert.ok(!Buffer.from(files['resources.index']).includes(Buffer.from('鸿蒙阅读器', 'utf8')), 'Old app label is absent');
const sourceAssets = path.join(root, 'entry/src/main/resources/rawfile/reader');
let verified = 0;
async function verifyDirectory(directory, relative = '') {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const next = relative ? relative + '/' + item.name : item.name;
    if (item.isDirectory()) await verifyDirectory(path.join(directory, item.name), next);
    else {
      const source = await readFile(path.join(directory, item.name));
      const key = 'resources/rawfile/reader/' + next;
      assert.ok(files[key], 'HAP asset exists: ' + key);
      assert.deepEqual(Buffer.from(files[key]), source, 'HAP asset matches source: ' + key);
      verified++;
    }
  }
}
await verifyDirectory(sourceAssets);
const provenance = JSON.parse((await readFile(path.join(sourceAssets, 'vendor/provenance.json'), 'utf8')).replace(/^\uFEFF/, ''));
const sha256 = data => createHash('sha256').update(data).digest('hex');
const workspace = JSON.parse(await readFile(path.join(root, 'tests/engine-output/build-workspace.json'), 'utf8'));
assert.equal(workspace.hapSha256, sha256(bytes), 'HAP must match the completed build');
for (const item of workspace.inputs) {
  assert.ok(!path.isAbsolute(item.path) && !item.path.split(/[\\/]/).includes('..'), 'Build input stays within the project');
  assert.equal(sha256(await readFile(path.join(root, item.path))), item.sha256, 'Current build input matches compiled snapshot: ' + item.path);
}
for (const item of [...provenance.foliate.files, ...provenance.fflate.files]) {
  assert.equal(sha256(await readFile(path.join(sourceAssets, 'vendor', item.path))), item.sha256, 'Vendor provenance matches: ' + item.path);
}
const report = {
  verifiedAt: new Date().toISOString(), file: path.basename(hapPath), bytes: bytes.length,
  sha256: sha256(bytes), bundleName: module.app.bundleName, versionName: module.app.versionName, appNames,
  moduleName: module.module.name, deviceTypes: module.module.deviceTypes,
  targetApiVersion: module.app.targetAPIVersion, minApiVersion: module.app.minAPIVersion,
  compiledArktsBytes: files['ets/modules.abc'].length, verifiedReaderAssets: verified,
  noInternetPermission: true, signing: 'unsigned; no matching debug profile configured',
  buildMode: workspace.mode, verifiedBuildInputs: workspace.inputs.length,
  packageEntries: names.length
};
await writeFile(path.join(root, 'tests/engine-output/hap-verification.json'), JSON.stringify(report, null, 2) + '\n');
const sourceFiles = [];
async function recordSources(relative) {
  for (const item of await readdir(path.join(root, relative), { withFileTypes: true })) {
    assert.ok(!item.isSymbolicLink(), 'Runtime sources must not contain links');
    const next = relative + '/' + item.name;
    if (item.isDirectory()) await recordSources(next);
    else sourceFiles.push({ path: next, sha256: sha256(await readFile(path.join(root, next))) });
  }
}
await recordSources('AppScope');
await recordSources('entry/src');
await writeFile(path.join(root, 'tests/engine-output/source-manifest.json'), JSON.stringify({
  recordedAt: report.verifiedAt, hapSha256: report.sha256, files: sourceFiles.sort((a, b) => a.path.localeCompare(b.path)),
  scope: 'Hashes of runtime sources at verification; ArkTS compilation is established by the successful build log, not by a bytecode-to-source equivalence claim.'
}, null, 2) + '\n');
console.log(JSON.stringify(report, null, 2));
