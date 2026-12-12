// Export a new, clean project; validate recorded evidence before creating it.
import assert from 'node:assert/strict';
import { readFile, writeFile, readdir, mkdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from '../entry/src/main/resources/rawfile/reader/vendor/fflate.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.argv[2]) throw new Error('Usage: node tools/export-delivery.mjs ABSOLUTE_NEW_PROJECT_DIRECTORY [BUILD_LOG]');
const target = path.resolve(process.argv[2]);
assert.notEqual(root, target);
const archive = target + '-source.zip';
for (const filename of [target, archive, archive + '.sha256']) {
  try { await access(filename); throw new Error('Destination exists; refusing to overwrite: ' + filename); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
}
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const json = async relative => JSON.parse(await readFile(path.join(root, relative), 'utf8'));
const verifyHash = async (relative, expected) => {
  assert.ok(!path.isAbsolute(relative) && !relative.split(/[\\/]/).includes('..'));
  assert.match(expected, /^[a-f0-9]{64}$/);
  assert.equal(hash(await readFile(path.join(root, relative))), expected, 'Evidence input: ' + relative);
};
const output = 'tests/engine-output/';
const hap = await readFile(path.join(root, 'entry/build/default/outputs/default/entry-default-unsigned.hap'));
const verified = await json(output + 'hap-verification.json');
assert.equal(hash(hap), verified.sha256, 'Export the exact verified HAP');
const workspace = await json(output + 'build-workspace.json');
assert.equal(workspace.hapSha256, hash(hap));
for (const item of workspace.inputs) await verifyHash(item.path, item.sha256);
const sources = await json(output + 'source-manifest.json');
assert.equal(sources.hapSha256, hash(hap));
for (const item of sources.files) await verifyHash(item.path, item.sha256);
const host = await json(output + 'host-runs.json');
assert.equal(host.sourcesUnchanged, true);
assert.deepEqual(host.sourceHashesBefore, host.sourceHashesAfter);
for (const [name, expected] of Object.entries(host.sourceHashesAfter)) await verifyHash(name, expected);
for (const run of host.runs) {
  assert.equal(run.exitCode, 0, 'Suite exited successfully: ' + run.name);
  await verifyHash(output + run.log, run.logSha256);
}
const browser = await json(output + 'browser-regression-receipt.json');
assert.equal(browser.exitCode, 0);
await verifyHash(browser.results.path, browser.results.sha256);
await verifyHash(browser.diagnostics.path, browser.diagnostics.sha256);
await verifyHash('entry/src/main/resources/rawfile/reader/reader.js', browser.adapterSha256);
await verifyHash('entry/src/main/resources/rawfile/reader/vendor/foliate/epub.js', browser.epubSha256);
const results = await json(browser.results.path);
assert.equal(results.passed, results.checks.length);
assert.equal(browser.passed, results.passed);
assert.equal(results.arkwebDeviceTested, false);
const brand = await json(output + 'brand-resources.json');
assert.equal(brand.hapSha256, hash(hap));
const rawLog = await readFile(path.resolve(root, process.argv[3] || 'deliverables/build-final.log'));
const logText = rawLog.toString(rawLog[0] === 0xff && rawLog[1] === 0xfe || rawLog[1] === 0 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replace(/\x1b\[[0-9;]*m/g, '');
assert.match(logText, /BUILD SUCCESSFUL in [^\r\n]+/, 'Export a successful build log');
assert.ok(!logText.includes('BUILD FAILED'), 'Never export a failed build as final');
assert.ok(logText.includes(verified.sha256), 'Build log identifies the verified HAP');
const evidence = {
  verifiedAt: new Date().toISOString(), kind: 'delivery-input-integrity-check', reranTestsOrBuild: false,
  hapSha256: hash(hap), verifiedBuildInputs: workspace.inputs.length,
  verifiedRuntimeSources: sources.files.length, verifiedRegressionInputs: Object.keys(host.sourceHashesAfter).length,
  suites: host.runs.map(run => ({ name: run.name, exitCode: run.exitCode, tests: run.tests, passed: run.passed })),
  browserChecks: browser.passed, browserRawStdoutCapturedToFile: browser.rawStdoutCapturedToFile,
  deviceTested: false, signing: verified.signing
};
await writeFile(path.join(root, output, 'delivery-input-verification.json'), JSON.stringify(evidence, null, 2) + '\n');
await mkdir(target, { recursive: true });
const packed = {};
const checksums = [];
async function emit(relative, bytes) {
  assert.ok(!relative.startsWith('/') && !relative.split('/').includes('..'));
  const destination = path.join(target, relative);
  await mkdir(path.dirname(destination), { recursive: true });
  await writeFile(destination, bytes, { flag: 'wx' });
  packed['PaperBoat/' + relative] = bytes;
  checksums.push(hash(bytes) + '  ' + relative);
}
async function copy(relative) { await emit(relative, await readFile(path.join(root, relative))); }
async function copyTree(relative) {
  for (const item of (await readdir(path.join(root, relative), { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name))) {
    assert.ok(!item.isSymbolicLink(), 'No linked files in delivery: ' + relative);
    const next = relative + '/' + item.name;
    if (item.isDirectory()) await copyTree(next);
    else await copy(next);
  }
}
for (const file of ['.gitignore', 'build.cmd', 'build-profile.json5', 'hvigorfile.ts', 'oh-package.json5', 'README.md', 'THIRD_PARTY_NOTICES.md', 'entry/build-profile.json5', 'entry/hvigorfile.ts', 'entry/oh-package.json5']) await copy(file);
for (const directory of ['AppScope', 'entry/src', 'hvigor', 'docs', 'tools']) await copyTree(directory);
for (const name of (await readdir(path.join(root, 'tests'))).sort()) if (/\.(?:mjs|cjs)$/.test(name)) await copy('tests/' + name);
for (const name of ['results.json', 'diagnostics.json', 'fixture.epub', 'lora.woff2', 'Lora-OFL.txt', 'hap-verification.json', 'host-regression.log', 'reading-stats-regression.log', 'zip-regression.log', 'command-regression.log', 'source-manifest.json', 'brand-resources.json', 'build-workspace.json', 'device-status.json', 'host-runs.json', 'browser-regression-receipt.json', 'delivery-input-verification.json']) await copy(output + name);
await emit('deliverables/entry-default-unsigned.hap', hap);
await emit('deliverables/build-final.log', Buffer.from(logText, 'utf8'));
const sums = Buffer.from(checksums.join('\n') + '\n', 'utf8');
await emit('deliverables/SHA256SUMS.txt', sums);
const zip = zipSync(packed, { level: 6 });
await writeFile(archive, zip, { flag: 'wx' });
await writeFile(archive + '.sha256', hash(zip) + '  ' + path.basename(archive) + '\n', { flag: 'wx' });
// Keep the active project's delivery links aligned with this exported snapshot.
await writeFile(path.join(root, 'deliverables/entry-default-unsigned.hap'), hap);
await writeFile(path.join(root, 'deliverables/build-final.log'), logText, 'utf8');
await writeFile(path.join(root, 'deliverables/SHA256SUMS.txt'), sums);
console.log(JSON.stringify({ target, archive, files: Object.keys(packed).length, archiveBytes: zip.length, archiveSha256: hash(zip), hapBytes: hap.length, hapSha256: hash(hap), excludes: ['build caches', 'browser profiles', 'old regression evidence', 'old failures', 'signing credentials'] }, null, 2));
