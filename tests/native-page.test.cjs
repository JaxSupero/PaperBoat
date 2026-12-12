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
const annotationPath = path.join(sourceRoot, 'model/AnnotationModels.ets');
const annotationModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(annotationPath, 'utf8'), annotationPath))(annotationModule, annotationModule.exports);
const noteTransferPath = path.join(sourceRoot, 'data/NoteTransfer.ets');
const noteTransferModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(noteTransferPath, 'utf8'), noteTransferPath))(name => {
  assert.equal(name, '../model/AnnotationModels'); return annotationModule.exports;
}, noteTransferModule, noteTransferModule.exports);
const annotationPreferencesPath = path.join(sourceRoot, 'model/AnnotationPreferences.ets');
const annotationPreferencesModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(annotationPreferencesPath, 'utf8'), annotationPreferencesPath))(annotationPreferencesModule, annotationPreferencesModule.exports);
const annotationDefaultsPath = path.join(sourceRoot, 'data/AnnotationDefaults.ets');
const annotationDefaultsModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(annotationDefaultsPath, 'utf8'), annotationDefaultsPath))(name => {
  if (name === '../model/AnnotationModels') return annotationModule.exports;
  assert.equal(name, '../model/AnnotationPreferences'); return annotationPreferencesModule.exports;
}, annotationDefaultsModule, annotationDefaultsModule.exports);
const notesViewPath = path.join(sourceRoot, 'model/NotesViewModels.ets');
const notesViewModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(notesViewPath, 'utf8'), notesViewPath))(notesViewModule, notesViewModule.exports);
const notesLibraryPath = path.join(sourceRoot, 'data/NotesLibrary.ets');
const notesLibraryModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(notesLibraryPath, 'utf8'), notesLibraryPath))(name => {
  if (name === '../model/AnnotationModels') return annotationModule.exports;
  if (name === '../model/ReaderModels') return modelModule.exports;
  assert.equal(name, '../model/NotesViewModels'); return notesViewModule.exports;
}, notesLibraryModule, notesLibraryModule.exports);
const notesExportPath = path.join(sourceRoot, 'data/NotesExport.ets');
const notesExportModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(notesExportPath, 'utf8'), notesExportPath))(name => {
  if (name === '../model/ReaderModels') return modelModule.exports;
  if (name === '../model/NotesViewModels') return notesViewModule.exports;
  assert.equal(name, './NotesLibrary'); return notesLibraryModule.exports;
}, notesExportModule, notesExportModule.exports);
const notesSourcePath = path.join(sourceRoot, 'data/NotesListDataSource.ets');
const notesSourceModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(notesSourcePath, 'utf8'), notesSourcePath))(notesSourceModule, notesSourceModule.exports);
const notesSelectionPath = path.join(sourceRoot, 'data/NotesSelection.ets');
const notesSelectionModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(notesSelectionPath, 'utf8'), notesSelectionPath))(name => {
  assert.equal(name, '../model/NotesViewModels'); return notesViewModule.exports;
}, notesSelectionModule, notesSelectionModule.exports);
const globalNotesModelPath = path.join(sourceRoot, 'model/GlobalNotesModels.ets');
const globalNotesModelModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(globalNotesModelPath, 'utf8'), globalNotesModelPath))(globalNotesModelModule, globalNotesModelModule.exports);
const globalNotesSourcePath = path.join(sourceRoot, 'data/GlobalNotesDataSource.ets');
const globalNotesSourceModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(globalNotesSourcePath, 'utf8'), globalNotesSourcePath))(globalNotesSourceModule, globalNotesSourceModule.exports);
const librarySearchModelPath = path.join(sourceRoot, 'model/LibrarySearchModels.ets');
const librarySearchModelModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(librarySearchModelPath, 'utf8'), librarySearchModelPath))(name => {
  assert.ok(name === './ReaderModels' || name === '../model/ReaderModels', 'unexpected library search model dependency ' + name);
  return modelModule.exports;
}, librarySearchModelModule, librarySearchModelModule.exports);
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
    location: 'epubcfi(/6/2!/4/2/1:1)', chapterLabel: '原位置', encoding: '', manifestPath: '', fileMd5: '0123456789abcdef0123456789abcdef' };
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
  const savedAnnotations = [];
  const persistedTocs = [];
  const toasts = [];
  const pasteboardWrites = [];
  const timers = new Map();
  const savedShelfSettings = [];
  const importedUris = [];
  const removedBooks = [];
  const hooks = { ready: false, onRefresh: null, books: [], groups: [], assignments: [] };
  let timerNumber = 0;
  let now = 0;
  const store = {
    async loadSettings() { return clone(modelModule.exports.defaultReaderSettings()); },
    async loadReadingStats() {
      calls.push(['loadReadingStats']);
      if (hooks.loadReadingStats) return hooks.loadReadingStats();
      return clone(hooks.readingStats ?? modelModule.exports.defaultReadingStats());
    },
    async loadShelfSettings() {
      const value = hooks.shelfSettings ?? shelfModule.exports.defaultShelfSettings();
      return { sort: value.sort, format: value.format, status: value.status, group: value.group ?? 'all' };
    },
    async saveShelfSettings(value) {
      savedShelfSettings.push(clone(value));
      if (hooks.saveShelfSettings) await hooks.saveShelfSettings(value);
      hooks.shelfSettings = clone(value);
    },
    async loadAnnotationPreferences() {
      calls.push(['loadAnnotationPreferences']);
      if (hooks.loadAnnotationPreferences) return hooks.loadAnnotationPreferences();
      return annotationDefaultsModule.exports.normalizeAnnotationPreferences(hooks.annotationPreferences ?? {});
    },
    async saveAnnotationPreferences(preferences) {
      calls.push(['saveAnnotationPreferences', clone(preferences)]);
      if (hooks.saveAnnotationPreferences) await hooks.saveAnnotationPreferences(preferences);
      hooks.annotationPreferences = clone(preferences);
    },
    async loadNotesViewPreferences() {
      calls.push(['loadNotesViewPreferences']);
      if (hooks.loadNotesViewPreferences) return hooks.loadNotesViewPreferences();
      return clone(notesLibraryModule.exports.normalizeNotesViewPreferences(hooks.notesViewPreferences ?? notesLibraryModule.exports.defaultNotesViewPreferences()));
    },
    async loadNotesExportPreferences() {
      calls.push(['loadNotesExportPreferences']);
      if (hooks.loadNotesExportPreferences) return hooks.loadNotesExportPreferences();
      return clone(notesExportModule.exports.normalizeNotesExportPreferences(hooks.notesExportPreferences ?? notesExportModule.exports.defaultNotesExportPreferences()));
    },
    async saveNotesExportPreferences(preferences) {
      calls.push(['saveNotesExportPreferences', clone(preferences)]);
      if (hooks.saveNotesExportPreferences) await hooks.saveNotesExportPreferences(preferences);
      hooks.notesExportPreferences = clone(preferences);
    },
    async saveNotesViewPreferences(preferences) {
      calls.push(['saveNotesViewPreferences', clone(preferences)]);
      if (hooks.saveNotesViewPreferences) await hooks.saveNotesViewPreferences(preferences);
      hooks.notesViewPreferences = clone(preferences);
    },
    async listShelfGroups() {
      calls.push(['listShelfGroups']);
      if (hooks.listShelfGroups) return clone(await hooks.listShelfGroups());
      return clone(hooks.groups);
    },
    async listShelfBookGroups() {
      calls.push(['listShelfBookGroups']);
      if (hooks.listShelfBookGroups) return clone(await hooks.listShelfBookGroups());
      return clone(hooks.assignments);
    },
    async createShelfGroup(name) {
      calls.push(['createShelfGroup', name]);
      if (hooks.createShelfGroup) return clone(await hooks.createShelfGroup(name));
      const normalized = String(name).trim();
      const group = { id: 'group-' + (hooks.groups.length + 1).toString(), name: normalized, createdAt: hooks.groups.length + 1 };
      hooks.groups.push(group);
      return clone(group);
    },
    async renameShelfGroup(groupId, name) {
      calls.push(['renameShelfGroup', groupId, name]);
      if (hooks.renameShelfGroup) return hooks.renameShelfGroup(groupId, name);
      const group = hooks.groups.find(item => item.id === groupId);
      if (!group) throw new Error('分组不存在');
      group.name = String(name).trim();
    },
    async deleteShelfGroup(groupId) {
      calls.push(['deleteShelfGroup', groupId]);
      if (hooks.deleteShelfGroup) return hooks.deleteShelfGroup(groupId);
      const index = hooks.groups.findIndex(item => item.id === groupId);
      if (index < 0) throw new Error('分组不存在');
      hooks.groups.splice(index, 1);
      hooks.assignments = hooks.assignments.filter(item => item.groupId !== groupId);
    },
    async setBookShelfGroup(bookId, groupId) {
      calls.push(['setBookShelfGroup', bookId, groupId]);
      if (hooks.setBookShelfGroup) return hooks.setBookShelfGroup(bookId, groupId);
      hooks.assignments = hooks.assignments.filter(item => item.bookId !== bookId);
      if (groupId.length > 0) hooks.assignments.push({ bookId, groupId });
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
    async getBookWithFingerprint(bookId) {
      calls.push(['getBookWithFingerprint', bookId]);
      if (hooks.getBookWithFingerprint) return hooks.getBookWithFingerprint(bookId);
      return clone(hooks.books.find(book => book.id === bookId) ?? page.activeBook ?? bookFixture(bookId));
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
    async searchLibrary(query) {
      calls.push(['searchLibrary', query]);
      if (hooks.searchLibrary) return clone(await hooks.searchLibrary(query));
      return clone(hooks.librarySearchResults ?? { books: [], noteGroups: [] });
    },
    async listNotesBooks() {
      calls.push(['listNotesBooks']);
      if (hooks.listNotesBooks) return clone(await hooks.listNotesBooks());
      return hooks.books.map(book => ({ book: clone(book), numberOfNotes:
        savedAnnotations.filter(item => item.bookId === book.id).length + savedBookmarks.filter(item => item.bookId === book.id).length }))
        .filter(item => item.numberOfNotes > 0).sort((left, right) => right.numberOfNotes - left.numberOfNotes || left.book.id.localeCompare(right.book.id));
    },
    async loadNotesBook(bookId) {
      calls.push(['loadNotesBook', bookId]);
      if (hooks.loadNotesBook) return clone(await hooks.loadNotesBook(bookId));
      const book = hooks.books.find(item => item.id === bookId);
      if (!book) throw new Error('这本书已从书架移除');
      return { book: clone(book), annotations: savedAnnotations.filter(item => item.bookId === bookId).map(clone),
        bookmarks: savedBookmarks.filter(item => item.bookId === bookId).map(clone) };
    },
    async replaceChapters(bookId, chapters) { persistedTocs.push({ bookId, chapters: clone(chapters) }); },
    async addBookmark(...args) {
      calls.push(['addBookmark', ...args]);
      const [bookId, location, label, progress, excerpt] = args;
      const item = { id: crypto.randomUUID(), bookId, location, label, progress, excerpt, createdAt: 1 };
      if (hooks.addBookmark) await hooks.addBookmark(item);
      savedBookmarks.push(item);
      return item;
    },
    async getBookmarks(bookId) {
      calls.push(['getBookmarks', bookId]);
      if (hooks.getBookmarks) return hooks.getBookmarks(bookId);
      return savedBookmarks.filter(item => item.bookId === bookId);
    },
    async removeBookmark(id) {
      calls.push(['removeBookmark', id]);
      if (hooks.removeBookmark) await hooks.removeBookmark(id);
      const index = savedBookmarks.findIndex(item => item.id === id);
      if (index >= 0) savedBookmarks.splice(index, 1);
    },
    async getAnnotations(bookId) {
      calls.push(['getAnnotations', bookId]);
      if (hooks.getAnnotations) return hooks.getAnnotations(bookId);
      return savedAnnotations.filter(item => item.bookId === bookId).map(clone);
    },
    async updateMetadata(bookId, title, author) {
      calls.push(['updateMetadata', bookId, title, author]);
      if (hooks.updateMetadata) await hooks.updateMetadata(bookId, title, author);
      const book = hooks.books.find(item => item.id === bookId);
      if (book) { if (title) book.title = title; book.author = author; }
    },
    async importAnnotations(bookId, items) {
      calls.push(['importAnnotations', bookId, clone(items)]);
      const inserted = hooks.importAnnotations ? await hooks.importAnnotations(bookId, items) : items;
      savedAnnotations.push(...clone(inserted));
      return clone(inserted);
    },
    async saveAnnotation(annotation) {
      calls.push(['saveAnnotation', annotation.id]);
      if (hooks.saveAnnotation) await hooks.saveAnnotation(annotation);
      const saved = clone(annotation);
      const index = savedAnnotations.findIndex(item => item.id === saved.id);
      if (index >= 0) savedAnnotations[index] = saved;
      else savedAnnotations.push(saved);
      return clone(saved);
    },
    async removeAnnotations(ids) {
      calls.push(['removeAnnotations', ids.slice()]);
      if (hooks.removeAnnotations) await hooks.removeAnnotations(ids);
      for (const id of ids) {
        const index = savedAnnotations.findIndex(item => item.id === id);
        if (index >= 0) savedAnnotations.splice(index, 1);
      }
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
    requestFocus() { calls.push(['requestFocus']); }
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
      const result = await vm.runInNewContext(script, { window: { Reader: { command(message) {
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
    '@kit.ArkTS': { util: { generateRandomUUID() { return crypto.randomUUID(); }, TextEncoder: class {
      encodeInto(value) { return new TextEncoder().encode(value); }
    } } },
    '@kit.CoreFileKit': { picker: { DocumentViewPicker: class {
      constructor(context) { calls.push(['picker', context]); }
      async select(options) { calls.push(['select', clone(options)]); return hooks.select ? hooks.select(options) : []; }
      async save(options) { calls.push(['pickerSave', clone(options)]); return hooks.pickerSave ? hooks.pickerSave(options) : []; }
    } }, fileIo: {
      OpenMode: { WRITE_ONLY: 1, CREATE: 64, TRUNC: 512 },
      async stat(uri) { return { size: Buffer.byteLength(hooks.noteFiles?.[uri] ?? '', 'utf8') }; },
      async readText(uri) { return hooks.noteFiles?.[uri] ?? ''; },
      async open(uri, mode) { calls.push(['fileOpen', uri, mode]); return { fd: uri }; },
      async write(fd, data) {
        const bytes = Buffer.from(data);
        const count = hooks.fileWrite ? await hooks.fileWrite(fd, bytes) : bytes.length;
        calls.push(['fileWrite', fd, bytes.subarray(0, Math.max(0, count))]);
        return count;
      },
      async close(file) { calls.push(['fileClose', file.fd]); }
    } },
    '@kit.ArkWeb': { webview: { WebviewController: HostWebviewController } },
    '@kit.ArkUI': { promptAction: { showToast(value) { toasts.push(clone(value)); calls.push(['toast']); } } },
    '@kit.BasicServicesKit': { pasteboard: {
      MIMETYPE_TEXT_PLAIN: 'text/plain', ShareOption: { LOCALDEVICE: 1 },
      createData(_mimeType, value) {
        const property = {};
        return { value, getProperty() { return property; }, setProperty(next) { Object.assign(property, next); } };
      },
      getSystemPasteboard() { return { async setData(data) { pasteboardWrites.push(data); calls.push(['pasteboardWrite']);
        if (hooks.pasteboardSet) await hooks.pasteboardSet(data); } }; }
    } },
    '../model/ReaderModels': modelModule.exports,
    '../model/AnnotationModels': annotationModule.exports,
    '../model/AnnotationPreferences': annotationPreferencesModule.exports,
    '../data/AnnotationDefaults': annotationDefaultsModule.exports,
     '../data/ShelfLibrary': shelfModule.exports,
     '../data/NoteTransfer': noteTransferModule.exports,
    '../data/ReaderStore': {},
    '../data/NotesLibrary': notesLibraryModule.exports,
    '../data/NotesExport': notesExportModule.exports,
    '../data/NotesExportEncoding': { encodeNotesExport(raw, gbk) {
      if (hooks.encodeNotesExport) return hooks.encodeNotesExport(raw, gbk);
      return new TextEncoder().encode(raw);
    } },
    '../data/NotesSelection': notesSelectionModule.exports,
    '../data/NotesListDataSource': notesSourceModule.exports,
    '../model/NotesViewModels': notesViewModule.exports,
    '../model/GlobalNotesModels': globalNotesModelModule.exports,
    '../model/LibrarySearchModels': librarySearchModelModule.exports,
    '../data/GlobalNotesDataSource': globalNotesSourceModule.exports,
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
  page.getUIContext = () => ({ getPromptAction: () => kits['@kit.ArkUI'].promptAction });
  for (const name of ['handleReaderEvent', 'acceptTocBatch', 'visibleToc', 'requestSnapshot', 'toggleBookmark', 'closeReader']) {
    assert.equal(typeof page[name], 'function', 'execute actual page method ' + name);
  }
  return { page, runtime, calls, commands, savedBookmarks, savedAnnotations, persistedTocs, toasts, pasteboardWrites, timers, hooks,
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

function annotationFixture(bookId = 'book-a', id = 'note-1') {
  return { id, bookId, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '选中文本', chapter: '第一章',
    kind: 'highlight', color: '#66ccff', note: '原想法', createdAt: 1700000000000, updatedAt: 1700000001000, progress: 0.2 };
}
function selectionEvent(page, data = {}) {
  return eventFor(page, 'selection', { selectionId: 'selection-1', location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)',
    text: '选中文本', chapter: '第一章', progress: 0.2, bounds: { left: 0.1, top: 0.2, right: 0.8, bottom: 0.3 }, ...data });
}
function notesFixture(book) {
  return { version: 1, book: { fileMd5: '', title: book.title, author: book.author, fileSize: book.size, fileName: 'book.epub' },
    notes: [{ cfi: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', chapter: '第一章', type: 'underline', color: '#FF0000', content: '选中文本',
      readerNote: '导入想法', createTime: '2026-01-01T00:00:00Z', updateTime: '2026-01-02T00:00:00Z' }] };
}

test('opening independent library search clears prior state without running an empty query and respects home navigation guards', async () => {
  const h = createHarness(); h.page.isLoading = false;
  h.page.librarySearchDraft = 'old'; h.page.librarySearchQuery = 'old';
  h.page.librarySearchResults = { books: [bookFixture('old')], noteGroups: [] };
  h.page.librarySearchError = 'old failure'; h.page.librarySearchLoading = true;
  h.page.openLibrarySearch();
  assert.equal(h.page.route, 'librarySearch'); assert.equal(h.page.librarySearchDraft, '');
  assert.equal(h.page.librarySearchQuery, ''); assert.deepEqual(h.page.librarySearchResults, { books: [], noteGroups: [] });
  assert.equal(h.page.librarySearchLoading, false); assert.equal(h.page.librarySearchError, '');
  assert.equal(h.page.librarySearchActionReady(), false); assert.equal(h.timers.size, 0);
  await h.page.startLibrarySearch();
  assert.deepEqual(h.calls.filter(call => call[0] === 'searchLibrary'), [], 'empty query never reaches the store');
  for (const [field, value] of [['isLoading', true], ['importingBooks', true], ['removingBook', true], ['groupBusy', true], ['closingReader', true]]) {
    const blocked = createHarness(); blocked.page.isLoading = false; blocked.page[field] = value;
    blocked.page.openLibrarySearch(); assert.equal(blocked.page.route, 'shelf', field + ' blocks navigation');
  }
  h.page.route = 'settings'; h.page.openLibrarySearch(); assert.equal(h.page.route, 'settings', 'search opens from shelf only');
});

test('library search drafts debounce for 300 ms, trim whitespace, submit immediately and cap both input and submitted queries at 256 characters', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
  h.page.changeLibrarySearchDraft('  first  ');
  assert.equal(h.page.librarySearchLoading, true); assert.equal(h.page.librarySearchQuery, '');
  await h.advance(299); assert.equal(h.calls.some(call => call[0] === 'searchLibrary'), false);
  h.page.changeLibrarySearchDraft('  second  ');
  await h.advance(299); assert.equal(h.calls.some(call => call[0] === 'searchLibrary'), false, 'new draft cancels the former deadline');
  await h.advance(1);
  assert.deepEqual(h.calls.filter(call => call[0] === 'searchLibrary'), [['searchLibrary', 'second']]);
  assert.equal(h.page.librarySearchQuery, 'second'); assert.equal(h.page.librarySearchLoading, false);
  h.page.changeLibrarySearchDraft('submit now');
  assert.equal(h.timers.size, 1);
  await h.page.startLibrarySearch();
  assert.equal(h.calls.filter(call => call[0] === 'searchLibrary').at(-1)[1], 'submit now');
  assert.equal(h.timers.size, 0, 'submit clears the pending debounce rather than querying twice');
  await h.advance(300); assert.equal(h.calls.filter(call => call[0] === 'searchLibrary').length, 2);
  h.page.changeLibrarySearchDraft('x'.repeat(300)); assert.equal(h.page.librarySearchDraft, 'x'.repeat(256));
  await h.page.startLibrarySearch(); assert.equal(h.calls.filter(call => call[0] === 'searchLibrary').at(-1)[1], 'x'.repeat(256));
  h.page.librarySearchDraft = 'y'.repeat(300);
  await h.page.startLibrarySearch(); assert.equal(h.page.librarySearchQuery, 'y'.repeat(256), 'submit also bounds a programmatic oversized draft');
  h.page.changeLibrarySearchDraft('   \n\t');
  assert.equal(h.timers.size, 0); assert.equal(h.page.librarySearchLoading, false);
  assert.equal(h.page.librarySearchQuery, ''); assert.deepEqual(h.page.librarySearchResults, { books: [], noteGroups: [] });
});

test('late library search success or failure cannot replace a later query result or release its in-flight loading state', async () => {
  for (const oldFails of [false, true]) {
    const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
    const old = deferred(); const current = deferred();
    h.hooks.searchLibrary = query => query === 'old' ? old.promise : current.promise;
    h.page.changeLibrarySearchDraft('old'); const first = h.page.startLibrarySearch();
    const firstRequest = h.page.librarySearchRequestId;
    h.page.changeLibrarySearchDraft('new'); const second = h.page.startLibrarySearch();
    const secondRequest = h.page.librarySearchRequestId; assert.notEqual(secondRequest, firstRequest);
    if (oldFails) old.reject(new Error('former query failed'));
    else old.resolve({ books: [bookFixture('obsolete-book')], noteGroups: [] });
    await first;
    assert.equal(h.page.librarySearchQuery, 'new'); assert.equal(h.page.librarySearchRequestId, secondRequest);
    assert.equal(h.page.librarySearchLoading, true); assert.equal(h.page.librarySearchError, '');
    assert.deepEqual(h.page.librarySearchResults, { books: [], noteGroups: [] });
    const result = { books: [bookFixture('new-book')], noteGroups: [] };
    current.resolve(result); await second;
    assert.deepEqual(h.page.librarySearchResults, result); assert.equal(h.page.librarySearchResultId, secondRequest);
    assert.equal(h.page.librarySearchLoading, false); assert.equal(h.page.librarySearchRequestId, '');
  }
});

test('library search retains separate books and grouped notes for each empty or populated result section', async () => {
  const book = bookFixture('title-hit'); const noteBook = bookFixture('note-hit');
  const note = annotationFixture(noteBook.id, 'content-hit');
  const group = { book: noteBook, notes: [note] };
  for (const result of [{ books: [], noteGroups: [] }, { books: [book], noteGroups: [] },
    { books: [], noteGroups: [group] }, { books: [book], noteGroups: [group] }]) {
    const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
    h.hooks.librarySearchResults = result; h.page.changeLibrarySearchDraft('needle'); await h.page.startLibrarySearch();
    assert.deepEqual(h.page.librarySearchResults.books, result.books);
    assert.deepEqual(h.page.librarySearchResults.noteGroups, result.noteGroups);
    assert.equal(h.page.librarySearchQuery, 'needle'); assert.equal(h.page.librarySearchLoading, false);
    assert.equal(h.page.librarySearchError, ''); assert.equal(h.page.librarySearchActionReady(), true);
    assert.deepEqual(h.page.globalNotesBooks, [], 'search results do not fill the separate global cards controller');
    assert.deepEqual(h.page.annotations, [], 'result projections never become the renderer restore collection');
  }
});

test('search note and bookmark results open the current book and exact CFI in EPUB and TXT, then close back to the unchanged search results', async () => {
  for (const format of ['epub', 'txt']) for (const kind of ['highlight', 'bookmark']) {
    const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
    const book = bookFixture('search-' + format + '-' + kind, format); h.hooks.books = [book];
    const note = { ...annotationFixture(book.id, 'shared-id'), kind,
      location: 'epubcfi(/6/14!/4/6,/1:9,/1:22)', text: kind + '命中', note: kind === 'bookmark' ? '' : '想法' };
    const group = { book, notes: [note] };
    const result = { books: [bookFixture('another-title-hit')], noteGroups: [group] };
    h.hooks.librarySearchResults = result;
    h.page.changeLibrarySearchDraft('  shared query  '); await h.page.startLibrarySearch();
    const resultId = h.page.librarySearchResultId;
    await h.page.jumpToLibrarySearchNote(group, { ...note, location: 'epubcfi(stale-caller-location)' });
    assert.equal(h.page.route, 'reader'); assert.equal(h.page.activeBook.id, book.id);
    assert.equal(h.page.readerReturnRoute, 'librarySearch'); assert.equal(h.page.readerStartLocation, note.location);
    assert.equal(h.page.activeBook.location, book.location, 'choosing a note does not overwrite the existing reading position');
    h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
    const begin = h.commands.find(command => command.type === 'begin');
    assert.equal(begin.bookId, book.id); assert.equal(begin.format, format); assert.equal(begin.location, note.location);
    assert.equal(begin.sessionId, h.page.activeSessionId);
    await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
    const closing = h.page.closeReader(); const snapshot = h.commands.findLast(command => command.type === 'snapshot');
    assert.ok(snapshot);
    await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', {
      requestId: snapshot.requestId, location: note.location, fraction: note.progress, label: note.chapter
    }));
    await closing;
    assert.equal(h.page.route, 'librarySearch'); assert.equal(h.page.closingReader, false);
    assert.equal(h.page.librarySearchDraft, '  shared query  '); assert.equal(h.page.librarySearchQuery, 'shared query');
    assert.deepEqual(h.page.librarySearchResults, result); assert.equal(h.page.librarySearchResultId, resultId);
    assert.equal(h.page.librarySearchActionReady(), true); assert.equal(h.page.activeBook, null);
    assert.equal(h.page.activeSessionId, ''); assert.equal(h.timers.size, 0);
    assert.equal(h.calls.filter(call => call[0] === 'searchLibrary').length, 1, 'return preserves the results instead of issuing another search');
  }
});

test('a book search result opens its saved position and returns to the same search query and results', async () => {
  for (const format of ['epub', 'txt']) {
    const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
    const book = bookFixture('book-result-' + format, format); h.hooks.books = [book];
    const result = { books: [book], noteGroups: [] }; h.hooks.librarySearchResults = result;
    h.page.changeLibrarySearchDraft('title'); await h.page.startLibrarySearch();
    const resultId = h.page.librarySearchResultId;
    await h.page.openLibrarySearchBook({ ...book, location: 'epubcfi(stale-result-location)' });
    assert.equal(h.page.route, 'reader'); assert.equal(h.page.readerReturnRoute, 'librarySearch');
    assert.equal(h.page.readerStartLocation, '', 'a book result uses its saved progress rather than an annotation override');
    h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
    const begin = h.commands.find(command => command.type === 'begin');
    assert.equal(begin.bookId, book.id); assert.equal(begin.format, format); assert.equal(begin.location, book.location);
    await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
    const closing = h.page.closeReader(); const snapshot = h.commands.findLast(command => command.type === 'snapshot');
    await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', {
      requestId: snapshot.requestId, location: book.location, fraction: book.progress, label: book.chapterLabel
    }));
    await closing;
    assert.equal(h.page.route, 'librarySearch'); assert.equal(h.page.librarySearchDraft, 'title');
    assert.equal(h.page.librarySearchQuery, 'title'); assert.deepEqual(h.page.librarySearchResults, result);
    assert.equal(h.page.librarySearchResultId, resultId); assert.equal(h.page.librarySearchActionReady(), true);
    assert.equal(h.page.activeBook, null); assert.equal(h.page.activeSessionId, ''); assert.equal(h.timers.size, 0);
  }
});

test('search actions reject absent or mismatched results and use the current projected book rather than stale row arguments', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
  const book = bookFixture('current-book'); const note = annotationFixture(book.id, 'current-note');
  const group = { book, notes: [note, { ...note, kind: 'bookmark', location: 'epubcfi(/6/8!/4/2/1:7)' }] };
  h.hooks.librarySearchResults = { books: [book], noteGroups: [group] };
  h.page.changeLibrarySearchDraft('needle'); await h.page.startLibrarySearch();
  await h.page.openLibrarySearchBook(bookFixture('absent'));
  await h.page.jumpToLibrarySearchNote({ book: bookFixture('absent'), notes: [note] }, note);
  await h.page.jumpToLibrarySearchNote(group, { ...note, bookId: 'other-book' });
  await h.page.jumpToLibrarySearchNote(group, { ...note, id: 'absent' });
  await h.page.jumpToLibrarySearchNote(group, { ...note, kind: 'underline' });
  assert.equal(h.page.route, 'librarySearch'); assert.equal(h.page.activeBook, null);
  await h.page.openLibrarySearchBook({ ...book, title: 'stale title', location: 'epubcfi(stale)' });
  assert.equal(h.page.route, 'reader'); assert.deepEqual(h.page.activeBook, book, 'book results are re-resolved from the current result projection');
});

test('clearing or leaving library search cancels debounce and ignores pending success and failure completions', async () => {
  for (const action of ['clear', 'leave', 'disappear']) for (const fails of [false, true]) {
    const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
    h.page.changeLibrarySearchDraft('pending');
    const gate = deferred(); h.hooks.searchLibrary = () => gate.promise;
    const pending = h.page.startLibrarySearch();
    if (action === 'clear') h.page.changeLibrarySearchDraft('');
    else if (action === 'leave') h.page.openShelf();
    else h.page.aboutToDisappear();
    assert.equal(h.page.librarySearchLoading, false); assert.equal(h.page.librarySearchRequestId, '');
    if (fails) gate.reject(new Error('late failed query'));
    else gate.resolve({ books: [bookFixture('late-book')], noteGroups: [] });
    await pending;
    assert.deepEqual(h.page.librarySearchResults, { books: [], noteGroups: [] });
    assert.equal(h.page.librarySearchError, ''); assert.equal(h.page.noticeText, ''); assert.equal(h.timers.size, 0);
    assert.equal(h.page.route, action === 'leave' ? 'shelf' : 'librarySearch');
  }
  const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch(); h.page.changeLibrarySearchDraft('draft');
  h.page.openShelf(); await h.advance(300);
  assert.equal(h.calls.some(call => call[0] === 'searchLibrary'), false, 'leaving before the debounce expires never queries the store');
});

test('library search failure releases the request and explicit retry replaces its error with successful results', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.openLibrarySearch();
  let attempts = 0; const result = { books: [bookFixture('retry-hit')], noteGroups: [] };
  h.hooks.searchLibrary = async () => { if (++attempts === 1) throw new Error('database unavailable'); return result; };
  h.page.changeLibrarySearchDraft('retry'); await h.page.startLibrarySearch();
  assert.match(h.page.librarySearchError, /搜索失败.*database unavailable/);
  assert.equal(h.page.librarySearchLoading, false); assert.equal(h.page.librarySearchRequestId, '');
  assert.equal(h.page.librarySearchActionReady(), false); assert.equal(h.timers.size, 0);
  await h.page.startLibrarySearch();
  assert.equal(h.page.librarySearchError, ''); assert.deepEqual(h.page.librarySearchResults, result);
  assert.equal(h.page.librarySearchActionReady(), true); assert.equal(attempts, 2);
});

