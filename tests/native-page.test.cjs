'use strict';
// Execute the current Index.ets logic, not a copy of its methods. Only the ArkUI
// build/Builder portion and decorators are removed for host TypeScript parsing.
// Web transport, Kit calls and timers are adapters; no ArkUI or ArkWeb is emulated.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { test } = require('node:test');
const tsPath = process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js';
const ts = require(tsPath);
const sourceRoot = path.resolve(__dirname, '../entry/src/main/ets');
const pagePath = path.join(sourceRoot, 'pages/Index.ets');
const originalPage = fs.readFileSync(pagePath, 'utf8');
const buildOffset = originalPage.search(/^  build\(\)\s*\{/m);
assert.ok(buildOffset > 0, 'find the actual ArkUI build boundary');
const pageLogic = originalPage.slice(0, buildOffset)
  .replace(/^@(Entry|Component)\s*\r?\n/gm, '')
  .replace(/(^[ \t]*)@State[ \t]+/gm, '$1')
  .replace(/^struct Index\s*\{/m, 'export class Index {') + '\n}\n';
assert.match(pageLogic, /export class Index\s*\{/);
assert.doesNotMatch(pageLogic, /@(?:Entry|Component|State|Builder)\b/);

function transpile(source, filename) {
  const output = ts.transpileModule(source, {
    fileName: filename.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  return output.outputText;
}
const pageOutput = transpile(pageLogic, pagePath);
const modelPath = path.join(sourceRoot, 'model/ReaderModels.ets');
const modelModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(modelPath, 'utf8'), modelPath))(modelModule, modelModule.exports);
const assetsPath = path.join(sourceRoot, 'data/ReaderWebAssets.ets');
const assetsModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(assetsPath, 'utf8'), assetsPath))(assetsModule, assetsModule.exports);
const shelfPath = path.join(sourceRoot, 'data/ShelfLibrary.ets');
const shelfModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(shelfPath, 'utf8'), shelfPath))(shelfModule, shelfModule.exports);
const clone = value => JSON.parse(JSON.stringify(value));
const turn = () => new Promise(resolve => setImmediate(resolve));
function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
function bookFixture(id = 'book-a', format = 'epub') {
  return { id, title: '测试书 ' + id, author: '', format, path: '/private/' + id,
    size: 128, createdAt: 1, lastReadAt: 0, progress: 0.1,
    location: 'epubcfi(/6/2!/4/2/1:1)', chapterLabel: '原位置', encoding: '', manifestPath: '' };
}
function tocFixture(count) {
  return Array.from({ length: count }, (_, index) => ({
    label: '第' + (index + 1) + '章', href: 'txt:' + index, index, level: index % 3
  }));
}
function eventFor(page, type, data = {}) {
  return { version: 1, type, bookId: page.activeBook.id, sessionId: page.activeSessionId, ...data };
}
function searchHit(index = 0) {
  return { label: '章节 ' + index, excerpt: '正文命中 ' + index, cfi: 'epubcfi(/6/2!/4/2/1:' + index + ')' };
}
function searchEvent(page, data = {}) {
  return eventFor(page, 'searchResults', { requestId: page.searchRequestId, results: [],
    offset: 0, scanned: 0, total: 12, done: false, truncated: false, ...data });
}
async function startPageSearch(h, query = 'needle') {
  h.page.searchQuery = query;
  h.page.panel = 'search';
  await h.page.startSearch();
  return h.commands.filter(command => command.type === 'search').at(-1);
}
async function postSearch(h, data = {}) {
  h.page.bridge.postMessage(JSON.stringify(searchEvent(h.page, data)));
  await turn();
}

function createHarness() {
  const calls = [];
  const commands = [];
  const savedBookmarks = [];
  const persistedTocs = [];
  const toasts = [];
  const timers = new Map();
  const savedShelfSettings = [];
  const importedUris = [];
  const removedBooks = [];
  const hooks = { ready: false, onRefresh: null, books: [] };
  let timerNumber = 0;
  let now = 0;
  const store = {
    async loadSettings() { return clone(modelModule.exports.defaultReaderSettings()); },
    async loadReadingStats() {
      calls.push(['loadReadingStats']);
      if (hooks.loadReadingStats) return hooks.loadReadingStats();
      return clone(hooks.readingStats ?? modelModule.exports.defaultReadingStats());
    },
    async loadShelfSettings() { return clone(hooks.shelfSettings ?? shelfModule.exports.defaultShelfSettings()); },
    async saveShelfSettings(value) {
      savedShelfSettings.push(clone(value));
      if (hooks.saveShelfSettings) await hooks.saveShelfSettings(value);
      hooks.shelfSettings = clone(value);
    },
    async importUri(uri) {
      importedUris.push(uri);
      calls.push(['importUri', uri]);
      const book = hooks.importUri ? await hooks.importUri(uri) : bookFixture('import-' + importedUris.length, 'txt');
      if (book) hooks.books.push(book);
      return book;
    },
    async removeBook(bookId) {
      removedBooks.push(bookId);
      calls.push(['removeBook', bookId]);
      if (hooks.removeBook) await hooks.removeBook(bookId);
      hooks.books = hooks.books.filter(book => book.id !== bookId);
    },
    async hasBookFile() { return true; },
    async getTxtManifest(bookId) {
      return hooks.manifest ? hooks.manifest(bookId) : { title: '测试文本', chapters: [{ index: 0, title: '第一章', href: 'txt:0' }] };
    },
    async readBookBase64Chunk(...args) {
      return hooks.chunk ? hooks.chunk(...args) : { base64: Buffer.alloc(128).toString('base64'), length: 128 };
    },
    async readTxtChapter(...args) { return hooks.chapter ? hooks.chapter(...args) : '第一章\n正文'; },
    async listBooks() { calls.push(['listBooks']); return hooks.listBooks ? hooks.listBooks() : hooks.books.slice(); },
    async replaceChapters(bookId, chapters) { persistedTocs.push({ bookId, chapters: clone(chapters) }); },
    async addBookmark(...args) {
      calls.push(['addBookmark', ...args]);
      const [bookId, location, label, progress, excerpt] = args;
      const item = { id: crypto.randomUUID(), bookId, location, label, progress, excerpt, createdAt: 1 };
      savedBookmarks.push(item);
      return item;
    },
    async getBookmarks(bookId) {
      calls.push(['getBookmarks', bookId]);
      return savedBookmarks.filter(item => item.bookId === bookId);
    }
  };
  const runtime = {
    store,
    async init(context) { calls.push(['init', context]); },
    remember(...args) { calls.push(['remember', ...args]); },
    startReading(sessionId) { calls.push(['startReading', sessionId]); },
    stopReading() { calls.push(['stopReading']); },
    async flush() { calls.push(['flush']); if (hooks.flush) await hooks.flush(); }
  };
  class HostWebviewController {
    loadUrl(url) { calls.push(['loadUrl', url]); if (hooks.onRefresh) hooks.onRefresh(url); }
    async runJavaScript(script) {
      if (hooks.runJavaScript) return hooks.runJavaScript(script);
      const boot = /window\.ReaderBoot \? window\.ReaderBoot\.probe\((.*)\) :/.exec(script);
      if (boot) {
        const requestId = JSON.parse(boot[1]);
        calls.push(['probe', requestId]);
        const state = hooks.probe ? await hooks.probe(requestId) : { phase: hooks.ready ? 'ready' : 'loading' };
        const result = JSON.stringify(state);
        return hooks.doubleJSON ? JSON.stringify(result) : result;
      }
      const result = vm.runInNewContext(script, { window: { Reader: { command(message) {
        const recorded = clone(message);
        commands.push(recorded);
        calls.push(['command', recorded]);
        return hooks.command ? hooks.command(recorded) : 'accepted';
      } } } }, { timeout: 1000 });
      return JSON.stringify(result);
    }
  }
  const kits = {
    '@kit.AbilityKit': {},
    '@kit.ArkTS': { util: { generateRandomUUID() { return crypto.randomUUID(); } } },
    '@kit.CoreFileKit': { picker: { DocumentViewPicker: class {
      constructor(context) { calls.push(['picker', context]); }
      async select(options) { calls.push(['select', clone(options)]); return hooks.select ? hooks.select(options) : []; }
    } } },
    '@kit.ArkWeb': { webview: { WebviewController: HostWebviewController } },
    '@kit.ArkUI': { promptAction: { showToast(value) { toasts.push(clone(value)); calls.push(['toast']); } } },
    '../model/ReaderModels': modelModule.exports,
    '../data/ShelfLibrary': shelfModule.exports,
    '../data/ReaderStore': {},
    '../data/ReaderRuntime': { readerRuntime: runtime },
    '../data/ReaderWebAssets': assetsModule.exports
  };
  const module = { exports: {} };
  const localRequire = name => {
    assert.ok(Object.hasOwn(kits, name), 'unexpected page dependency ' + name);
    return kits[name];
  };
  new Function('require', 'module', 'exports', 'setTimeout', 'clearTimeout', 'getContext', pageOutput)(
    localRequire, module, module.exports,
    (callback, delay) => { const id = ++timerNumber; timers.set(id, { callback, delay, due: now + delay }); return id; },
    id => timers.delete(id),
    () => ({})
  );
  const page = new module.exports.Index();
  for (const name of ['handleReaderEvent', 'acceptTocBatch', 'visibleToc', 'requestSnapshot', 'toggleBookmark', 'closeReader']) {
    assert.equal(typeof page[name], 'function', 'execute actual page method ' + name);
  }
  return { page, runtime, calls, commands, savedBookmarks, persistedTocs, toasts, timers, hooks,
    savedShelfSettings, importedUris, removedBooks,
    async advance(milliseconds) {
      const target = now + milliseconds;
      for (;;) {
        const next = [...timers.entries()].filter(([, timer]) => timer.due <= target)
          .sort((left, right) => left[1].due - right[1].due || left[0] - right[0])[0];
        if (!next) break;
        const [id, timer] = next;
        now = timer.due;
        timers.delete(id);
        timer.callback();
        await turn();
      }
      now = target;
    },
    async openReadyBook(book) {
      await page.openBook(book);
      hooks.ready = true;
      await page.probeReaderStartup(page.activeSessionId);
      await page.handleReaderEvent(eventFor(page, 'opened'));
      commands.length = 0;
      calls.length = 0;
    },
    fireTimers(delay) {
      let count = 0;
      for (const [id, timer] of Array.from(timers)) {
        if (timer.delay !== delay) continue;
        timers.delete(id);
        timer.callback();
        count++;
      }
      return count;
    },
    expireTimers() { return this.fireTimers(8000); }
  };
}

