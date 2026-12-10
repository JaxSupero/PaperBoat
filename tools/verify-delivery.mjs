// Verify the exported directory and its ZIP against every recorded byte hash.
import assert from 'node:assert/strict';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unzipSync } from '../entry/src/main/resources/rawfile/reader/vendor/fflate.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
assert.ok(process.argv[2], 'Usage: node tools/verify-delivery.mjs EXPORTED_PROJECT_DIRECTORY');
const target = path.resolve(process.argv[2]);
const archive = target + '-source.zip';
const bytes = await readFile(archive);
const zip = unzipSync(bytes);
const hash = data => createHash('sha256').update(data).digest('hex');
const expectedArchive = (await readFile(archive + '.sha256', 'utf8')).split(/\s+/)[0];
assert.equal(hash(bytes), expectedArchive, 'ZIP must match its published checksum');
const sums = await readFile(path.join(target, 'deliverables/SHA256SUMS.txt'), 'utf8');
let verified = 0;
const listed = new Set();
for (const line of sums.trim().split(/\r?\n/)) {
  const [, expected, relative] = /^([a-f0-9]{64})  (.+)$/.exec(line) || [];
  assert.ok(expected && relative && !path.isAbsolute(relative) && !relative.split('/').includes('..'));
  assert.ok(!listed.has(relative), 'No duplicate checksum entries');
  listed.add(relative);
  const file = await readFile(path.join(target, relative));
  assert.equal(hash(file), expected, 'Exported file: ' + relative);
  assert.ok(Object.hasOwn(zip, 'PaperBoat/' + relative), 'Archive entry exists: ' + relative);
  assert.deepEqual(Buffer.from(zip['PaperBoat/' + relative]), file, 'Archive bytes: ' + relative);
  verified++;
}
assert.deepEqual(Buffer.from(zip['PaperBoat/deliverables/SHA256SUMS.txt']), Buffer.from(sums));
assert.equal(Object.keys(zip).length, verified + 1, 'No unlisted archive entries');
const directoryFiles = [];
async function walk(relative = '') {
  for (const entry of await readdir(path.join(target, relative), { withFileTypes: true })) {
    assert.ok(!entry.isSymbolicLink(), 'Export must not contain linked files');
    const name = relative ? relative + '/' + entry.name : entry.name;
    if (entry.isDirectory()) await walk(name); else directoryFiles.push(name);
  }
}
await walk();
assert.equal(directoryFiles.length, verified + 1, 'No extra exported files');
for (const name of Object.keys(zip)) {
  assert.ok(!/\/(?:\.hvigor|oh_modules|browser-profile[^/]*|\.sign)\/|\/entry\/build\//.test(name), 'No build/profile caches in ZIP');
  assert.ok(!/\.(?:p12|p7b|cer|jks|keystore)$/i.test(name), 'No signing credentials in ZIP');
}
const hap = await readFile(path.join(target, 'deliverables/entry-default-unsigned.hap'));
const report = JSON.parse(await readFile(path.join(target, 'tests/engine-output/hap-verification.json'), 'utf8'));
assert.equal(hash(hap), report.sha256, 'Exported HAP is the verified build');
const result = { verifiedAt: new Date().toISOString(), target, archive, verifiedFiles: verified,
  archiveEntries: Object.keys(zip).length, archiveBytes: bytes.length, archiveSha256: hash(bytes),
  hapBytes: hap.length, hapSha256: hash(hap), cachesAndCredentialsExcluded: true };
await writeFile(archive + '.verification.json', JSON.stringify(result, null, 2) + '\n');
if (root !== target) await writeFile(path.join(root, 'tests/engine-output/delivery-verification.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify(result, null, 2));