test('global notes opens the notes route and populates actual book cards and total counts', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const one = bookFixture('book-a'); const two = bookFixture('book-b');
  const cards = [{ book: one, numberOfNotes: 3 }, { book: two, numberOfNotes: 1 }];
  const gate = deferred(); h.hooks.listNotesBooks = () => gate.promise;
  const loading = h.page.openGlobalNotes();
  assert.equal(h.page.route, 'notes'); assert.equal(h.page.globalNotesLoading, true);
  assert.deepEqual(h.calls.filter(call => call[0] === 'listNotesBooks'), [['listNotesBooks']]);
  gate.resolve(cards); await loading;
  assert.equal(h.page.globalNotesLoading, false); assert.equal(h.page.globalNotesError, '');
  assert.deepEqual(h.page.globalNotesBooks, cards); assert.equal(h.page.totalLibraryNotes(), 4);
  assert.equal(h.page.globalNotesDataSource.totalCount(), 2);
  assert.deepEqual(h.page.globalNotesDataSource.getData(0), cards[0]);
  assert.deepEqual(h.page.globalNotesDataSource.getData(1), cards[1]);
});

test('opening one global notes card loads its book snapshot and keeps all three note types in the actual list', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture(); h.hooks.books = [book];
  const highlight = annotationFixture(book.id, 'library-highlight');
  const underline = { ...annotationFixture(book.id, 'library-underline'), kind: 'underline', color: '#ff0000' };
  const bookmark = { id: 'library-bookmark', bookId: book.id, location: 'epubcfi(/6/4!/4/2/1:7)',
    label: '第二章', excerpt: '书签摘录', progress: 0.7, createdAt: 1700000002000 };
  h.savedAnnotations.push(highlight, underline); h.savedBookmarks.push(bookmark);
  await h.page.openGlobalNotes();
  const gate = deferred(); h.hooks.loadNotesBook = () => gate.promise;
  const loading = h.page.openLibraryNotes(book.id);
  assert.equal(h.page.route, 'bookNotes'); assert.equal(h.page.libraryNotesLoading, true);
  assert.equal(h.page.libraryNotesBook, null); assert.equal(h.page.libraryNotesActionReady(), false);
  assert.deepEqual(h.calls.filter(call => call[0] === 'loadNotesBook'), [['loadNotesBook', book.id]]);
  gate.resolve({ book, annotations: [highlight, underline], bookmarks: [bookmark] }); await loading;
  assert.deepEqual(h.page.libraryNotesBook, book); assert.equal(h.page.libraryNotesLoading, false);
  assert.equal(h.page.libraryNotesActionReady(), true); assert.equal(h.page.libraryNotesError, '');
  assert.deepEqual(h.page.libraryNotesList.map(item => item.kind).sort(), ['bookmark', 'highlight', 'underline']);
  assert.equal(h.page.libraryNotesDataSource.totalCount(), 3);
  assert.deepEqual(h.page.annotations, [], 'outside-reader notes never replace the renderer collection');
  assert.deepEqual(h.page.bookmarks, [], 'outside-reader bookmarks stay in their own controller');
});