test('search starts with scoped commands, replaces a query and ignores old request/session/book events', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const first = await startPageSearch(h, '  first needle  ');
  assert.equal(first.query, 'first needle');
  assert.equal(first.bookId, h.page.activeBook.id);
  assert.equal(first.sessionId, h.page.activeSessionId);
  assert.equal(h.page.searchRunning, true);
  assert.equal([...h.timers.values()].filter(timer => timer.delay === 30000).length, 1);
  await postSearch(h, { results: [searchHit()], scanned: 1 });
  const obsolete = searchEvent(h.page, { offset: 1, scanned: 2, results: [searchHit(1)], done: true });
  const second = await startPageSearch(h, 'second');
  assert.notEqual(second.requestId, first.requestId);
  assert.deepEqual(h.commands.slice(-2).map(command => command.type), ['searchCancel', 'search']);
  assert.equal(h.commands.at(-2).requestId, first.requestId);
  assert.deepEqual(h.page.searchResults, []);
  const timer = h.page.searchDeadlineTimer;
  for (const event of [obsolete,
    searchEvent(h.page, { sessionId: 'expired', results: [searchHit()] }),
    searchEvent(h.page, { bookId: 'different-book', results: [searchHit()] })]) {
    h.page.bridge.postMessage(JSON.stringify(event));
  }
  await turn();
  assert.deepEqual(h.page.searchResults, []);
  assert.equal(h.page.searchDeadlineTimer, timer, 'obsolete messages cannot extend or cancel the active deadline');
  assert.equal(h.page.searchRunning, true);
  await postSearch(h, { results: [searchHit(2)], scanned: 12, done: true });
  assert.deepEqual(h.page.searchResults, [searchHit(2)]);
  assert.equal(h.page.searchRunning, false);
  assert.equal(h.timers.size, 0);
});

test('actual bridge accepts contiguous 20-result batches up to 200 and paginates every result', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  await startPageSearch(h);
  const expected = Array.from({ length: 200 }, (_, index) => searchHit(index));
  for (let offset = 0; offset < expected.length; offset += 20) {
    await postSearch(h, { offset, results: expected.slice(offset, offset + 20), scanned: offset / 20,
      done: offset === 180, truncated: offset === 180 });
    assert.equal(h.page.searchResults.length, offset + 20);
  }
  assert.deepEqual(h.page.searchResults, expected);
  const pages = [];
  for (let index = 0; index < 10; index++) {
    h.page.searchPage = index;
    const visible = h.page.searchPageItems();
    assert.equal(visible.length, 20);
    pages.push(...visible);
  }
  assert.deepEqual(pages, expected);
  assert.equal(h.page.searchRunning, false);
  assert.equal(h.page.searchRequestId, '');
  assert.equal(h.page.searchTruncated, true);
  assert.match(h.page.searchStatus, /200.*部分/);
  assert.equal(h.timers.size, 0);
});

test('empty heartbeats and partial batches use result offsets rather than batch numbers', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  await startPageSearch(h);
  await postSearch(h, { results: [searchHit(0), searchHit(1), searchHit(2)], scanned: 0 });
  await postSearch(h, { offset: 3, scanned: 1 });
  await postSearch(h, { offset: 3, results: [searchHit(3)], scanned: 12, done: true });
  assert.deepEqual(h.page.searchResults, [0, 1, 2, 3].map(searchHit));
  assert.equal(h.page.searchReceived, 4);
  assert.equal(h.page.searchScanned, 12);
  assert.equal(h.page.searchTruncated, false);
  assert.match(h.page.searchStatus, /4/);
});

