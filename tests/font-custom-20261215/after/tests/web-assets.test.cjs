'use strict';
// Runs the actual ArkTS resource adapter. Only WebResourceResponse and resource
// manager I/O are adapted; no ArkWeb runtime, permissions, network or layout is emulated.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const root = path.resolve(__dirname, '..');
const rawRoot = path.join(root, 'entry/src/main/resources/rawfile');
const readerRoot = path.join(rawRoot, 'reader');
const adapterPath = path.join(root, 'entry/src/main/ets/data/ReaderWebAssets.ets');
const source = fs.readFileSync(adapterPath, 'utf8');
const compiled = ts.transpileModule(source, {
  fileName: adapterPath.replace(/\.ets$/, '.ts'),
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  reportDiagnostics: true
});
const errors = (compiled.diagnostics || []).filter(d => d.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, errors.map(d => ts.flattenDiagnosticMessageText(d.messageText, '\n')).join('\n'));
class HostWebResourceResponse {
  constructor() { this.calls = []; }
  record(name, value) { this.calls.push([name, value]); this[name] = value; }
  setResponseData(value) { this.record('data', value); }
  setResponseEncoding(value) { this.record('encoding', value); }
  setResponseHeader(value) { this.record('headers', value); }
  setResponseMimeType(value) { this.record('mime', value); }
  setResponseCode(value) { this.record('code', value); }
  setReasonMessage(value) { this.record('reason', value); }
  setResponseIsReady(value) { this.record('ready', value); }
}
const loaded = { exports: {} };
new Function('require', 'module', 'exports', 'WebResourceResponse', compiled.outputText)(
  name => { throw new Error('Unexpected runtime dependency: ' + name); },
  loaded, loaded.exports, HostWebResourceResponse
);
const { READER_ORIGIN, READER_PAGE_URL, readerPageUrlForSession, readerAssetPath, readerResourceResponse, allowReaderNavigation } = loaded.exports;
const names = [
  'index.html', 'bootstrap.js', 'reader.js', 'reader.css', 'security.js', 'text-book.js', 'zip-loader.js',
  'vendor/fflate.js', 'vendor/foliate/view.js', 'vendor/foliate/epub.js', 'vendor/foliate/epubcfi.js',
  'vendor/foliate/progress.js', 'vendor/foliate/overlayer.js', 'vendor/foliate/text-walker.js',
  'vendor/foliate/paginator.js', 'vendor/foliate/fixed-layout.js'
];
const urlFor = name => 'https://reader.local.invalid/reader/' + name;
function fileContext() {
  const reads = [];
  return { reads, resourceManager: {
    getRawFileContentSync(relative) {
      assert.ok(!relative.startsWith('/') && !relative.includes('..') && !relative.includes('\\'));
      const absolute = path.resolve(rawRoot, relative);
      assert.ok(absolute.startsWith(rawRoot + path.sep), 'all reads stay within real packaged rawfiles');
      reads.push(relative);
      const bytes = fs.readFileSync(absolute);
      // Force a nonzero view offset with sentinel bytes outside the view.
      const padded = new Uint8Array(bytes.length + 19).fill(0xA5);
      padded.set(bytes, 7);
      return padded.subarray(7, bytes.length + 7);
    }
  } };
}
function assertReady(response, code) {
  assert.ok(response instanceof HostWebResourceResponse, 'return a concrete local response, never network fallback');
  assert.equal(response.code, code);
  assert.equal(response.ready, true);
  assert.deepEqual(response.calls.at(-1), ['ready', true], 'mark ready only after every response field is set');
  assert.equal(response.encoding, 'utf-8');
  const headers = Object.fromEntries(response.headers.map(h => [h.headerKey.toLowerCase(), h.headerValue]));
  assert.equal(headers['x-content-type-options'], 'nosniff');
  assert.equal(headers['cache-control'], 'no-store');
  assert.equal(headers['access-control-allow-origin'], undefined, 'no wildcard CORS needed for the fixed same origin');
}