test('note selection helpers use namespaced IDs, replace visible rows and keep only existing hidden selections', () => {
  const annotation = { key: 'annotation:same', id: 'same', bookId: 'book-a' };
  const bookmark = { key: 'bookmark:same', id: 'same', bookId: 'book-a' };
  const hidden = { key: 'annotation:hidden', id: 'hidden', bookId: 'book-a' };
  assert.deepEqual(notesSelectionModule.exports.toggleNotesSelection([], annotation), ['annotation:same']);
  assert.deepEqual(notesSelectionModule.exports.toggleNotesSelection(['annotation:same'], bookmark),
    ['annotation:same', 'bookmark:same'], 'separate DB ID spaces stay distinct');
  assert.deepEqual(notesSelectionModule.exports.selectAllVisibleNotes(['annotation:hidden'], [annotation, bookmark]),
    ['annotation:same', 'bookmark:same'], 'select all replaces rather than unions visible IDs');
  assert.deepEqual(notesSelectionModule.exports.selectAllVisibleNotes(['elsewhere', 'annotation:hidden'], [annotation, bookmark]), [],
    'the upstream count-only comparison clears when counts happen to match');
  assert.deepEqual(notesSelectionModule.exports.retainExistingNotesSelection(['annotation:hidden', 'bookmark:gone'],
    ['annotation:hidden']), ['annotation:hidden'], 'filter-hidden IDs remain while deleted records are removed');
});

test('single-book selection retains filtered notes and bookmarks and select-all operates on visible rows only', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture(); h.hooks.books = [book];
  const first = annotationFixture(book.id, 'select-first');
  const second = { ...annotationFixture(book.id, 'select-second'), location: 'epubcfi(/6/4!/4/2,/1:1,/1:4)' };
  const bookmark = { id: 'select-bookmark', bookId: book.id, location: 'epubcfi(/6/6!/4/2/1:5)',
    label: '书签', excerpt: '书签摘录', progress: 0.6, createdAt: 1700000002000 };
  h.savedAnnotations.push(first, second); h.savedBookmarks.push(bookmark);
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
  const firstRow = h.page.libraryNotesList.find(item => item.id === first.id);
  const bookmarkRow = h.page.libraryNotesList.find(item => item.id === bookmark.id);
  assert.ok(firstRow); assert.ok(bookmarkRow);
  h.page.toggleLibraryNoteSelection(firstRow);
  h.page.toggleLibraryNoteSelection(bookmarkRow);
  assert.deepEqual(h.page.librarySelectedNoteIds, [firstRow.key, bookmarkRow.key]);
  h.page.libraryNotesFilters.enabledTypeColors = [];
  h.page.libraryNotesFilters.showBookmarks = false;
  h.page.refreshLibraryNotesView();
  assert.equal(h.page.libraryNotesList.length, 0, 'filters affect only the visible list');
  assert.deepEqual(h.page.librarySelectedNoteIds, [firstRow.key, bookmarkRow.key], 'both hidden selections survive refresh');
  assert.deepEqual(h.page.selectedLibraryNotes().map(item => item.key), [firstRow.key, bookmarkRow.key],
    'the selected export/delete collection resolves against unfiltered source data');
  h.page.libraryNotesFilters = notesLibraryModule.exports.defaultNotesFilters();
  h.page.refreshLibraryNotesView();
  h.page.toggleLibraryNoteSelection(firstRow);
  assert.deepEqual(h.page.librarySelectedNoteIds, [bookmarkRow.key]);
  h.page.selectAllVisibleLibraryNotes();
  assert.deepEqual(h.page.librarySelectedNoteIds, h.page.libraryNotesList.map(item => item.key),
    'select all replaces any remaining hidden ID with visible IDs');
  h.page.libraryNotesFilters.enabledTypeColors = [];
  h.page.libraryNotesFilters.showBookmarks = false;
  h.page.refreshLibraryNotesView();
  h.page.libraryNotesFilters = notesLibraryModule.exports.defaultNotesFilters();
  h.page.refreshLibraryNotesView();
  h.page.librarySelectedNoteIds = ['hidden-one', 'hidden-two'];
  h.page.libraryNotesList = [firstRow, bookmarkRow];
  h.page.selectAllVisibleLibraryNotes();
  assert.deepEqual(h.page.librarySelectedNoteIds, [], 'matching counts follow upstream count-only clear behavior');
});

test('selected export snapshots the unfiltered selected collection and copies no unselected notes', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture(); h.hooks.books = [book];
  const selected = { ...annotationFixture(book.id, 'export-selected'), text: '所选内容', note: '所选想法' };
  const unselected = { ...annotationFixture(book.id, 'export-unselected'), text: '未选内容', note: '' };
  h.savedAnnotations.push(selected, unselected);
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
  const selectedRow = h.page.libraryNotesList.find(item => item.id === selected.id);
  h.page.toggleLibraryNoteSelection(selectedRow);
  h.page.libraryNotesFilters.enabledTypeColors = [];
  h.page.refreshLibraryNotesView();
  assert.equal(h.page.libraryNotesList.length, 0, 'the selected row is hidden by the active filter');
  h.page.openLibraryNotesExport(true);
  assert.equal(h.page.libraryExportCount, 1);
  await h.page.exportLibraryNotes('copy');
  assert.equal(h.pasteboardWrites.length, 1);
  assert.match(h.pasteboardWrites[0].value, /所选内容/);
  assert.match(h.pasteboardWrites[0].value, /所选想法/);
  assert.doesNotMatch(h.pasteboardWrites[0].value, /未选内容/);
  assert.equal(h.page.libraryExportOpen, false);
  assert.deepEqual(h.page.librarySelectedNoteIds, [selectedRow.key], 'export does not alter the selection');
});

test('selected JSON export preserves bookmark type/progress and excludes unselected notes', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.context = {};
  const book = bookFixture(); h.hooks.books = [book];
  const selected = { ...annotationFixture(book.id, 'json-selected'), text: 'selected JSON' };
  const unselected = { ...annotationFixture(book.id, 'json-unselected'), text: 'not selected' };
  const bookmark = { id: 'json-bookmark', bookId: book.id, location: selected.location, label: '书签章节',
    excerpt: '书签摘录', progress: 0.5, createdAt: 1700000002000 };
  h.savedAnnotations.push(selected, unselected); h.savedBookmarks.push(bookmark);
  h.hooks.pickerSave = async () => ['notes.json'];
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
  for (const row of h.page.libraryNotesList) {
    if (row.id === selected.id || row.id === bookmark.id) h.page.toggleLibraryNoteSelection(row);
  }
  h.page.libraryNotesFilters.enabledTypeColors = []; h.page.libraryNotesFilters.showBookmarks = false;
  h.page.refreshLibraryNotesView();
  h.page.openLibraryNotesExport(true);
  assert.equal(h.page.libraryExportOpen, true);
  assert.equal(h.page.libraryExportCount, 2);
  await h.page.exportLibraryNotes('json');
  assert.ok(h.calls.some(call => call[0] === 'pickerSave'), JSON.stringify(h.calls));
  const bytes = Buffer.concat(h.calls.filter(call => call[0] === 'fileWrite').map(call => call[2]));
  const output = JSON.parse(bytes.toString('utf8'));
  assert.equal(output.book.fileMd5, book.fileMd5);
  assert.equal(output.notes.length, 2);
  assert.deepEqual(output.notes.map(note => note.content), ['selected JSON', '书签摘录']);
  assert.equal(output.notes[1].type, 'bookmark');
  assert.equal(output.notes[1].color, '0.5');
  assert.equal(output.notes.some(note => note.content === 'not selected'), false);
  assert.equal(h.calls.find(call => call[0] === 'pickerSave')[1].fileSuffixChoices[0], 'JSON v1|.notes.json');
});

test('selected note deletion requires two clicks, deletes sequentially and retains unprocessed rows after partial failure', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture(); h.hooks.books = [book];
  const first = annotationFixture(book.id, 'batch-first');
  const second = annotationFixture(book.id, 'batch-second');
  const bookmark = { id: 'batch-bookmark', bookId: book.id, location: first.location,
    label: '书签', excerpt: '书签摘录', progress: 0.2, createdAt: first.createdAt };
  h.savedAnnotations.push(first, second); h.savedBookmarks.push(bookmark);
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
  for (const row of h.page.libraryNotesList.slice()) h.page.toggleLibraryNoteSelection(row);
  const selectedKeys = h.page.librarySelectedNoteIds.slice();
  h.hooks.removeAnnotations = async ids => { if (ids.includes(second.id)) throw new Error('disk full'); };
  await h.page.removeSelectedLibraryNotes();
  assert.equal(h.page.librarySelectionDeleteConfirm, true, 'first click arms inline confirmation only');
  assert.equal(h.calls.some(call => call[0] === 'removeAnnotations' || call[0] === 'removeBookmark'), false);
  await h.page.removeSelectedLibraryNotes();
  assert.deepEqual(h.calls.filter(call => call[0] === 'removeAnnotations').map(call => call[1]), [[first.id], [second.id]]);
  assert.equal(h.calls.some(call => call[0] === 'removeBookmark'), false, 'failure stops before later bookmark deletion');
  assert.deepEqual(h.savedAnnotations.map(item => item.id), [second.id]);
  assert.deepEqual(h.savedBookmarks.map(item => item.id), [bookmark.id]);
  assert.deepEqual(h.page.librarySelectedNoteIds, selectedKeys.filter(key => key !== 'annotation:' + first.id));
  assert.match(h.page.noticeText, /部分笔记已删除.*disk full/);
  assert.equal(h.page.libraryNotesSaving, false);
  assert.equal(h.page.librarySelectionDeleteConfirm, false);
});

test('Back first dismisses selection confirmation, then clears selection before leaving the single-book notes page', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture(); h.hooks.books = [book]; const note = annotationFixture(book.id, 'back-selected');
  h.savedAnnotations.push(note); await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
  h.page.toggleLibraryNoteSelection(h.page.libraryNotesList[0]);
  h.page.librarySelectionDeleteConfirm = true;
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.route, 'bookNotes');
  assert.equal(h.page.librarySelectionDeleteConfirm, false); assert.equal(h.page.isSelectingLibraryNotes(), true);
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.route, 'bookNotes');
  assert.deepEqual(h.page.librarySelectedNoteIds, []);
  assert.equal(h.page.onBackPress(), true); await turn();
  assert.equal(h.page.route, 'notes'); assert.deepEqual(h.page.librarySelectedNoteIds, []);
});

