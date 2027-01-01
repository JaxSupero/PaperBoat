// Run the local suites with stdout/stderr attached directly to log files.
// No piped child-process IPC is needed; preserve actual exit codes and source hashes.
import assert from 'node:assert/strict';
import { openSync, closeSync, readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const output = process.env.PAPERBOAT_TEST_OUTPUT
  ? path.resolve(root, process.env.PAPERBOAT_TEST_OUTPUT)
  : path.join(root, 'tests/engine-output');
mkdirSync(output, { recursive: true });
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
function sources() {
  const files = {};
  function walk(relative) {
    for (const entry of readdirSync(path.join(root, relative), { withFileTypes: true })) {
      assert.ok(!entry.isSymbolicLink(), 'No linked regression inputs: ' + relative);
      const name = relative + '/' + entry.name;
      if (entry.isDirectory()) walk(name);
      else files[name] = sha(readFileSync(path.join(root, name)));
    }
  }
  walk('entry/src');
  for (const name of readdirSync(path.join(root, 'tests')).filter(name => /\.(?:mjs|cjs)$/.test(name)).sort()) {
    files['tests/' + name] = sha(readFileSync(path.join(root, 'tests', name)));
  }
  files['tools/run-regression.mjs'] = sha(readFileSync(path.join(root, 'tools/run-regression.mjs')));
  return files;
}
const before = sources();
const specs = [
  { name: 'host', log: 'host-regression.log', argv: ['--test', '--test-isolation=none', 'tests/native-page.test.cjs', 'tests/reader-fonts.test.cjs', 'tests/reader-font-transfer.test.cjs', 'tests/reader-effects-model.test.cjs', 'tests/reader-effects.test.cjs', 'tests/reader-toc.test.cjs', 'tests/notes-export.test.cjs', 'tests/notes-export-encoding.test.cjs', 'tests/text-import.test.cjs', 'tests/book-dedup.test.cjs', 'tests/book-cover.test.cjs', 'tests/reader-tap.test.cjs', 'tests/notes-transfer.test.cjs', 'tests/notes-library.test.cjs', 'tests/annotation-defaults.test.cjs', 'tests/web-assets.test.cjs', 'tests/bootstrap.test.cjs', 'tests/dashboard-layout.test.cjs', 'tests/book-tags.test.cjs'] },
  { name: 'statistics', log: 'reading-stats-regression.log', argv: ['--test', '--test-isolation=none', 'tests/reading-stats.test.cjs'] },
  { name: 'commands', log: 'command-regression.log', argv: ['tests/engine-commands.mjs'] },
  { name: 'zip', log: 'zip-regression.log', argv: ['tests/engine-zip.mjs'] },
];
const receipt = { executable: process.execPath, node: process.version, runs: [], sourceHashesBefore: before };
for (const spec of specs) {
  const startedAt = new Date().toISOString();
  const filename = path.join(output, spec.log);
  writeFileSync(filename, 'START ' + startedAt + '\nNODE ' + process.execPath + ' (' + process.version + ')\nARGS ' + JSON.stringify(spec.argv) + '\n');
  const fd = openSync(filename, 'a');
  let result;
  try { result = spawnSync(process.execPath, spec.argv, { cwd: root, stdio: ['ignore', fd, fd] }); }
  finally { closeSync(fd); }
  if (result.error) throw result.error;
  const run = { ...spec, startedAt, finishedAt: new Date().toISOString(), exitCode: result.status, signal: result.signal };
  const content = readFileSync(filename, 'utf8');
  const count = /(?:ℹ|#) tests (\d+)/.exec(content);
  const passed = /(?:ℹ|#) pass (\d+)/.exec(content);
  if (count) { run.tests = Number(count[1]); run.passed = Number(passed?.[1] || 0); }
  writeFileSync(filename, content + '\nEND ' + run.finishedAt + '\nRESULT ' + JSON.stringify({ exitCode: run.exitCode, signal: run.signal }) + '\n');
  run.logSha256 = sha(readFileSync(filename));
  receipt.runs.push(run);
  receipt.sourceHashesAfter = sources();
  receipt.sourcesUnchanged = JSON.stringify(receipt.sourceHashesAfter) === JSON.stringify(before);
  writeFileSync(path.join(output, 'host-runs.json'), JSON.stringify(receipt, null, 2) + '\n');
  console.log(JSON.stringify(run));
  if (result.status !== 0) process.exit(result.status || 1);
  assert.ok(receipt.sourcesUnchanged, 'Regression sources changed during execution');
}
console.log('PASS: all local suites exited zero; runtime and test inputs stayed unchanged.');