test('fixed HTTPS origin has 16 real resources with exact bytes, MIME and local ready response', () => {
  assert.equal(READER_ORIGIN, 'https://reader.local.invalid');
  assert.equal(READER_PAGE_URL, urlFor('index.html'));
  const context = fileContext();
  for (const name of names) {
    assert.equal(readerAssetPath(urlFor(name)), 'reader/' + name);
    const response = readerResourceResponse(urlFor(name), 'GET', context);
    assertReady(response, 200);
    assert.equal(response.reason, 'OK');
    assert.ok(response.data instanceof ArrayBuffer, 'binary API accepts ArrayBuffer, not Uint8Array');
    assert.equal(response.mime, name.endsWith('.html') ? 'text/html' : name.endsWith('.css') ? 'text/css' : 'text/javascript');
    assert.deepEqual(Buffer.from(response.data), fs.readFileSync(path.join(readerRoot, name)), name);
  }
  assert.deepEqual(context.reads, names.map(name => 'reader/' + name));
});

test('session entry keeps exact HTML bytes and MIME while giving every document its own URL', () => {
  const context = fileContext();
  const sessions = [
    '9d4b2186-47c6-4c70-9e6f-1c9f2cc3a148',
    'A913D20B-13C7-45AA-96DF-C2B0687B9EC5'
  ];
  const urls = sessions.map(id => readerPageUrlForSession(id));
  assert.notEqual(urls[0], urls[1]);
  for (const [index, url] of urls.entries()) {
    assert.equal(url, READER_PAGE_URL + '?session=' + sessions[index]);
    assert.equal(readerAssetPath(url), 'reader/index.html');
    assert.equal(allowReaderNavigation(url), true);
    const response = readerResourceResponse(url, 'GET', context);
    assertReady(response, 200);
    assert.equal(response.mime, 'text/html');
    assert.ok(response.data instanceof ArrayBuffer);
    assert.deepEqual(Buffer.from(response.data), fs.readFileSync(path.join(readerRoot, 'index.html')));
  }
  assert.deepEqual(context.reads, ['reader/index.html', 'reader/index.html']);
});

test('session entry rejects malformed IDs, alternate parameter names and any extra query or fragment', () => {
  const context = fileContext();
  const id = '9d4b2186-47c6-4c70-9e6f-1c9f2cc3a148';
  const base = READER_PAGE_URL + '?session=';
  const blocked = [
    base, base + 'undefined', base + 'null', base + id.slice(0, -1), base + id + 'a',
    base + id.replaceAll('-', ''), base + id.replace('9d4b', 'zd4b'),
    base + id + '&foo=bar', base + id + '&session=' + id, base + id + '&',
    base + id + '?foo=bar', base + id + '#fragment', base + id + '#',
    base + id + '%0A', base + id + '\n', base + id + '\r\n',
    base + id.replace('-', '%2D'), base + encodeURIComponent(' ' + id),
    READER_PAGE_URL + '?SESSION=' + id, READER_PAGE_URL + '?Session=' + id,
    READER_PAGE_URL + '?%73ession=' + id, READER_PAGE_URL + '?foo=bar&session=' + id,
    urlFor('INDEX.HTML') + '?session=' + id,
    urlFor('reader.js') + '?session=' + id, urlFor('bootstrap.js') + '?session=' + id,
    urlFor('vendor/foliate/view.js') + '?session=' + id
  ];
  for (const url of blocked) {
    assert.equal(readerAssetPath(url), '', url);
    assert.equal(allowReaderNavigation(url), false, url);
    assertReady(readerResourceResponse(url, 'GET', context), 403);
  }
  assert.deepEqual(context.reads, [], 'rejected session entries never ask the resource manager for a file');
});

test('adapter copies only the exact Uint8Array view, including NUL and multibyte content', () => {
  const backing = new Uint8Array([99, 98, 0, 0xE4, 0xB8, 0xAD, 0xFF, 97, 96]);
  const view = backing.subarray(2, 7);
  const response = readerResourceResponse(urlFor('reader.js'), 'GET', {
    resourceManager: { getRawFileContentSync(relative) { assert.equal(relative, 'reader/reader.js'); return view; } }
  });
  assertReady(response, 200);
  assert.equal(response.data.byteLength, 5);
  assert.deepEqual([...new Uint8Array(response.data)], [0, 0xE4, 0xB8, 0xAD, 0xFF]);
  backing.fill(0);
  assert.deepEqual([...new Uint8Array(response.data)], [0, 0xE4, 0xB8, 0xAD, 0xFF], 'copy is independent of resource manager view lifetime');
});