test('library note jumps start both EPUB and TXT with the exact CFI instead of the previous reading position', async () => {
  for (const format of ['epub', 'txt']) {
    const h = createHarness(); h.page.isLoading = false;
    const book = bookFixture('library-' + format, format); h.hooks.books = [book];
    const note = { ...annotationFixture(book.id), location: 'epubcfi(/6/10!/4/8,/1:12,/1:28)' };
    h.savedAnnotations.push(note);
    await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
    await h.page.jumpFromLibraryNotes(h.page.libraryNotesList[0]);
    assert.equal(h.page.route, 'reader'); assert.equal(h.page.readerReturnRoute, 'bookNotes');
    assert.equal(h.page.activeBook.location, book.location, 'choosing a note does not mutate the stored reading position');
    h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
    const begin = h.commands.find(command => command.type === 'begin');
    assert.equal(begin.format, format); assert.equal(begin.bookId, book.id);
    assert.equal(begin.location, note.location); assert.notEqual(begin.location, book.location);
    assert.equal(begin.sessionId, h.page.activeSessionId);
    await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
    assert.equal(h.page.readerStartLocation, '', 'successful opened acknowledgement consumes the initial note override');
    assert.equal(h.page.readerLoading, false); assert.equal(h.timers.size, 0);
  }
});

test('closing a library reader waits for both refreshes, returns to bookNotes and blocks a new jump until the closing gate releases', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture(); const note = annotationFixture(book.id); h.hooks.books = [book]; h.savedAnnotations.push(note);
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id);
  const originalItem = h.page.libraryNotesList[0];
  await h.page.jumpFromLibraryNotes(originalItem); h.hooks.ready = true;
  await h.page.probeReaderStartup(h.page.activeSessionId); await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  const shelfGate = deferred(); const notesGate = deferred();
  h.hooks.listBooks = () => shelfGate.promise; h.hooks.loadNotesBook = () => notesGate.promise;
  const closing = h.page.closeReader();
  const snapshot = h.commands.findLast(command => command.type === 'snapshot');
  assert.ok(snapshot, 'close requests a confirmed position from the original reader');
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', {
    requestId: snapshot.requestId, location: note.location, fraction: note.progress, label: note.chapter
  }));
  await turn();
  assert.equal(h.page.closingReader, true); assert.equal(h.page.route, 'reader', 'return route stays hidden during shelf refresh');
  assert.equal(h.page.activeSessionId, '');
  const beginCount = h.commands.filter(command => command.type === 'begin').length;
  await h.page.openBook(book, note.location, 'bookNotes');
  assert.equal(h.page.activeSessionId, '', 'direct new open is refused while the previous reader closes');
  shelfGate.resolve([book]); await turn();
  assert.equal(h.page.route, 'bookNotes'); assert.equal(h.page.closingReader, true);
  assert.equal(h.page.libraryNotesLoading, true); assert.equal(h.page.libraryNotesActionReady(), false);
  await h.page.jumpFromLibraryNotes(originalItem);
  assert.equal(h.page.activeSessionId, '');
  assert.equal(h.commands.filter(command => command.type === 'begin').length, beginCount);
  const updated = { ...note, note: '刷新后的想法' };
  notesGate.resolve({ book, annotations: [updated], bookmarks: [] }); await closing;
  assert.equal(h.page.route, 'bookNotes'); assert.equal(h.page.closingReader, false);
  assert.equal(h.page.libraryNotesActionReady(), true); assert.equal(h.page.libraryNotesList[0].note, updated.note);
  assert.equal(h.page.activeBook, null); assert.equal(h.page.readerStartLocation, ''); assert.equal(h.timers.size, 0);
  await h.page.jumpFromLibraryNotes(h.page.libraryNotesList[0]);
  assert.equal(h.page.route, 'reader'); assert.notEqual(h.page.activeSessionId, '');
  assert.deepEqual([...h.timers.values()].map(timer => timer.delay).sort((a, b) => a - b), [250, 15000],
    'the next valid jump receives both startup probe and deadline');
});

test('opened restores empty and 205-item annotation collections only in scoped reset/final batches', async () => {
  for (const count of [0, 205]) {
    const h = createHarness(); const book = bookFixture();
    h.savedAnnotations.push(...Array.from({ length: count }, (_, i) => annotationFixture(book.id, 'bulk-' + i)));
    await h.page.openBook(book); h.hooks.ready = true;
    await h.page.probeReaderStartup(h.page.activeSessionId);
    assert.equal(h.commands.some(c => c.type === 'annotations'), false, 'no annotation commands before opened');
    await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
    const batches = h.commands.filter(c => c.type === 'annotations');
    assert.deepEqual(batches.map(c => c.items.length), count ? [100, 100, 5] : [0]);
    assert.deepEqual(batches.map(c => c.reset), count ? [true, false, false] : [true]);
    assert.deepEqual(batches.map(c => c.final), count ? [false, false, true] : [true]);
    assert.ok(batches.every(c => c.bookId === book.id && c.sessionId === h.page.activeSessionId));
  }
});

test('opening notes during a delayed opened restore still sends one complete final collection', async () => {
  const h = createHarness(); const book = bookFixture();
  await h.page.openBook(book); h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
  const gate = deferred(); let reads = 0;
  const items = Array.from({ length: 205 }, (_, i) => annotationFixture(book.id, 'race-' + i));
  h.hooks.getAnnotations = () => ++reads === 1 ? gate.promise : Promise.resolve(items);
  const opened = h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  await turn(); await h.page.setReaderPanel('notes'); gate.resolve(items); await opened;
  const batches = h.commands.filter(c => c.type === 'annotations');
  assert.deepEqual(batches.map(c => [c.items.length, c.reset, c.final]), [[100, true, false], [100, false, false], [5, false, true]]);
  assert.equal(h.page.annotationsLoading, false);
});

test('selection bridge rejects stale and malformed data and saving covers both kinds with all five colors', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture());
  for (const data of [{ sessionId: 'stale' }, { bookId: 'other' }, { selectionId: 42 }, { bounds: null },
    { bounds: { left: 0.8, top: 0.1, right: 0.1, bottom: 0.2 } }, { text: 'x'.repeat(20001) }, { location: 'epubcfi(' }]) {
    h.page.bridge.postMessage(JSON.stringify(selectionEvent(h.page, data))); await turn();
    assert.equal(h.page.selectedReaderSelection, null);
  }
  for (const kind of ['highlight', 'underline']) for (const color of annotationModule.exports.ANNOTATION_COLORS) {
    const selection = selectionEvent(h.page, { selectionId: kind + color, location: 'epubcfi(/6/2!/4/2,/1:' + (h.savedAnnotations.length * 10 + 1) + ',/1:' + (h.savedAnnotations.length * 10 + 4) + ')' });
    await h.page.handleReaderEvent(selection);
    h.page.annotationKind = kind; h.page.annotationColor = color; h.page.annotationNote = '自己的想法';
    await h.page.saveCurrentSelection();
    const saved = h.savedAnnotations.at(-1);
    assert.equal(saved.kind, kind); assert.equal(saved.color, color); assert.equal(saved.note, '自己的想法');
    assert.equal(saved.text, '选中文本'); assert.equal(saved.location, selection.location);
    assert.equal(h.page.selectedReaderSelection, null);
    assert.ok(h.commands.some(c => c.type === 'annotationSet' && c.annotation.id === saved.id && c.sessionId === h.page.activeSessionId));
  }
  assert.equal(h.savedAnnotations.length, 10);
});

test('saving a former selection cannot clear the new selection or its draft after delayed Web acknowledgement', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture());
  await h.page.handleReaderEvent(selectionEvent(h.page)); h.page.annotationNote = 'first';
  const gate = deferred(); h.hooks.command = c => c.type === 'annotationSet' ? gate.promise : 'accepted';
  const save = h.page.saveCurrentSelection(); await turn();
  await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'selection-2', text: '新的选区' }));
  h.page.annotationNote = '第二个草稿'; gate.resolve('accepted'); await save;
  assert.equal(h.page.selectedReaderSelection.selectionId, 'selection-2');
  assert.equal(h.page.annotationNote, '第二个草稿'); assert.equal(h.page.panel, 'selection');
  assert.equal(h.commands.filter(c => c.type === 'clearSelection').length, 0);
});

test('a saved note survives Web sync failure and cannot be duplicated by retrying the same selection', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture());
  await h.page.handleReaderEvent(selectionEvent(h.page));
  h.hooks.command = c => c.type === 'annotationSet' ? 'error' : 'accepted';
  await h.page.saveCurrentSelection(); await h.page.saveCurrentSelection();
  assert.equal(h.savedAnnotations.length, 1); assert.equal(h.page.selectedReaderSelection, null);
  assert.match(h.page.noticeText, /已保存.*暂未同步/); assert.equal(h.page.notesImporting, false);
});

test('saving or loading notes for a previous session never changes the next book', async () => {
  for (const mode of ['save', 'load']) {
    const h = createHarness(); await h.openReadyBook(bookFixture());
    const gate = deferred(); let pending;
    if (mode === 'save') {
      await h.page.handleReaderEvent(selectionEvent(h.page)); h.hooks.saveAnnotation = () => gate.promise;
      pending = h.page.saveCurrentSelection();
    } else { h.hooks.getAnnotations = () => gate.promise; pending = h.page.setReaderPanel('notes'); }
    await turn(); h.hooks.getAnnotations = null;
    await h.openReadyBook(bookFixture('book-b')); const session = h.page.activeSessionId;
    gate.resolve(mode === 'load' ? [annotationFixture()] : undefined); await pending;
    assert.equal(h.page.activeSessionId, session); assert.deepEqual(h.page.annotations, []);
    assert.equal(h.page.panel, ''); assert.equal(h.page.noticeText, ''); assert.equal(h.page.notesImporting, false);
    assert.equal(h.commands.some(c => c.type === 'annotationSet' || c.type === 'clearSelection'), false);
  }
});

test('annotation tap edits the original ID, CFI and creation time, and delete requires confirmation', async () => {
  const h = createHarness(); const annotation = annotationFixture(); h.savedAnnotations.push(annotation);
  await h.openReadyBook(bookFixture());
  await h.page.handleReaderEvent(eventFor(h.page, 'annotationTapped', { annotationId: annotation.id }));
  assert.equal(h.page.editingAnnotation.id, annotation.id); h.page.annotationNote = '修改后的想法';
  await h.page.saveCurrentSelection(); assert.equal(h.savedAnnotations.length, 1);
  assert.equal(h.savedAnnotations[0].id, annotation.id); assert.equal(h.savedAnnotations[0].location, annotation.location);
  assert.equal(h.savedAnnotations[0].createdAt, annotation.createdAt); assert.equal(h.savedAnnotations[0].note, '修改后的想法');
  await h.page.removeAnnotation(annotation); assert.equal(h.savedAnnotations.length, 1, 'no deletion before request');
  h.page.requestRemoveAnnotation(annotation); assert.equal(h.savedAnnotations.length, 1);
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.pendingAnnotationRemoval, null);
  h.page.requestRemoveAnnotation(annotation); await h.page.removeAnnotation(annotation);
  assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.pendingAnnotationRemoval, null);
  assert.ok(h.commands.some(c => c.type === 'annotationRemove' && c.annotationId === annotation.id));
});

test('note deletion failure keeps the note and confirmation open; successful persistence is not reported as lost', async () => {
  const h = createHarness(); const note = annotationFixture(); h.savedAnnotations.push(note);
  await h.openReadyBook(bookFixture()); h.page.requestRemoveAnnotation(note);
  h.hooks.removeAnnotations = async () => { throw new Error('write failed'); };
  await h.page.removeAnnotation(note); assert.equal(h.savedAnnotations.length, 1); assert.equal(h.page.pendingAnnotationRemoval.id, note.id);
  assert.match(h.page.noticeText, /删除批注失败/); h.hooks.removeAnnotations = null; h.page.clearNotice();
  h.hooks.command = c => c.type === 'annotationRemove' ? 'error' : 'accepted'; await h.page.removeAnnotation(note);
  assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.pendingAnnotationRemoval, null);
  assert.match(h.page.noticeText, /已删除.*暂未同步/);
});

test('Anx import waits for identity confirmation, writes once atomically, then restores scoped batches', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  h.hooks.noteFiles = { 'notes.json': JSON.stringify(notesFixture(book)) }; h.hooks.select = async () => ['notes.json'];
  await h.page.importAnxNotes(); assert.ok(h.page.pendingNotesImport); assert.equal(h.savedAnnotations.length, 0);
  h.page.cancelNotesImport(); assert.equal(h.page.pendingNotesImport, null);
  await h.page.importAnxNotes(); await h.page.confirmNotesImport();
  assert.equal(h.calls.filter(c => c[0] === 'importAnnotations').length, 1); assert.equal(h.savedAnnotations.length, 1);
  assert.equal(h.savedAnnotations[0].color, '#ff0000'); assert.equal(h.savedAnnotations[0].createdAt, Date.parse('2026-01-01T00:00:00Z'));
  assert.equal(h.savedAnnotations[0].updatedAt, Date.parse('2026-01-02T00:00:00Z'));
  assert.equal(h.page.pendingNotesImport, null); assert.equal(h.page.notesImporting, false);
  assert.equal(h.commands.filter(c => c.type === 'annotations').at(-1).final, true);
});

test('Anx import DB failure permits a clean retry; Web failure after commit cannot repeat the import', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  h.hooks.noteFiles = { 'notes.json': JSON.stringify(notesFixture(book)) }; h.hooks.select = async () => ['notes.json'];
  await h.page.importAnxNotes(); h.hooks.importAnnotations = async () => { throw new Error('rolled back'); };
  await h.page.confirmNotesImport(); assert.equal(h.savedAnnotations.length, 0); assert.ok(h.page.pendingNotesImport);
  h.hooks.importAnnotations = null; h.hooks.command = c => c.type === 'annotations' ? 'error' : 'accepted';
  await h.page.confirmNotesImport(); assert.equal(h.savedAnnotations.length, 1); assert.equal(h.page.pendingNotesImport, null);
  assert.match(h.page.noticeText, /已导入.*暂未同步/); await h.page.confirmNotesImport(); assert.equal(h.savedAnnotations.length, 1);
});

test('a late import picker cannot attach confirmation or notes to a different book', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  const gate = deferred(); h.hooks.select = () => gate.promise; const pending = h.page.importAnxNotes();
  await h.openReadyBook(bookFixture('book-b')); gate.resolve(['old.json']); await pending;
  assert.equal(h.page.pendingNotesImport, null); assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.noticeText, '');
});

test('EPUB metadata refresh preserves the latest CFI and notes export reads the database with the real identity', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  const gate = deferred(); h.hooks.updateMetadata = () => gate.promise;
  const pending = h.page.handleReaderEvent(eventFor(h.page, 'opened', { metadata: { title: '真实书名', author: '真实作者', language: 'zh' } }));
  await h.page.handleReaderEvent(eventFor(h.page, 'relocate', { location: 'epubcfi(/6/4!/4/2/1:10)', fraction: 0.6, label: '新位置' }));
  gate.resolve(); await pending;
  assert.equal(h.page.activeBook.title, '真实书名'); assert.equal(h.page.activeBook.author, '真实作者'); assert.equal(h.page.activeBook.progress, 0.6);
  const note = annotationFixture(); h.savedAnnotations.push(note); h.page.annotations = [annotationFixture('other-book', 'wrong')];
  h.hooks.pickerSave = async () => ['output.json']; await h.page.exportAnxNotes();
  const output = JSON.parse(h.calls.find(c => c[0] === 'fileWrite')[2]);
  assert.equal(output.book.title, '真实书名'); assert.equal(output.book.author, '真实作者'); assert.equal(output.book.fileMd5, book.fileMd5);
  assert.equal(output.notes.length, 1); assert.equal(output.notes[0].content, note.text);
  assert.equal(output.notes[0].updateTime, new Date(note.updatedAt).toISOString());
  assert.equal(h.calls.filter(c => c[0] === 'fileClose').length, 1);
});

