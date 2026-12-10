// Read actual compiled brand resources with the current SDK restool.
import assert from 'node:assert/strict';
import { openSync, closeSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hap = path.resolve(root, process.argv[2] || 'entry/build/default/outputs/default/entry-default-unsigned.hap');
const raw = path.join(root, 'tests/engine-output/brand-resources-current.json');
const restool = path.join(process.env.DEVECO_HOME || 'D:\\DevEcoStudio', 'sdk/default/openharmony/toolchains/restool.exe');
const descriptor = openSync(raw, 'w');
let result;
try { result = spawnSync(restool, ['dump', hap], { cwd: root, stdio: ['ignore', descriptor, 'inherit'] }); }
finally { closeSync(descriptor); }
if (result.error) throw result.error;
assert.equal(result.status, 0, 'SDK restool must read the built HAP');
const bytes = await readFile(raw);
const report = JSON.parse(bytes.toString(bytes[0] === 0xff || bytes[1] === 0 ? 'utf16le' : 'utf8').replace(/^\uFEFF/, ''));
assert.equal(report.bundleName, 'com.example.harmonyreader');
for (const key of ['app_name', 'EntryAbility_label']) {
  const item = report.resource.find(entry => entry.name === key);
  assert.equal(item.entryValues.find(entry => !entry.language)?.value, '纸舟');
  assert.equal(item.entryValues.find(entry => entry.language === 'en')?.value, 'PaperBoat');
  assert.equal(item.entryCount, 2);
}
report.verifiedAt = new Date().toISOString();
report.hapSha256 = createHash('sha256').update(await readFile(hap)).digest('hex');
await writeFile(path.join(root, 'tests/engine-output/brand-resources.json'), JSON.stringify(report, null, 2) + '\n');
console.log('SDK compiled resources verified: default=纸舟; en=PaperBoat; HAP SHA-256 ' + report.hapSha256);
