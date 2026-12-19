'use strict';
// Exercises the actual codec-selection/round-trip guard with fixed GBK vectors.
// This host Kit adapter is not evidence for Harmony's native codec service.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const filename = path.resolve(__dirname, '../entry/src/main/ets/data/NotesExportEncoding.ets');
function harness() {
  const calls = [];
  const hooks = {};
  const util = {
    TextEncoder: { create(encoding) {
      calls.push(['encoder', encoding]);
      return { encodeInto(text) {
        if (hooks.error) throw hooks.error;
        if (hooks.bytes) return new Uint8Array(hooks.bytes);
        if (encoding === 'utf-8') return new TextEncoder().encode(text);
        assert.equal(encoding, 'gbk');
        // Independent known vectors, including lossy '?' for an unsupported emoji.
        const vectors = { '中文,\r\n': 'd6d0cec42c0d0a', 'A😀B': '413f42', ASCII: '4153434949' };
        assert.ok(Object.hasOwn(vectors, text), 'declare a fixed test vector');
        return new Uint8Array(Buffer.from(vectors[text], 'hex'));
      } };
    } },
    TextDecoder: { create(encoding, options) {
      calls.push(['decoder', encoding, options]);
      const decoder = new TextDecoder(encoding, options);
      return { decodeToString(bytes) { return decoder.decode(bytes); } };
    } }
  };
  const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    fileName: filename.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true
  });
  assert.deepEqual((output.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error), []);
  const module = { exports: {} };
  new Function('require', 'module', 'exports', output.outputText)(name => {
    assert.equal(name, '@kit.ArkTS'); return { util };
  }, module, module.exports);
  return { encode: module.exports.encodeNotesExport, calls, hooks };
}

test('real export encoder chooses GBK and retains fixed Chinese bytes with CRLF', () => {
  const h = harness();
  assert.equal(Buffer.from(h.encode('中文,\r\n', true)).toString('hex'), 'd6d0cec42c0d0a');
  assert.deepEqual(h.calls, [['encoder', 'gbk'], ['decoder', 'gbk', { fatal: true }]]);
});

test('lossy GBK replacement and malformed GBK reject rather than returning corrupt output', () => {
  const h = harness();
  assert.throws(() => h.encode('A😀B', true), /GBK 无法无损表示/);
  h.hooks.bytes = [0x81]; // Unfinished two-byte sequence.
  assert.throws(() => h.encode('ASCII', true));
});

test('UTF8 accepts Unicode without applying the GBK restriction; empty strings skip codecs', () => {
  const h = harness();
  assert.equal(Buffer.from(h.encode('A😀B', false)).toString('utf8'), 'A😀B');
  assert.deepEqual(h.calls, [['encoder', 'utf-8']]);
  h.calls.length = 0;
  assert.equal(h.encode('', true).length, 0); assert.equal(h.encode('', false).length, 0);
  assert.deepEqual(h.calls, []);
});

test('native codec failure propagates to the caller before any successful export', () => {
  const h = harness(); const failure = new Error('codec unavailable'); h.hooks.error = failure;
  assert.throws(() => h.encode('ASCII', true), error => error === failure);
});