test('same-selection draft edits during DB or Web acknowledgement remain pending and reuse the committed annotation', async () => {
  for (const delayed of ['database', 'web-accepted', 'web-failed']) {
    const h = createHarness(); await h.openReadyBook(bookFixture());
    await h.page.handleReaderEvent(selectionEvent(h.page)); h.page.annotationNote = '想法A';
    const gate = deferred();
    if (delayed === 'database') h.hooks.saveAnnotation = () => gate.promise;
    else h.hooks.command = c => c.type === 'annotationSet' ? gate.promise : 'accepted';
    const pending = h.page.saveCurrentSelection(); await turn();
    h.page.annotationNote = '想法A加上B'; h.page.annotationKind = 'underline'; h.page.annotationColor = '#ff0000';
    gate.resolve(delayed === 'web-failed' ? 'error' : 'accepted'); await pending;
    assert.equal(h.savedAnnotations.length, 1); const id = h.savedAnnotations[0].id;
    assert.equal(h.savedAnnotations[0].note, '想法A');
    assert.equal(h.page.annotationNote, '想法A加上B'); assert.equal(h.page.panel, 'selection');
    assert.equal(h.page.editingAnnotation.id, id); assert.equal(h.page.selectedReaderSelection.selectionId, 'selection-1');
    assert.equal(h.commands.some(c => c.type === 'clearSelection'), false);
    h.hooks.command = null; h.hooks.saveAnnotation = null;
    await h.page.saveCurrentSelection();
    assert.equal(h.savedAnnotations.length, 1); assert.equal(h.savedAnnotations[0].id, id);
    assert.equal(h.savedAnnotations[0].note, '想法A加上B'); assert.equal(h.savedAnnotations[0].kind, 'underline');
    assert.equal(h.savedAnnotations[0].color, '#ff0000'); assert.equal(h.page.selectedReaderSelection, null);
  }
});

test('opened metadata and annotation restore window blocks mutations without leaving a loading lock', async () => {
  const h = createHarness(); const book = bookFixture();
  await h.page.openBook(book); h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
  const metadata = deferred(); const annotations = deferred(); h.hooks.updateMetadata = () => metadata.promise;
  h.hooks.getAnnotations = () => annotations.promise;
  const pending = h.page.handleReaderEvent(eventFor(h.page, 'opened', { metadata: { title: '真实标题', author: '作者' } }));
  await turn(); assert.equal(h.page.annotationsInitializing, true);
  await h.page.handleReaderEvent(selectionEvent(h.page)); h.page.annotationNote = '等待恢复';
  await h.page.saveCurrentSelection(); assert.equal(h.savedAnnotations.length, 0);
  metadata.resolve(); await turn(); assert.equal(h.page.annotationsLoading, true);
  await h.page.saveCurrentSelection(); assert.equal(h.savedAnnotations.length, 0);
  annotations.resolve([]); await pending;
  assert.equal(h.page.annotationsInitializing, false); assert.equal(h.page.annotationsLoading, false);
  await h.page.saveCurrentSelection(); assert.equal(h.savedAnnotations.length, 1);
  assert.equal(h.savedAnnotations[0].note, '等待恢复'); assert.equal(h.page.annotationsLoading, false);
});

test('metadata persistence failure still restores annotations and releases the initial loading guard', async () => {
  const h = createHarness(); const book = bookFixture(); const note = annotationFixture(); h.savedAnnotations.push(note);
  await h.page.openBook(book); h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
  h.hooks.updateMetadata = async () => { throw new Error('metadata unavailable'); };
  await h.page.handleReaderEvent(eventFor(h.page, 'opened', { metadata: { title: '真实标题', author: '作者' } }));
  assert.deepEqual(h.page.annotations, [note]); assert.equal(h.commands.filter(c => c.type === 'annotations').at(-1).final, true);
  assert.equal(h.page.annotationsInitializing, false); assert.equal(h.page.annotationsLoading, false);
  assert.match(h.page.noticeText, /书籍信息暂未更新/);
});

test('Anx export handles short UTF8 writes and rejects zero-progress writes without reporting success', async () => {
  for (const mode of ['short', 'zero']) {
    const h = createHarness(); const book = bookFixture(); h.savedAnnotations.push(annotationFixture());
    await h.openReadyBook(book); h.page.context = {}; h.hooks.pickerSave = async () => ['output.json'];
    h.hooks.fileWrite = async (_fd, bytes) => mode === 'zero' ? 0 : Math.min(7, bytes.length);
    await h.page.exportAnxNotes();
    assert.equal(h.calls.filter(c => c[0] === 'fileClose').length, 1);
    assert.equal(h.calls.find(c => c[0] === 'pickerSave')[1].autoCreateEmptyFile, false);
    if (mode === 'zero') {
      assert.match(h.page.noticeText, /笔记文件未写完整/); assert.equal(h.toasts.some(t => /已导出/.test(t.message)), false);
    } else {
      const bytes = Buffer.concat(h.calls.filter(c => c[0] === 'fileWrite').map(c => c[2]));
      const output = JSON.parse(bytes.toString('utf8')); assert.equal(output.notes[0].content, '选中文本');
      assert.equal(output.notes[0].readerNote, '原想法'); assert.equal(h.toasts.some(t => /已导出 1/.test(t.message)), true);
    }
  }
});

test('a late export picker never opens a file or changes the next book', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture()); h.page.context = {};
  const gate = deferred(); h.hooks.pickerSave = () => gate.promise;
  const pending = h.page.exportAnxNotes(); await turn();
  await h.openReadyBook(bookFixture('book-b')); gate.resolve(['old-output.json']); await pending;
  assert.equal(h.calls.some(c => c[0] === 'fileOpen' || c[0] === 'fileWrite'), false);
  assert.equal(h.page.noticeText, ''); assert.equal(h.toasts.some(t => /已导出/.test(t.message)), false);
});

function notesViewFixture(bookId = 'book-a') {
  const ten = { ...annotationFixture(bookId, 'note-ten'), kind: 'highlight', color: '#ff0000',
    location: 'epubcfi(/6/10!/4/2,/1:1,/1:4)', text: '十章批注', createdAt: 300, updatedAt: 900 };
  const two = { ...annotationFixture(bookId, 'note-two'), kind: 'underline', color: '#ff0000',
    location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '二章批注', createdAt: 100, updatedAt: 9999 };
  const bookmark = { id: 'bookmark-six', bookId, location: 'epubcfi(/6/6!/4/2/1:1)',
    label: '六章书签', excerpt: '书签摘录', progress: 0.5, createdAt: 200 };
  return { ten, two, bookmark };
}

test('notes lazy data source retains unchanged row keys and replaces edited rows without relying on timestamp changes', () => {
  const f = notesViewFixture();
  const items = notesLibraryModule.exports.deriveNotesList([f.ten, f.two], [f.bookmark], 'book-a',
    notesLibraryModule.exports.defaultNotesFilters(), notesLibraryModule.exports.defaultNotesViewPreferences());
  const source = new notesSourceModule.exports.NotesListDataSource();
  let notifications = 0;
  const listener = { onDataReloaded() { notifications++; assert.equal(source.totalCount(), expectedCount); } };
  source.registerDataChangeListener(listener); source.registerDataChangeListener(listener);
  let expectedCount = 3; source.replace(items); assert.equal(notifications, 1, 'duplicate listener registration is ignored');
  const keys = new Map(items.map(item => [item.key, source.dataKey(item)]));
  const reversed = items.slice().reverse(); source.replace(reversed);
  assert.equal(source.getData(0).id, 'note-ten');
  for (const item of reversed) assert.equal(source.dataKey(item), keys.get(item.key), 'sorting retains unchanged child keys');
  reversed[0].note = '同时间戳下已编辑的想法';
  assert.notEqual(source.getData(0).note, reversed[0].note, 'source owns a snapshot, not caller-owned mutable records');
  source.replace(reversed);
  assert.notEqual(source.dataKey(reversed[0]), keys.get(reversed[0].key), 'edited text forces a fresh row and action closure');
  assert.equal(source.getData(0).note, reversed[0].note); assert.equal(notifications, 3);
  expectedCount = 0; source.replace([]); assert.equal(notifications, 4);
  assert.throws(() => source.getData(0), /笔记列表位置无效/); assert.throws(() => source.getData(-1), /笔记列表位置无效/);
  source.unregisterDataChangeListener(listener); source.replace([]); assert.equal(notifications, 4);
});

test('notes mutations immediately rebuild the active filtered list while renderer restore retains hidden records', async () => {
  const h = createHarness(); const f = notesViewFixture(); h.savedAnnotations.push(f.ten, f.two);
  await h.openReadyBook(bookFixture()); h.page.changeNotesColor('highlight', '#ff0000');
  await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'selection-new', location: 'epubcfi(/6/14!/4/2,/1:1,/1:4)' }));
  h.page.annotationColor = '#ff0000';
  await h.page.saveCurrentSelection();
  assert.equal(h.page.annotations.length, 3); assert.deepEqual(h.page.notesList.map(x => x.id), ['note-two']);
  assert.equal(h.commands.filter(c => c.type === 'annotationSet').length, 1, 'hidden saved record is still drawn');
  h.page.editNotesItem(h.page.notesList[0]); h.page.annotationKind = 'highlight'; h.page.annotationColor = '#66ccff';
  h.page.annotationNote = '编辑后保持可见'; await h.page.saveCurrentSelection();
  assert.equal(h.page.notesList[0].note, '编辑后保持可见'); assert.equal(h.page.notesList[0].color, '#66ccff');
  h.page.removeNotesItem(h.page.notesList[0]); await h.page.removeAnnotation(h.page.pendingAnnotationRemoval);
  assert.equal(h.page.notesList.length, 0); assert.equal(h.page.annotations.length, 2);
  h.page.context = {}; h.hooks.select = async () => ['imported.json'];
  h.hooks.noteFiles = { 'imported.json': JSON.stringify({ version: 1, book: { title: '测试书 book-a', author: '' }, notes: [
    { cfi: 'epubcfi(/6/16!/4/2,/1:1,/1:4)', content: '新导入的蓝色笔记', type: 'highlight', color: '66CCFF' }
  ] }) };
  await h.page.importAnxNotes(); assert.ok(h.page.pendingNotesImport); await h.page.confirmNotesImport();
  assert.equal(h.page.annotations.length, 3); assert.deepEqual(h.page.notesList.map(x => x.text), ['新导入的蓝色笔记']);
  assert.equal(h.commands.filter(c => c.type === 'annotations').at(-1).items.length, 3);
  assert.equal(h.page.notesDataSource.totalCount(), 1); assert.equal(h.page.notesDataSource.getData(0).text, '新导入的蓝色笔记');
});

test('notes view starts in numeric CFI order and every sort click reverses direction with a global preference write', async () => {
  const h = createHarness(); const f = notesViewFixture(); h.savedAnnotations.push(f.ten, f.two); h.savedBookmarks.push(f.bookmark);
  await h.openReadyBook(bookFixture());
  assert.deepEqual(h.page.notesList.map(x => x.key), ['annotation:note-two', 'bookmark:bookmark-six', 'annotation:note-ten']);
  await h.page.chooseNotesSort('createdTime');
  assert.deepEqual(h.page.notesViewPreferences, { sortField: 'createdTime', sortDirection: 'desc' });
  assert.deepEqual(h.page.notesList.map(x => x.id), ['note-ten', 'bookmark-six', 'note-two'], 'created time wins over updated time');
  await h.page.chooseNotesSort('createdTime');
  assert.deepEqual(h.page.notesList.map(x => x.id), ['note-two', 'bookmark-six', 'note-ten']);
  await h.page.chooseNotesSort('cfi');
  assert.deepEqual(h.page.notesViewPreferences, { sortField: 'cfi', sortDirection: 'desc' }, 'switching fields also flips the old direction');
  assert.deepEqual(h.page.notesList.map(x => x.id), ['note-ten', 'bookmark-six', 'note-two']);
  assert.deepEqual(h.calls.filter(c => c[0] === 'saveNotesViewPreferences').map(c => c[1]), [
    { sortField: 'createdTime', sortDirection: 'desc' }, { sortField: 'createdTime', sortDirection: 'asc' },
    { sortField: 'cfi', sortDirection: 'desc' }
  ]);
  assert.equal(h.commands.length, 0, 'list sorting never replaces renderer annotations');
});

test('notes filters toggle independent type-color pairs, invert mixed rows and keep bookmarks separate', async () => {
  const h = createHarness(); const f = notesViewFixture(); h.savedAnnotations.push(f.ten, f.two); h.savedBookmarks.push(f.bookmark);
  await h.openReadyBook(bookFixture());
  h.page.changeNotesColor('highlight', '#FF0000');
  assert.deepEqual(h.page.notesList.map(x => x.id), ['note-two', 'bookmark-six']);
  assert.equal(h.page.notesColorEnabled('highlight', '#ff0000'), false);
  assert.equal(h.page.notesColorEnabled('underline', '#ff0000'), true);
  h.page.invertNotesType('underline');
  assert.deepEqual(h.page.notesList.map(x => x.kind), ['bookmark']);
  h.page.invertNotesType('highlight');
  assert.equal(h.page.notesColorEnabled('highlight', '#ff0000'), true, 'mixed row inversion restores this disabled pair');
  assert.equal(h.page.notesColorEnabled('highlight', '#66ccff'), false, 'mixed row inversion disables previously enabled pairs');
  assert.deepEqual(h.page.notesList.map(x => x.id), ['bookmark-six', 'note-ten']);
  h.page.changeNotesColor('highlight', '#ff0000');
  assert.deepEqual(h.page.notesFilters.enabledTypeColors, []);
  assert.deepEqual(h.page.notesList.map(x => x.id), ['bookmark-six'], 'bookmarks bypass all ten pairs');
  h.page.showNotesBookmarks(false); assert.deepEqual(h.page.notesList, []);
  await h.page.chooseNotesSort('createdTime'); const sort = clone(h.page.notesViewPreferences);
  h.page.resetNotesFilters();
  assert.equal(h.page.notesFilters.enabledTypeColors.length, 10); assert.equal(h.page.notesFilters.showBookmarks, true);
  assert.deepEqual(h.page.notesViewPreferences, sort, 'reset never changes sort');
  assert.equal(h.page.annotations.length, 2); assert.equal(h.page.bookmarks.length, 1); assert.equal(h.commands.length, 0);
});

test('notes refresh and closing the filter sheet retain temporary filters while a new reader resets filters and keeps global sorting', async () => {
  const h = createHarness(); const f = notesViewFixture(); h.savedAnnotations.push(f.ten, f.two); h.savedBookmarks.push(f.bookmark);
  await h.openReadyBook(bookFixture()); await h.page.chooseNotesSort('cfi'); h.page.changeNotesColor('highlight', '#ff0000');
  const filters = clone(h.page.notesFilters);
  const extra = { ...f.ten, id: 'note-fourteen', location: 'epubcfi(/6/14!/4/2,/1:1,/1:4)', text: '隐藏的新批注' };
  h.savedAnnotations.push(extra); await h.page.setReaderPanel('notes');
  assert.deepEqual(h.page.notesFilters, filters); assert.equal(h.page.annotations.length, 3);
  assert.deepEqual(h.page.notesList.map(x => x.id), ['bookmark-six', 'note-two']);
  assert.equal(h.commands.filter(c => c.type === 'annotations').at(-1).items.length, 3, 'restore always uses full annotations');
  h.page.notesFilterOpen = true; assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.notesFilterOpen, false); assert.equal(h.page.panel, 'notes'); assert.deepEqual(h.page.notesFilters, filters);
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.panel, '');
  await h.page.setReaderPanel('notes'); assert.deepEqual(h.page.notesFilters, filters);
  const b = { ...f.ten, id: 'b-note', bookId: 'book-b' }; h.savedAnnotations.push(b);
  await h.openReadyBook(bookFixture('book-b'));
  assert.equal(h.page.notesFilters.enabledTypeColors.length, 10); assert.equal(h.page.notesFilters.showBookmarks, true);
  assert.deepEqual(h.page.notesViewPreferences, { sortField: 'cfi', sortDirection: 'desc' });
  assert.deepEqual(h.page.notesList.map(x => x.id), ['b-note']); assert.equal(h.page.notesFilterOpen, false);
});