test('search rejects malformed batches at the actual bridge without unhandled field errors', async t => {
  const malformed = [
    ['out-of-order offset', { offset: 1 }], ['fractional offset', { offset: 0.5 }],
    ['non-array results', { results: { length: 0 } }],
    ['21 results', { results: Array.from({ length: 21 }, (_, index) => searchHit(index)) }],
    ['negative total', { total: -1 }], ['too many sections', { total: 20001 }], ['fractional total', { total: 1.5 }],
    ['negative scanned', { scanned: -1 }], ['scanned beyond total', { scanned: 13 }], ['fractional scanned', { scanned: 0.5 }],
    ['missing done', { done: undefined }], ['non-boolean done', { done: 'false' }],
    ['missing truncated', { truncated: undefined }], ['non-boolean truncated', { truncated: 0 }],
    ['null result', { results: [null] }], ['missing label', { results: [{ excerpt: 'hit', cfi: searchHit().cfi }] }],
    ['non-string label', { results: [{ ...searchHit(), label: 7 }] }],
    ['non-string excerpt', { results: [{ ...searchHit(), excerpt: 7 }] }],
    ['non-string CFI', { results: [{ ...searchHit(), cfi: 7 }] }],
    ['oversized label', { results: [{ ...searchHit(), label: 'x'.repeat(513) }] }],
    ['empty excerpt', { results: [{ ...searchHit(), excerpt: '' }] }],
    ['oversized excerpt', { results: [{ ...searchHit(), excerpt: 'x'.repeat(241) }] }],
    ['non-CFI target', { results: [{ ...searchHit(), cfi: '#wrong-target' }] }],
    ['oversized CFI', { results: [{ ...searchHit(), cfi: 'epubcfi(' + 'x'.repeat(16384) + ')' }] }]
  ];
  for (const [label, changes] of malformed) await t.test(label, async () => {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    const command = await startPageSearch(h);
    await postSearch(h, changes);
    assert.equal(h.page.searchRunning, false);
    assert.deepEqual(h.page.searchResults, []);
    assert.match(h.page.searchStatus, /批次无效|进度数据无效/);
    assert.ok(h.commands.some(item => item.type === 'searchCancel' && item.requestId === command.requestId));
    assert.equal(h.timers.size, 0);
  });
});

test('search rejects a changing total, decreasing progress and more than 200 cumulative results', async () => {
  for (const kind of ['changed-total', 'decreasing-progress', 'overflow']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    await startPageSearch(h);
    if (kind === 'overflow') {
      for (let offset = 0; offset < 200; offset += 20) {
        await postSearch(h, { offset, results: Array.from({ length: 20 }, (_, index) => searchHit(offset + index)), scanned: 1 });
      }
      await postSearch(h, { offset: 200, results: [searchHit(200)], scanned: 2 });
    } else {
      await postSearch(h, { results: [searchHit()], scanned: 3 });
      await postSearch(h, { offset: 1, total: kind === 'changed-total' ? 13 : 12,
        scanned: kind === 'decreasing-progress' ? 2 : 3 });
    }
    assert.equal(h.page.searchRunning, false, kind);
    assert.deepEqual(h.page.searchResults, [], kind);
    assert.match(h.page.searchStatus, /无效/, kind);
    assert.equal(h.timers.size, 0, kind);
  }
});

test('terminal search state rejects late batches, and truncated zero results never claim full-book absence', async () => {
  for (const truncated of [false, true]) {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    const command = await startPageSearch(h);
    await postSearch(h, { scanned: truncated ? 2 : 12, done: true, truncated });
    const status = h.page.searchStatus;
    assert.equal(h.page.searchRunning, false);
    assert.equal(h.page.searchTruncated, truncated);
    assert.equal(h.timers.size, 0);
    if (truncated) {
      assert.match(status, /部分/);
      assert.doesNotMatch(status, /没有找到匹配内容/);
    } else assert.match(status, /没有找到匹配内容/);
    await postSearch(h, { requestId: command.requestId, results: [searchHit()], scanned: 12, done: true });
    assert.deepEqual(h.page.searchResults, []);
    assert.equal(h.page.searchStatus, status);
    assert.equal(h.timers.size, 0);
  }
});

test('search heartbeats renew a 30-second inactivity deadline, while stale traffic does not', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const command = await startPageSearch(h);
  await h.advance(29000);
  await postSearch(h, { scanned: 0 });
  await h.advance(29000);
  assert.equal(h.page.searchRunning, true, 'a valid heartbeat keeps a long scan alive past the original deadline');
  await postSearch(h, { requestId: 'old-query', scanned: 0 });
  await h.advance(999);
  assert.equal(h.page.searchRunning, true);
  await h.advance(1);
  assert.equal(h.page.searchRunning, false);
  assert.match(h.page.searchStatus, /超时/);
  assert.ok(h.commands.some(item => item.type === 'searchCancel' && item.requestId === command.requestId));
  assert.equal(h.timers.size, 0);
});

test('cancel, switching panels and clicking search again stop work and reject late events', async () => {
  for (const action of ['cancel', 'toc', 'bookmarks', 'toggle-search']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    const command = await startPageSearch(h);
    await postSearch(h, { results: [searchHit()], scanned: 1 });
    if (action === 'cancel') h.page.cancelSearch();
    else await h.page.setReaderPanel(action === 'toggle-search' ? 'search' : action);
    assert.equal(h.page.searchRunning, false, action);
    assert.equal(h.page.searchRequestId, '', action);
    assert.equal(h.page.searchTruncated, true, action);
    assert.equal(h.timers.size, 0, action);
    assert.ok(h.commands.some(item => item.type === 'searchCancel' && item.requestId === command.requestId), action);
    if (action === 'toggle-search') assert.equal(h.page.panel, '');
    await postSearch(h, { requestId: command.requestId, offset: 1, results: [searchHit(1)], scanned: 12, done: true });
    assert.deepEqual(h.page.searchResults, [searchHit()], action);
  }
});

test('search error preserves valid results from its final batch and failure/retry clears its session', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const oldSession = h.page.activeSessionId;
  const command = await startPageSearch(h);
  await postSearch(h, { results: [searchHit()], scanned: 1, done: true, error: 'chapter unavailable' });
  assert.deepEqual(h.page.searchResults, [searchHit()]);
  assert.equal(h.page.searchRunning, false);
  assert.match(h.page.searchStatus, /未完成.*chapter unavailable/);
  assert.equal(h.timers.size, 0);
  await startPageSearch(h, 'retry query');
  h.page.failReader('renderer exited');
  assert.equal(h.page.searchRunning, false);
  assert.equal(h.page.searchRequestId, '');
  assert.equal(h.timers.size, 0);
  await h.page.retryReader();
  assert.notEqual(h.page.activeSessionId, oldSession);
  assert.equal(h.page.searchQuery, '');
  assert.equal(h.page.searchedQuery, '');
  assert.deepEqual(h.page.searchResults, []);
  assert.equal(h.page.searchTruncated, false);
  assert.equal(h.page.searchStatus, '');
  await postSearch(h, { sessionId: oldSession, requestId: command.requestId, results: [searchHit(9)], done: true });
  assert.deepEqual(h.page.searchResults, []);
  assert.equal(h.page.searchStatus, '');
  assert.equal(h.page.searchRunning, false);
});

test('search waits for a usable reader and rejected or failed transport leaves no timer', async () => {
  for (const blocked of ['loading', 'failed', 'closing', 'not-ready', 'empty-query']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    if (blocked === 'loading') h.page.readerLoading = true;
    if (blocked === 'failed') h.page.readerError = 'failed reader';
    if (blocked === 'closing') h.page.closingReader = true;
    if (blocked === 'not-ready') h.page.engineReady = false;
    await startPageSearch(h, blocked === 'empty-query' ? ' \t ' : 'needle');
    assert.equal(h.commands.some(command => command.type === 'search'), false, blocked);
    assert.equal(h.page.searchRunning, false, blocked);
    assert.equal(h.timers.size, 0, blocked);
  }
  for (const broken of ['rejected', 'throw']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    h.hooks.command = command => {
      if (command.type !== 'search') return 'accepted';
      if (broken === 'throw') throw new Error('transport disconnected');
      return 'stale';
    };
    await startPageSearch(h);
    assert.equal(h.page.searchRunning, false);
    assert.equal(h.page.searchRequestId, '');
    assert.match(h.page.searchStatus, broken === 'throw' ? /transport disconnected/ : /未被.*接受/);
    assert.equal(h.timers.size, 0);
  }
});