test('unknown origins, encoded/traversal paths and query variants fail closed without a rawfile read', () => {
  const context = fileContext();
  const blocked = [
    'http://reader.local.invalid/reader/reader.js',
    'https://reader.local.invalid.evil/reader/reader.js',
    'https://reader.local.invalid@evil.invalid/reader/reader.js',
    'https://evil.invalid/reader/reader.js',
    'https://reader.local.invalid:443/reader/reader.js',
    'https://reader.local.invalid/reader',
    'https://reader.local.invalid/reader/../reader/reader.js',
    'https://reader.local.invalid/reader/../../module.json5',
    'https://reader.local.invalid/reader/%2e%2e/reader.js',
    'https://reader.local.invalid/reader/%72eader.js',
    'https://reader.local.invalid/reader/vendor%2fffoliate/view.js',
    'https://reader.local.invalid/reader/vendor\\foliate\\view.js',
    urlFor('reader.js') + '?cache=1', urlFor('reader.js') + '#fragment',
    urlFor('missing.js'), urlFor('vendor/provenance.json'),
    'file:///data/storage/el2/base/files/book.epub', 'resource://rawfile/reader/reader.js',
    'javascript:alert(1)', 'about:blank', 'blob:https://evil.invalid/book',
    'blob:https://reader.local.invalid.evil/book', 'blob:https://reader.local.invalid@evil.invalid/book'
  ];
  for (const url of blocked) {
    assert.equal(readerAssetPath(url), '', url);
    const response = readerResourceResponse(url, 'GET', context);
    assertReady(response, 403);
    assert.equal(response.reason, 'Forbidden');
    assert.equal(response.mime, 'text/plain');
  }
  assert.deepEqual(context.reads, []);
});

test('non-GET and unavailable context return local 403; read failure returns local 404', () => {
  const context = fileContext();
  for (const method of ['POST', 'HEAD', 'PUT', 'DELETE', 'OPTIONS', 'get', '']) {
    assertReady(readerResourceResponse(urlFor('index.html'), method, context), 403);
  }
  assert.deepEqual(context.reads, []);
  assertReady(readerResourceResponse(urlFor('index.html'), 'GET', null), 403);
  let attempted = '';
  const missing = readerResourceResponse(urlFor('reader.js'), 'GET', {
    resourceManager: { getRawFileContentSync(relative) { attempted = relative; throw new Error('rawfile missing'); } }
  });
  assert.equal(attempted, 'reader/reader.js');
  assertReady(missing, 404);
  assert.equal(missing.reason, 'Not Found');
  assert.equal(missing.mime, 'text/plain');
});

test('only current-origin Blob and data resources use browser-owned loading', () => {
  const context = fileContext();
  for (const url of [
    'blob:https://reader.local.invalid/00000000-0000-4000-8000-000000000000',
    'data:image/png;base64,AA==', 'data:font/woff2;base64,AA=='
  ]) assert.equal(readerResourceResponse(url, 'GET', context), null, url);
  assert.deepEqual(context.reads, []);
  for (const url of ['blob:null/id', 'blob:https://reader.local.invalid', 'blob:http://reader.local.invalid/id', 'https://reader.local.invalid/unknown']) {
    assertReady(readerResourceResponse(url, 'GET', context), 403);
  }
});

test('response objects are independent across parallel-style resource requests', () => {
  const context = fileContext();
  const script = readerResourceResponse(urlFor('reader.js'), 'GET', context);
  const denied = readerResourceResponse('https://evil.invalid/script.js', 'GET', context);
  const css = readerResourceResponse(urlFor('reader.css'), 'GET', context);
  assert.notEqual(script, denied); assert.notEqual(script, css);
  assertReady(script, 200); assertReady(denied, 403); assertReady(css, 200);
  assert.equal(script.mime, 'text/javascript'); assert.equal(css.mime, 'text/css');
});

