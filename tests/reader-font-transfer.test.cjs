'use strict';
// Execute the production fontChunk validator without a DOM or a font decoder.
// FontFace decoding is covered separately by engine-browser.mjs.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'entry/src/main/resources/rawfile/reader/reader.js'), 'utf8');
const models = fs.readFileSync(path.join(root, 'entry/src/main/ets/model/ReaderFontModels.ets'), 'utf8');
const native = {};
new Function('exports', ts.transpileModule(models, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(native);
const constant = source.match(/^const MAX_FONT_BYTES\s*=\s*[^;]+;/m)?.[0];
assert.ok(constant, 'Web font transfers declare their named size limit');
const begin = source.indexOf("    if (message.type === 'fontChunk') {");
const end = source.indexOf("    if (message.type === 'begin') {", begin);
assert.ok(begin >= 0 && end > begin, 'the real fontChunk validation branch is available');
const handler = source.slice(begin, end);

function transfer() {
  const pendingFonts = new Map(); const cleared = [];
  const state = { value: undefined, error: undefined };
  const request = { fontAssetId: 'font', offset: 0, total: 0, extension: '', chunks: [], timeout: {},
    resolve(value) { state.value = value; }, reject(error) { state.error = error; } };
  pendingFonts.set('request', request);
  const context = vm.createContext({ pendingFonts, clearTimeout: timer => cleared.push(timer),
    atob: data => atob(data) });
  const dispatch = vm.runInContext(constant + '\n(message => {\n' + handler + "\nreturn 'unsupported';\n})", context);
  const send = message => dispatch({ type: 'fontChunk', requestId: 'request', fontAssetId: 'font',
    fontExtension: 'ttf', offset: 0, total: 1, data: 'AA==', final: true, ...message });
  return { request, pendingFonts, cleared, state, send, maxBytes: vm.runInContext('MAX_FONT_BYTES', context) };
}

test('native import, parser and Web font transfer use the same 32 MiB ceiling', () => {
  const h = transfer();
  assert.equal(native.READER_FONT_MAX_BYTES, 32 * 1024 * 1024);
  assert.equal(h.maxBytes, native.READER_FONT_MAX_BYTES);
  assert.equal(native.READER_FONT_MAX_CHUNK_BYTES, 256 * 1024);
});

for (const total of [8 * 1024 * 1024 + 1, 32 * 1024 * 1024]) {
  test('accepts and assembles all bounded chunks for ' + total + ' font bytes', () => {
    const h = transfer(); const chunk = Buffer.alloc(256 * 1024, 0x5a); const data = chunk.toString('base64');
    const digest = crypto.createHash('sha256');
    for (let offset = 0; offset < total; offset += chunk.length) {
      const length = Math.min(chunk.length, total - offset);
      const final = offset + length === total;
      assert.equal(h.send({ total, offset, data: length === chunk.length ? data : chunk.subarray(0, length).toString('base64'), final }), 'accepted');
      assert.equal(h.state.error, undefined);
      assert.equal(h.request.offset, offset + length);
      assert.equal(h.pendingFonts.has('request'), !final);
      if (!final) assert.equal(h.state.value, undefined);
      digest.update(chunk.subarray(0, length));
    }
    assert.equal(h.state.value.extension, 'ttf');
    assert.equal(h.state.value.chunks.reduce((sum, bytes) => sum + bytes.length, 0), total);
    const received = crypto.createHash('sha256');
    for (const bytes of h.state.value.chunks) received.update(bytes);
    assert.equal(received.digest('hex'), digest.digest('hex'));
    assert.equal(h.cleared.length, 1);
    assert.equal(h.send({ total }), 'stale', 'completed requests cannot receive more chunks');
  });
}

test('one byte above 32 MiB rejects and clears any partial transfer', () => {
  const h = transfer();
  assert.equal(h.send({ total: 32 * 1024 * 1024, final: false }), 'accepted');
  assert.equal(h.request.chunks.length, 1);
  assert.equal(h.send({ offset: 1, total: 32 * 1024 * 1024 + 1, final: false }), 'accepted');
  assert.match(h.state.error.message, /字体分块响应无效/);
  assert.equal(h.request.chunks.length, 0); assert.equal(h.pendingFonts.size, 0);
  assert.equal(h.state.value, undefined); assert.equal(h.cleared.length, 1);
});

test('larger total keeps exact chunk, offset, extension and final marker checks', async t => {
  const total = 32 * 1024 * 1024;
  const cases = [
    ['chunk above 256 KiB', { data: Buffer.alloc(256 * 1024 + 1).toString('base64'), final: false }],
    ['noncontiguous offset', { offset: 1, final: false }],
    ['early final marker', { final: true }],
    ['unsupported extension', { fontExtension: 'woff2', final: false }],
    ['empty chunk', { data: '', final: false }],
    ['fractional total', { total: total - 0.5, final: false }]
  ];
  for (const [name, change] of cases) await t.test(name, () => {
    const h = transfer(); h.send({ total, ...change });
    assert.ok(h.state.error); assert.equal(h.state.value, undefined);
    assert.equal(h.pendingFonts.size, 0); assert.equal(h.request.chunks.length, 0);
  });
});

test('changing a bounded total or extension fails and releases accumulated chunks', () => {
  for (const change of [{ total: 32 * 1024 * 1024 - 1 }, { fontExtension: 'otf' }]) {
    const h = transfer(); h.send({ total: 32 * 1024 * 1024, final: false });
    h.send({ total: 32 * 1024 * 1024, offset: 1, final: false, ...change });
    assert.match(h.state.error.message, /属性不一致/);
    assert.equal(h.pendingFonts.size, 0); assert.equal(h.request.chunks.length, 0);
  }
});