test('selecting a search hit cancels the scanner and sends its exact scoped CFI', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const command = await startPageSearch(h);
  const result = searchHit(87);
  await postSearch(h, { results: [result], scanned: 1 });
  await h.page.jumpToSearch(h.page.searchResults[0]);
  assert.deepEqual(h.commands.slice(-2).map(item => item.type), ['searchCancel', 'go']);
  assert.equal(h.commands.at(-2).requestId, command.requestId);
  assert.deepEqual(h.commands.at(-1), { type: 'go', bookId: h.page.activeBook.id,
    sessionId: h.page.activeSessionId, target: result.cfi });
  assert.equal(h.page.panel, '');
  assert.equal(h.page.searchRunning, false);
  assert.equal(h.timers.size, 0);
});

test('closing a searching reader cancels before snapshot and reopening rejects the old completed batch', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const command = await startPageSearch(h);
  const obsolete = searchEvent(h.page, { results: [searchHit()], scanned: 12, done: true });
  const closing = h.page.closeReader();
  const snapshot = h.commands.find(item => item.type === 'snapshot');
  assert.ok(snapshot);
  const cancelPosition = h.commands.findIndex(item => item.type === 'searchCancel' && item.requestId === command.requestId);
  assert.ok(cancelPosition >= 0 && cancelPosition < h.commands.indexOf(snapshot));
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', { requestId: snapshot.requestId,
    location: h.page.activeBook.location, fraction: h.page.activeBook.progress }));
  await closing;
  assert.equal(h.page.searchRunning, false);
  assert.equal(h.timers.size, 0);
  await h.openReadyBook(bookFixture());
  await startPageSearch(h, 'new session');
  h.page.bridge.postMessage(JSON.stringify(obsolete));
  await turn();
  assert.deepEqual(h.page.searchResults, []);
  assert.equal(h.page.searchRunning, true);
});

test('cancelled chapter read failure does not show a stale native notice', async () => {
  for (const response of ['stale', 'accepted']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture('chapter-errors', 'txt'));
    const gate = deferred();
    h.hooks.chapter = () => gate.promise;
    h.hooks.command = command => command.type === 'chapter' ? response : 'accepted';
    await startPageSearch(h);
    const pending = h.page.handleReaderEvent(eventFor(h.page, 'chapterRequest', { index: 1, requestId: 'pending-chapter' }));
    h.page.cancelSearch();
    gate.reject(new Error('late chapter read failed'));
    await pending;
    const reply = h.commands.find(item => item.type === 'chapter');
    assert.equal(reply.requestId, 'pending-chapter');
    assert.equal(reply.sessionId, h.page.activeSessionId);
    if (response === 'stale') assert.equal(h.page.noticeText, '');
    else assert.match(h.page.noticeText, /late chapter read failed/);
  }
});

test('real shelf derivation searches titles/authors, combines filters and never changes persisted book order', async () => {
  const h = createHarness();
  const books = [
    { ...bookFixture('c', 'epub'), title: 'Cedar', author: 'Alice', createdAt: 20, lastReadAt: 30, progress: 0.4 },
    { ...bookFixture('b', 'txt'), title: 'Birch', author: 'BOB', createdAt: 40, lastReadAt: 0, progress: 0, location: '' },
    { ...bookFixture('a', 'epub'), title: 'Apple', author: 'Alice', createdAt: 10, lastReadAt: 15, progress: 0.999 },
    { ...bookFixture('d', 'txt'), title: 'Dune', author: 'Dana', createdAt: 30, lastReadAt: 30, progress: 0.2 }
  ];
  const unchanged = clone(books);
  for (const book of books) Object.freeze(book);
  Object.freeze(books);
  h.hooks.books = books;
  await h.page.reloadBooks();
  assert.deepEqual(h.page.books, unchanged, 'initial shelf derivation preserves the page source order');
  Object.freeze(h.page.books);
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['d', 'c', 'a', 'b']);
  h.page.changeShelfQuery('  ALICE  ');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['c', 'a']);
  h.page.changeShelfQuery(' BIRCH ');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['b']);
  h.page.changeShelfQuery('bob');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['b']);
  h.page.changeShelfQuery('');
  for (const [format, status, expected] of [
    ['txt', 'all', ['d', 'b']], ['epub', 'reading', ['c']],
    ['all', 'unread', ['b']], ['all', 'finished', ['a']], ['txt', 'finished', []]
  ]) {
    await h.page.updateShelf('recent', format, status);
    assert.deepEqual(h.page.shelfBooks.map(book => book.id), expected, format + '/' + status);
  }
  for (const [sort, expected] of [
    ['recent', ['d', 'c', 'a', 'b']], ['imported', ['b', 'd', 'c', 'a']],
    ['title', ['a', 'b', 'c', 'd']], ['progress', ['a', 'c', 'd', 'b']]
  ]) {
    await h.page.updateShelf(sort, 'all', 'all');
    assert.deepEqual(h.page.shelfBooks.map(book => book.id), expected, sort);
  }
  assert.deepEqual(books, unchanged, 'sorting and filtering preserve source records and order');
  assert.deepEqual(h.page.books, unchanged, 'all view changes preserve the page source array');
  assert.deepEqual(h.savedShelfSettings.at(-1), { sort: 'progress', format: 'all', status: 'all' });
});

test('shelf pagination exposes 50 books per page and refresh/query/filter reset to the first page', async () => {
  const h = createHarness();
  h.hooks.books = Array.from({ length: 123 }, (_, index) => ({
    ...bookFixture('paged-' + index), title: 'Book ' + index.toString().padStart(3, '0'),
    createdAt: index, lastReadAt: index
  }));
  await h.page.reloadBooks();
  const expected = h.page.shelfBooks.slice();
  const actual = [];
  for (let index = 0; index < 3; index++) {
    h.page.shelfPageIndex = index;
    const visible = h.page.visibleShelf();
    assert.equal(visible.length, index === 2 ? 23 : 50);
    actual.push(...visible);
  }
  assert.deepEqual(actual, expected);
  h.page.changeShelfQuery('book 12');
  assert.equal(h.page.shelfPageIndex, 0);
  assert.deepEqual(h.page.visibleShelf().map(book => book.title), ['Book 122', 'Book 121', 'Book 120']);
  h.page.shelfPageIndex = 2;
  await h.page.updateShelf('title', 'all', 'all');
  assert.equal(h.page.shelfPageIndex, 0);
  h.page.changeShelfQuery('');
  h.page.shelfPageIndex = 2;
  await h.page.reloadBooks();
  assert.equal(h.page.shelfPageIndex, 0);
});

test('page initialization loads persisted shelf settings through the real module and update failures remain visible', async () => {
  const h = createHarness();
  h.page.context = {};
  h.hooks.shelfSettings = { sort: 'title', format: 'txt', status: 'unread' };
  h.hooks.books = [
    { ...bookFixture('z', 'txt'), title: 'Zebra', location: '', progress: 0 },
    { ...bookFixture('a', 'txt'), title: 'Apple', location: '', progress: 0 },
    { ...bookFixture('other'), title: 'Other' }
  ];
  await h.page.loadApplication();
  assert.equal(h.page.isLoading, false);
  assert.deepEqual(h.page.shelfSettings, h.hooks.shelfSettings);
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['a', 'z']);
  h.hooks.saveShelfSettings = () => { throw new Error('preference unavailable'); };
  await h.page.updateShelf('recent', 'epub', 'all');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['other']);
  assert.match(h.page.noticeText, /书架偏好保存失败.*preference unavailable/);
});