test('HTML, static ES imports and runtime renderer imports are covered by the resource allowlist', () => {
  const html = fs.readFileSync(path.join(readerRoot, 'index.html'), 'utf8');
  const references = [...html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)=["']([^"']+)["']/gi)].map(m => m[1]);
  assert.deepEqual(references, ['reader.css', 'bootstrap.js', 'reader.js']);
  for (const page of [READER_PAGE_URL, readerPageUrlForSession('9d4b2186-47c6-4c70-9e6f-1c9f2cc3a148')]) {
    for (const ref of references) {
      const resolved = new URL(ref, page);
      assert.equal(resolved.search, '', 'relative resource references do not inherit the document session');
      assert.notEqual(readerAssetPath(resolved.href), '', ref);
    }
  }
  assert.ok(html.indexOf('src="bootstrap.js"') < html.indexOf('type="module"'), 'classic bootstrap precedes the ES module graph');
  let staticImports = 0, runtimeImports = 0;
  const optional = new Set(['./vendor/zip.js', './comic-book.js', './fb2.js', './pdf.js', './mobi.js', './vendor/fflate.js', './search.js', './tts.js']);
  const unusedOptional = new Set();
  for (const name of names.filter(name => name.endsWith('.js'))) {
    const text = fs.readFileSync(path.join(readerRoot, name), 'utf8');
    const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    function visit(node) {
      if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
        const resolved = new URL(node.moduleSpecifier.text, urlFor(name)).href;
        assert.notEqual(readerAssetPath(resolved), '', name + ' imports ' + resolved);
        staticImports++;
      }
      if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        assert.equal(node.arguments.length, 1);
        assert.ok(ts.isStringLiteral(node.arguments[0]), 'dynamic dependency must have a fixed path');
        const specifier = node.arguments[0].text;
        const resolved = new URL(specifier, urlFor(name)).href;
        if (readerAssetPath(resolved) === '') {
          assert.equal(name, 'vendor/foliate/view.js', 'unmapped runtime import outside reviewed optional upstream branches');
          assert.ok(optional.has(specifier), 'unexpected unmapped import: ' + resolved);
          unusedOptional.add(specifier);
        } else runtimeImports++;
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  assert.ok(staticImports >= 10);
  assert.ok(runtimeImports >= 4, 'both fixed-layout and reflow renderer dynamic imports are mapped');
  assert.deepEqual([...unusedOptional].sort(), [...optional].sort(), 'optional unshipped upstream formats/search/TTS remain explicit exclusions');
  // The application supplies parsed books; these generic-loader/search/TTS paths
  // are not part of its supported commands. Do not claim all upstream features ship.
  const reader = fs.readFileSync(path.join(readerRoot, 'reader.js'), 'utf8');
  assert.doesNotMatch(reader, /(?:\bmakeBook\s*\(|\.search\s*\(|\.initTTS\s*\()/);
  assert.notEqual(readerAssetPath(urlFor('vendor/foliate/fixed-layout.js')), '');
  assert.notEqual(readerAssetPath(urlFor('vendor/foliate/paginator.js')), '');
});

test('navigation helper permits only the entry, initialization blank and own Blob documents', () => {
  for (const url of [READER_PAGE_URL, 'about:blank', 'blob:https://reader.local.invalid/chapter']) {
    assert.equal(allowReaderNavigation(url), true, url);
  }
  for (const url of [
    urlFor('reader.js'), READER_PAGE_URL + '?foo=bar', READER_PAGE_URL + '#x',
    'https://evil.invalid/reader/index.html', 'http://reader.local.invalid/reader/index.html',
    'blob:https://evil.invalid/chapter', 'blob:null/chapter', 'data:text/html,<script>attack()</script>',
    'file:///data/book.html', 'resource://rawfile/reader/index.html', 'javascript:alert(1)', 'about:srcdoc'
  ]) assert.equal(allowReaderNavigation(url), false, url);
});

test('module permission manifest keeps the local reader offline and limits image sources', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'entry/src/main/module.json5'), 'utf8').replace(/^\uFEFF/, ''));
  assert.ok(!(manifest.module.requestPermissions || []).some(p => p.name === 'ohos.permission.INTERNET'));
  assert.doesNotMatch(source, /(?:\bfetch\s*\(|\bhttp\.request\s*\(|\.loadUrl\s*\()/, 'resource adapter does not start fallback network requests');
  const page = fs.readFileSync(path.join(root, 'entry/src/main/ets/pages/Index.ets'), 'utf8');
  assert.match(page, /\.fileAccess\(false\)\.onlineImageAccess\(false\)\.imageAccess\(true\)\.domStorageAccess\(false\)/,
    'EPUB images load automatically while online images and arbitrary file access stay disabled');
  const html = fs.readFileSync(path.join(readerRoot, 'index.html'), 'utf8');
  assert.match(html, /img-src blob: data:/);
  assert.match(html, /connect-src 'none'/);
});