test('filtered notes export still reads every supported annotation and list editing resolves the original stored annotation', async () => {
  const h = createHarness(); const f = notesViewFixture(); h.savedAnnotations.push(f.ten, f.two); h.savedBookmarks.push(f.bookmark);
  await h.openReadyBook(bookFixture()); h.page.context = {}; h.page.changeNotesColor('highlight', '#ff0000');
  const item = h.page.notesList.find(x => x.kind === 'underline'); h.page.editNotesItem(item);
  assert.equal(h.page.editingAnnotation.id, f.two.id); assert.equal(h.page.selectedReaderSelection.location, f.two.location);
  h.page.clearSelectionPanel(); h.page.removeNotesItem(item); assert.equal(h.page.pendingAnnotationRemoval.id, f.two.id);
  h.page.pendingAnnotationRemoval = null;
  h.hooks.pickerSave = async () => ['output.json']; await h.page.exportAnxNotes();
  const output = JSON.parse(Buffer.concat(h.calls.filter(c => c[0] === 'fileWrite').map(c => c[2])).toString('utf8'));
  assert.equal(output.notes.length, 2); assert.ok(output.notes.some(n => n.content === f.ten.text));
  assert.ok(output.notes.some(n => n.content === f.two.text));
  assert.equal(h.page.notesList.filter(x => x.kind !== 'bookmark').length, 1);
});

test('delayed notes bookmark lookup cannot fill the next reader and filters remain usable after loading', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture()); const oldSession = h.page.activeSessionId;
  const gate = deferred(); h.hooks.getBookmarks = id => id === 'book-a' && h.page.activeSessionId === oldSession ? gate.promise : [];
  const pending = h.page.setReaderPanel('notes'); await turn();
  await h.openReadyBook(bookFixture('book-b')); gate.resolve([notesViewFixture().bookmark]); await pending;
  assert.equal(h.page.notesList.length, 0); assert.equal(h.page.bookmarks.length, 0); assert.equal(h.page.annotationsLoading, false);
  h.page.showNotesBookmarks(false); h.page.resetNotesFilters(); assert.equal(h.page.notesFilters.showBookmarks, true);
});

test('notes preference load failures preserve the library and old sort-save failures cannot disturb later clicks or readers', async () => {
  const h = createHarness(); h.page.context = {}; h.hooks.books = [bookFixture()];
  h.hooks.loadNotesViewPreferences = async () => { throw new Error('preference unavailable'); };
  await h.page.loadApplication(); assert.equal(h.page.books.length, 1);
  assert.deepEqual(h.page.notesViewPreferences, { sortField: 'cfi', sortDirection: 'asc' });
  assert.match(h.page.noticeText, /笔记排序偏好暂未载入/); h.page.clearNotice();
  await h.openReadyBook(bookFixture()); const gate = deferred(); let writes = 0;
  h.hooks.saveNotesViewPreferences = () => ++writes === 1 ? gate.promise : Promise.resolve();
  const first = h.page.chooseNotesSort('createdTime'); await h.page.chooseNotesSort('cfi');
  gate.reject(new Error('old preference failed')); await first;
  assert.equal(h.page.noticeText, ''); assert.deepEqual(h.page.notesViewPreferences, { sortField: 'cfi', sortDirection: 'asc' });
  const late = deferred(); h.hooks.saveNotesViewPreferences = () => late.promise;
  const pending = h.page.chooseNotesSort('createdTime'); await h.openReadyBook(bookFixture('book-b'));
  late.reject(new Error('departed preference failed')); await pending;
  assert.equal(h.page.noticeText, ''); assert.equal(h.page.activeBook.id, 'book-b'); assert.equal(h.page.panel, '');
});

test('annotation defaults load at startup, initialize each new selection and never auto-save while disabled', async () => {
  const h = createHarness(); h.page.context = {}; h.hooks.books = [bookFixture()];
  h.hooks.annotationPreferences = { annotationType: 'underline', annotationColor: '#ff0000', autoMarkSelection: false };
  await h.page.loadApplication(); await h.openReadyBook(bookFixture());
  await h.page.handleReaderEvent(selectionEvent(h.page));
  assert.equal(h.page.annotationKind, 'underline'); assert.equal(h.page.annotationColor, '#ff0000');
  assert.equal(h.page.annotationThoughtOpen, false); assert.equal(h.page.annotationListEditing, false);
  assert.equal(h.savedAnnotations.length, 0); h.page.annotationNote = '未保存草稿';
  await h.page.handleReaderEvent(selectionEvent(h.page, { text: 'same identifier replay cannot overwrite a draft' }));
  assert.equal(h.page.annotationNote, '未保存草稿'); assert.equal(h.page.selectedReaderSelection.text, '选中文本');
  h.page.clearSelectionPanel();
  await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'new-selection' }));
  assert.equal(h.page.annotationNote, ''); assert.equal(h.page.annotationKind, 'underline'); assert.equal(h.savedAnnotations.length, 0);
});

test('existing annotation and list editor use their own style, and list edits never change global defaults', async () => {
  const h = createHarness(); const original = annotationFixture(); h.savedAnnotations.push(original);
  h.page.annotationPreferences = { annotationType: 'underline', annotationColor: '#ff0000', autoMarkSelection: true };
  const defaults = clone(h.page.annotationPreferences); await h.openReadyBook(bookFixture());
  await h.page.handleReaderEvent(eventFor(h.page, 'annotationTapped', { annotationId: original.id }));
  assert.equal(h.page.annotationKind, 'highlight'); assert.equal(h.page.annotationColor, original.color);
  assert.equal(h.page.annotationThoughtOpen, true); assert.deepEqual(h.page.annotationPreferences, defaults);
  assert.equal(h.calls.filter(c => c[0] === 'saveAnnotationPreferences').length, 0);
  h.page.clearSelectionPanel(); h.page.editNotesItem(h.page.notesList[0]);
  assert.equal(h.page.annotationListEditing, true); await h.page.chooseAnnotationKind('underline'); await h.page.chooseAnnotationColor('#ffd700');
  h.page.annotationNote = '列表改想法';
  assert.equal(h.calls.filter(c => c[0] === 'saveAnnotation').length, 0, 'list editor remains a draft until explicit save');
  await h.page.saveCurrentSelection();
  assert.equal(h.savedAnnotations.length, 1); assert.equal(h.savedAnnotations[0].id, original.id);
  assert.equal(h.savedAnnotations[0].location, original.location); assert.equal(h.savedAnnotations[0].createdAt, original.createdAt);
  assert.equal(h.savedAnnotations[0].color, '#ffd700'); assert.equal(h.savedAnnotations[0].kind, 'underline');
  assert.equal(h.savedAnnotations[0].note, '列表改想法'); assert.deepEqual(h.page.annotationPreferences, defaults);
  assert.equal(h.calls.filter(c => c[0] === 'saveAnnotationPreferences').length, 0);
});

test('manual styles persist the default type and keep the same-ID menu, while color persists the default color and closes', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture()); await h.page.handleReaderEvent(selectionEvent(h.page));
  await h.page.chooseAnnotationKind('underline'); const first = clone(h.savedAnnotations[0]);
  assert.equal(first.kind, 'underline'); assert.equal(h.page.editingAnnotation.id, first.id); assert.equal(h.page.panel, 'selection');
  assert.equal(h.page.annotationPreferences.annotationType, 'underline'); assert.equal(h.page.annotationPreferences.annotationColor, '#66ccff');
  await h.page.chooseAnnotationColor('#FF0000');
  assert.equal(h.savedAnnotations.length, 1); assert.equal(h.savedAnnotations[0].id, first.id);
  assert.equal(h.savedAnnotations[0].location, first.location); assert.equal(h.savedAnnotations[0].createdAt, first.createdAt);
  assert.equal(h.savedAnnotations[0].kind, 'underline'); assert.equal(h.savedAnnotations[0].color, '#ff0000');
  assert.equal(h.page.annotationPreferences.annotationColor, '#ff0000'); assert.equal(h.page.selectedReaderSelection, null); assert.equal(h.page.panel, '');
  assert.equal(h.commands.filter(c => c.type === 'annotationSet').length, 2); assert.equal(h.commands.filter(c => c.type === 'clearSelection').length, 1);
  assert.ok(h.calls.some(c => c[0] === 'requestFocus'), 'closing restores Web focus');
  await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'another', location: 'epubcfi(/6/4!/4/2,/1:1,/1:4)' }));
  assert.equal(h.page.annotationKind, 'underline'); assert.equal(h.page.annotationColor, '#ff0000'); assert.equal(h.savedAnnotations.length, 1);
});

test('thought entry saves a base annotation and default color only, while closing discards the unsaved thought and keeps the mark', async () => {
  const h = createHarness(); const original = { ...annotationFixture(), kind: 'underline', color: '#ffd700', note: '' };
  h.savedAnnotations.push(original); await h.openReadyBook(bookFixture());
  await h.page.handleReaderEvent(eventFor(h.page, 'annotationTapped', { annotationId: original.id }));
  await h.page.beginAnnotationThought();
  assert.equal(h.page.annotationThoughtOpen, true); assert.equal(h.page.editingAnnotation.id, original.id);
  assert.equal(h.page.annotationPreferences.annotationType, 'highlight', 'writing a thought never changes the default type');
  assert.equal(h.page.annotationPreferences.annotationColor, '#ffd700'); assert.equal(h.savedAnnotations[0].kind, 'underline');
  h.page.annotationNote = '尚未提交的想法'; h.page.clearSelectionPanel();
  assert.equal(h.savedAnnotations[0].note, ''); assert.equal(h.savedAnnotations.length, 1);
  await h.page.handleReaderEvent(eventFor(h.page, 'annotationTapped', { annotationId: original.id })); await h.page.beginAnnotationThought();
  h.page.annotationNote = '已提交的想法'; await h.page.saveCurrentSelection();
  assert.equal(h.savedAnnotations[0].note, '已提交的想法'); assert.equal(h.savedAnnotations[0].createdAt, original.createdAt); assert.equal(h.page.panel, '');
});

test('automatic mark uses current defaults exactly once per selection event and retains its saved-ID menu', async () => {
  const h = createHarness(); h.page.annotationPreferences = { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true };
  await h.openReadyBook(bookFixture()); await h.page.handleReaderEvent(selectionEvent(h.page));
  assert.equal(h.savedAnnotations.length, 1); const saved = h.savedAnnotations[0];
  assert.equal(saved.kind, 'underline'); assert.equal(saved.color, '#eb3bff'); assert.equal(h.page.editingAnnotation.id, saved.id);
  assert.equal(h.page.panel, 'selection'); assert.equal(h.page.selectedReaderSelection.selectionId, 'selection-1');
  await h.page.handleReaderEvent(selectionEvent(h.page));
  assert.equal(h.calls.filter(c => c[0] === 'saveAnnotation').length, 1); assert.equal(h.calls.filter(c => c[0] === 'saveAnnotationPreferences').length, 0);
  assert.equal(h.commands.filter(c => c.type === 'annotationSet').at(-1).annotation.id, saved.id);
});

test('same-anchor auto marking reuses the latest annotation and protects its old thought, original anchor and creation time', async () => {
  const h = createHarness(); const older = { ...annotationFixture('book-a', 'older-note'), updatedAt: 10, note: '较早笔记' };
  const latest = { ...annotationFixture('book-a', 'latest-note'), updatedAt: 100, note: '保留用户想法', text: '原始选文' };
  h.savedAnnotations.push(older, latest); h.page.annotationPreferences = { annotationType: 'underline', annotationColor: '#00ff00', autoMarkSelection: true };
  await h.openReadyBook(bookFixture()); await h.page.handleReaderEvent(selectionEvent(h.page, { text: '同锚点新选文' }));
  assert.equal(h.savedAnnotations.length, 2); const saved = h.savedAnnotations.find(x => x.id === latest.id);
  assert.equal(saved.note, latest.note); assert.equal(saved.createdAt, latest.createdAt); assert.equal(saved.text, latest.text);
  assert.equal(saved.location, latest.location); assert.equal(saved.kind, 'underline'); assert.equal(saved.color, '#00ff00');
  assert.deepEqual(h.savedAnnotations.find(x => x.id === older.id), older, 'other same-CFI imported records are not removed');
  assert.equal(h.page.editingAnnotation.id, latest.id); assert.equal(h.page.annotationNote, latest.note); assert.equal(h.page.annotationThoughtOpen, true);
});

test('automatic marking waits for the initial restore and cannot create a duplicate during metadata or database loading', async () => {
  const h = createHarness(); h.page.annotationPreferences.autoMarkSelection = true;
  await h.page.openBook(bookFixture()); h.hooks.ready = true; await h.page.probeReaderStartup(h.page.activeSessionId);
  const gate = deferred(); h.hooks.getAnnotations = () => gate.promise;
  const opened = h.page.handleReaderEvent(eventFor(h.page, 'opened')); await turn();
  await h.page.handleReaderEvent(selectionEvent(h.page)); assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.annotationsReady, false);
  const existing = annotationFixture(); gate.resolve([existing]); h.savedAnnotations.push(existing); await opened;
  assert.equal(h.page.annotationsReady, true); assert.equal(h.page.annotationsInitializing, false); assert.equal(h.page.notesImporting, false);
  assert.equal(h.savedAnnotations.length, 1); assert.equal(h.page.editingAnnotation.id, existing.id);
});

test('a newer automatic selection queues behind a pending save, while close and a different reader cancel only the queued selection', async () => {
  for (const mode of ['continue', 'close', 'next-book']) {
    const h = createHarness(); h.page.annotationPreferences.autoMarkSelection = true; await h.openReadyBook(bookFixture());
    const gate = deferred(); let writes = 0; h.hooks.saveAnnotation = () => ++writes === 1 ? gate.promise : Promise.resolve();
    const first = h.page.handleReaderEvent(selectionEvent(h.page)); await turn();
    await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'second', location: 'epubcfi(/6/4!/4/2,/1:1,/1:4)', text: '第二段' }));
    assert.equal(writes, 1); assert.equal(h.page.selectedReaderSelection.selectionId, 'second');
    if (mode === 'close') h.page.clearSelectionPanel();
    if (mode === 'next-book') await h.openReadyBook(bookFixture('book-b'));
    gate.resolve(); await first; await turn();
    assert.equal(h.savedAnnotations.length, mode === 'continue' ? 2 : 1); assert.equal(h.page.notesImporting, false);
    if (mode === 'continue') { assert.equal(h.page.editingAnnotation.text, '第二段'); assert.equal(h.page.selectedReaderSelection.selectionId, 'second'); }
    else assert.equal(h.page.selectedReaderSelection, null);
    if (mode === 'next-book') { assert.equal(h.page.activeBook.id, 'book-b'); assert.equal(h.page.annotations.length, 0); assert.equal(h.page.noticeText, ''); }
  }
});