test('settings waits for runtime persistence before loading statistics and reports load failures', async () => {
  const h = createHarness();
  h.page.context = {};
  await h.page.loadApplication();
  const gate = deferred();
  const stats = { totalSeconds: 3721, todaySeconds: 61, sessionCount: 3, lastReadAt: 100,
    days: [{ date: '2026-12-10', seconds: 61 }] };
  h.hooks.flush = () => gate.promise;
  h.hooks.readingStats = stats;
  const pending = h.page.openSettings();
  assert.equal(h.page.route, 'settings');
  assert.equal(h.calls.filter(call => call[0] === 'loadReadingStats').length, 0,
    'statistics are read only after pending time is durable');
  gate.resolve();
  await pending;
  assert.deepEqual(h.page.readingStats, stats);
  const flush = h.calls.findIndex(call => call[0] === 'flush');
  assert.ok(h.calls.findIndex(call => call[0] === 'loadReadingStats') > flush);
  h.hooks.loadReadingStats = () => { throw new Error('statistics unavailable'); };
  await h.page.openSettings();
  assert.match(h.page.noticeText, /阅读统计暂不可用.*statistics unavailable/);
  assert.deepEqual(h.page.readingStats, stats, 'failed reads preserve previously confirmed statistics');
});

test('page starts reading only for current opened and stops before close snapshot; late opened cannot resume it', async () => {
  const h = createHarness();
  const book = bookFixture('statistics-session');
  await h.page.openBook(book);
  assert.equal(h.calls.filter(call => call[0] === 'startReading').length, 0, 'loading time is excluded');
  h.hooks.ready = true;
  await h.page.probeReaderStartup(h.page.activeSessionId);
  await h.page.handleReaderEvent(eventFor(h.page, 'opened', { sessionId: 'old-session' }));
  assert.equal(h.calls.filter(call => call[0] === 'startReading').length, 0);
  await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  const sessionId = h.page.activeSessionId;
  assert.deepEqual(h.calls.filter(call => call[0] === 'startReading'), [['startReading', sessionId]]);
  const late = eventFor(h.page, 'opened');
  h.calls.length = 0;
  const closing = h.page.closeReader();
  await turn();
  assert.equal(h.calls[0][0], 'stopReading');
  assert.ok(h.calls.findIndex(call => call[0] === 'command' && call[1].type === 'snapshot') > 0);
  await h.page.handleReaderEvent(late);
  assert.equal(h.calls.filter(call => call[0] === 'startReading').length, 0);
  const snapshot = h.commands.find(command => command.type === 'snapshot');
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', { requestId: snapshot.requestId }));
  await closing;
  await h.page.handleReaderEvent(late);
  assert.equal(h.calls.filter(call => call[0] === 'startReading').length, 0);
  await h.page.openBook(book);
  h.hooks.ready = true;
  await h.page.probeReaderStartup(h.page.activeSessionId);
  await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  h.calls.length = 0;
  h.page.failReader('render process exited');
  assert.equal(h.calls[0][0], 'stopReading');
  await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  assert.equal(h.calls.filter(call => call[0] === 'startReading').length, 0);
  h.page.aboutToDisappear();
  assert.equal(h.page.activeSessionId, '');
  assert.ok(h.calls.filter(call => call[0] === 'stopReading').length >= 2);
});

test('batch import isolates each failure, imports sequentially and reports exact result counts', async () => {
  const h = createHarness();
  const gate = deferred();
  h.hooks.importUri = async uri => {
    if (uri === 'one.txt') return gate.promise;
    if (uri === 'bad.epub') throw new Error('damaged archive');
    return bookFixture(uri, 'txt');
  };
  const pending = h.page.importSelected(['one.txt', 'bad.epub', 'three.txt']);
  assert.deepEqual(h.importedUris, ['one.txt'], 'the next file waits for the current import');
  assert.equal(h.page.importingBooks, true);
  assert.match(h.page.statusText, /1 \/ 3/);
  gate.resolve(bookFixture('one', 'txt'));
  await pending;
  assert.deepEqual(h.importedUris, ['one.txt', 'bad.epub', 'three.txt']);
  assert.equal(h.page.books.length, 2);
  assert.match(h.page.noticeText, /已导入 2 本，失败 1 本/);
  assert.match(h.page.noticeText, /第 2 本：damaged archive/);
  assert.equal(h.page.importingBooks, false);
  assert.equal(h.page.statusText, '');
  assert.equal(h.calls.filter(call => call[0] === 'listBooks').length, 1);
});

test('batch import cancellation finishes the active file then skips the rest, including a failed active import', async () => {
  for (const failCurrent of [false, true]) {
    const h = createHarness();
    const gate = deferred();
    h.hooks.importUri = () => gate.promise;
    const pending = h.page.importSelected(['one.txt', 'two.txt', 'three.txt']);
    h.page.importCancelRequested = true;
    assert.equal(h.page.importingBooks, true, 'cancel does not tear down the active import');
    assert.deepEqual(h.importedUris, ['one.txt']);
    if (failCurrent) gate.reject(new Error('current import failed'));
    else gate.resolve(bookFixture('completed', 'txt'));
    await pending;
    assert.deepEqual(h.importedUris, ['one.txt']);
    assert.match(h.page.noticeText, failCurrent ? /已导入 0 本，失败 1 本，未导入 2 本/ : /已导入 1 本，失败 0 本，未导入 2 本/);
    assert.equal(h.page.books.length, failCurrent ? 0 : 1);
    assert.equal(h.page.importingBooks, false);
    assert.equal(h.page.statusText, '');
  }
});

test('batch import caps failure details while counting every failure and recovers for the next batch', async () => {
  const h = createHarness();
  h.hooks.importUri = uri => { throw new Error('bad ' + uri); };
  await h.page.importSelected(['1', '2', '3', '4', '5', '6']);
  assert.match(h.page.noticeText, /已导入 0 本，失败 6 本/);
  assert.equal((h.page.noticeText.match(/第 \d+ 本：/g) || []).length, 4);
  h.page.importCancelRequested = true;
  h.hooks.importUri = () => bookFixture('next', 'txt');
  await h.page.importSelected(['next.txt']);
  assert.equal(h.page.importCancelRequested, false);
  assert.match(h.page.noticeText, /已导入 1 本，失败 0 本/);
});

test('document picker limits one batch to 50 and always clears its loading state', async () => {
  const h = createHarness();
  h.page.context = {};
  h.page.isLoading = false;
  h.hooks.select = () => Array.from({ length: 60 }, (_, index) => 'file-' + index + '.txt');
  await h.page.pickAndImport();
  const options = h.calls.find(call => call[0] === 'select')[1];
  assert.equal(options.maxSelectNumber, 50);
  assert.equal(h.importedUris.length, 50);
  assert.equal(h.importedUris.at(-1), 'file-49.txt');
  assert.equal(h.page.isLoading, false);
  h.hooks.select = () => { throw new Error('picker failed'); };
  await h.page.pickAndImport();
  assert.match(h.page.noticeText, /picker failed/);
  assert.equal(h.page.isLoading, false);
  assert.equal(h.page.statusText, '');
});

