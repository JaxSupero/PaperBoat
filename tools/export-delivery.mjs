// Export a new, clean project; never overwrite an existing destination.
import assert from 'node:assert/strict';
import { readFile, writeFile, readdir, mkdir, access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from '../entry/src/main/resources/rawfile/reader/vendor/fflate.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (!process.argv[2]) throw new Error('Usage: node tools/export-delivery.mjs ABSOLUTE_NEW_PROJECT_DIRECTORY');
const target = path.resolve(process.argv[2]);
assert.notEqual(root, target);
try { await access(target); throw new Error('Destination already exists; refusing to overwrite: ' + target); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
const archive = target + '-source.zip';
try { await access(archive); throw new Error('Archive already exists: ' + archive); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(target, { recursive: true });
const packed = {};
const checksums = [];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
async function emit(relative, bytes) {
  assert.ok(!relative.startsWith('/') && !relative.split('/').includes('..'));
  const output = path.join(target, relative);
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, bytes, { flag: 'wx' });
  packed['PaperBoat/' + relative] = bytes;
  checksums.push(hash(bytes) + '  ' + relative);
}
async function copy(relative) { await emit(relative, await readFile(path.join(root, relative))); }
async function copyTree(relative) {
  for (const item of await readdir(path.join(root, relative), { withFileTypes: true })) {
    assert.ok(!item.isSymbolicLink(), 'No linked files in delivery: ' + relative);
    const next = relative + '/' + item.name;
    if (item.isDirectory()) await copyTree(next);
    else await copy(next);
  }
}
for (const file of ['.gitignore', 'build.cmd', 'build-profile.json5', 'hvigorfile.ts', 'oh-package.json5', 'README.md', 'THIRD_PARTY_NOTICES.md', 'entry/build-profile.json5', 'entry/hvigorfile.ts', 'entry/oh-package.json5']) await copy(file);
for (const directory of ['AppScope', 'entry/src', 'hvigor', 'docs', 'tools']) await copyTree(directory);
for (const name of await readdir(path.join(root, 'tests'))) if (/\.(?:mjs|cjs)$/.test(name)) await copy('tests/' + name);
for (const name of ['results.json', 'diagnostics.json', 'fixture.epub', 'lora.woff2', 'Lora-OFL.txt', 'hap-verification.json', 'host-regression.log', 'reading-stats-regression.log', 'zip-regression.log', 'command-regression.log', 'browser-regression.log', 'source-manifest.json', 'brand-resources.json', 'execution-summary.json', 'regression-review.json', 'run-integrity.json', 'engine-code-current.json', 'build-workspace.json', 'device-status.json']) await copy('tests/engine-output/' + name);
const hap = await readFile(path.join(root, 'entry/build/default/outputs/default/entry-default-unsigned.hap'));
const verified = JSON.parse(await readFile(path.join(root, 'tests/engine-output/hap-verification.json'), 'utf8'));
assert.equal(hash(hap), verified.sha256, 'Export the exact verified HAP');
await emit('deliverables/entry-default-unsigned.hap', hap);
const rawLog = await readFile(path.resolve(root, process.argv[3] || 'deliverables/build-final.log'));
const logText = rawLog.toString(rawLog[0] === 0xff && rawLog[1] === 0xfe || rawLog[1] === 0 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, '').replace(/\x1b\[[0-9;]*m/g, '');
assert.match(logText, /BUILD SUCCESSFUL in [^\r\n]+/, 'Export a successful build log');
assert.ok(!logText.includes('BUILD FAILED'), 'Never export a failed build as final');
await emit('deliverables/build-final.log', Buffer.from(logText, 'utf8'));
await emit('deliverables/SHA256SUMS.txt', Buffer.from(checksums.join('\n') + '\n', 'utf8'));
const zip = zipSync(packed, { level: 6 });
await writeFile(archive, zip, { flag: 'wx' });
await writeFile(archive + '.sha256', hash(zip) + '  ' + path.basename(archive) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ target, archive, files: Object.keys(packed).length, archiveBytes: zip.length, archiveSha256: hash(zip), hapBytes: hap.length, hapSha256: hash(hap), excludes: ['build caches', 'browser profiles', 'old failures', 'signing credentials'] }, null, 2));
