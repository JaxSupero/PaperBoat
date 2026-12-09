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

function createHarness() {
  const calls = [];
  const commands = [];
  const savedBookmarks = [];
  const persistedTocs = [];
  const toasts = [];
  const timers = new Map();
  const hooks = { ready: false, onRefresh: null };
  let timerNumber = 0;
  const store = {
    async hasBookFile() { return true; },
    async getTxtManifest(bookId) {
      return hooks.manifest ? hooks.manifest(bookId) : { title: '测试文本', chapters: [{ index: 0, title: '第一章', href: 'txt:0' }] };
    },
    async readBookBase64Chunk(...args) {
      return hooks.chunk ? hooks.chunk(...args) : { base64: Buffer.alloc(128).toString('base64'), length: 128 };
    },
    async readTxtChapter(...args) { return hooks.chapter ? hooks.chapter(...args) : '第一章\n正文'; },
    async listBooks() { calls.push(['listBooks']); return []; },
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
    remember(...args) { calls.push(['remember', ...args]); },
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
    '@kit.CoreFileKit': { picker: {} },
    '@kit.ArkWeb': { webview: { WebviewController: HostWebviewController } },
    '@kit.ArkUI': { promptAction: { showToast(value) { toasts.push(clone(value)); calls.push(['toast']); } } },
    '../model/ReaderModels': modelModule.exports,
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
    (callback, delay) => { const id = ++timerNumber; timers.set(id, { callback, delay }); return id; },
    id => timers.delete(id),
    () => ({})
  );
  const page = new module.exports.Index();
  for (const name of ['handleReaderEvent', 'acceptTocBatch', 'visibleToc', 'requestSnapshot', 'toggleBookmark', 'closeReader']) {
    assert.equal(typeof page[name], 'function', 'execute actual page method ' + name);
  }
  return { page, runtime, calls, commands, savedBookmarks, persistedTocs, toasts, timers, hooks,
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