test('book removal is inert until confirmation, cancel preserves it and confirmed failure remains visible', async () => {
  const h = createHarness();
  const first = bookFixture('remove-first');
  const second = bookFixture('remove-second');
  h.hooks.books = [first, second];
  h.page.context = {};
  await h.page.loadApplication();
  h.page.requestRemoveBook(first);
  assert.equal(h.page.pendingRemoval.id, first.id);
  assert.deepEqual(h.removedBooks, []);
  h.page.pendingRemoval = null; // The declarative cancel action only clears the pending selection.
  await h.page.confirmRemoveBook();
  assert.deepEqual(h.removedBooks, []);
  assert.equal(h.page.books.length, 2);
  h.page.requestRemoveBook(first);
  await h.page.confirmRemoveBook();
  assert.equal(h.page.pendingRemoval, null);
  assert.deepEqual(h.removedBooks, [first.id]);
  assert.deepEqual(h.page.books.map(book => book.id), [second.id]);
  await h.page.confirmRemoveBook();
  assert.deepEqual(h.removedBooks, [first.id], 'duplicate confirmation cannot remove twice');
  h.hooks.removeBook = () => { throw new Error('delete unavailable'); };
  h.page.requestRemoveBook(second);
  await h.page.confirmRemoveBook();
  assert.equal(h.page.pendingRemoval, null);
  assert.deepEqual(h.page.books.map(book => book.id), [second.id]);
  assert.match(h.page.noticeText, /delete unavailable/);
});

test('removal confirmation blocks navigation and duplicate deletion until the active removal settles', async () => {
  const h = createHarness();
  const book = bookFixture('locked-removal');
  h.page.context = {};
  h.hooks.books = [book];
  await h.page.loadApplication();
  h.page.requestRemoveBook(book);
  await h.page.openBook(book);
  await h.page.openSettings();
  await h.page.pickAndImport();
  assert.equal(h.page.route, 'shelf');
  assert.equal(h.calls.some(call => call[0] === 'select'), false);
  assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.pendingRemoval, null, 'back cancels before any deletion');
  assert.deepEqual(h.removedBooks, []);
  h.page.requestRemoveBook(book);
  const gate = deferred();
  h.hooks.removeBook = () => gate.promise;
  const pending = h.page.confirmRemoveBook();
  assert.equal(h.page.removingBook, true);
  assert.equal(h.page.pendingRemoval.id, book.id, 'the modal remains present during deletion');
  assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.pendingRemoval.id, book.id, 'back cannot dismiss an in-flight deletion');
  await h.page.confirmRemoveBook();
  h.page.requestRemoveBook(bookFixture('another'));
  await h.page.openBook(book);
  await h.page.openSettings();
  await h.page.pickAndImport();
  assert.equal(h.page.route, 'shelf');
  assert.equal(h.page.pendingRemoval.id, book.id);
  assert.deepEqual(h.removedBooks, [book.id]);
  gate.resolve();
  await pending;
  assert.equal(h.page.removingBook, false);
  assert.equal(h.page.pendingRemoval, null);
  assert.deepEqual(h.page.books, []);
});

// The real NativeReaderBridge receives every fragment so its message limit and
// JSON/event dispatch participate in this regression, as well as TOC assembly.
test('20,000 TOC items cross the actual bridge in 32-item batches and paginate by 100', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const toc = tocFixture(20000);
  h.page.bridge.postMessage(JSON.stringify(eventFor(h.page, 'opened', { sectionCount: toc.length })));
  assert.equal(h.page.readerLoading, false, 'small opened event clears the loading overlay before TOC transfer');
  for (let offset = 0; offset < toc.length; offset += 32) {
    const items = toc.slice(offset, offset + 32);
    const final = offset + items.length === toc.length;
    const message = JSON.stringify(eventFor(h.page, 'toc', { offset, total: toc.length, final, toc: items }));
    assert.ok(message.length < 1024 * 1024, 'each bridge event fits its native limit');
    h.page.bridge.postMessage(message);
    if (!final) {
      assert.equal(h.page.toc.length, 0, 'do not publish a partial directory');
      assert.equal(h.page.pendingToc.length, offset + items.length);
    }
  }
  await turn();
  assert.deepEqual(h.page.toc, toc);
  assert.equal(h.page.pendingToc.length, 0);
  assert.equal(h.page.tocPage, 0);
  const paginated = [];
  for (let page = 0; page < 200; page++) {
    h.page.tocPage = page;
    const visible = h.page.visibleToc();
    assert.equal(visible.length, 100);
    assert.equal(visible[0].index, page * 100);
    paginated.push(...visible);
  }
  assert.deepEqual(paginated, toc, 'all pages retain every directory entry in order');
  assert.equal(h.persistedTocs.length, 1);
  assert.equal(h.persistedTocs[0].chapters.length, 20000);
  assert.equal(h.persistedTocs[0].chapters[19999].href, 'txt:19999');
});

test('TOC rejects out-of-order/invalid batches and ignores old book or session events', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const toc = tocFixture(64);
  const first = eventFor(h.page, 'toc', { offset: 0, total: 64, final: false, toc: toc.slice(0, 32) });
  const last = eventFor(h.page, 'toc', { offset: 32, total: 64, final: true, toc: toc.slice(32) });
  await h.page.handleReaderEvent(first);
  for (const invalid of [
    { ...last, offset: 48 }, { ...last, total: 128 }, { ...last, total: 20001 },
    { ...last, toc: toc.slice(0, 33) }, { ...last, sessionId: 'expired' }, { ...last, bookId: 'different-book' }
  ]) {
    await h.page.handleReaderEvent(invalid);
    assert.deepEqual(h.page.pendingToc, toc.slice(0, 32));
    assert.deepEqual(h.page.toc, []);
    assert.equal(h.persistedTocs.length, 0);
  }
  assert.match(h.page.noticeText, /目录传输不完整/);
  await h.page.handleReaderEvent(last);
  assert.deepEqual(h.page.toc, toc);
  const oldSession = h.page.activeSessionId;
  await h.openReadyBook(bookFixture());
  assert.notEqual(h.page.activeSessionId, oldSession, 'reopening the same book creates a new session');
  await h.page.handleReaderEvent(first);
  assert.deepEqual(h.page.pendingToc, [], 'old session cannot initialize a new directory transfer');
  assert.deepEqual(h.page.toc, []);
  assert.equal(h.page.tocTotal, -1);
});

test('snapshot callback requires matching session/request and confirms only after the native flush', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  let settled = false;
  const pending = h.page.requestSnapshot(h.page.activeBook, h.page.activeSessionId).then(value => { settled = true; return value; });
  const command = h.commands[0];
  assert.equal(command.type, 'snapshot');
  assert.equal(h.page.snapshotResolvers.size, 1);
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', { ...command, type: 'snapshot', sessionId: 'expired', location: 'wrong-session' }));
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', { requestId: 'unknown', location: '' }));
  await turn();
  assert.equal(settled, false);
  assert.equal(h.page.activeBook.location, bookFixture().location);
  const gate = deferred();
  h.hooks.flush = () => gate.promise;
  h.page.bridge.postMessage(JSON.stringify(eventFor(h.page, 'snapshot', {
    requestId: command.requestId, location: 'epubcfi(/6/4!/4/2/1:88)', fraction: 0.75, label: '确认的位置'
  })));
  await turn();
  assert.equal(h.page.activeBook.location, 'epubcfi(/6/4!/4/2/1:88)');
  assert.equal(settled, false, 'receiving a Web event alone is not the persistence acknowledgement');
  gate.resolve();
  assert.equal(await pending, true);
  assert.equal(h.page.snapshotResolvers.size, 0);
  assert.equal(h.timers.size, 0);
  assert.deepEqual(h.calls.filter(call => call[0] === 'remember').at(-1).slice(1),
    ['book-a', 'epubcfi(/6/4!/4/2/1:88)', 0.75, '确认的位置']);
});