test('failed automatic or thought persistence releases the lock and permits an explicit retry without a hidden retry loop', async () => {
  for (const mode of ['automatic', 'thought']) {
    const h = createHarness(); h.page.annotationPreferences.autoMarkSelection = mode === 'automatic'; await h.openReadyBook(bookFixture());
    h.hooks.saveAnnotation = async () => { throw new Error('database failed'); };
    await h.page.handleReaderEvent(selectionEvent(h.page)); if (mode === 'thought') await h.page.beginAnnotationThought();
    assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.notesImporting, false); assert.equal(h.page.annotationThoughtOpen, false);
    assert.equal(h.page.editingAnnotation, null); assert.equal(h.page.selectedReaderSelection.selectionId, 'selection-1');
    assert.match(h.page.noticeText, /批注保存失败/); assert.equal(h.calls.filter(c => c[0] === 'saveAnnotation').length, 1);
    h.page.clearNotice(); h.hooks.saveAnnotation = null; await h.page.chooseAnnotationKind('underline');
    assert.equal(h.savedAnnotations.length, 1); assert.equal(h.page.editingAnnotation.id, h.savedAnnotations[0].id);
  }
});

test('a newly style-saved selection can really delete the returned ID and cannot resurrect from a stale editor', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture()); await h.page.handleReaderEvent(selectionEvent(h.page));
  await h.page.chooseAnnotationKind('underline'); const saved = h.page.editingAnnotation;
  h.page.requestRemoveAnnotation(saved); await h.page.removeAnnotation(saved);
  assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.selectedReaderSelection, null); assert.equal(h.page.editingAnnotation, null);
  await h.page.saveCurrentSelection(); assert.equal(h.savedAnnotations.length, 0);
  assert.ok(h.commands.some(c => c.type === 'annotationRemove' && c.annotationId === saved.id));
});

test('preference write failure leaves the actual annotation saved, and a late preference failure cannot alter a different reader', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture()); await h.page.handleReaderEvent(selectionEvent(h.page));
  h.hooks.saveAnnotationPreferences = async () => { throw new Error('preference unavailable'); };
  await h.page.chooseAnnotationColor('#ff0000');
  assert.equal(h.savedAnnotations.length, 1); assert.equal(h.savedAnnotations[0].color, '#ff0000');
  assert.equal(h.page.selectedReaderSelection, null); assert.match(h.page.noticeText, /默认偏好保存失败/);
  h.page.clearNotice(); await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'late-default', location: 'epubcfi(/6/6!/4/2,/1:1,/1:4)' }));
  const gate = deferred(); h.hooks.saveAnnotationPreferences = () => gate.promise;
  const pending = h.page.chooseAnnotationKind('underline'); await turn(); await h.openReadyBook(bookFixture('book-b'));
  gate.reject(new Error('old preference failed')); await pending;
  assert.equal(h.page.activeBook.id, 'book-b'); assert.equal(h.page.noticeText, ''); assert.equal(h.page.selectedReaderSelection, null);
});

test('a late database, renderer or default-preference failure for a former selection cannot report the new auto-saved selection as failed', async () => {
  for (const delayed of ['database', 'renderer', 'preference']) {
    const h = createHarness(); h.page.annotationPreferences.autoMarkSelection = delayed !== 'preference';
    await h.openReadyBook(bookFixture()); const gate = deferred(); let attempts = 0; let pending;
    if (delayed === 'database') h.hooks.saveAnnotation = () => ++attempts === 1 ? gate.promise : Promise.resolve();
    if (delayed === 'renderer') h.hooks.command = c => c.type === 'annotationSet' && ++attempts === 1 ? gate.promise : 'accepted';
    if (delayed === 'preference') {
      await h.page.handleReaderEvent(selectionEvent(h.page)); h.hooks.saveAnnotationPreferences = () => gate.promise;
      pending = h.page.chooseAnnotationKind('underline'); await turn(); h.page.annotationPreferences.autoMarkSelection = true;
    } else pending = h.page.handleReaderEvent(selectionEvent(h.page));
    await turn();
    await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'new-after-failure',
      location: 'epubcfi(/6/8!/4/2,/1:1,/1:4)', text: '已保存的新选区' }));
    if (delayed === 'renderer') gate.resolve('error'); else gate.reject(new Error('former selection failed'));
    await pending; await turn();
    assert.equal(h.page.editingAnnotation.text, '已保存的新选区'); assert.equal(h.page.noticeText, '');
    assert.equal(h.page.selectedReaderSelection.selectionId, 'new-after-failure'); assert.equal(h.page.notesImporting, false);
    assert.ok(h.savedAnnotations.some(x => x.text === '已保存的新选区'));
  }
});

test('selection default settings have both required routes and back levels, and failed default loading keeps the shelf usable', async () => {
  const h = createHarness(); h.page.context = {}; h.hooks.books = [bookFixture()];
  h.hooks.loadAnnotationPreferences = async () => { throw new Error('defaults unavailable'); };
  await h.page.loadApplication(); assert.equal(h.page.books.length, 1); assert.match(h.page.noticeText, /批注默认偏好暂未载入/); h.page.clearNotice();
  h.page.route = 'settings'; h.page.openAnnotationSettings('other'); assert.equal(h.page.settingsSection, 'main');
  for (const section of ['more', 'reading', 'other']) { h.page.openAnnotationSettings(section); assert.equal(h.page.settingsSection, section); }
  await h.page.setAutoMarkSelection(true); assert.equal(h.page.annotationPreferences.autoMarkSelection, true);
  for (const section of ['reading', 'more', 'main']) { assert.equal(h.page.onBackPress(), true); assert.equal(h.page.settingsSection, section); }
  assert.equal(h.page.route, 'settings'); await h.openReadyBook(bookFixture()); await h.page.setReaderPanel('settings');
  h.page.openReaderOtherSettings(); assert.equal(h.page.readerOtherOpen, true); assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.readerOtherOpen, false); assert.equal(h.page.panel, 'settings');
  await h.page.setAutoMarkSelection(false); assert.equal(h.page.annotationPreferences.autoMarkSelection, false);
});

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
  assert.deepEqual(h.savedShelfSettings.at(-1), { sort: 'progress', format: 'all', status: 'all', group: 'all' });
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

test('shelf group filtering composes with search, format, status and sort', async () => {
  const h = createHarness();
  h.page.isLoading = false;
  h.hooks.books = [
    { ...bookFixture('ga', 'epub'), title: 'Apple', author: 'Alice', createdAt: 10, lastReadAt: 10, progress: 0.2 },
    { ...bookFixture('gb', 'txt'), title: 'Birch', author: 'Bob', createdAt: 20, lastReadAt: 0, progress: 0, location: '' },
    { ...bookFixture('gc', 'epub'), title: 'Cedar', author: 'Alice', createdAt: 30, lastReadAt: 30, progress: 0.999 },
    { ...bookFixture('gd', 'txt'), title: 'Dune', author: 'Dana', createdAt: 40, lastReadAt: 40, progress: 0.5 }
  ];
  h.hooks.groups = [{ id: 'g1', name: '收藏', createdAt: 1 }, { id: 'g2', name: '待读', createdAt: 2 }];
  h.hooks.assignments = [{ bookId: 'ga', groupId: 'g1' }, { bookId: 'gb', groupId: 'g1' },
    { bookId: 'gc', groupId: 'g2' }];
  await h.page.reloadBooks();
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['gd', 'gc', 'ga', 'gb']);
  await h.page.updateShelf('title', 'all', 'all', 'g1');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['ga', 'gb']);
  await h.page.updateShelf('recent', 'epub', 'reading', 'g1');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['ga']);
  h.page.changeShelfQuery('alice');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['ga']);
  h.page.changeShelfQuery('');
  await h.page.updateShelf('progress', 'all', 'all', 'ungrouped');
  assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['gd']);
  assert.deepEqual(h.page.books.map(book => book.id), ['ga', 'gb', 'gc', 'gd'], 'derived ordering never mutates source books');
});

test('moving one book replaces its old group, and ungrouping preserves the book', async () => {
  const h = createHarness();
  h.page.isLoading = false;
  const book = bookFixture('move-book');
  h.hooks.books = [book];
  h.hooks.groups = [{ id: 'g1', name: '旧组', createdAt: 1 }, { id: 'g2', name: '新组', createdAt: 2 }];
  h.hooks.assignments = [{ bookId: book.id, groupId: 'g1' }];
  await h.page.reloadBooks();
  h.page.openBookGroup(book);
  await h.page.chooseShelfGroup('g2');
  assert.deepEqual(h.hooks.assignments, [{ bookId: book.id, groupId: 'g2' }]);
  assert.deepEqual(h.page.shelfAssignments, h.hooks.assignments, 'successful move reloads current membership');
  assert.equal(h.page.groupPanel, false);
  assert.equal(h.page.groupNameForBook(book.id), '新组');
  h.page.openBookGroup(book);
  await h.page.chooseShelfGroup('ungrouped');
  assert.deepEqual(h.hooks.assignments, []);
  assert.equal(h.page.groupNameForBook(book.id), '未分组');
  assert.deepEqual(h.page.books.map(item => item.id), [book.id]);
});

test('group create, rename and confirmed delete refreshes the shelf and preserves books', async () => {
  const h = createHarness();
  h.page.isLoading = false;
  const book = bookFixture('group-keep-book');
  h.hooks.books = [book];
  await h.page.reloadBooks();
  h.page.openGroupPanel();
  h.page.groupNameDraft = '  周末阅读  ';
  await h.page.createShelfGroup();
  assert.equal(h.hooks.groups.length, 1);
  assert.equal(h.hooks.groups[0].name, '周末阅读');
  assert.deepEqual(h.page.shelfGroups, h.hooks.groups, 'create refreshes available groups');
  assert.equal(h.page.shelfSettings.group, h.hooks.groups[0].id);
  assert.deepEqual(h.savedShelfSettings.at(-1), { sort: 'recent', format: 'all', status: 'all', group: h.hooks.groups[0].id });
  assert.match(h.page.noticeText, /已创建分组/);
  const group = h.hooks.groups[0];
  h.page.renamingGroupId = group.id;
  h.page.groupNameDraft = '假日';
  await h.page.renameShelfGroup(group);
  assert.equal(h.page.shelfGroups[0].name, '假日');
  assert.equal(h.page.renamingGroupId, '');
  h.hooks.assignments = [{ bookId: book.id, groupId: group.id }];
  await h.page.reloadBooks();
  h.page.shelfSettings = { sort: 'recent', format: 'all', status: 'all', group: group.id };
  h.page.refreshShelf();
  h.page.confirmDeleteGroupId = '';
  await h.page.deleteShelfGroup(group);
  assert.equal(h.page.confirmDeleteGroupId, group.id, 'first delete tap only requests confirmation');
  assert.equal(h.hooks.groups.length, 1);
  await h.page.deleteShelfGroup(group);
  assert.deepEqual(h.hooks.groups, []);
  assert.deepEqual(h.page.shelfGroups, [], 'confirmed deletion refreshes the group list');
  assert.deepEqual(h.page.books.map(item => item.id), [book.id], 'deleting a group retains member books');
  assert.deepEqual(h.page.shelfAssignments, [], 'deleting a group clears membership');
  assert.equal(h.page.shelfSettings.group, 'all');
  assert.deepEqual(h.savedShelfSettings.at(-1), { sort: 'recent', format: 'all', status: 'all', group: 'all' });
});

test('group assignment failure preserves membership and keeps selection open; duplicate async writes are blocked', async () => {
  const h = createHarness();
  h.page.isLoading = false;
  const book = bookFixture('group-failure-book');
  h.hooks.books = [book];
  h.hooks.groups = [{ id: 'g1', name: '旧组', createdAt: 1 }, { id: 'g2', name: '新组', createdAt: 2 }];
  h.hooks.assignments = [{ bookId: book.id, groupId: 'g1' }];
  await h.page.reloadBooks();
  const before = clone(h.hooks.assignments);
  const gate = deferred();
  let writes = 0;
  h.hooks.setBookShelfGroup = () => { writes++; return gate.promise; };
  h.page.openBookGroup(book);
  const moving = h.page.chooseShelfGroup('g2');
  assert.equal(h.page.groupBusy, true);
  assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.groupPanel, true, 'busy mutation prevents back from dismissing the panel');
  h.page.openShelf();
  await h.page.openSettings();
  assert.equal(h.page.route, 'shelf', 'navigation remains in place while group mutation is active');
  await h.page.chooseShelfGroup('ungrouped');
  assert.equal(writes, 1, 'duplicate submission is ignored until the first write settles');
  gate.reject(new Error('disk unavailable'));
  await moving;
  assert.equal(h.page.groupBusy, false);
  assert.equal(h.page.groupPanel, true, 'failed move leaves the picker open for retry');
  assert.deepEqual(h.hooks.assignments, before, 'failed move cannot change prior membership');
  assert.deepEqual(h.page.shelfAssignments, before);
  assert.match(h.page.noticeText, /书籍分组保存失败/);
});

test('creating a group then failing membership write reports partial success and refreshes the new group', async () => {
  const h = createHarness();
  h.page.isLoading = false;
  const book = bookFixture('group-create-partial');
  h.hooks.books = [book];
  await h.page.reloadBooks();
  h.page.openBookGroup(book);
  h.page.groupNameDraft = '新组';
  h.hooks.setBookShelfGroup = () => { throw new Error('membership unavailable'); };
  await h.page.createShelfGroup();
  assert.equal(h.page.shelfGroups.length, 1, 'the created group is reloaded for a retry');
  assert.equal(h.page.shelfGroups[0].name, '新组');
  assert.equal(h.page.groupPanel, true);
  assert.equal(h.page.groupBookTarget.id, book.id);
  assert.deepEqual(h.hooks.assignments, []);
  assert.match(h.page.noticeText, /分组“新组”已创建/);
  assert.match(h.page.noticeText, /归组未完成|移动书籍失败|归组失败/);
  assert.doesNotMatch(h.page.noticeText, /创建分组失败/);
});

test('Dock navigates shelf and settings both ways and refuses reader, import, deletion and group transitions', async () => {
  const h = createHarness();
  h.page.isLoading = false;
  await h.page.openSettings();
  assert.equal(h.page.route, 'settings');
  h.page.openShelf();
  assert.equal(h.page.route, 'shelf');
  h.page.route = 'reader';
  await h.page.openSettings();
  assert.equal(h.page.route, 'reader', 'settings Dock never leaves an active reader');
  h.page.openShelf();
  assert.equal(h.page.route, 'reader', 'shelf Dock never leaves an active reader');
  h.page.route = 'shelf';
  h.page.groupPanel = true;
  await h.page.openSettings();
  h.page.openShelf();
  assert.equal(h.page.route, 'shelf', 'Dock is blocked while a group panel is open');
  h.page.groupPanel = false;
  h.page.groupBusy = true;
  await h.page.openSettings();
  h.page.openShelf();
  assert.equal(h.page.route, 'shelf', 'Dock is blocked during group writes');
  h.page.groupBusy = false;
  h.page.importingBooks = true;
  await h.page.openSettings();
  h.page.openShelf();
  assert.equal(h.page.route, 'shelf', 'Dock is blocked during imports');
  h.page.importingBooks = false;
  h.page.pendingRemoval = bookFixture('pending-dock-removal');
  await h.page.openSettings();
  h.page.openShelf();
  assert.equal(h.page.route, 'shelf', 'Dock is blocked while deletion confirmation is pending');
});