test('adding a bookmark waits for a confirmed snapshot and reads the newly confirmed position', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const pending = h.page.toggleBookmark();
  const request = h.commands[0];
  assert.equal(request.type, 'snapshot');
  assert.equal(h.savedBookmarks.length, 0);
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', {
    requestId: request.requestId, location: 'epubcfi(/6/8!/4/2/1:123)', fraction: 0.82, label: '新页'
  }));
  await pending;
  assert.equal(h.savedBookmarks.length, 1);
  assert.equal(h.savedBookmarks[0].location, 'epubcfi(/6/8!/4/2/1:123)');
  assert.equal(h.savedBookmarks[0].progress, 0.82);
  assert.equal(h.savedBookmarks[0].label, '新页');
  const operations = h.calls.map(call => call[0]);
  assert.ok(operations.indexOf('flush') < operations.indexOf('addBookmark'));
  assert.equal(h.page.panel, 'bookmarks');
  assert.equal(h.toasts.length, 1);
  assert.equal(h.timers.size, 0);
});

test('closing cancels a pending bookmark and concurrent close does not start another snapshot', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const bookmarking = h.page.toggleBookmark();
  const closing = h.page.closeReader();
  await h.page.closeReader();
  const requests = h.commands.filter(command => command.type === 'snapshot');
  assert.equal(requests.length, 2, 'one bookmark snapshot and one close snapshot');
  assert.equal(h.page.closingReader, true);
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', {
    requestId: requests[1].requestId, location: 'epubcfi(/6/8!/4/2/1:7)', fraction: 0.8, label: '关闭位置'
  }));
  await Promise.all([closing, bookmarking]);
  assert.equal(h.savedBookmarks.length, 0, 'close may release the waiter but must not save a bookmark for the departed reader');
  assert.equal(h.commands.filter(command => command.type === 'close').length, 1);
  assert.equal(h.page.activeBook, null);
  assert.equal(h.page.activeSessionId, '');
  assert.equal(h.page.route, 'shelf');
  assert.equal(h.page.closingReader, false);
  assert.equal(h.page.snapshotResolvers.size, 0);
  assert.equal(h.timers.size, 0);
});

test('replacing a reader, including reopening the same book, cannot save its pending old bookmark', async () => {
  for (const replacementId of ['book-b', 'book-a']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture());
    const oldEvent = eventFor(h.page, 'snapshot', { location: 'old-confirmation', fraction: 0.5, label: '旧页' });
    const bookmarking = h.page.toggleBookmark();
    oldEvent.requestId = h.commands[0].requestId;
    await h.openReadyBook(bookFixture(replacementId));
    const replacementSession = h.page.activeSessionId;
    await h.page.handleReaderEvent(oldEvent);
    assert.equal(h.page.activeSessionId, replacementSession);
    assert.equal(h.page.activeBook.location, bookFixture(replacementId).location);
    assert.equal(h.savedBookmarks.length, 0);
    h.expireTimers();
    await bookmarking;
    assert.equal(h.savedBookmarks.length, 0);
    assert.equal(h.page.activeBook.id, replacementId);
    assert.equal(h.page.snapshotResolvers.size, 0);
  }
});

test('snapshot timeout and failed Web transport return false and never create a bookmark', async () => {
  const timeout = createHarness();
  await timeout.openReadyBook(bookFixture());
  const snapshot = timeout.page.requestSnapshot(timeout.page.activeBook, timeout.page.activeSessionId);
  timeout.expireTimers();
  assert.equal(await snapshot, false);
  assert.equal(timeout.page.snapshotResolvers.size, 0);
  const bookmarking = timeout.page.toggleBookmark();
  timeout.expireTimers();
  await bookmarking;
  assert.equal(timeout.savedBookmarks.length, 0);
  assert.match(timeout.page.noticeText, /尚未确认当前阅读位置/);
  const unavailable = createHarness();
  await unavailable.openReadyBook(bookFixture());
  unavailable.hooks.command = () => { throw new Error('renderer unavailable'); };
  assert.equal(await unavailable.page.requestSnapshot(unavailable.page.activeBook, unavailable.page.activeSessionId), false);
  await unavailable.page.toggleBookmark();
  assert.equal(unavailable.savedBookmarks.length, 0);
  assert.equal(unavailable.page.snapshotResolvers.size, 0);
  assert.equal(unavailable.timers.size, 0);
});

test('empty snapshot acknowledgement preserves the last valid position', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  const pending = h.page.requestSnapshot(h.page.activeBook, h.page.activeSessionId);
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', {
    requestId: h.commands[0].requestId, location: '', fraction: 0, label: ''
  }));
  assert.equal(await pending, true);
  assert.equal(h.page.activeBook.location, bookFixture().location);
  assert.equal(h.calls.some(call => call[0] === 'remember'), false);
  assert.equal(h.page.snapshotResolvers.size, 0);
  assert.equal(h.timers.size, 0);
});

test('boot probes tolerate a late controller/bridge and start a session only once', async () => {
  for (const doubleJSON of [false, true]) {
    const h = createHarness();
    await h.page.openBook(bookFixture('boot', 'txt'));
    const sessionId = h.page.activeSessionId;
    assert.deepEqual([...h.timers.values()].map(t => t.delay).sort((a, b) => a - b), [250, 15000]);
    h.hooks.doubleJSON = doubleJSON;
    h.hooks.probe = () => { throw new Error('controller not attached'); };
    assert.equal(h.fireTimers(250), 1);
    await turn();
    assert.equal(h.page.readerError, '');
    assert.equal(h.commands.length, 0);
    h.hooks.probe = () => ({ phase: 'bridge-pending' });
    h.fireTimers(250);
    await turn();
    assert.equal(h.page.engineReady, false);
    await h.page.handleReaderEvent({ type: 'ready', requestId: 'old-session' });
    await h.page.handleReaderEvent({ type: 'ready' });
    assert.equal(h.commands.length, 0, 'unscoped or obsolete ready event cannot start a book');
    h.hooks.probe = requestId => {
      void h.page.handleReaderEvent({ type: 'ready', requestId });
      return { phase: 'ready' };
    };
    h.fireTimers(250);
    await turn();
    assert.equal(h.page.engineReady, true);
    assert.equal(h.commands.filter(c => c.type === 'begin').length, 1, 'ready callback and probe result cannot duplicate begin');
    assert.equal(h.commands[0].sessionId, sessionId);
    assert.equal(h.page.readerLoading, true, 'handshake alone does not remove the opening overlay');
    assert.deepEqual([...h.timers.values()].map(t => t.delay), [30000]);
    await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
    assert.equal(h.page.readerLoading, false);
    assert.equal(h.timers.size, 0);
  }
});

test('missing bootstrap/module or a hung JS probe reaches a bounded error and closes promptly', async () => {
  for (const hung of [false, true]) {
    const h = createHarness();
    await h.page.openBook(bookFixture());
    const sessionId = h.page.activeSessionId;
    const blocked = deferred();
    h.hooks.probe = () => hung ? blocked.promise : { phase: 'loading' };
    h.fireTimers(250);
    await turn();
    assert.equal(h.fireTimers(15000), 1);
    assert.equal(h.page.readerLoading, false);
    assert.match(h.page.readerError, /阅读页面未能启动/);
    assert.equal(h.timers.size, 0);
    blocked.resolve({ phase: 'ready' });
    await turn();
    await h.page.handleReaderEvent({ type: 'ready', requestId: sessionId });
    assert.equal(h.commands.length, 0, 'a late probe or ready cannot restart a failed session');
    await h.page.closeReader();
    assert.equal(h.page.route, 'shelf');
    assert.equal(h.commands.some(c => c.type === 'snapshot'), false);
    assert.equal(h.timers.size, 0);
  }
});

test('bootstrap dependency failure reports an error immediately', async () => {
  const h = createHarness();
  await h.page.openBook(bookFixture());
  h.hooks.probe = () => ({ phase: 'error', message: 'Module MIME rejected' });
  await h.page.probeReaderStartup(h.page.activeSessionId);
  assert.match(h.page.readerError, /阅读资源加载失败/);
  assert.equal(h.page.readerLoading, false);
  assert.equal(h.timers.size, 0);
});

test('open command rejection and stalled book/chapter loading cannot leave a spinner running', async () => {
  for (const mode of ['rejected', 'hung-command', 'hung-manifest', 'hung-chapter', 'no-opened']) {
    const h = createHarness();
    await h.page.openBook(bookFixture('stalled', 'txt'));
    h.hooks.ready = true;
    const gate = deferred();
    if (mode === 'rejected') h.hooks.command = () => 'error';
    if (mode === 'hung-command') h.hooks.runJavaScript = script => script.includes('ReaderBoot')
      ? JSON.stringify({ phase: 'ready' }) : gate.promise;
    if (mode === 'hung-manifest') h.hooks.manifest = () => gate.promise;
    const probing = h.page.probeReaderStartup(h.page.activeSessionId);
    await turn();
    if (mode === 'hung-chapter') {
      h.hooks.chapter = () => gate.promise;
      void h.page.handleReaderEvent(eventFor(h.page, 'chapterRequest', { index: 0, requestId: 'chapter-1' }));
    }
    if (mode === 'rejected') assert.match(h.page.readerError, /未接受命令/);
    else {
      assert.equal(h.fireTimers(30000), 1);
      assert.match(h.page.readerError, /打开超时/);
    }
    assert.equal(h.page.readerLoading, false);
    assert.equal(h.timers.size, 0);
    const count = h.commands.length;
    gate.resolve(mode === 'hung-manifest' ? { title: 'late', chapters: [] } : 'accepted');
    await probing;
    await turn();
    await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
    assert.equal(h.page.readerLoading, false);
    assert.notEqual(h.page.readerError, '', 'late success cannot erase the visible failure');
    assert.equal(h.commands.length, count, 'late chapter/manifest read cannot emit new commands');
  }
});

test('retry creates a new session, resets failed TOC and ignores old asynchronous results', async () => {
  const h = createHarness();
  await h.page.openBook(bookFixture('retry', 'txt'));
  const oldSession = h.page.activeSessionId;
  const gate = deferred();
  h.hooks.probe = () => gate.promise;
  const oldProbe = h.page.probeReaderStartup(oldSession);
  h.page.failReader('first failure');
  h.page.pendingToc = tocFixture(32);
  h.page.toc = tocFixture(64);
  h.page.tocTotal = 64;
  let refreshes = 0;
  h.hooks.onRefresh = () => refreshes++;
  await h.page.retryReader();
  assert.equal(refreshes, 1);
  assert.notEqual(h.page.activeSessionId, oldSession);
  assert.equal(h.page.readerError, '');
  assert.equal(h.page.readerLoading, true);
  assert.deepEqual(h.page.toc, []);
  assert.deepEqual(h.page.pendingToc, []);
  assert.equal(h.page.tocTotal, -1);
  gate.resolve({ phase: 'ready' });
  await oldProbe;
  await h.page.handleReaderEvent({ type: 'ready', requestId: oldSession });
  assert.equal(h.commands.length, 0);
  h.hooks.probe = () => ({ phase: 'ready' });
  h.fireTimers(250);
  await turn();
  assert.equal(h.commands.filter(c => c.type === 'begin').length, 1);
  assert.equal(h.commands[0].sessionId, h.page.activeSessionId);
  await h.page.handleReaderEvent(eventFor(h.page, 'opened', { sessionId: oldSession }));
  assert.equal(h.page.readerLoading, true);
  await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  assert.equal(h.page.readerLoading, false);
  assert.equal(h.timers.size, 0);
});

test('late EPUB chunk acknowledgement cannot replace the retry startup deadline or status', async () => {
  const h = createHarness();
  await h.page.openBook(bookFixture('late-epub'));
  const oldSession = h.page.activeSessionId;
  const gate = deferred();
  h.hooks.runJavaScript = script => {
    if (script.includes('ReaderBoot')) return JSON.stringify({ phase: 'ready' });
    const message = JSON.parse(/window\.Reader\.command\((.*)\) :/.exec(script)[1]);
    h.commands.push(message);
    return message.type === 'chunk' ? gate.promise : JSON.stringify('accepted');
  };
  const oldProbe = h.page.probeReaderStartup(oldSession);
  await turn();
  assert.equal(h.commands.at(-1).type, 'chunk');
  h.page.failReader('old open timed out');
  await h.page.retryReader();
  const newSession = h.page.activeSessionId;
  const newStatus = h.page.statusText;
  const deadline = h.page.readerDeadlineTimer;
  h.hooks.runJavaScript = null;
  gate.resolve(JSON.stringify('accepted'));
  await oldProbe;
  assert.equal(h.page.activeSessionId, newSession);
  assert.equal(h.page.statusText, newStatus);
  assert.equal(h.page.readerDeadlineTimer, deadline);
  h.page.armReaderDeadline(oldSession, 30000, 'obsolete timeout');
  assert.equal(h.page.readerDeadlineTimer, deadline, 'even an accidental old deadline cannot clear the new one');
  assert.equal(h.commands.some(c => c.type === 'end'), false);
  assert.equal(h.fireTimers(15000), 1);
  assert.match(h.page.readerError, /阅读页面未能启动/);
  assert.equal(h.page.readerLoading, false);
});

test('retry cannot handshake the old document before the single new navigation commits', async () => {
  const h = createHarness();
  await h.page.openBook(bookFixture('document-retry', 'txt'));
  const oldUrl = h.page.readerInitialUrl;
  h.page.failReader('old document error');
  await h.page.retryReader();
  const newUrl = assetsModule.exports.readerPageUrlForSession(h.page.activeSessionId);
  assert.deepEqual(h.calls.filter(c => c[0] === 'loadUrl'), [['loadUrl', newUrl]]);
  assert.equal(h.page.readerInitialUrl, oldUrl, 'retry never also changes Web src to cause duplicate navigation');
  h.hooks.probe = () => ({ phase: 'stale-document' });
  h.page.onReaderResourceError(oldUrl, true);
  h.page.onReaderResourceError(assetsModule.exports.READER_ORIGIN + '/reader/reader.js', false);
  h.fireTimers(250);
  await turn();
  assert.equal(h.page.readerError, '');
  assert.equal(h.page.engineReady, false);
  assert.equal(h.commands.length, 0);
  assert.equal([...h.timers.values()].filter(t => t.delay === 15000).length, 1);
  h.hooks.probe = () => ({ phase: 'ready' });
  h.fireTimers(250);
  await turn();
  assert.equal(h.commands.filter(c => c.type === 'begin').length, 1);
  await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  assert.equal(h.timers.size, 0);
  h.page.onReaderResourceError(newUrl, true);
  assert.match(h.page.readerError, /阅读页面加载失败/);
});

test('refresh failure remains recoverable and a dead Web process cannot block returning to shelf', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture());
  h.page.failReader('render process exited');
  h.hooks.onRefresh = () => { throw new Error('controller unavailable'); };
  await h.page.retryReader();
  assert.match(h.page.readerError, /无法重新加载/);
  assert.equal(h.timers.size, 0);
  h.hooks.runJavaScript = () => new Promise(() => {});
  await h.page.closeReader();
  assert.equal(h.page.route, 'shelf');
  assert.equal(h.page.activeSessionId, '');
  assert.equal(h.timers.size, 0);
});