test('image preview events are scoped to the active book/session and system back closes only the preview', async () => {
  const h = createHarness();
  const book = bookFixture('preview-book');
  await h.openReadyBook(book);
  const sessionId = h.page.activeSessionId;
  await h.page.handleReaderEvent(eventFor(h.page, 'imagePreview', { open: true }));
  assert.equal(h.page.imagePreviewOpen, true);
  await h.page.handleReaderEvent(eventFor(h.page, 'imagePreview', { sessionId: 'stale-session', open: false }));
  await h.page.handleReaderEvent(eventFor(h.page, 'imagePreview', { bookId: 'other-book', open: false }));
  assert.equal(h.page.imagePreviewOpen, true, 'obsolete sessions or books cannot dismiss the preview');
  h.page.panel = 'settings';
  assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.panel, '', 'a native panel is dismissed before the Web preview');
  assert.equal(h.page.imagePreviewOpen, true);
  h.calls.length = 0;
  assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.onBackPress(), true, 'duplicate back while the close is pending is consumed');
  assert.equal(h.page.route, 'reader');
  assert.equal(h.page.activeSessionId, sessionId);
  await turn();
  assert.equal(h.page.imagePreviewOpen, false);
  assert.equal(h.page.activeBook.location, book.location, 'closing a preview preserves the confirmed reading location');
  const closeCommands = h.commands.filter(command => command.type === 'closeImagePreview');
  assert.equal(closeCommands.length, 1);
  assert.equal(closeCommands[0].bookId, book.id);
  assert.equal(closeCommands[0].sessionId, sessionId);
  assert.equal(h.commands.some(command => command.type === 'snapshot' || command.type === 'close'), false,
    'closing an image preview neither snapshots nor exits the reader');
});

test('failed preview close leaves it open, and reader failure/retry/close reset preview state', async () => {
  const h = createHarness();
  const book = bookFixture('preview-failure');
  await h.openReadyBook(book);
  await h.page.handleReaderEvent(eventFor(h.page, 'imagePreview', { open: true }));
  h.hooks.command = command => command.type === 'closeImagePreview' ? 'error' : 'accepted';
  assert.equal(h.page.onBackPress(), true);
  await turn();
  assert.equal(h.page.imagePreviewOpen, true, 'unaccepted native close retains the visible preview state');
  assert.match(h.page.noticeText, /图片预览暂时无法关闭/);
  h.page.failReader('preview renderer exited');
  assert.equal(h.page.imagePreviewOpen, false);
  await h.page.handleReaderEvent(eventFor(h.page, 'imagePreview', { open: true }));
  assert.equal(h.page.imagePreviewOpen, false, 'failed reader rejects subsequent stale preview events');
  h.page.retryReader();
  assert.equal(h.page.imagePreviewOpen, false);
  h.hooks.command = null;
  await h.openReadyBook(book);
  await h.page.handleReaderEvent(eventFor(h.page, 'imagePreview', { open: true }));
  h.page.engineReady = false;
  await h.page.closeReader();
  assert.equal(h.page.imagePreviewOpen, false);
  assert.equal(h.page.route, 'shelf');
});

test('page initialization loads persisted shelf settings through the real module and update failures remain visible', async () => {
  const h = createHarness();
  h.page.context = {};
  h.hooks.shelfSettings = { sort: 'title', format: 'txt', status: 'unread', group: 'all' };
  h.hooks.books = [
    { ...bookFixture('z', 'txt'), title: 'Zebra', location: '', progress: 0 },
    { ...bookFixture('a', 'txt'), title: 'Apple', location: '', progress: 0 },
    { ...bookFixture('other'), title: 'Other' }
  ];
  await h.page.loadApplication();
  assert.equal(h.page.isLoading, false);
  assert.deepEqual(h.page.shelfSettings, { sort: 'title', format: 'txt', status: 'unread', group: 'all' });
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

test('bookmark add and refresh completions cannot replace a later reader session', async () => {
  for (const phase of ['write', 'refresh']) {
    const h = createHarness(); await h.openReadyBook(bookFixture()); const oldSession = h.page.activeSessionId;
    const gate = deferred();
    if (phase === 'write') h.hooks.addBookmark = () => gate.promise;
    else h.hooks.getBookmarks = id => id === 'book-a' && h.page.activeSessionId === oldSession ? gate.promise : [];
    const pending = h.page.toggleBookmark(); const request = h.commands.find(c => c.type === 'snapshot');
    await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', { requestId: request.requestId, location: bookFixture().location, fraction: 0.3 }));
    await turn(); assert.ok(h.calls.some(c => c[0] === (phase === 'write' ? 'addBookmark' : 'getBookmarks')));
    await h.openReadyBook(bookFixture('book-b')); h.page.panel = 'settings'; h.page.bookmarks = [{ id: 'b-sentinel' }];
    gate.resolve(phase === 'refresh' ? [{ id: 'old-a-bookmark' }] : undefined); await pending;
    assert.equal(h.page.panel, 'settings'); assert.deepEqual(h.page.bookmarks, [{ id: 'b-sentinel' }]);
    assert.equal(h.toasts.length, 0); assert.equal(h.page.noticeText, '');
    if (phase === 'write') assert.equal(h.savedBookmarks[0].bookId, 'book-a', 'committed write stays with the original book');
  }
});

test('bookmark delete and refresh completions cannot mutate a later book and failures stay scoped', async () => {
  for (const phase of ['delete', 'refresh', 'delete-failed']) {
    const h = createHarness(); await h.openReadyBook(bookFixture()); const oldSession = h.page.activeSessionId;
    const bookmark = { id: 'bookmark-a', bookId: 'book-a', location: bookFixture().location }; h.savedBookmarks.push(bookmark);
    const gate = deferred();
    if (phase === 'refresh') h.hooks.getBookmarks = id => id === 'book-a' && h.page.activeSessionId === oldSession ? gate.promise : [];
    else h.hooks.removeBookmark = () => gate.promise;
    const pending = h.page.removeBookmark(bookmark); await turn();
    await h.openReadyBook(bookFixture('book-b')); h.page.panel = 'notes'; h.page.bookmarks = [{ id: 'b-sentinel' }];
    if (phase === 'delete-failed') gate.reject(new Error('old deletion failed')); else gate.resolve([{ id: 'old-a-bookmark' }]);
    await pending;
    assert.equal(h.page.panel, 'notes'); assert.deepEqual(h.page.bookmarks, [{ id: 'b-sentinel' }]); assert.equal(h.page.noticeText, '');
  }
});

test('a delayed bookmark or annotation jump cannot close the next book panel', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture()); const oldSession = h.page.activeSessionId;
  const gate = deferred(); h.hooks.command = c => c.type === 'go' ? gate.promise : 'accepted';
  const pending = h.page.jumpTo('epubcfi(/6/4!/4/2/1:5)'); await turn();
  const command = h.commands.find(c => c.type === 'go'); assert.equal(command.bookId, 'book-a'); assert.equal(command.sessionId, oldSession);
  await h.openReadyBook(bookFixture('book-b')); h.page.panel = 'notes'; gate.resolve('accepted'); await pending;
  assert.equal(h.page.panel, 'notes'); assert.equal(h.page.activeBook.id, 'book-b');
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



test('note import uses verified MD5 over metadata, refuses same-title conflict, and asks confirmation for an exact match', async () => {
  for (const exact of [false, true]) {
    const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
    const payload = notesFixture(book);
    payload.book.fileMd5 = exact ? book.fileMd5.toUpperCase() : 'f'.repeat(32);
    if (exact) { payload.book.title = '不同书名'; payload.book.author = '不同作者'; }
    h.hooks.select = async () => ['notes.json']; h.hooks.noteFiles = { 'notes.json': JSON.stringify(payload) };
    await h.page.importAnxNotes();
    if (exact) {
      assert.equal(h.page.pendingNotesImport.match, 'exactMd5'); assert.equal(h.savedAnnotations.length, 0);
      await h.page.confirmNotesImport(); assert.equal(h.savedAnnotations.length, 1);
    } else {
      assert.equal(h.page.pendingNotesImport, null); assert.match(h.page.noticeText, /MD5.*不匹配/);
      assert.equal(h.savedAnnotations.length, 0);
    }
    assert.equal(h.page.notesPickerId, '');
  }
});

test('hash failure blocks note import and JSON export before confirmation or file picker', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  h.hooks.select = async () => ['notes.json']; h.hooks.noteFiles = { 'notes.json': JSON.stringify(notesFixture(book)) };
  h.hooks.getBookWithFingerprint = async () => { throw new Error('原文件无法核验'); };
  await h.page.importAnxNotes(); assert.equal(h.page.pendingNotesImport, null);
  await h.page.exportAnxNotes();
  assert.equal(h.calls.some(c => c[0] === 'pickerSave' || c[0] === 'fileOpen'), false);
  assert.equal(h.page.notesPickerId, ''); assert.match(h.page.noticeText, /原文件无法核验/);
});

test('late fingerprint work cannot open an old picker or attach confirmation to a new reader', async () => {
  for (const mode of ['import', 'export', 'confirm']) {
    const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
    h.hooks.select = async () => ['notes.json']; h.hooks.noteFiles = { 'notes.json': JSON.stringify(notesFixture(book)) };
    if (mode === 'confirm') await h.page.importAnxNotes();
    const gate = deferred(); h.hooks.getBookWithFingerprint = () => gate.promise;
    const pending = mode === 'import' ? h.page.importAnxNotes() : mode === 'export' ? h.page.exportAnxNotes() : h.page.confirmNotesImport();
    await turn(); await h.openReadyBook(bookFixture('book-b'));
    gate.resolve(book); await pending;
    assert.equal(h.page.activeBook.id, 'book-b'); assert.equal(h.page.pendingNotesImport, null);
    assert.equal(h.savedAnnotations.length, 0); assert.equal(h.page.noticeText, '');
    assert.equal(h.calls.some(c => c[0] === 'pickerSave' || c[0] === 'fileOpen'), false);
  }
});

test('import confirmation rechecks identity instead of committing after the source changes', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  const payload = notesFixture(book); payload.book.fileMd5 = book.fileMd5;
  h.hooks.select = async () => ['notes.json']; h.hooks.noteFiles = { 'notes.json': JSON.stringify(payload) };
  await h.page.importAnxNotes();
  h.hooks.getBookWithFingerprint = async () => ({ ...book, fileMd5: 'f'.repeat(32) });
  await h.page.confirmNotesImport();
  assert.equal(h.savedAnnotations.length, 0); assert.ok(h.page.pendingNotesImport);
  assert.equal(h.page.notesImporting, false); assert.match(h.page.noticeText, /身份已变化/);
});

async function exportPanelHarness() {
  const h = createHarness(); const book = bookFixture(); h.hooks.books = [book];
  h.page.isLoading = false; h.page.context = {}; h.savedAnnotations.push(annotationFixture(book.id));
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes(book.id); h.page.openLibraryNotesExport();
  return h;
}

test('library file export closes descriptors on short/zero writes and preflights GBK failure before picker', async () => {
  for (const mode of ['short', 'zero', 'encoding']) {
    const h = await exportPanelHarness(); h.hooks.pickerSave = async () => ['notes.txt'];
    if (mode === 'encoding') h.hooks.encodeNotesExport = () => { throw new Error('GBK 无法无损表示'); };
    else h.hooks.fileWrite = async (_fd, bytes) => mode === 'zero' ? 0 : Math.min(bytes.length, 5);
    await h.page.exportLibraryNotes(mode === 'encoding' ? 'csv' : 'text');
    assert.equal(h.page.libraryNotesExporting, false);
    if (mode === 'encoding') assert.equal(h.calls.some(c => c[0] === 'pickerSave' || c[0] === 'fileOpen'), false);
    else {
      assert.equal(h.calls.filter(c => c[0] === 'fileClose').length, 1);
      assert.equal(h.calls.find(c => c[0] === 'pickerSave')[1].autoCreateEmptyFile, false);
    }
    if (mode === 'short') assert.match(Buffer.concat(h.calls.filter(c => c[0] === 'fileWrite').map(c => c[2])).toString(), /选中文本/);
    else { assert.ok(h.page.libraryExportOpen); assert.equal(h.toasts.some(t => /已导出/.test(t.message)), false); }
  }
});

test('library export cancellation and stale hash/picker results never open a destination', async () => {
  for (const mode of ['cancel', 'hash', 'picker']) {
    const h = await exportPanelHarness(); const gate = deferred();
    if (mode === 'hash') h.hooks.getBookWithFingerprint = () => gate.promise;
    h.hooks.pickerSave = () => mode === 'picker' ? gate.promise : [];
    const book = h.page.libraryNotesBook;
    const pending = h.page.exportLibraryNotes(mode === 'hash' ? 'json' : 'markdown'); await turn();
    if (mode !== 'cancel') { h.page.invalidateNotesNavigation(); h.page.route = 'notes'; }
    gate.resolve(mode === 'hash' ? book : ['old.md']); await pending;
    assert.equal(h.calls.some(c => c[0] === 'fileOpen'), false);
    assert.equal(h.page.libraryNotesExporting, false); assert.equal(h.page.noticeText, '');
  }
});

test('export preference failures roll back to the last successful value without touching a later book', async () => {
  const h = await exportPanelHarness(); const first = deferred(); const second = deferred(); let calls = 0;
  h.hooks.saveNotesExportPreferences = () => ++calls === 1 ? first.promise : second.promise;
  const one = h.page.changeNotesExportPreferences('createdTime'); const two = h.page.changeNotesExportPreferences('createdTime');
  first.reject(new Error('first save failed')); await one; second.reject(new Error('second save failed')); await two;
  assert.deepEqual(h.page.notesExportPreferences, notesExportModule.exports.defaultNotesExportPreferences());
  h.page.clearNotice(); const late = deferred(); h.hooks.saveNotesExportPreferences = () => late.promise;
  const saving = h.page.changeNotesExportPreferences('createdTime'); h.page.closeLibraryNotesExport();
  h.hooks.books.push(bookFixture('book-b')); h.savedAnnotations.push(annotationFixture('book-b', 'b-note'));
  await h.page.openGlobalNotes(); await h.page.openLibraryNotes('book-b'); h.page.openLibraryNotesExport();
  const current = clone(h.page.notesExportPreferences); late.reject(new Error('old book save failed')); await saving;
  assert.deepEqual(h.page.notesExportPreferences, current); assert.equal(h.page.noticeText, '');
});

test('late successful preference save updates a reopened panel only if no newer user change exists', async () => {
  for (const newChange of [false, true]) {
    const h = await exportPanelHarness(); const oldSave = deferred(); const newSave = deferred(); let count = 0;
    h.hooks.saveNotesExportPreferences = () => ++count === 1 ? oldSave.promise : newSave.promise;
    const oldPending = h.page.changeNotesExportPreferences('createdTime');
    h.page.closeLibraryNotesExport(); h.page.openLibraryNotesExport();
    assert.equal(h.page.notesExportPreferences.sortField, 'cfi');
    let newPending;
    if (newChange) newPending = h.page.changeNotesExportPreferences('cfi');
    oldSave.resolve(); await oldPending;
    assert.equal(h.page.notesExportPreferences.sortField, newChange ? 'cfi' : 'createdTime');
    if (newChange) { assert.equal(h.page.notesExportPreferences.sortDirection, 'desc'); newSave.resolve(); await newPending; }
    assert.equal(h.page.noticeText, '');
  }
});

