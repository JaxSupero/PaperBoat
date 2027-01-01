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
const fontModelPath = path.join(sourceRoot, 'model/ReaderFontModels.ets');
const fontModelModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(fontModelPath, 'utf8'), fontModelPath))(fontModelModule, fontModelModule.exports);
const readerValidationPath = path.join(sourceRoot, 'data/ReaderValidation.ets');
const readerValidationModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(readerValidationPath, 'utf8'), readerValidationPath))(name => {
  assert.equal(name, '../model/ReaderModels'); return modelModule.exports;
}, readerValidationModule, readerValidationModule.exports);
const navigationPath = path.join(sourceRoot, 'model/HomeNavigationModels.ets');
const navigationModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(navigationPath, 'utf8'), navigationPath))(navigationModule, navigationModule.exports);
const statisticsPath = path.join(sourceRoot, 'data/ReadingStatistics.ets');
const statisticsModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(statisticsPath, 'utf8'), statisticsPath))(name => {
  assert.equal(name, '../model/ReaderModels'); return modelModule.exports;
}, statisticsModule, statisticsModule.exports);
const dashboardLayoutPath = path.join(sourceRoot, 'data/DashboardLayout.ets');
const dashboardLayoutModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(dashboardLayoutPath, 'utf8'), dashboardLayoutPath))(dashboardLayoutModule, dashboardLayoutModule.exports);
const dashboardStatsPath = path.join(sourceRoot, 'data/DashboardStatistics.ets');
const dashboardStatsModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(dashboardStatsPath, 'utf8'), dashboardStatsPath))(name => {
  if (name === '../model/ReaderModels') return modelModule.exports;
  assert.equal(name, './ReadingStatistics'); return statisticsModule.exports;
}, dashboardStatsModule, dashboardStatsModule.exports);
const assetsPath = path.join(sourceRoot, 'data/ReaderWebAssets.ets');
const assetsModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(assetsPath, 'utf8'), assetsPath))(assetsModule, assetsModule.exports);
const shelfPath = path.join(sourceRoot, 'data/ShelfLibrary.ets');
const shelfModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(shelfPath, 'utf8'), shelfPath))(shelfModule, shelfModule.exports);
const bookTagsPath = path.join(sourceRoot, 'data/BookTags.ets');
const bookTagsModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(bookTagsPath, 'utf8'), bookTagsPath))(bookTagsModule, bookTagsModule.exports);
const bookDetailsPath = path.join(sourceRoot, 'data/BookDetails.ets');
const bookDetailsModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(bookDetailsPath, 'utf8'), bookDetailsPath))(bookDetailsModule, bookDetailsModule.exports);
const annotationPath = path.join(sourceRoot, 'model/AnnotationModels.ets');
const annotationModule = { exports: {} };
new Function('module', 'exports', transpile(fs.readFileSync(annotationPath, 'utf8'), annotationPath))(annotationModule, annotationModule.exports);
const noteTransferPath = path.join(sourceRoot, 'data/NoteTransfer.ets');
const noteTransferModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(noteTransferPath, 'utf8'), noteTransferPath))(name => {
  assert.equal(name, '../model/AnnotationModels'); return annotationModule.exports;
}, noteTransferModule, noteTransferModule.exports);
const notesImportPath = path.join(sourceRoot, 'data/NotesImport.ets');
const notesImportModule = { exports: {} };
new Function('require', 'module', 'exports', transpile(fs.readFileSync(notesImportPath, 'utf8'), notesImportPath))(name => {
  if (name === '@kit.ArkTS') return { util: { generateRandomUUID: () => crypto.randomUUID() } };
  assert.equal(name, './NoteTransfer'); return noteTransferModule.exports;
}, notesImportModule, notesImportModule.exports);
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
function fontFixture(id = '12345678-1234-4234-8234-123456789abc', overrides = {}) {
  return { id, name: '离线测试字体', extension: 'ttf', size: 768,
    sha256: 'a'.repeat(64), importedAt: 1, ...overrides };
}
function prepareFontPanel(h, fonts = []) {
  h.page.context = {};
  h.page.applicationVisible = true;
  h.page.readerFontLibraryReady = true;
  h.hooks.fonts = clone(fonts);
  h.page.readerFonts = clone(fonts);
  h.page.panel = 'settings';
  h.page.readerTypographyOpen = true;
}
function bookFixture(id = 'book-a', format = 'epub') {
  return { id, title: '测试书 ' + id, author: '', format, path: '/private/' + id,
    size: 128, createdAt: 1, lastReadAt: 0, progress: 0.1,
    location: 'epubcfi(/6/2!/4/2/1:1)', chapterLabel: '原位置', encoding: '', manifestPath: '', fileMd5: '0123456789abcdef0123456789abcdef' };
}
function bookDetailFixture(book, overrides = {}) {
  return {
    book: clone(book), rating: 3.5, coverPath: '', metadataEdited: false, updatedAt: 1,
    totalDurationMs: 3720000, sessionCount: 4,
    days: [
      { date: '2026-12-12', durationMs: 1800000, sessionCount: 2 },
      { date: '2026-12-11', durationMs: 1920000, sessionCount: 2 }
    ],
    dayCount: 2, dayOffset: 0, ...clone(overrides)
  };
}
function coverPixels(path) {
  return { path, releases: 0, async release() { this.releases++; } };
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
  const savedReaderSettings = [];
  const toasts = [];
  const pasteboardWrites = [];
  const timers = new Map();
  const savedShelfSettings = [];
  const importedUris = [];
  const removedBooks = [];
  const hooks = { ready: false, onRefresh: null, books: [], groups: [], assignments: [], bookTags: [], bookTagLinks: [],
    bookDetails: new Map(), fonts: [] };
  let timerNumber = 0;
  let now = 0;
  const store = {
    async listBookTags() {
      calls.push(['listBookTags']); if (hooks.listBookTags) return clone(await hooks.listBookTags());
      return clone(hooks.bookTags.map(tag => ({ ...tag, bookCount: hooks.bookTagLinks.filter(link => link.tagId === tag.id).length })));
    },
    async listBookTagLinks() { calls.push(['listBookTagLinks']); return clone(hooks.listBookTagLinks ? await hooks.listBookTagLinks() : hooks.bookTagLinks); },
    async createBookTag(name, color) {
      calls.push(['createBookTag', name, color]);
      if (hooks.createBookTag) return clone(await hooks.createBookTag(name, color));
      const safe = bookTagsModule.exports.normalizedTagName(name); const safeColor = bookTagsModule.exports.normalizedTagColor(color);
      const old = hooks.bookTags.find(tag => tag.name.toLowerCase() === safe.toLowerCase());
      if (old) return clone(old);
      const tag = { id: 'tag-' + (hooks.bookTags.length + 1), name: safe, color: safeColor, bookCount: 0 };
      hooks.bookTags.push(tag); return clone(tag);
    },
    async updateBookTag(id, name, color) {
      calls.push(['updateBookTag', id, name, color]); if (hooks.updateBookTag) await hooks.updateBookTag(id, name, color);
      const tag = hooks.bookTags.find(tag => tag.id === id); if (!tag) throw new Error('所选标签已不存在');
      tag.name = bookTagsModule.exports.normalizedTagName(name); tag.color = bookTagsModule.exports.normalizedTagColor(color);
    },
    async renameBookTag(id, name) {
      calls.push(['renameBookTag', id, name]); if (hooks.renameBookTag) await hooks.renameBookTag(id, name);
      const tag = hooks.bookTags.find(tag => tag.id === id); if (!tag) throw new Error('所选标签已不存在');
      tag.name = bookTagsModule.exports.normalizedTagName(name);
    },
    async recolorBookTag(id, color) {
      calls.push(['recolorBookTag', id, color]); if (hooks.recolorBookTag) await hooks.recolorBookTag(id, color);
      const tag = hooks.bookTags.find(tag => tag.id === id); if (!tag) throw new Error('所选标签已不存在');
      tag.color = bookTagsModule.exports.normalizedTagColor(color);
    },
    async deleteBookTag(id) {
      calls.push(['deleteBookTag', id]); if (hooks.deleteBookTag) await hooks.deleteBookTag(id);
      hooks.bookTags = hooks.bookTags.filter(tag => tag.id !== id); hooks.bookTagLinks = hooks.bookTagLinks.filter(link => link.tagId !== id);
    },
    async addBookTag(bookId, tagId) {
      calls.push(['addBookTag', bookId, tagId]); if (hooks.addBookTag) await hooks.addBookTag(bookId, tagId);
      if (!hooks.bookTagLinks.some(link => link.bookId === bookId && link.tagId === tagId)) hooks.bookTagLinks.push({ bookId, tagId });
    },
    async removeBookTag(bookId, tagId) {
      calls.push(['removeBookTag', bookId, tagId]); if (hooks.removeBookTag) await hooks.removeBookTag(bookId, tagId);
      hooks.bookTagLinks = hooks.bookTagLinks.filter(link => link.bookId !== bookId || link.tagId !== tagId);
    },
    async loadSettings() {
      calls.push(['loadSettings']);
      if (hooks.loadSettings) return clone(await hooks.loadSettings());
      return clone(hooks.readerSettings ?? modelModule.exports.defaultReaderSettings());
    },
    async saveSettings(value) {
      const persisted = clone(value);
      calls.push(['saveSettings', persisted]); savedReaderSettings.push(persisted);
      if (hooks.saveSettings) await hooks.saveSettings(persisted);
      hooks.readerSettings = persisted;
    },
    async loadDashboardTiles() { return clone(hooks.dashboardTiles ?? dashboardLayoutModule.exports.DEFAULT_DASHBOARD_TILES); },
    async saveDashboardTiles(value) {
      calls.push(['saveDashboardTiles', clone(value)]);
      if (hooks.saveDashboardTiles) await hooks.saveDashboardTiles(value);
      hooks.dashboardTiles = clone(value);
    },
    async loadDashboardBookDays(bookId, anchor) {
      calls.push(['loadDashboardBookDays', bookId, anchor]);
      if (hooks.loadDashboardBookDays) return clone(await hooks.loadDashboardBookDays(bookId, anchor));
      return clone(dashboardStatsModule.exports.trailingReadingDays(anchor, 30));
    },
    async loadDashboardSummary(anchor) {
      calls.push(['loadDashboardSummary', anchor]);
      if (hooks.loadDashboardSummary) return clone(await hooks.loadDashboardSummary(anchor));
      return clone(dashboardStatsModule.exports.emptyDashboardSummary(anchor));
    },
    async loadHomeNavigationPreferences() { return clone(hooks.homeNavigation ?? navigationModule.exports.defaultHomeNavigationPreferences()); },
    async saveHomeNavigationPreferences(value) {
      calls.push(['saveHomeNavigationPreferences', clone(value)]);
      if (hooks.saveHomeNavigationPreferences) await hooks.saveHomeNavigationPreferences(value);
      hooks.homeNavigation = clone(value);
    },
    async loadReadingStatistics(period, anchor, selected) {
      calls.push(['loadReadingStatistics', period, anchor, selected]);
      if (hooks.loadReadingStatistics) return clone(await hooks.loadReadingStatistics(period, anchor, selected));
      return clone(statisticsModule.exports.emptyReadingStatistics(period, anchor));
    },
    async loadReadingStats() {
      calls.push(['loadReadingStats']);
      if (hooks.loadReadingStats) return hooks.loadReadingStats();
      return clone(hooks.readingStats ?? modelModule.exports.defaultReadingStats());
    },
    async loadShelfSettings() {
      const value = hooks.shelfSettings ?? shelfModule.exports.defaultShelfSettings();
      return shelfModule.exports.normalizeShelfSettings(value);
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
    async dropBookOntoBook(bookId, targetId) {
      calls.push(['dropBookOntoBook', bookId, targetId]);
      assert.ok(hooks.dropBookOntoBook, 'explicit store response for the page drag test');
      return clone(await hooks.dropBookOntoBook(bookId, targetId));
    },
    async importBook(uri, displayName = '', policy = 'skip') {
      calls.push(['importBook', uri, displayName, policy]);
      if (hooks.importBook) {
        importedUris.push(uri);
        const result = await hooks.importBook(uri, displayName, policy);
        if (result.outcome === 'imported') hooks.books.push(result.book);
        else if (result.outcome === 'reimported') hooks.books = hooks.books.map(book => book.id === result.book.id ? result.book : book);
        return result;
      }
      return { book: await store.importUri(uri), outcome: 'imported' };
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
    async getBook(bookId) {
      calls.push(['getBook', bookId]);
      if (hooks.getBook) return clone(await hooks.getBook(bookId));
      const book = hooks.books.find(item => item.id === bookId);
      if (!book) throw new Error('这本书已从书架移除');
      return clone(book);
    },
    async loadBookDetails(bookId, offset = 0) {
      calls.push(['loadBookDetails', bookId, offset]);
      if (hooks.loadBookDetails) return clone(await hooks.loadBookDetails(bookId, offset));
      const detail = hooks.bookDetails.get(bookId);
      if (!detail) throw new Error('这本书已从书架移除');
      return clone({ ...detail, dayOffset: offset, days: detail.days.slice(offset, offset + 50) });
    },
    async saveBookMetadata(bookId, title, author) {
      calls.push(['saveBookMetadata', bookId, title, author]);
      if (hooks.saveBookMetadata) await hooks.saveBookMetadata(bookId, title, author);
      const detail = hooks.bookDetails.get(bookId);
      const saved = { title: bookDetailsModule.exports.normalizedBookTitle(title), author: bookDetailsModule.exports.normalizedBookAuthor(author) };
      Object.assign(detail.book, saved);
      Object.assign(hooks.books.find(item => item.id === bookId), saved);
      detail.metadataEdited = true;
    },
    async setBookRating(bookId, rating) {
      calls.push(['setBookRating', bookId, rating]);
      if (hooks.setBookRating) await hooks.setBookRating(bookId, rating);
      hooks.bookDetails.get(bookId).rating = bookDetailsModule.exports.normalizedBookRating(rating);
    },
    async replaceBookCover(bookId, uri) {
      calls.push(['replaceBookCover', bookId, uri]);
      if (hooks.replaceBookCover) await hooks.replaceBookCover(bookId, uri);
      hooks.bookDetails.get(bookId).coverPath = '/private/' + bookId + '/covers/' + crypto.randomUUID() + '.png';
    },
    async listBookCovers() {
      calls.push(['listBookCovers']);
      if (hooks.listBookCovers) return clone(await hooks.listBookCovers());
      return [...hooks.bookDetails.values()].filter(item => item.coverPath).map(item => ({ bookId: item.book.id, coverPath: item.coverPath }));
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
      if (hooks.bookDetails.get(bookId)?.metadataEdited) return false;
      let book = hooks.books.find(item => item.id === bookId);
      if (!book && page.activeBook?.id === bookId) { book = clone(page.activeBook); hooks.books.push(book); }
      if (book) { if (title) book.title = title; book.author = author; }
      return true;
    },
    async importAnnotations(bookId, items) {
      calls.push(['importAnnotations', bookId, clone(items)]);
      const inserted = hooks.importAnnotations ? await hooks.importAnnotations(bookId, items) : items;
      savedAnnotations.push(...clone(inserted));
      return clone(inserted);
    },
    async importNotes(bookId, annotations, bookmarks) {
      calls.push(['importNotes', bookId, clone(annotations), clone(bookmarks)]);
      const result = hooks.importNotes ? await hooks.importNotes(bookId, annotations, bookmarks) : {
        annotations: await store.importAnnotations(bookId, annotations), bookmarks: clone(bookmarks), skippedDuplicates: 0, skippedConflicts: 0
      };
      if (hooks.importNotes) savedAnnotations.push(...clone(result.annotations));
      savedBookmarks.push(...clone(result.bookmarks));
      return clone(result);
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
    startReading(sessionId, bookId) { calls.push(['startReading', sessionId, bookId]); },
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
  class HostReaderFontLibrary {
    async init(context) { calls.push(['fontInit', context]); if (hooks.fontInit) await hooks.fontInit(context); }
    async list() {
      calls.push(['fontList']);
      return clone(hooks.fontList ? await hooks.fontList() : hooks.fonts);
    }
    async importUri(uri) {
      calls.push(['fontImport', uri]);
      const asset = clone(hooks.fontImport ? await hooks.fontImport(uri) : fontFixture());
      if (!hooks.fonts.some(item => item.id === asset.id)) hooks.fonts.push(asset);
      return asset;
    }
    async remove(id) {
      calls.push(['fontRemove', id]);
      if (hooks.fontRemove) await hooks.fontRemove(id);
      hooks.fonts = hooks.fonts.filter(item => item.id !== id);
    }
    async readBase64Chunk(id, offset, maxBytes) {
      calls.push(['fontChunk', id, offset, maxBytes]);
      if (hooks.fontChunk) return hooks.fontChunk(id, offset, maxBytes);
      const bytes = Buffer.alloc(8, 0x31);
      return { base64: bytes.toString('base64'), offset: 0, length: bytes.length, total: bytes.length, eof: true };
    }
  }
  const kits = {
    '@kit.AbilityKit': {},
    '@kit.ImageKit': { image: {} },
    '../data/BookCover': { async loadBookCoverPixelMap(path, thumbnail = false) {
      calls.push(['loadBookCoverPixelMap', path, thumbnail]);
      return hooks.loadBookCoverPixelMap ? hooks.loadBookCoverPixelMap(path, thumbnail) : coverPixels(path);
    } },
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
    '@kit.ArkUI': { window: { findWindow(name) {
      calls.push(['findWindow', name]);
      if (hooks.findWindow) return hooks.findWindow(name);
      return { async setWindowSystemBarProperties(value) { calls.push(['systemBars', clone(value)]);
        if (hooks.systemBars) await hooks.systemBars(value); } };
    } }, promptAction: { showToast(value) { toasts.push(clone(value)); calls.push(['toast']); } } },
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
    '../model/ReaderFontModels': fontModelModule.exports,
    '../data/ReaderValidation': readerValidationModule.exports,
    '../model/HomeNavigationModels': navigationModule.exports,
    '../data/ReadingStatistics': statisticsModule.exports,
    '../data/DashboardStatistics': dashboardStatsModule.exports,
    '../data/DashboardLayout': dashboardLayoutModule.exports,
    '../model/AnnotationModels': annotationModule.exports,
    '../model/AnnotationPreferences': annotationPreferencesModule.exports,
    '../data/AnnotationDefaults': annotationDefaultsModule.exports,
     '../data/ShelfLibrary': shelfModule.exports,
     '../data/BookTags': bookTagsModule.exports,
     '../data/NoteTransfer': noteTransferModule.exports,
     '../data/NotesImport': notesImportModule.exports,
    '../data/ReaderStore': { BOOK_TRANSFER_CHUNK_BYTES: 196608 },
    '../data/ReaderFontLibrary': { ReaderFontLibrary: HostReaderFontLibrary },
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
  page.getUIContext = () => ({ getPromptAction: () => kits['@kit.ArkUI'].promptAction, getHostContext: () => ({}),
    getWindowName: () => hooks.windowName ?? 'paperboat-main' });
  for (const name of ['handleReaderEvent', 'acceptTocBatch', 'visibleToc', 'requestSnapshot', 'toggleBookmark', 'closeReader']) {
    assert.equal(typeof page[name], 'function', 'execute actual page method ' + name);
  }
  return { page, runtime, calls, commands, savedBookmarks, savedAnnotations, persistedTocs, savedReaderSettings,
    toasts, pasteboardWrites, timers, hooks, store,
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

test('opened restores annotations before changed metadata and avoids refreshing the whole shelf', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book);
  h.calls.length = 0;
  await h.page.handleReaderEvent(eventFor(h.page, 'opened', { metadata: { title: '新标题', author: '作者' } }));
  const annotations = h.calls.findIndex(c => c[0] === 'getAnnotations');
  const metadata = h.calls.findIndex(c => c[0] === 'updateMetadata');
  assert.ok(annotations >= 0 && metadata > annotations);
  assert.equal(h.calls.some(c => c[0] === 'listBooks' || c[0] === 'listBookCovers'), false);
  assert.equal(h.page.activeBook.title, '新标题');
  h.calls.length = 0;
  await h.page.handleReaderEvent(eventFor(h.page, 'opened', { metadata: { title: '新标题', author: '作者' } }));
  assert.equal(h.calls.some(c => c[0] === 'updateMetadata'), false, 'unchanged metadata requires no write');
  assert.equal(h.page.annotationsInitializing, false);
});

test('EPUB opening uses bounded larger chunks and waits for each acknowledgement', async () => {
  const h = createHarness(); const book = bookFixture(); book.size = 10 * 1024 * 1024;
  const reads = []; const acknowledgement = deferred();
  h.hooks.chunk = (_bookId, offset, length) => {
    reads.push({ offset, length });
    const count = Math.min(length, book.size - offset);
    return { length: count, base64: Buffer.alloc(count).toString('base64') };
  };
  h.hooks.command = command => command.type === 'chunk' && reads.length === 1 ? acknowledgement.promise : 'accepted';
  await h.page.openBook(book); h.hooks.ready = true;
  const opening = h.page.probeReaderStartup(h.page.activeSessionId); await turn();
  assert.equal(reads.length, 1, 'no next read while the Web acknowledgement is pending');
  assert.equal(h.commands.filter(c => c.type === 'end').length, 0);
  acknowledgement.resolve('accepted'); await opening;
  assert.equal(reads.length, 54, '10 MiB previously required 214 round trips');
  assert.ok(reads.every((read, index) => read.length === 196608 && read.offset === index * 196608));
  assert.ok(h.commands.filter(c => c.type === 'chunk').every(c => c.data.length <= 300000));
  assert.equal(h.commands.filter(c => c.type === 'end').length, 1);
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
  assert.equal(output.notes.length, 3); assert.ok(output.notes.some(n => n.content === f.ten.text));
  assert.ok(output.notes.some(n => n.content === f.two.text));
  assert.ok(output.notes.some(n => n.type === 'bookmark' && n.content === f.bookmark.excerpt && n.color === f.bookmark.progress.toString()));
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
  assert.deepEqual(h.calls.filter(call => call[0] === 'startReading'), [['startReading', sessionId, book.id]]);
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



test('mixed JSON import converts bookmarks once, preserves thoughts and restores both reader collections', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  const source = notesFixture(book);
  source.notes.push({ cfi: 'epubcfi(/6/8!/4/2/1:8)', chapter: '', type: 'bookmark', color: '0.625', content: '',
    readerNote: '书签独立想法', createTime: '2026-01-03T00:00:00Z', updateTime: '2026-01-04T00:00:00Z' });
  h.hooks.noteFiles = { 'mixed.json': JSON.stringify(source) }; h.hooks.select = async () => ['mixed.json'];
  await h.page.importAnxNotes(); assert.equal(h.savedBookmarks.length, 0); assert.equal(h.savedAnnotations.length, 0);
  await h.page.confirmNotesImport();
  assert.equal(h.calls.filter(call => call[0] === 'importNotes').length, 1);
  assert.equal(h.savedAnnotations.length, 1); assert.equal(h.savedBookmarks.length, 1);
  const mark = h.savedBookmarks[0]; assert.equal(mark.excerpt, ''); assert.equal(mark.label, '');
  assert.equal(mark.note, '书签独立想法'); assert.equal(mark.progress, 0.625);
  assert.equal(mark.createdAt, Date.parse(source.notes[1].createTime)); assert.equal(mark.updatedAt, Date.parse(source.notes[1].updateTime));
  assert.equal(h.page.bookmarks[0].id, mark.id); assert.equal(h.page.notesList.length, 2);
  h.hooks.pickerSave = async () => ['mixed-out.json']; await h.page.exportAnxNotes();
  const output = JSON.parse(h.calls.filter(call => call[0] === 'fileWrite').map(call => call[2]).join(''));
  assert.equal(output.notes.length, 2); const exported = output.notes.find(note => note.type === 'bookmark');
  assert.equal(exported.color, '0.625'); assert.equal(exported.content, ''); assert.equal(exported.readerNote, mark.note);
  assert.equal(Date.parse(exported.updateTime), mark.updatedAt);
  assert.deepEqual(noteTransferModule.exports.parseAnxNotesJson(JSON.stringify(output)).notes.map(note => note.type), ['underline', 'bookmark']);
});

test('invalid bookmark suffix cannot create confirmation or commit a valid annotation prefix', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  const source = notesFixture(book); source.notes.push({ ...source.notes[0], type: 'bookmark', color: 'NaN' });
  h.hooks.noteFiles = { 'bad-mixed.json': JSON.stringify(source) }; h.hooks.select = async () => ['bad-mixed.json'];
  await h.page.importAnxNotes(); assert.equal(h.page.pendingNotesImport, null);
  assert.equal(h.calls.some(call => call[0] === 'importNotes'), false);
  assert.equal(h.savedAnnotations.length, 0); assert.equal(h.savedBookmarks.length, 0);
  assert.match(h.page.noticeText, /书签进度无效/);
});

test('batch import counts new books, skipped duplicates and refreshed books independently', async () => {
  const h = createHarness(); const existing = bookFixture('existing'); h.hooks.books = [existing];
  h.hooks.importBook = async uri => {
    if (uri === 'bad.epub') throw new Error('bad input');
    return { book: uri === 'new.txt' ? bookFixture('new') : existing,
      outcome: uri === 'new.txt' ? 'imported' : uri === 'same.txt' ? 'skipped' : 'reimported' };
  };
  await h.page.importSelected(['new.txt', 'same.txt', 'refresh.txt', 'bad.epub']);
  assert.equal(h.page.books.length, 2);
  assert.match(h.page.noticeText, /已导入 1 本，失败 1 本，跳过重复 1 本，刷新原书缓存 1 本/);
  assert.ok(h.calls.filter(call => call[0] === 'importBook').every(call => call[3] === 'skip'));
});

test('duplicate policy is captured once and a running import rejects another batch', async () => {
  const h = createHarness(); h.page.isLoading = false;
  assert.equal(h.page.duplicateImportPolicy, 'skip'); h.page.toggleDuplicateImportPolicy();
  assert.equal(h.page.duplicateImportPolicy, 'reimport'); const gate = deferred();
  h.hooks.importBook = async uri => { if (uri === 'first') await gate.promise; return { book: bookFixture(uri), outcome: 'skipped' }; };
  const pending = h.page.importSelected(['first', 'second']); h.page.toggleDuplicateImportPolicy();
  assert.equal(h.page.duplicateImportPolicy, 'reimport');
  await h.page.importSelected(['overlap']); h.page.duplicateImportPolicy = 'skip'; gate.resolve(); await pending;
  assert.deepEqual(h.importedUris, ['first', 'second']);
  assert.deepEqual(h.calls.filter(call => call[0] === 'importBook').map(call => call[3]), ['reimport', 'reimport']);
});

test('Back and disappearing page stop later imports after the active file settles', async () => {
  for (const disappear of [false, true]) {
    const h = createHarness(); const gate = deferred();
    h.hooks.importBook = async () => { await gate.promise; return { book: bookFixture('active'), outcome: 'imported' }; };
    const pending = h.page.importSelected(['active', 'never']);
    if (disappear) h.page.aboutToDisappear(); else assert.equal(h.page.onBackPress(), true);
    assert.equal(h.page.importCancelRequested, true); gate.resolve(); await pending;
    assert.deepEqual(h.importedUris, ['active']); assert.match(h.page.noticeText, /未导入 1 本/);
    assert.equal(h.page.importingBooks, false);
  }
});

test('late mixed import commit persists the original book without replacing the next reader state', async () => {
  const h = createHarness(); const book = bookFixture(); await h.openReadyBook(book); h.page.context = {};
  const source = notesFixture(book); source.notes.push({ ...source.notes[0], type: 'bookmark', color: '0.5', cfi: 'epubcfi(/6/8!/4/2/1:1)' });
  h.hooks.noteFiles = { 'mixed.json': JSON.stringify(source) }; h.hooks.select = async () => ['mixed.json'];
  await h.page.importAnxNotes(); const gate = deferred();
  h.hooks.importNotes = async (_bookId, annotations, bookmarks) => { await gate.promise; return { annotations, bookmarks, skippedDuplicates: 0, skippedConflicts: 0 }; };
  const pending = h.page.confirmNotesImport(); await turn();
  await h.openReadyBook(bookFixture('later-mixed-book')); const previous = clone(h.page.bookmarks);
  gate.resolve(); await pending;
  assert.equal(h.savedBookmarks[0].bookId, book.id); assert.equal(h.savedAnnotations[0].bookId, book.id);
  assert.deepEqual(h.page.bookmarks, previous); assert.equal(h.page.activeBook.id, 'later-mixed-book');
  assert.equal(h.page.noticeText, ''); assert.equal(h.page.notesImporting, false);
});

function statisticsPageData(period, anchor, selectedDate = '', durationMs = 120000) {
  const result = statisticsModule.exports.emptyReadingStatistics(period, anchor);
  result.days[0].durationMs = durationMs;
  result.totalDurationMs = durationMs;
  result.sessionCount = 1;
  result.activeDays = 1;
  result.bookCount = 1;
  result.rankingDate = selectedDate;
  result.rankingDurationMs = durationMs;
  result.books = [{ bookId: 'statistics-book', title: '统计中的书', author: '作者', removed: false,
    durationMs, sessionCount: 1, lastReadAt: anchor }];
  return result;
}

test('statistics opens after durable flush and keeps real range data separate from settings overview', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const gate = deferred(); h.hooks.flush = () => gate.promise;
  h.page.statisticsAnchor = new Date(2026, 11, 12, 12).getTime();
  h.hooks.loadReadingStatistics = (period, anchor, selected) => statisticsPageData(period, anchor, selected);
  const pending = h.page.openStatistics();
  assert.equal(h.page.route, 'statistics'); assert.equal(h.page.statisticsLoading, true);
  assert.equal(h.calls.some(call => call[0] === 'loadReadingStatistics'), false);
  gate.resolve(); await pending;
  assert.equal(h.page.statistics.range.startDate, '2026-12-07');
  assert.equal(h.page.statistics.range.endDate, '2026-12-13');
  assert.equal(h.page.statistics.totalDurationMs, 120000);
  assert.equal(h.page.statisticsWeeks.length, 1); assert.equal(h.page.statisticsLoading, false);
  assert.equal(h.page.readingStats.totalSeconds, 0, 'independent statistics view does not mutate the settings overview');
});

test('overlapping statistics date loads accept only the latest response and ignore stale failures', async () => {
  for (const rejectOld of [false, true]) {
    const h = createHarness(); h.page.isLoading = false;
    const oldGate = deferred(); const newGate = deferred();
    h.page.statisticsAnchor = new Date(2026, 11, 12, 12).getTime();
    h.hooks.loadReadingStatistics = async (period, anchor, selected) => {
      await (period === 'week' ? oldGate.promise : newGate.promise);
      return statisticsPageData(period, anchor, selected, period === 'week' ? 1000 : 2000);
    };
    const old = h.page.openStatistics(); await turn();
    const latest = h.page.changeStatisticsPeriod('month'); await turn();
    newGate.resolve(); await latest;
    assert.equal(h.page.statistics.range.period, 'month');
    if (rejectOld) oldGate.reject(new Error('obsolete')); else oldGate.resolve();
    await old;
    assert.equal(h.page.statistics.totalDurationMs, 2000);
    assert.equal(h.page.statisticsError, ''); assert.equal(h.page.statisticsLoading, false);
  }
});

test('leaving or disappearing invalidates pending statistics reads without changing the next route', async () => {
  for (const disappear of [false, true]) {
    const h = createHarness(); h.page.isLoading = false;
    const gate = deferred(); h.hooks.loadReadingStatistics = () => gate.promise;
    const before = clone(h.page.statistics);
    const pending = h.page.openStatistics(); await turn();
    if (disappear) h.page.aboutToDisappear(); else h.page.openShelf();
    gate.resolve(statisticsPageData('week', Date.now())); await pending;
    assert.deepEqual(h.page.statistics, before);
    assert.equal(h.page.statisticsError, '');
    if (!disappear) assert.equal(h.page.route, 'shelf');
  }
});

test('statistics error state retains confirmed data and retry reloads the requested month', async () => {
  const h = createHarness(); h.page.isLoading = false;
  h.hooks.loadReadingStatistics = (period, anchor, selected) => statisticsPageData(period, anchor, selected);
  await h.page.openStatistics(); const confirmed = clone(h.page.statistics);
  h.hooks.loadReadingStatistics = () => { throw new Error('database offline'); };
  await h.page.changeStatisticsPeriod('month');
  assert.match(h.page.statisticsError, /database offline/); assert.deepEqual(h.page.statistics, confirmed);
  assert.equal(h.page.statisticsLoading, false);
  h.hooks.loadReadingStatistics = (period, anchor, selected) => statisticsPageData(period, anchor, selected, 3000);
  await h.page.reloadStatistics();
  assert.equal(h.page.statistics.range.period, 'month'); assert.equal(h.page.statisticsError, '');
});

test('statistics day selection changes ranking scope while period remains; move and mode clear selection', async () => {
  const h = createHarness(); h.page.isLoading = false;
  h.page.statisticsAnchor = new Date(2026, 0, 31, 12).getTime();
  h.hooks.loadReadingStatistics = (period, anchor, selected) => statisticsPageData(period, anchor, selected);
  await h.page.openStatistics(); const date = h.page.statistics.days[0].date;
  await h.page.chooseStatisticsDay(date);
  assert.equal(h.page.statisticsSelectedDate, date); assert.equal(h.page.statistics.rankingDate, date);
  assert.equal(h.page.statistics.range.period, 'week'); assert.equal(h.page.statistics.days.length, 7);
  const count = h.calls.filter(call => call[0] === 'loadReadingStatistics').length;
  await h.page.chooseStatisticsDay('1999-01-01');
  assert.equal(h.calls.filter(call => call[0] === 'loadReadingStatistics').length, count);
  await h.page.chooseStatisticsDay(date); assert.equal(h.page.statisticsSelectedDate, '');
  await h.page.changeStatisticsPeriod('month'); await h.page.moveStatistics(1);
  assert.equal(h.page.statistics.range.startDate, '2026-02-01'); assert.equal(h.page.statistics.range.endDate, '2026-02-28');
  assert.equal(h.page.statisticsSelectedDate, '');
});

test('navigation settings use durable confirmed choices, hide active pages and preserve stable route identifiers', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.applicationVisible = true;
  h.page.route = 'statistics'; const gate = deferred();
  h.hooks.saveHomeNavigationPreferences = () => gate.promise;
  const pending = h.page.updateHomeNavigation(false, true);
  assert.equal(h.page.homeNavigation.showStatistics, true); assert.equal(h.page.navigationSaving, true);
  h.page.openShelf(); assert.equal(h.page.route, 'statistics', 'navigation cannot race the preference commit');
  gate.resolve(); await pending;
  assert.deepEqual(h.page.homeNavigation, { showStatistics: false, showNotes: true });
  assert.equal(h.page.route, 'shelf');
  await h.page.openStatistics(); assert.equal(h.page.route, 'shelf', 'hidden destination cannot be opened by an old callback');
  h.hooks.saveHomeNavigationPreferences = async () => { throw new Error('disk full'); };
  await h.page.updateHomeNavigation(true, false);
  assert.deepEqual(h.page.homeNavigation, { showStatistics: false, showNotes: true });
  assert.match(h.page.noticeText, /导航偏好未保存.*disk full/); assert.equal(h.page.navigationSaving, false);
  assert.equal(navigationModule.exports.visibleHomeRoute('notes', { showStatistics: false, showNotes: true }), 'notes');
  assert.equal(navigationModule.exports.visibleHomeRoute('bookNotes', { showStatistics: true, showNotes: false }), 'shelf');
  assert.equal(navigationModule.exports.visibleHomeRoute('settings', { showStatistics: false, showNotes: false }), 'settings');
});

test('statistics ranking opens only current available books and returns to statistics after snapshot persistence', async () => {
  const h = createHarness(); h.page.isLoading = false;
  const book = bookFixture('statistics-book'); h.hooks.books = [book]; h.page.books = [book];
  h.hooks.loadReadingStatistics = (period, anchor, selected) => statisticsPageData(period, anchor, selected);
  await h.page.openStatistics();
  await h.page.openStatisticsBook({ ...h.page.statistics.books[0], removed: true }); assert.equal(h.page.route, 'statistics');
  await h.page.openStatisticsBook({ ...h.page.statistics.books[0], bookId: '' }); assert.equal(h.page.route, 'statistics');
  await h.page.openStatisticsBook(h.page.statistics.books[0]); assert.equal(h.page.route, 'reader');
  assert.equal(h.page.readerReturnRoute, 'statistics'); h.hooks.ready = true;
  await h.page.probeReaderStartup(h.page.activeSessionId); await h.page.handleReaderEvent(eventFor(h.page, 'opened'));
  const closing = h.page.closeReader(); await turn();
  const snapshot = h.commands.find(command => command.type === 'snapshot');
  await h.page.handleReaderEvent(eventFor(h.page, 'snapshot', { requestId: snapshot.requestId })); await closing;
  assert.equal(h.page.route, 'statistics'); assert.equal(h.page.statisticsError, '');
  assert.ok(h.calls.filter(call => call[0] === 'loadReadingStatistics').length >= 2);
});

test('annual statistics zero-fill twelve month totals and selecting a month drills down without stale day filters', async () => {
  const h = createHarness(); h.page.isLoading = false;
  h.page.statisticsAnchor = new Date(2024, 1, 29, 12).getTime();
  h.hooks.loadReadingStatistics = (period, anchor, selected) => {
    const value = statisticsPageData(period, anchor, selected, 0);
    for (const day of value.days) {
      if (day.date === '2024-02-28') day.durationMs = 250;
      if (day.date === '2024-02-29') day.durationMs = 750;
      if (day.date === '2024-12-31') day.durationMs = 2000;
    }
    return value;
  };
  await h.page.openStatistics(); await h.page.changeStatisticsPeriod('year');
  assert.equal(h.page.statisticsMonths.length, 12);
  assert.equal(h.page.statisticsMonths[0].durationMs, 0);
  assert.deepEqual(h.page.statisticsMonths[1], { month: '2024-02', durationMs: 1000 });
  assert.deepEqual(h.page.statisticsMonths[11], { month: '2024-12', durationMs: 2000 });
  await h.page.chooseStatisticsMonth('2025-01'); assert.equal(h.page.statisticsPeriod, 'year');
  await h.page.chooseStatisticsMonth('2024-02');
  assert.equal(h.page.statisticsPeriod, 'month'); assert.equal(h.page.statistics.days.length, 29);
  assert.equal(h.page.statistics.range.startDate, '2024-02-01'); assert.equal(h.page.statisticsSelectedDate, '');
});

test('late successful navigation preference write persists but does not navigate a released page', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.applicationVisible = true; h.page.route = 'statistics';
  const gate = deferred(); h.hooks.saveHomeNavigationPreferences = () => gate.promise;
  const pending = h.page.updateHomeNavigation(false, false); h.page.aboutToDisappear(); gate.resolve(); await pending;
  assert.deepEqual(h.hooks.homeNavigation, { showStatistics: false, showNotes: false });
  assert.equal(h.page.route, 'statistics'); assert.deepEqual(h.page.homeNavigation, { showStatistics: true, showNotes: true });
  assert.equal(h.page.navigationSaving, false); assert.equal(h.page.noticeText, '');
});

test('dashboard working edits support drag and arrows, protect the last card and discard without persisting', async () => {
  const h = createHarness(); h.page.isLoading = false; await h.page.openStatistics();
  const saved = clone(h.page.dashboardTiles); h.page.editDashboard();
  h.page.changeDashboardTile('totalTime', 'add'); h.page.changeDashboardTile('totalTime', 'up');
  assert.equal(h.calls.some(call => call[0] === 'saveDashboardTiles'), false);
  assert.equal(h.page.dashboardTiles.at(-2), 'totalTime');
  h.page.dashboardDraggedId = 'totalTime'; h.page.dropDashboardTile('readingDaysTotal');
  assert.equal(h.page.dashboardTiles[0], 'totalTime');
  assert.equal(h.page.availableDashboardTiles().includes('totalTime'), false);
  for (const id of h.page.dashboardTiles.slice(1)) h.page.changeDashboardTile(id, 'remove');
  h.page.changeDashboardTile('totalTime', 'remove'); assert.deepEqual(h.page.dashboardTiles, ['totalTime']);
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.dashboardEditing, false);
  assert.deepEqual(h.page.dashboardTiles, saved); assert.equal(h.page.route, 'statistics');
  h.page.editDashboard(); h.page.changeDashboardTile('totalTime', 'add'); h.page.openShelf();
  assert.deepEqual(h.page.dashboardTiles, saved); assert.equal(h.page.dashboardEditing, false);
});

test('dashboard saves one immutable layout only after durable success and blocks navigation until settlement', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.applicationVisible = true; await h.page.openStatistics();
  h.page.editDashboard(); h.page.changeDashboardTile('totalTime', 'add'); const value = clone(h.page.dashboardTiles);
  const gate = deferred(); h.hooks.saveDashboardTiles = () => gate.promise;
  const saving = h.page.saveDashboard(); await turn();
  assert.equal(h.page.dashboardSaving, true); h.page.openShelf(); assert.equal(h.page.route, 'statistics');
  h.page.changeDashboardTile('notesTotal', 'add'); await h.page.saveDashboard();
  assert.deepEqual(h.page.dashboardTiles, value); assert.equal(h.calls.filter(call => call[0] === 'saveDashboardTiles').length, 1);
  assert.notDeepEqual(h.page.savedDashboardTiles, value); gate.resolve(); await saving;
  assert.equal(h.page.dashboardEditing, false); assert.equal(h.page.dashboardSaving, false);
  assert.deepEqual(h.page.savedDashboardTiles, value); assert.deepEqual(h.hooks.dashboardTiles, value);
  h.page.editDashboard(); h.page.changeDashboardTile('topBook', 'remove'); h.page.discardDashboard();
  assert.deepEqual(h.page.dashboardTiles, value);
  const reopened = createHarness(); reopened.hooks.dashboardTiles = value; reopened.page.context = {};
  await reopened.page.loadApplication(); assert.deepEqual(reopened.page.dashboardTiles, value);
});

test('failed layout commit retains working edits and confirmed layout for retry without reporting success', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.applicationVisible = true; await h.page.openStatistics();
  const saved = clone(h.page.savedDashboardTiles); h.page.editDashboard(); h.page.changeDashboardTile('totalTime', 'add');
  const working = clone(h.page.dashboardTiles); h.hooks.saveDashboardTiles = async () => { throw new Error('disk full'); };
  await h.page.saveDashboard(); assert.equal(h.page.dashboardEditing, true); assert.equal(h.page.dashboardSaving, false);
  assert.deepEqual(h.page.dashboardTiles, working); assert.deepEqual(h.page.savedDashboardTiles, saved);
  assert.match(h.page.noticeText, /布局未保存.*disk full/);
  h.hooks.saveDashboardTiles = async () => {}; await h.page.saveDashboard();
  assert.equal(h.page.dashboardEditing, false); assert.deepEqual(h.page.savedDashboardTiles, working); assert.equal(h.page.noticeText, '');
});

test('late dashboard save settles on disk without reviving the released editing UI', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.applicationVisible = true; await h.page.openStatistics();
  const old = clone(h.page.dashboardTiles); h.page.editDashboard(); h.page.changeDashboardTile('totalTime', 'add');
  const value = clone(h.page.dashboardTiles); const gate = deferred(); h.hooks.saveDashboardTiles = () => gate.promise;
  const saving = h.page.saveDashboard(); h.page.aboutToDisappear(); gate.resolve(); await saving;
  assert.deepEqual(h.hooks.dashboardTiles, value); assert.deepEqual(h.page.dashboardTiles, old);
  assert.equal(h.page.dashboardEditing, false); assert.equal(h.page.dashboardSaving, false); assert.equal(h.page.noticeText, '');
});

test('dashboard and top-book daily response stages cannot overwrite a newer scope or a departed page', async () => {
  for (const stage of ['summary', 'bookDays']) {
    const h = createHarness(); h.page.isLoading = false; const gate = deferred(); let count = 0;
    h.hooks.loadReadingStatistics = (period, anchor, selected) => statisticsPageData(period, anchor, selected);
    if (stage === 'summary') h.hooks.loadDashboardSummary = async anchor => {
      if (++count === 1) await gate.promise;
      return { ...dashboardStatsModule.exports.emptyDashboardSummary(anchor), notesCount: count === 1 ? 1 : 2 };
    };
    else h.hooks.loadDashboardBookDays = async (_id, anchor) => {
      if (++count === 1) await gate.promise;
      return dashboardStatsModule.exports.trailingReadingDays(anchor, 30);
    };
    const old = h.page.openStatistics(); await turn(); await h.page.changeStatisticsPeriod('month');
    const confirmed = clone(h.page.statistics); const dashboard = clone(h.page.dashboard); const days = clone(h.page.dashboardTopDays);
    gate.resolve(); await old;
    assert.deepEqual(h.page.statistics, confirmed); assert.deepEqual(h.page.dashboard, dashboard); assert.deepEqual(h.page.dashboardTopDays, days);
    const leaving = deferred(); h.hooks.loadDashboardSummary = () => leaving.promise;
    const pending = h.page.reloadStatistics(); await turn(); h.page.openShelf(); leaving.resolve(dashboard); await pending;
    assert.equal(h.page.route, 'shelf'); assert.deepEqual(h.page.statistics, confirmed);
  }
});

test('all-history year switching keeps scope totals, filters selectable years and selected day changes only ranking', async () => {
  const h = createHarness(); h.page.isLoading = false; h.page.statisticsAnchor = new Date(2026, 11, 12, 12).getTime();
  h.hooks.loadReadingStatistics = (period, anchor, selected) => {
    const result = statisticsPageData(period, anchor, selected, 4000); result.years = [2024, 2026];
    result.rankingDurationMs = selected ? 1000 : 4000; return result;
  };
  h.hooks.loadDashboardSummary = anchor => ({ ...dashboardStatsModule.exports.emptyDashboardSummary(anchor), totalDurationMs: 10000 });
  await h.page.openStatistics(); await h.page.changeStatisticsPeriod('all'); await h.page.selectStatisticsYear(2024);
  assert.equal(h.page.statistics.range.period, 'all'); assert.equal(h.page.statistics.days.length, 366);
  assert.equal(h.page.statistics.range.startDate, '2024-01-01'); assert.equal(h.page.dashboardPercentage(), 40);
  await h.page.chooseStatisticsDay('2024-02-29'); assert.equal(h.page.statistics.rankingDurationMs, 1000);
  assert.equal(h.page.dashboardPercentage(), 40, 'period summary retains whole scope when ranking selects one day');
  await h.page.selectStatisticsYear(2025); assert.equal(h.page.statistics.range.startDate, '2024-01-01');
  await h.page.selectStatisticsYear(2026); assert.equal(h.page.statisticsSelectedDate, ''); assert.equal(h.page.statistics.days.length, 365);
});

test('dashboard uses scoped first available book and separate daily series, cumulative trends and completion mean', async () => {
  const h = createHarness(); h.page.isLoading = false;
  h.hooks.loadReadingStatistics = (period, anchor, selected) => {
    const value = statisticsPageData(period, anchor, selected); value.books.unshift({ ...value.books[0], bookId: 'removed', removed: true }); return value;
  };
  await h.page.openStatistics(); assert.equal(h.page.dashboardTopBook().bookId, 'statistics-book');
  assert.equal(h.calls.find(call => call[0] === 'loadDashboardBookDays')[1], 'statistics-book');
  const days = [100, 0, 200].map((durationMs, i) => ({ date: '2026-12-' + (i + 10), durationMs, sessionCount: 1 }));
  const cumulative = h.page.dashboardTrendPoints(days, true); const daily = h.page.dashboardTrendPoints(days, false);
  assert.equal(h.page.dashboardWindowDuration(days), 300); assert.equal(cumulative[0][1], cumulative[1][1]);
  assert.ok(cumulative[2][1] < cumulative[0][1]); assert.equal(daily[1][1], 58); assert.ok(daily[0][1] > daily[2][1]);
  assert.equal(h.page.completionPercentage(), 0); h.page.dashboard.completionBooks = [{ progress: 0.6 }, { progress: 0.9 }];
  assert.equal(h.page.completionPercentage(), 75); h.page.dashboard.totalDurationMs = 0; assert.equal(h.page.dashboardPercentage(), 0);
});

test('dashboard original-note navigation preserves CFI and rejects editing, removed or stale book actions', async () => {
  const h = createHarness(); h.page.isLoading = false; const book = bookFixture('dashboard-cfi-book'); h.page.books = [book];
  await h.page.openStatistics(); const target = 'epubcfi(/6/8!/4/2/1:55)';
  h.page.editDashboard(); await h.page.openDashboardBook(book.id, target); assert.equal(h.page.route, 'statistics');
  h.page.discardDashboard(); await h.page.openDashboardBook('removed', target); assert.equal(h.page.route, 'statistics');
  await h.page.openDashboardBook(book.id, target); assert.equal(h.page.route, 'reader');
  assert.equal(h.page.readerReturnRoute, 'statistics'); assert.equal(h.page.readerStartLocation, target);
});

test('dashboard drag can move the first card directly to the last and the last to the first', async () => {
  const h = createHarness(); h.page.isLoading = false; await h.page.openStatistics(); h.page.editDashboard();
  h.page.dashboardTiles = ['totalTime', 'booksTotal', 'notesTotal'];
  const drag = h.page.startDashboardDrag('totalTime'); assert.equal(drag.extraInfo, 'totalTime'); assert.equal(typeof drag.builder, 'function');
  h.page.dropDashboardTile('notesTotal'); assert.deepEqual(h.page.dashboardTiles, ['booksTotal', 'notesTotal', 'totalTime']);
  h.page.startDashboardDrag('totalTime'); h.page.dropDashboardTile('booksTotal');
  assert.deepEqual(h.page.dashboardTiles, ['totalTime', 'booksTotal', 'notesTotal']);
  const saved = clone(h.page.dashboardTiles); h.page.startDashboardDrag('totalTime'); h.page.dropDashboardTile('totalTime');
  assert.deepEqual(h.page.dashboardTiles, saved); h.page.startDashboardDrag('invalid'); h.page.dropDashboardTile('notesTotal');
  assert.deepEqual(h.page.dashboardTiles, saved); h.page.discardDashboard();
  assert.deepEqual(h.page.startDashboardDrag('totalTime'), {}); assert.equal(h.page.dashboardDraggedId, '');
});

function tagsPageHarness() {
  const h = createHarness(); h.page.isLoading = false; h.page.applicationVisible = true;
  const a = bookFixture('tag-book-a'); const b = bookFixture('tag-book-b'); const c = bookFixture('tag-book-c');
  h.hooks.books = [a, b, c]; h.page.books = clone(h.hooks.books);
  h.hooks.bookTags = [{ id: 'tag-a', name: '文学', color: '#315d53', bookCount: 2 }, { id: 'tag-b', name: '长篇', color: '#bbccdd', bookCount: 1 }];
  h.hooks.bookTagLinks = [{ bookId: a.id, tagId: 'tag-a' }, { bookId: a.id, tagId: 'tag-b' }, { bookId: b.id, tagId: 'tag-a' }];
  h.page.bookTags = clone(h.hooks.bookTags); h.page.bookTagLinks = clone(h.hooks.bookTagLinks); h.page.refreshShelf();
  return h;
}

test('shelf tag filters use AND, mutually exclusive untagged, combine group/query and stay out of preferences', async () => {
  const h = tagsPageHarness(); h.page.chooseTagFilter('tag-a'); assert.equal(h.page.shelfBooks.length, 2);
  h.page.chooseTagFilter('tag-b'); assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['tag-book-a']);
  h.page.chooseTagFilter(bookTagsModule.exports.NO_TAG_FILTER); assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['tag-book-c']);
  h.page.chooseTagFilter('tag-a'); assert.deepEqual(h.page.shelfTagFilter, ['tag-a']);
  h.page.shelfGroups = [{ id: 'group-a', name: '分组' }]; h.page.shelfAssignments = [{ bookId: 'tag-book-b', groupId: 'group-a' }];
  await h.page.updateShelf('title', 'epub', 'reading', 'group-a'); assert.deepEqual(h.page.shelfBooks.map(book => book.id), ['tag-book-b']);
  h.page.changeShelfQuery('tag-book-a'); assert.equal(h.page.shelfBooks.length, 0);
  assert.ok(h.savedShelfSettings.every(value => !Object.hasOwn(value, 'tags'))); h.page.chooseTagFilter('unknown'); assert.deepEqual(h.page.shelfTagFilter, ['tag-a']);
  h.hooks.bookTags = []; h.hooks.bookTagLinks = []; await h.page.reloadBooks(); assert.deepEqual(h.page.shelfTagFilter, []);
});

test('tag modal guards home navigation, import, grouping, removal and reader opening; Back discards only drafts', async () => {
  const h = tagsPageHarness(); h.page.openTagPanel(h.page.books[0]); assert.equal(h.page.tagPanel, true);
  h.page.tagNameDraft = '未保存'; h.page.openShelf(); await h.page.openStatistics(); h.page.openGroupPanel(); h.page.openBookGroup(h.page.books[1]);
  h.page.requestRemoveBook(h.page.books[0]); await h.page.openBook(h.page.books[0]);
  assert.equal(h.page.route, 'shelf'); assert.equal(h.page.groupPanel, false); assert.equal(h.page.pendingRemoval, null);
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.tagPanel, false); assert.equal(h.page.tagNameDraft, '');
  assert.equal(h.calls.some(call => call[0] === 'createBookTag'), false);
  h.page.openTagPanel(bookFixture('removed-book')); assert.equal(h.page.tagPanel, false);
});

test('tag creation and assignment commit independently and retry reuses an existing name without recoloring it', async () => {
  const h = tagsPageHarness(); h.page.openTagPanel(h.page.books[0]); h.page.tagNameDraft = '新标签'; h.page.tagColorDraft = '#abcdef';
  h.hooks.addBookTag = async () => { throw new Error('cannot attach'); };
  await h.page.savePanelTag(); const created = h.hooks.bookTags.find(tag => tag.name === '新标签');
  assert.ok(created); assert.match(h.page.noticeText, /标签已准备好，添加到书籍失败/); assert.equal(h.page.tagNameDraft, '新标签');
  h.page.clearNotice(); h.hooks.addBookTag = async () => {}; h.page.tagColorDraft = '#112233'; await h.page.savePanelTag();
  assert.equal(h.hooks.bookTags.filter(tag => tag.name === '新标签').length, 1); assert.equal(created.color, '#abcdef');
  assert.ok(h.page.bookTagLinks.some(link => link.bookId === 'tag-book-a' && link.tagId === created.id)); assert.equal(h.page.tagNameDraft, '');
});

test('tag assignments persist immediately, reject duplicate clicks and retain the previous view on write failure', async () => {
  const h = tagsPageHarness(); h.page.openTagPanel(h.page.books[1]); const tag = h.page.bookTags[1];
  const gate = deferred(); h.hooks.addBookTag = () => gate.promise; const pending = h.page.togglePanelBookTag(tag);
  await h.page.togglePanelBookTag(tag); h.page.closeTagPanel(); assert.equal(h.page.tagPanel, true); assert.equal(h.page.tagBusy, true);
  assert.equal(h.calls.filter(call => call[0] === 'addBookTag').length, 1); gate.resolve(); await pending;
  assert.equal(h.page.tagAttached(tag.id), true); h.hooks.removeBookTag = async () => { throw new Error('write failed'); };
  await h.page.togglePanelBookTag(tag); assert.equal(h.page.tagAttached(tag.id), true); assert.match(h.page.noticeText, /书籍标签未保存/);
  h.hooks.removeBookTag = async () => {}; await h.page.togglePanelBookTag(tag); assert.equal(h.page.tagAttached(tag.id), false);
});

test('tag color saves immediately while unsaved rename survives, and stale edit callbacks resolve current tag data', async () => {
  const h = tagsPageHarness(); h.page.openTagPanel(); const old = clone(h.page.bookTags[0]); h.page.editPanelTag(old);
  h.page.tagNameDraft = '新书名标签'; await h.page.choosePanelTagColor('#123456');
  assert.equal(h.hooks.bookTags[0].name, '文学'); assert.equal(h.hooks.bookTags[0].color, '#123456'); assert.equal(h.page.tagNameDraft, '新书名标签');
  await h.page.savePanelTag(); assert.equal(h.hooks.bookTags[0].name, '新书名标签');
  h.page.editPanelTag(old); assert.equal(h.page.tagNameDraft, '新书名标签'); assert.equal(h.page.tagColorDraft, '#123456');
  h.hooks.recolorBookTag = async () => { throw new Error('read only'); }; await h.page.choosePanelTagColor('#112233');
  assert.equal(h.page.tagColorDraft, '#123456'); assert.equal(h.hooks.bookTags[0].color, '#123456'); assert.match(h.page.noticeText, /颜色未保存/);
});

test('global tag deletion requires confirmation, removes selected filter and relations while retaining books', async () => {
  const h = tagsPageHarness(); h.page.chooseTagFilter('tag-a'); h.page.openTagPanel(); const tag = h.page.bookTags[0];
  await h.page.deletePanelTag(tag); assert.equal(h.calls.some(call => call[0] === 'deleteBookTag'), false);
  assert.equal(h.page.confirmDeleteTagId, tag.id); await h.page.deletePanelTag(tag);
  assert.equal(h.page.bookTags.some(item => item.id === tag.id), false); assert.equal(h.page.bookTagLinks.some(link => link.tagId === tag.id), false);
  assert.deepEqual(h.page.shelfTagFilter, []); assert.equal(h.page.books.length, 3); assert.equal(h.page.confirmDeleteTagId, '');
});

test('committed tag writes report refresh failure truthfully and explicit refresh recovers current data', async () => {
  for (const operation of ['add', 'color', 'delete', 'create']) {
    const h = tagsPageHarness(); h.page.openTagPanel(operation === 'add' ? h.page.books[1] : null); const tag = h.page.bookTags[1];
    h.hooks.listBookTags = async () => { throw new Error('database busy'); };
    if (operation === 'add') await h.page.togglePanelBookTag(tag);
    if (operation === 'color') { h.page.editPanelTag(tag); await h.page.choosePanelTagColor('#123456'); }
    if (operation === 'delete') { await h.page.deletePanelTag(tag); await h.page.deletePanelTag(tag); }
    if (operation === 'create') { h.page.tagNameDraft = 'committed'; await h.page.savePanelTag(); }
    assert.match(h.page.noticeText, /已保存.*刷新失败|已删除.*刷新失败/, operation);
    h.hooks.listBookTags = null; await h.page.reloadPanelTags(); assert.equal(h.page.noticeText, '');
    if (operation === 'add') assert.equal(h.page.tagAttached(tag.id), true);
    if (operation === 'color') assert.equal(h.page.bookTags.find(item => item.id === tag.id).color, '#123456');
    if (operation === 'delete') assert.equal(h.page.bookTags.some(item => item.id === tag.id), false);
    if (operation === 'create') assert.equal(h.page.bookTags.some(item => item.name === 'committed'), true);
  }
});

test('tag field edits never undo a committed color or name when the canonical list refresh fails', async () => {
  for (const first of ['color', 'name']) {
    const h = tagsPageHarness(); h.page.openTagPanel(); const tag = h.page.bookTags[0]; h.page.editPanelTag(tag);
    h.hooks.listBookTags = async () => { throw new Error('refresh unavailable'); };
    if (first === 'color') {
      await h.page.choosePanelTagColor('#112233'); assert.equal(h.hooks.bookTags[0].color, '#112233');
      assert.equal(h.page.bookTags[0].color, '#315d53', 'stale UI snapshot is deliberately retained on refresh failure');
      h.page.tagNameDraft = '新名称'; await h.page.savePanelTag();
    } else {
      h.page.tagNameDraft = '新名称'; await h.page.savePanelTag(); assert.equal(h.hooks.bookTags[0].name, '新名称');
      assert.equal(h.page.bookTags[0].name, '文学'); await h.page.choosePanelTagColor('#112233');
    }
    assert.equal(h.hooks.bookTags[0].name, '新名称'); assert.equal(h.hooks.bookTags[0].color, '#112233');
    assert.equal(h.calls.some(call => call[0] === 'updateBookTag'), false, 'independent field edits never send a full stale tag');
    h.hooks.listBookTags = null; await h.page.reloadPanelTags();
    assert.equal(h.page.bookTags[0].name, '新名称'); assert.equal(h.page.bookTags[0].color, '#112233');
  }
});

test('tag write and refresh results after page release persist but cannot revive modal, drafts or notices', async () => {
  for (const stage of ['write', 'refresh']) {
    const h = tagsPageHarness(); h.page.openTagPanel(h.page.books[1]); const tag = h.page.bookTags[1]; const previous = clone(h.page.bookTagLinks);
    const gate = deferred(); if (stage === 'write') h.hooks.addBookTag = () => gate.promise;
    else h.hooks.listBookTagLinks = async () => { await gate.promise; return h.hooks.bookTagLinks; };
    const pending = h.page.togglePanelBookTag(tag); await turn(); h.page.aboutToDisappear(); gate.resolve(); await pending;
    assert.ok(h.hooks.bookTagLinks.some(link => link.bookId === 'tag-book-b' && link.tagId === tag.id));
    assert.equal(h.page.tagPanel, false); assert.equal(h.page.tagBusy, false); assert.deepEqual(h.page.bookTagLinks, previous); assert.equal(h.page.noticeText, '');
  }
});

function detailHarness(overrides = {}) {
  const h = tagsPageHarness();
  h.page.context = { filesDir: '/private' };
  for (const book of h.hooks.books) h.hooks.bookDetails.set(book.id, bookDetailFixture(book));
  h.detail = h.hooks.bookDetails.get(h.hooks.books[0].id);
  Object.assign(h.detail, overrides);
  return h;
}

test('book detail waits for reading writes, uses the stored last read date and requests daily pages by offset', async () => {
  const h = detailHarness(); const { page, detail } = h;
  const gate = deferred(); h.hooks.flush = () => gate.promise;
  await page.openBookDetail(bookFixture('removed'));
  assert.equal(page.route, 'shelf'); assert.equal(h.calls.length, 0);
  const opening = page.openBookDetail(page.books[0]);
  assert.equal(page.route, 'bookDetail'); assert.equal(page.detailLoading, true);
  assert.deepEqual(h.calls, [['flush']]);
  page.editBookDetail(); await page.readBookFromDetail();
  assert.equal(page.detailEditing, false); assert.equal(page.activeBook, null);
  detail.book.createdAt = new Date(2020, 4, 6, 12).getTime();
  detail.book.lastReadAt = new Date(2026, 11, 12, 12).getTime();
  detail.updatedAt = new Date(2026, 11, 14, 12).getTime();
  gate.resolve(); await opening;
  assert.deepEqual(h.calls.filter(c => c[0] === 'loadBookDetails'), [['loadBookDetails', detail.book.id, 0]]);
  assert.deepEqual(page.bookDetails, detail); assert.equal(page.detailLoading, false);
  assert.equal(page.detailDate(page.bookDetails.book.lastReadAt, true), '2026-12-12');
  assert.equal(page.detailDate(0, true), '尚未阅读');
  assert.match(originalPage, /detailFact\('最近阅读',\s*this\.detailDate\(this\.bookDetails!\.book\.lastReadAt,\s*true\)\)/);
  assert.equal(h.calls.some(c => ['remember', 'startReading'].includes(c[0])), false);
  detail.days = Array.from({ length: 51 }, (_, index) => ({
    date: modelModule.exports.readingDateKey(new Date(2026, 11, 12 - index, 12).getTime()), durationMs: 1000, sessionCount: 1
  }));
  detail.dayCount = detail.days.length;
  await page.reloadBookDetail(50);
  assert.equal(page.bookDetails.dayOffset, 50); assert.deepEqual(page.bookDetails.days, detail.days.slice(50));
  await page.changeBookRating(4.5);
  assert.deepEqual(h.calls.filter(c => c[0] === 'loadBookDetails').at(-1), ['loadBookDetails', detail.book.id, 50]);
  assert.equal(page.bookDetails.book.lastReadAt, detail.book.lastReadAt);
});

test('book detail keeps title and author drafts separate from immediate rating and cover changes until explicit save', async () => {
  const h = detailHarness(); const { page, detail } = h; const original = clone(detail.book);
  await page.openBookDetail(page.books[0]);
  await page.chooseBookCover(); assert.equal(h.calls.some(c => c[0] === 'select'), false);
  page.editBookDetail(); assert.equal(page.detailTitleDraft, original.title); assert.equal(page.detailAuthorDraft, original.author);
  page.detailTitleDraft = '  我的书名  '; page.detailAuthorDraft = '  我的作者  ';
  await page.changeBookRating(4.5); assert.equal(page.detailRatingValue, 4.5); assert.equal(detail.rating, 4.5);
  const before = page.shelfBookKey(page.books[0]);
  h.hooks.select = async () => ['file://docs/cover.jpg']; await page.chooseBookCover();
  const options = h.calls.find(c => c[0] === 'select')[1];
  assert.equal(options.maxSelectNumber, 1); assert.match(options.fileSuffixFilters.join(','), /\.png/);
  assert.deepEqual(h.calls.filter(c => c[0] === 'replaceBookCover'), [['replaceBookCover', original.id, 'file://docs/cover.jpg']]);
  assert.equal(page.detailCoverPixelMap.path, detail.coverPath); assert.equal(page.shelfCoverPath(original.id), detail.coverPath);
  assert.notEqual(page.shelfBookKey(page.books[0]), before);
  assert.deepEqual(page.bookDetails.book, original); assert.equal(page.detailEditing, true);
  assert.equal(page.detailTitleDraft, '  我的书名  '); assert.equal(page.detailAuthorDraft, '  我的作者  ');
  assert.equal(h.calls.some(c => c[0] === 'saveBookMetadata'), false);
  await page.saveBookDetail();
  assert.deepEqual(h.calls.filter(c => c[0] === 'saveBookMetadata'), [['saveBookMetadata', original.id, '  我的书名  ', '  我的作者  ']]);
  assert.equal(page.detailEditing, false); assert.equal(page.detailTitleDraft, ''); assert.equal(page.detailAuthorDraft, '');
  assert.equal(page.bookDetails.book.title, '我的书名'); assert.equal(page.bookDetails.book.author, '我的作者');
  assert.equal(page.books[0].title, '我的书名'); assert.equal(page.bookDetails.rating, 4.5);
  assert.equal(page.bookDetails.coverPath, detail.coverPath); assert.equal(page.bookDetails.metadataEdited, true);
  await page.changeBookRating(0); assert.equal(page.detailRatingValue, 0); assert.equal(detail.rating, 0);
  page.closeBookDetail(); assert.equal(page.route, 'shelf');
});

test('book detail blocks duplicate saves and navigation during a write and preserves newer drafts through confirmation', async () => {
  const h = detailHarness(); const { page } = h; await page.openBookDetail(page.books[0]); page.editBookDetail();
  page.detailTitleDraft = '提交中'; page.detailAuthorDraft = '作者';
  const gate = deferred(); h.hooks.saveBookMetadata = () => gate.promise;
  const pending = page.saveBookDetail(); assert.equal(page.detailBusy, true);
  await page.saveBookDetail(); await page.changeBookRating(5); await page.chooseBookCover(); await page.readBookFromDetail();
  assert.equal(page.onBackPress(), true); page.openShelf(); assert.equal(page.route, 'bookDetail');
  assert.equal(page.detailEditing, true); assert.equal(h.calls.filter(c => c[0] === 'saveBookMetadata').length, 1);
  assert.equal(h.calls.some(c => ['setBookRating', 'select'].includes(c[0])), false);
  page.detailTitleDraft = '后续修改'; gate.resolve(); await pending;
  assert.equal(page.detailEditing, true); assert.equal(page.detailTitleDraft, '后续修改');
  assert.equal(page.bookDetails.book.title, '提交中'); assert.equal(page.detailBusy, false);
});

test('book detail distinguishes failed writes from failed refreshes for metadata, rating and cover, then retries without rewriting', async () => {
  for (const field of ['saveBookMetadata', 'setBookRating', 'replaceBookCover']) {
    for (const committed of [false, true]) {
      const h = detailHarness(); const { page, detail } = h; const previous = clone(detail);
      await page.openBookDetail(page.books[0]); page.editBookDetail();
      page.detailTitleDraft = '新书名'; page.detailAuthorDraft = '新作者';
      h.hooks.select = async () => ['file://docs/new.webp'];
      const fail = async () => { throw new Error('disk busy'); };
      if (committed) h.hooks.loadBookDetails = fail;
      else h.hooks[field] = fail;
      if (field === 'saveBookMetadata') await page.saveBookDetail();
      if (field === 'setBookRating') await page.changeBookRating(1.5);
      if (field === 'replaceBookCover') await page.chooseBookCover();
      assert.match(page.noticeText, committed ? /已(?:保存|更换).*刷新失败.*disk busy/ : /未(?:保存|更换).*disk busy/);
      assert.equal(page.detailEditing, true); assert.equal(page.detailTitleDraft, '新书名'); assert.equal(page.detailAuthorDraft, '新作者');
      assert.equal(page.detailBusy, false); assert.equal(page.detailLoading, false);
      assert.equal(page.detailRatingValue, committed && field === 'setBookRating' ? 1.5 : previous.rating);
      if (!committed) assert.deepEqual(detail, previous);
      else if (field === 'saveBookMetadata') assert.equal(detail.book.title, '新书名');
      else if (field === 'replaceBookCover') assert.notEqual(detail.coverPath, previous.coverPath);
      else assert.equal(detail.rating, 1.5);
      h.hooks.loadBookDetails = null; await page.reloadBookDetail();
      assert.deepEqual(page.bookDetails, detail); assert.equal(page.detailError, '');
      assert.equal(h.calls.filter(c => c[0] === field).length, 1, 'refresh must not repeat the write');
      page.aboutToDisappear();
    }
  }
});

test('book detail tag management targets only the edited book and Back dismisses notice, tag panel, draft and detail in order', async () => {
  const h = detailHarness(); const { page } = h; const [book, other] = page.books;
  await page.openBookDetail(book); page.openTagPanel(book); assert.equal(page.tagPanel, false);
  page.editBookDetail(); page.detailTitleDraft = '暂存'; page.openTagPanel(other); assert.equal(page.tagPanel, false);
  page.openTagPanel(page.bookDetails.book); assert.equal(page.tagPanel, true); assert.equal(page.tagBookTarget.id, book.id);
  const tag = page.bookTags[0]; await page.togglePanelBookTag(tag);
  assert.equal(page.tagsForBook(book.id).some(item => item.id === tag.id), false);
  assert.equal(page.tagsForBook(other.id).some(item => item.id === tag.id), true);
  await page.saveBookDetail(); await page.changeBookRating(2); await page.chooseBookCover();
  assert.equal(h.calls.some(c => ['setBookRating', 'select', 'saveBookMetadata'].includes(c[0])), false);
  page.tagNameDraft = '临时标签'; page.showNotice('提醒');
  assert.equal(page.onBackPress(), true); assert.equal(page.noticeText, ''); assert.equal(page.tagPanel, true);
  assert.equal(page.onBackPress(), true); assert.equal(page.tagPanel, false); assert.equal(page.tagNameDraft, '');
  assert.equal(page.detailTitleDraft, '暂存'); assert.equal(page.detailEditing, true);
  assert.equal(page.onBackPress(), true); assert.equal(page.detailEditing, false); assert.equal(page.detailTitleDraft, '');
  assert.equal(page.route, 'bookDetail'); assert.equal(page.bookDetails.book.title, book.title);
  assert.equal(page.onBackPress(), true); assert.equal(page.route, 'shelf'); assert.equal(page.bookDetails, null);
  assert.equal(page.detailSessionId, ''); assert.equal(page.detailBookId, ''); assert.equal(page.onBackPress(), false);
});

test('book detail picker cancellation, failure and stale same-book selection preserve the current draft', async () => {
  const h = detailHarness({ coverPath: '/private/old.png' }); const { page } = h;
  await page.openBookDetail(page.books[0]); page.editBookDetail();
  const first = page.detailCoverPixelMap; const session = page.detailSessionId;
  page.detailTitleDraft = '保留草稿';
  for (const result of [[], [''], ['one', 'two']]) {
    h.hooks.select = async () => result;
    await page.chooseBookCover();
    assert.equal(page.detailBusy, false); assert.equal(page.noticeText, '');
    assert.equal(page.detailTitleDraft, '保留草稿'); assert.equal(page.detailCoverPixelMap, first);
  }
  h.hooks.select = async () => { throw new Error('picker unavailable'); };
  await page.chooseBookCover(); assert.match(page.noticeText, /封面未更换.*picker unavailable/); page.clearNotice();
  const oldPicker = deferred(); h.hooks.select = () => oldPicker.promise;
  const pending = page.chooseBookCover(); assert.equal(page.detailBusy, true);
  page.aboutToDisappear(); assert.equal(first.releases, 1); assert.equal(page.detailCoverPixelMap, null);
  page.applicationVisible = true; page.openShelf(); await page.openBookDetail(page.books[0]); page.editBookDetail();
  assert.notEqual(page.detailSessionId, session); page.detailTitleDraft = '新会话';
  const newPicker = deferred(); h.hooks.select = () => newPicker.promise;
  const current = page.chooseBookCover(); oldPicker.resolve(['file://docs/old.jpg']); await pending;
  assert.equal(page.detailBusy, true); assert.equal(page.detailTitleDraft, '新会话');
  assert.equal(page.noticeText, ''); assert.equal(h.calls.some(c => c[0] === 'replaceBookCover'), false);
  newPicker.resolve([]); await current; assert.equal(page.detailBusy, false); page.aboutToDisappear();
});

test('book detail ignores superseded reads, rejected old requests and mismatched rows', async () => {
  const h = detailHarness(); const { page, detail } = h;
  await page.openBookDetail(page.books[0]);
  for (const lateError of [false, true]) {
    const gate = deferred(); h.hooks.loadBookDetails = () => gate.promise;
    const older = page.reloadBookDetail(50); await turn();
    h.hooks.loadBookDetails = null; await page.reloadBookDetail(0);
    if (lateError) gate.reject(new Error('obsolete read'));
    else gate.resolve({ ...detail, rating: 0, dayOffset: 50 });
    await older; assert.deepEqual(page.bookDetails, detail); assert.equal(page.detailError, '');
    assert.equal(page.detailLoading, false); assert.equal(page.detailRatingValue, detail.rating);
  }
  h.hooks.loadBookDetails = async () => bookDetailFixture(page.books[1]); await page.reloadBookDetail();
  assert.match(page.detailError, /不匹配/); assert.deepEqual(page.bookDetails, detail);
  h.hooks.loadBookDetails = null; await page.reloadBookDetail(); assert.equal(page.detailError, '');
});

test('book detail releases old, superseded and unmounted covers exactly once and retries failed decodes', async () => {
  const h = detailHarness({ coverPath: 'first.png' }); const { page, detail } = h;
  await page.openBookDetail(page.books[0]); const first = page.detailCoverPixelMap;
  await page.reloadBookDetail(); assert.equal(page.detailCoverPixelMap, first); assert.equal(first.releases, 0);
  const gate = deferred(); const late = coverPixels('late.png'); detail.coverPath = late.path;
  h.hooks.loadBookCoverPixelMap = () => gate.promise;
  const older = page.reloadBookDetail(); await turn();
  h.hooks.loadBookCoverPixelMap = null; detail.coverPath = 'current.png'; await page.reloadBookDetail();
  const current = page.detailCoverPixelMap; assert.equal(first.releases, 1);
  gate.resolve(late); await older; assert.equal(late.releases, 1); assert.equal(page.detailCoverPixelMap, current);
  detail.coverPath = 'broken.png'; h.hooks.loadBookCoverPixelMap = async () => { throw new Error('invalid image'); };
  await page.reloadBookDetail(); assert.equal(current.releases, 1); assert.equal(page.detailCoverUnavailable, true);
  assert.equal(page.detailCoverPixelMap, null); assert.equal(page.detailActionReady(), true);
  h.hooks.loadBookCoverPixelMap = null; await page.reloadBookDetail(); const retried = page.detailCoverPixelMap;
  assert.equal(retried.path, detail.coverPath); assert.equal(page.detailCoverUnavailable, false);
  const pending = deferred(); const gone = coverPixels('gone.png'); detail.coverPath = gone.path;
  h.hooks.loadBookCoverPixelMap = () => pending.promise; const loading = page.reloadBookDetail(); await turn();
  page.aboutToDisappear(); pending.resolve(gone); await loading;
  assert.equal(retried.releases, 1); assert.equal(gone.releases, 1); assert.equal(page.detailCoverPixelMap, null);
  assert.equal(page.bookDetails, null); assert.equal(page.detailLoading, false);
});

test('book detail returns from reading to the originating session with fresh progress and the same shelf page', async () => {
  const h = detailHarness({ coverPath: 'a.png' }); const { page } = h;
  h.hooks.books.push(...Array.from({ length: 50 }, (_, i) => ({ ...bookFixture('new-' + i), lastReadAt: 100 + i })));
  await page.reloadBooks(); page.shelfPageIndex = 1;
  const target = page.visibleShelf()[0]; const detail = h.hooks.bookDetails.get(target.id);
  await page.openBookDetail(target); const session = page.detailSessionId; const original = page.detailCoverPixelMap;
  assert.ok(original); await page.readBookFromDetail();
  assert.equal(page.route, 'reader'); assert.equal(page.activeBook.id, target.id);
  assert.equal(page.readerReturnRoute, 'bookDetail'); assert.equal(page.readerDetailSessionId, session);
  assert.equal(original.releases, 1); assert.equal(page.detailCoverPixelMap, null);
  const gate = deferred(); h.hooks.flush = () => gate.promise;
  const closing = page.closeReader(); await turn(); assert.equal(page.route, 'reader');
  detail.book.progress = 0.77; detail.book.lastReadAt = 8000; detail.totalDurationMs += 37000;
  gate.resolve(); await closing;
  assert.equal(page.route, 'bookDetail'); assert.equal(page.detailSessionId, session);
  assert.deepEqual(page.bookDetails, detail); assert.equal(page.readerDetailSessionId, '');
  const restored = page.detailCoverPixelMap; assert.ok(restored); assert.notEqual(restored, original);
  page.closeBookDetail(); assert.equal(restored.releases, 1); assert.equal(page.route, 'shelf');
  assert.equal(page.shelfPageIndex, 1); assert.equal(page.books.find(item => item.id === target.id).progress, 0.77);
});

test('book detail ignores a delayed file check after switching books or entering edit mode', async () => {
  const h = detailHarness(); const { page } = h; const [a, b] = page.books;
  await page.openBookDetail(a); const pending = deferred(); page.store.hasBookFile = () => pending.promise;
  const opening = page.readBookFromDetail(); page.closeBookDetail(); await page.openBookDetail(b);
  pending.resolve(true); await opening;
  assert.equal(page.activeBook, null); assert.equal(page.bookDetails.book.id, b.id);
  const edit = deferred(); page.store.hasBookFile = () => edit.promise;
  const again = page.readBookFromDetail(); page.editBookDetail(); edit.resolve(true); await again;
  assert.equal(page.route, 'bookDetail'); assert.equal(page.detailEditing, true); assert.equal(page.activeBook, null);
  page.cancelBookDetailEdit(); page.store.hasBookFile = async () => false; await page.readBookFromDetail();
  assert.match(page.noticeText, /文件已丢失/); assert.equal(page.route, 'bookDetail');
});

test('shelf sort menu keeps direction through filters, reload and group removal, and ignores stale actions', async () => {
  const h = tagsPageHarness(); const { page, hooks } = h; page.context = {};
  hooks.books[0].author = 'Ada'; hooks.books[1].author = 'Zoe'; hooks.books[2].author = 'Carl';
  hooks.groups = [{ id: 'g', name: '小说', createdAt: 1 }];
  hooks.assignments = hooks.books.map(item => ({ bookId: item.id, groupId: 'g' }));
  hooks.shelfSettings = { sort: 'title', format: 'epub', status: 'reading', group: 'g' };
  await page.loadApplication(); assert.equal(page.shelfSortLabel(), '书名 ↑');
  page.chooseTagFilter('tag-a'); await page.selectShelfSort('author', 'desc');
  assert.equal(page.shelfSortLabel(), '作者 ↓'); assert.deepEqual(page.shelfBooks.map(b => b.author), ['Zoe', 'Ada']);
  assert.deepEqual(h.savedShelfSettings.at(-1), { ...page.shelfSettings, sort: 'author', direction: 'desc', group: 'g', format: 'epub', status: 'reading' });
  await page.updateShelf('author', 'all', 'all'); await page.loadApplication();
  assert.equal(page.shelfSortLabel(), '作者 ↓'); assert.equal(page.shelfSettings.group, 'g');
  hooks.groups = []; await page.reloadBooks(); assert.equal(page.shelfSettings.group, 'all');
  assert.equal(page.shelfSettings.direction, 'desc'); await page.selectShelfSort('author', 'asc');
  assert.deepEqual(page.shelfBooks.map(b => b.author), ['Ada', 'Zoe']);
  const count = h.savedShelfSettings.length; page.openTagPanel(); await page.selectShelfSort('recent', 'desc');
  page.closeTagPanel(); page.openLibrarySearch(); await page.selectShelfSort('progress', 'desc');
  assert.equal(h.savedShelfSettings.length, count); assert.equal(page.shelfSortLabel(), '作者 ↑');
});

function folderHarness() {
  const h = createHarness();
  h.page.isLoading = false; h.page.applicationVisible = true;
  h.hooks.books = ['a', 'b', 'c', 'd'].map(id => bookFixture('folder-' + id));
  h.hooks.groups = [{ id: 'folder-g', name: '小说', createdAt: 1 }];
  h.hooks.assignments = h.hooks.books.slice(0, 3).map(book => ({ bookId: book.id, groupId: 'folder-g' }));
  return h;
}

test('folder derivation groups filtered direct members in sorted order without mutating input or losing stale assignments', () => {
  const books = ['a', 'c', 'b', 'd', 'e'].map(id => bookFixture(id));
  const groups = [{ id: 'g1', name: '小说' }, { id: 'g2', name: '历史' }];
  const assignments = [{ bookId: 'a', groupId: 'g1' }, { bookId: 'b', groupId: 'g1' },
    { bookId: 'c', groupId: 'g2' }, { bookId: 'd', groupId: 'missing' }];
  const original = clone({ books, groups, assignments });
  const entries = shelfModule.exports.deriveShelfEntries(books, assignments, groups);
  assert.deepEqual(entries.map(entry => [entry.id, entry.books.map(book => book.id)]),
    [['folder:g1', ['a', 'b']], ['book:c', ['c']], ['book:d', ['d']], ['book:e', ['e']]]);
  assert.equal(entries[0].name, '小说');
  assert.deepEqual(shelfModule.exports.deriveShelfEntries(books.filter(book => book.id !== 'b'), assignments, groups)
    .map(entry => entry.id), ['book:a', 'book:c', 'book:d', 'book:e'], 'filter to one member yields a draggable book');
  assert.deepEqual(shelfModule.exports.deriveShelfEntries(books, assignments, groups, 'g1')
    .map(entry => entry.id), ['book:a', 'book:b']);
  assert.deepEqual({ books, groups, assignments }, original);
});

test('folder cards paginate after grouping, expand to bounded member pages and restore the parent page', async () => {
  const h = folderHarness();
  const members = Array.from({ length: 70 }, (_, i) => ({ ...bookFixture('member-' + i), lastReadAt: 200 + i }));
  const singles = Array.from({ length: 60 }, (_, i) => ({ ...bookFixture('single-' + i), lastReadAt: 100 + i }));
  h.hooks.books = [...members, ...singles];
  h.hooks.assignments = members.map(book => ({ bookId: book.id, groupId: 'folder-g' }));
  await h.page.reloadBooks();
  assert.equal(h.page.shelfBooks.length, 130); assert.equal(h.page.shelfEntries.length, 61);
  assert.equal(h.page.visibleShelfEntries().length, 50); h.page.shelfPageIndex = 1;
  assert.equal(h.page.visibleShelfEntries().length, 11);
  h.page.openShelfFolder('folder-g'); assert.equal(h.page.shelfEntries.length, 70);
  assert.equal(h.page.visibleShelfEntries().length, 50); h.page.shelfPageIndex = 1;
  assert.equal(h.page.visibleShelfEntries().length, 20); assert.equal(h.page.shelfFolderMemberCount(), 70);
  assert.equal(h.page.onBackPress(), true); assert.equal(h.page.openedShelfGroupId, '');
  assert.equal(h.page.shelfPageIndex, 1); assert.equal(h.page.visibleShelfEntries().length, 11);
  assert.equal(h.page.onBackPress(), false);
});

test('internal book drag commits once, refreshes membership together and keeps group cards from becoming draggable', async () => {
  const h = folderHarness(); await h.page.reloadBooks(); const [a, , , d] = h.hooks.books;
  assert.deepEqual(h.page.startShelfBookDrag(a), {}, 'collapsed folder is not a draggable book');
  assert.equal(h.page.startShelfBookDrag(d).extraInfo, d.id);
  const gate = deferred(); let writes = 0;
  h.hooks.dropBookOntoBook = async (source, target) => {
    writes++; assert.deepEqual([source, target], [d.id, a.id]); await gate.promise;
    h.hooks.assignments.push({ bookId: source, groupId: 'folder-g' }); return h.hooks.groups[0];
  };
  const moving = h.page.dropShelfBook(a); assert.equal(h.page.groupBusy, true);
  assert.equal(h.page.onBackPress(), true); await h.page.openSettings(); assert.equal(h.page.route, 'shelf');
  h.page.startShelfBookDrag(d); await h.page.dropShelfBook(a); assert.equal(writes, 1);
  gate.resolve(); await moving;
  assert.equal(h.page.groupBusy, false); assert.equal(h.page.shelfDraggedBookId, '');
  assert.equal(h.page.shelfEntries.length, 1); assert.equal(h.page.shelfEntries[0].books.length, 4);
  assert.deepEqual(h.page.shelfAssignments, h.hooks.assignments); assert.match(h.page.noticeText, /已移入“小说”/);
});

test('drag ignores external drops, self targets, filtered-out sessions and non-shelf routes', async () => {
  const h = folderHarness(); await h.page.reloadBooks(); const [a, , , d] = h.hooks.books;
  await h.page.dropShelfBook(a); h.page.startShelfBookDrag(d); await h.page.dropShelfBook(d);
  h.page.startShelfBookDrag(d); h.page.changeShelfQuery('folder-a'); await h.page.dropShelfBook(a);
  h.page.changeShelfQuery(''); h.page.startShelfBookDrag(d); h.page.route = 'settings'; await h.page.dropShelfBook(a);
  h.page.route = 'shelf'; h.page.tagPanel = true; h.page.startShelfBookDrag(d); await h.page.dropShelfBook(a);
  assert.equal(h.calls.filter(call => call[0] === 'dropBookOntoBook').length, 0);
  assert.equal(h.page.shelfDraggedBookId, ''); assert.equal(h.page.groupBusy, false);
});

test('drop errors preserve the view and committed refresh failures offer a real recovery path', async () => {
  const h = folderHarness(); await h.page.reloadBooks(); const [a, , , d] = h.hooks.books;
  const previous = clone({ groups: h.page.shelfGroups, assignments: h.page.shelfAssignments, entries: h.page.shelfEntries });
  h.hooks.dropBookOntoBook = async () => { throw new Error('transaction failed'); };
  h.page.startShelfBookDrag(d); await h.page.dropShelfBook(a);
  assert.deepEqual(h.page.shelfAssignments, previous.assignments); assert.match(h.page.noticeText, /拖放分组失败/);
  h.hooks.dropBookOntoBook = async () => {
    h.hooks.assignments.push({ bookId: d.id, groupId: 'folder-g' }); h.hooks.groups[0].name = '已提交'; return h.hooks.groups[0];
  };
  h.hooks.listShelfBookGroups = async () => { throw new Error('read failed'); };
  h.page.startShelfBookDrag(d); await h.page.dropShelfBook(a);
  assert.deepEqual({ groups: h.page.shelfGroups, assignments: h.page.shelfAssignments, entries: h.page.shelfEntries }, previous,
    'no mixed old/new groups and membership are published');
  assert.match(h.page.noticeText, /分组已保存，书架刷新失败/); assert.equal(h.page.groupBusy, false);
  h.hooks.listShelfBookGroups = null; await h.page.reloadShelfOrganization();
  assert.equal(h.page.shelfGroups[0].name, '已提交'); assert.equal(h.page.shelfEntries[0].books.length, 4);
});

test('late drag refresh and error callbacks cannot publish after the page is released', async () => {
  for (const fail of [false, true]) {
    const h = folderHarness(); await h.page.reloadBooks(); const [a, , , d] = h.hooks.books;
    const previous = clone(h.page.shelfAssignments); const gate = deferred();
    h.hooks.dropBookOntoBook = () => gate.promise;
    h.page.startShelfBookDrag(d); const moving = h.page.dropShelfBook(a);
    h.page.aboutToDisappear(); assert.equal(h.page.groupBusy, false);
    h.page.noticeText = 'new lifecycle';
    if (fail) gate.reject(new Error('late failure')); else gate.resolve(h.hooks.groups[0]);
    await moving; assert.deepEqual(h.page.shelfAssignments, previous);
    assert.equal(h.page.noticeText, 'new lifecycle'); assert.equal(h.page.shelfOrganizationId, '');
  }
});

test('opened folder supports rename and single-book move-out with rollback feedback', async () => {
  const h = folderHarness(); await h.page.reloadBooks(); const [a, b] = h.hooks.books;
  h.page.openShelfFolder('folder-g'); h.page.editShelfFolder();
  assert.equal(h.page.groupPanel, true); assert.equal(h.page.renamingGroupId, 'folder-g');
  h.page.groupNameDraft = '文学'; await h.page.renameShelfGroup(h.page.shelfGroups[0]); h.page.closeGroupPanel();
  assert.equal(h.page.openedShelfGroupName(), '文学'); assert.equal(h.page.openedShelfGroupId, 'folder-g');
  h.hooks.setBookShelfGroup = async () => { throw new Error('rollback'); };
  await h.page.moveBookOutOfFolder(a); assert.equal(h.page.shelfEntries.length, 3); assert.match(h.page.noticeText, /移出文件夹失败/);
  h.hooks.setBookShelfGroup = null; await h.page.moveBookOutOfFolder(a);
  assert.equal(h.page.shelfEntries.length, 2); assert.equal(h.page.shelfFolderMemberCount(), 2);
  assert.ok(h.page.shelfEntries.some(entry => entry.books[0].id === b.id)); assert.equal(h.hooks.books.length, 4);
  assert.ok(!h.page.shelfAssignments.some(item => item.bookId === a.id));
  await h.page.moveBookOutOfFolder(a); assert.equal(h.page.shelfEntries.length, 2, 'stale move is ignored');
});

test('dissolving a filtered folder requires confirmation and removes all direct members including hidden books', async () => {
  const h = folderHarness(); await h.page.reloadBooks();
  h.page.openShelfFolder('folder-g'); h.page.changeShelfQuery('folder-a');
  assert.equal(h.page.shelfEntries.length, 1); assert.equal(h.page.shelfFolderMemberCount(), 3);
  await h.page.dissolveShelfFolder(); assert.equal(h.hooks.groups.length, 1);
  assert.equal(h.page.confirmDeleteGroupId, 'folder-g');
  await h.page.dissolveShelfFolder();
  assert.deepEqual(h.hooks.assignments, []); assert.equal(h.hooks.groups.length, 0);
  assert.equal(h.page.openedShelfGroupId, ''); assert.equal(h.page.confirmDeleteGroupId, '');
  assert.equal(h.hooks.books.length, 4); assert.equal(h.page.shelfBooks.length, 1, 'query is retained');
  h.page.changeShelfQuery(''); assert.equal(h.page.shelfEntries.length, 4);
});

test('detail navigation returns to the same opened folder and member page', async () => {
  const h = folderHarness();
  h.hooks.books = Array.from({ length: 65 }, (_, i) => ({ ...bookFixture('folder-member-' + i), lastReadAt: i }));
  h.hooks.assignments = h.hooks.books.map(book => ({ bookId: book.id, groupId: 'folder-g' }));
  for (const book of h.hooks.books) h.hooks.bookDetails.set(book.id, bookDetailFixture(book));
  await h.page.reloadBooks(); h.page.openShelfFolder('folder-g'); h.page.shelfPageIndex = 1;
  const book = h.page.visibleShelfEntries()[0].books[0];
  await h.page.openBookDetail(book); assert.equal(h.page.route, 'bookDetail'); h.page.closeBookDetail();
  assert.equal(h.page.route, 'shelf'); assert.equal(h.page.openedShelfGroupId, 'folder-g');
  assert.equal(h.page.shelfPageIndex, 1); assert.equal(h.page.visibleShelfEntries()[0].books[0].id, book.id);
});

test('direct reading returns to the opened folder member page and clamps after filtered members disappear', async () => {
  const h = folderHarness();
  h.hooks.books = Array.from({ length: 65 }, (_, i) => ({ ...bookFixture('direct-folder-' + i), lastReadAt: i }));
  h.hooks.assignments = h.hooks.books.map(book => ({ bookId: book.id, groupId: 'folder-g' }));
  await h.page.reloadBooks(); h.page.openShelfFolder('folder-g'); h.page.shelfPageIndex = 1;
  let book = h.page.visibleShelfEntries()[0].books[0];
  await h.page.openBook(book); await h.page.closeReader();
  assert.equal(h.page.route, 'shelf'); assert.equal(h.page.openedShelfGroupId, 'folder-g');
  assert.equal(h.page.shelfPageIndex, 1); assert.equal(h.page.visibleShelfEntries()[0].books[0].id, book.id);
  await h.page.openBook(book); h.hooks.books = h.hooks.books.slice(0, 10); await h.page.closeReader();
  assert.equal(h.page.shelfPageIndex, 0); assert.equal(h.page.shelfEntries.length, 10);
});

test('folder rename and move-out keep the current member page, with a bounded last page', async () => {
  const h = folderHarness();
  h.hooks.books = Array.from({ length: 52 }, (_, i) => ({ ...bookFixture('paged-folder-' + i), lastReadAt: i }));
  h.hooks.assignments = h.hooks.books.map(book => ({ bookId: book.id, groupId: 'folder-g' }));
  await h.page.reloadBooks(); h.page.openShelfFolder('folder-g'); h.page.shelfPageIndex = 1;
  h.page.editShelfFolder(); h.page.groupNameDraft = '保留页码';
  await h.page.renameShelfGroup(h.page.shelfGroups[0]); h.page.closeGroupPanel();
  assert.equal(h.page.shelfPageIndex, 1); assert.equal(h.page.openedShelfGroupName(), '保留页码');
  await h.page.moveBookOutOfFolder(h.page.visibleShelfEntries()[0].books[0]);
  assert.equal(h.page.shelfPageIndex, 1); assert.equal(h.page.visibleShelfEntries().length, 1);
  await h.page.moveBookOutOfFolder(h.page.visibleShelfEntries()[0].books[0]);
  assert.equal(h.page.shelfPageIndex, 0); assert.equal(h.page.visibleShelfEntries().length, 50);
});

test('pending folder refresh and rename never restore an old page onto changed filters', async () => {
  for (const action of ['refresh', 'rename']) {
    const h = folderHarness();
    h.hooks.books = Array.from({ length: 120 }, (_, i) => ({ ...bookFixture('filter-folder-' + i), lastReadAt: i }));
    h.hooks.assignments = h.hooks.books.map(book => ({ bookId: book.id, groupId: 'folder-g' }));
    await h.page.reloadBooks(); h.page.openShelfFolder('folder-g'); h.page.shelfPageIndex = 1;
    const gate = deferred();
    h.hooks.listShelfGroups = () => gate.promise;
    h.page.groupNameDraft = '新名称';
    const operation = action === 'refresh' ? h.page.reloadShelfOrganization() : h.page.renameShelfGroup(h.page.shelfGroups[0]);
    await turn();
    h.page.changeShelfQuery('filter-folder-1');
    assert.equal(h.page.shelfPageIndex, 0);
    gate.resolve(clone(h.hooks.groups)); await operation;
    assert.equal(h.page.shelfPageIndex, 0, action + ' respects the newer query');
    assert.ok(h.page.shelfEntries.every(entry => entry.books[0].title.includes('filter-folder-1')));
  }
});

test('legacy four-field reader settings load, persist and remain backward compatible', async () => {
  const h = createHarness();
  const legacy = { fontSize: 23, lineHeight: 1.7, theme: 'paper', flow: 'paginated' };
  h.hooks.readerSettings = legacy;
  h.page.settings = await h.store.loadSettings();
  assert.deepEqual(h.page.settings, legacy);
  h.page.route = 'reader'; h.page.activeBook = bookFixture('legacy-settings'); h.page.activeSessionId = 'legacy-session';
  await h.page.cycleTheme();
  assert.deepEqual(h.page.settings, { ...legacy, theme: 'sepia' });
  assert.deepEqual(h.savedReaderSettings.at(-1), { ...legacy, theme: 'sepia' });
  const command = h.commands.find(item => item.type === 'settings');
  assert.deepEqual(command.settings, { ...legacy, theme: 'sepia' });
  assert.equal(Object.hasOwn(command.settings, 'typography'), false);
});

test('reader typography patches are bounded, persisted and sent without losing legacy settings', async () => {
  const h = createHarness();
  const legacy = { fontSize: 21, lineHeight: 1.9, theme: 'sepia', flow: 'paginated' };
  h.page.settings = legacy;
  h.page.route = 'reader'; h.page.activeBook = bookFixture('typography-settings'); h.page.activeSessionId = 'typography-session';
  await h.page.patchReaderTypography({ useBookStyles: true, paragraphSpacing: 99, letterSpacing: -99,
    wordSpacing: 99, fontWeight: 450, headingScale: 9, indent: -9, textAlign: 'unknown', sideMargin: 99,
    topMargin: -10, bottomMargin: 999, maxColumnCount: 3, columnThreshold: 1, writingMode: 'vertical-rl', fontFamily: 'book' });

  const expectedTypography = {
    useBookStyles: true, paragraphSpacing: 5, letterSpacing: -3, wordSpacing: 7, fontWeight: 500,
    headingScale: 2, indent: -0.5, textAlign: 'justify', sideMargin: 20, topMargin: 0, bottomMargin: 200,
    maxColumnCount: 1, columnThreshold: 400, writingMode: 'vertical-rl', fontFamily: 'book', customFontId: ''
  };
  assert.deepEqual(h.page.settings, { ...legacy, typography: expectedTypography });
  assert.deepEqual(h.savedReaderSettings.at(-1), h.page.settings);
  assert.deepEqual(h.hooks.readerSettings, h.page.settings);
  assert.deepEqual(h.commands.at(-1).settings, h.page.settings);

  const writes = h.savedReaderSettings.length;
  const commandCount = h.commands.length;
  await h.page.changeFont(1);
  assert.equal(h.savedReaderSettings.length, writes, 'book styles keep the font-size control inert');
  assert.equal(h.commands.length, commandCount);

  await h.page.cycleTheme();
  assert.deepEqual(h.page.settings.typography, expectedTypography, 'theme changes preserve typography preferences');
  assert.deepEqual(h.commands.at(-1).settings.typography, expectedTypography);
});

test('lighting and page motion patch legacy settings while later theme, font and flow choices preserve effects', async () => {
  const h = createHarness();
  h.page.route = 'reader'; h.page.activeBook = bookFixture('effects'); h.page.activeSessionId = 'effects-session';
  assert.deepEqual(h.page.readerEffects(), modelModule.exports.defaultReaderEffects());
  assert.equal(Object.hasOwn(h.page.settings, 'effects'), false);
  await h.page.patchReaderEffects({ immersiveLight: false, lightIntensity: 82.7, lightWarmth: -4, pageAnimation: 'fade' });
  const effects = { immersiveLight: false, lightIntensity: 83, lightWarmth: 0, pageAnimation: 'fade' };
  assert.deepEqual(h.page.settings.effects, effects);
  assert.deepEqual(h.savedReaderSettings.at(-1).effects, effects);
  assert.deepEqual(h.commands.at(-1).settings.effects, effects);
  await h.page.changeFont(1); await h.page.cycleTheme(); await h.page.toggleFlow();
  await h.page.patchReaderTypography({ topMargin: 40 });
  assert.deepEqual(h.page.settings.effects, effects);
  assert.deepEqual(h.commands.at(-1).settings.effects, effects);
  assert.equal(h.page.settings.typography.topMargin, 40);
});

test('lighting saves retain typography, CSS and tap controls and rollback a failed preference write', async () => {
  const h = createHarness();
  h.page.applicationVisible = true;
  h.page.route = 'reader'; h.page.activeBook = bookFixture('light-failure'); h.page.activeSessionId = 'light-failure-session';
  const typography = { ...modelModule.exports.defaultReaderTypography(), sideMargin: 14 };
  const customCss = { enabled: true, text: 'p { color: inherit; }' };
  const controls = modelModule.exports.defaultReaderControls();
  h.page.settings = { ...h.page.settings, typography, customCss, controls };
  await h.page.patchReaderEffects({ lightWarmth: 100 });
  assert.deepEqual(h.page.settings.typography, typography);
  assert.deepEqual(h.page.settings.customCss, customCss);
  assert.deepEqual(h.page.settings.controls, controls);
  const confirmed = clone(h.page.settings);
  const commandCount = h.commands.length;
  h.hooks.saveSettings = async () => { throw new Error('disk unavailable'); };
  assert.equal(await h.page.patchReaderEffects({ immersiveLight: false }), false);
  assert.deepEqual(h.page.settings, confirmed);
  assert.equal(h.commands.length, commandCount);
  assert.match(h.page.noticeText, /阅读设置未能确认保存/);
});

test('rapid lighting changes retain the latest levels and cannot send to a replaced reader session', async () => {
  const h = createHarness();
  h.page.route = 'reader'; h.page.activeBook = bookFixture('rapid-light'); h.page.activeSessionId = 'rapid-light-session';
  const first = deferred(); const second = deferred();
  let writes = 0; h.hooks.saveSettings = () => (++writes === 1 ? first.promise : second.promise);
  const older = h.page.patchReaderEffects({ lightIntensity: 10 });
  const newer = h.page.patchReaderEffects({ lightWarmth: 90 });
  first.resolve(); await older;
  assert.equal(h.commands.some(item => item.type === 'settings'), false);
  second.resolve(); await newer;
  const commands = h.commands.filter(item => item.type === 'settings');
  assert.equal(commands.length, 1);
  assert.equal(commands[0].settings.effects.lightIntensity, 10);
  assert.equal(commands[0].settings.effects.lightWarmth, 90);
  const gate = deferred(); h.hooks.saveSettings = () => gate.promise;
  const saving = h.page.patchReaderEffects({ pageAnimation: 'none' });
  h.page.activeSessionId = 'another-session';
  gate.resolve(); await saving;
  assert.equal(h.commands.filter(item => item.type === 'settings').length, 1);
});

test('ReaderValidation keeps old payloads compact and rejects malformed typography values', () => {
  const legacy = { fontSize: 14, lineHeight: 1.2, theme: 'dark', flow: 'scrolled' };
  assert.deepEqual(readerValidationModule.exports.normalizeSettings(legacy), legacy);
  const safe = readerValidationModule.exports.normalizeSettings({ ...legacy, typography: null });
  assert.deepEqual(safe, legacy);
  assert.deepEqual(readerValidationModule.exports.normalizeSettings(null), modelModule.exports.defaultReaderSettings());
  assert.deepEqual(readerValidationModule.exports.normalizeTypography([]), modelModule.exports.defaultReaderTypography());
  const validId = '12345678-1234-4234-8234-123456789abc';
  const typography = modelModule.exports.defaultReaderTypography();
  assert.equal(readerValidationModule.exports.normalizeTypography({ ...typography, customFontId: validId.toUpperCase() }).customFontId, validId);
  for (const customFontId of ['not-a-uuid', '12345678-1234-4234-8234-123456789abz', '']) {
    assert.equal(readerValidationModule.exports.normalizeTypography({ ...typography, customFontId }).customFontId, '');
  }
});

test('generic reader font selection clears the custom font id and legacy settings stay four-field until typography is changed', async () => {
  const h = createHarness();
  const asset = fontFixture();
  const legacy = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
  h.page.settings = { ...legacy, typography: { ...modelModule.exports.defaultReaderTypography(), customFontId: asset.id } };
  h.page.route = 'reader'; h.page.activeBook = bookFixture('font-selection'); h.page.activeSessionId = 'font-selection-session';
  h.page.selectReaderFontFamily('serif');
  for (let index = 0; index < 4; index++) await turn();
  assert.equal(h.page.settings.typography.fontFamily, 'serif');
  assert.equal(h.page.settings.typography.customFontId, '');
  assert.equal(h.commands.at(-1).settings.typography.customFontId, '');
  assert.deepEqual(h.savedReaderSettings.at(-1), h.page.settings);

  h.page.settings = legacy;
  await h.page.cycleTheme();
  assert.deepEqual(h.page.settings, { ...legacy, theme: 'sepia' });
  assert.equal(Object.hasOwn(h.page.settings, 'typography'), false);
});

test('font import cancellation and stale picker returns after panel or reader changes never import or apply', async () => {
  for (const staleAction of ['cancel', 'panel', 'session', 'closed-reader']) {
    const h = createHarness();
    await h.openReadyBook(bookFixture('font-picker-' + staleAction));
    prepareFontPanel(h);
    const pickerResult = deferred();
    h.hooks.select = () => pickerResult.promise;
    const importing = h.page.importReaderFont();
    await turn();
    if (staleAction === 'panel') h.page.closeReaderTypography();
    if (staleAction === 'session') {
      h.page.activeBook = bookFixture('later-book'); h.page.activeSessionId = 'later-session';
    }
    if (staleAction === 'closed-reader') {
      h.page.route = 'shelf'; h.page.activeBook = null; h.page.activeSessionId = '';
      h.page.closeReaderTypography();
    }
    pickerResult.resolve(staleAction === 'cancel' ? [] : ['/picker/font.ttf']);
    await importing;
    assert.equal(h.calls.some(call => call[0] === 'fontImport'), false, staleAction + ' must not start storage import');
    assert.equal(h.page.readerTypography().customFontId, '');
    assert.equal(h.page.readerFontImporting, false, staleAction + ' must release the picker busy state');
  }
});

test('a completed import refreshes the global font catalog but cannot apply after its panel closes', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture('font-import-close'));
  prepareFontPanel(h);
  h.hooks.select = async () => ['/picker/font.ttf'];
  const gate = deferred(); h.hooks.fontImport = () => gate.promise;
  const importing = h.page.importReaderFont();
  for (let index = 0; index < 8 && !h.calls.some(call => call[0] === 'fontImport'); index++) await turn();
  assert.ok(h.calls.some(call => call[0] === 'fontImport'));
  h.page.closeReaderTypography();
  const asset = fontFixture(); gate.resolve(asset); await importing;
  assert.deepEqual(h.page.readerFonts, [asset], 'durable import is reflected by an unconditional catalog refresh');
  assert.equal(h.page.readerTypography().customFontId, '');
  assert.equal(h.page.readerFontImporting, false);
});

test('an import that crosses reader sessions refreshes the catalog without changing the later reader settings', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture('font-import-old'));
  prepareFontPanel(h);
  h.hooks.select = async () => ['/picker/font.ttf'];
  const gate = deferred(); h.hooks.fontImport = () => gate.promise;
  const importing = h.page.importReaderFont();
  for (let index = 0; index < 8 && !h.calls.some(call => call[0] === 'fontImport'); index++) await turn();
  const laterBook = bookFixture('font-import-new');
  h.page.activeBook = laterBook; h.page.activeSessionId = 'font-import-new-session';
  h.page.settings = { ...modelModule.exports.defaultReaderSettings(), typography: modelModule.exports.defaultReaderTypography() };
  const asset = fontFixture(); gate.resolve(asset); await importing;
  assert.deepEqual(h.page.readerFonts, [asset]);
  assert.equal(h.page.readerTypography().customFontId, '');
  assert.equal(h.commands.some(command => command.type === 'settings' && command.bookId === laterBook.id), false);
  assert.equal(h.page.readerFontImporting, false);
});

test('deleting the current font saves its replacement first, refuses removal on persistence failure, and clears busy state across sessions', async () => {
  const asset = fontFixture();
  const h = createHarness();
  await h.openReadyBook(bookFixture('font-delete'));
  prepareFontPanel(h, [asset]);
  h.page.settings = { ...modelModule.exports.defaultReaderSettings(), typography: {
    ...modelModule.exports.defaultReaderTypography(), customFontId: asset.id
  } };
  h.page.readerFontPendingDeleteId = asset.id;
  await h.page.removeReaderFont(asset);
  assert.equal(h.page.readerTypography().customFontId, '');
  const writeIndex = h.calls.findIndex(call => call[0] === 'saveSettings');
  const removeIndex = h.calls.findIndex(call => call[0] === 'fontRemove');
  assert.ok(writeIndex >= 0 && removeIndex > writeIndex, 'persisting the generic font precedes deleting the asset');
  assert.deepEqual(h.page.readerFonts, []);
  assert.equal(h.page.readerFontImporting, false);

  const failed = createHarness();
  await failed.openReadyBook(bookFixture('font-delete-failed'));
  prepareFontPanel(failed, [asset]);
  failed.page.settings = { ...modelModule.exports.defaultReaderSettings(), typography: {
    ...modelModule.exports.defaultReaderTypography(), customFontId: asset.id
  } };
  failed.page.readerFontPendingDeleteId = asset.id;
  failed.hooks.saveSettings = async () => { throw new Error('disk unavailable'); };
  await failed.page.removeReaderFont(asset);
  assert.equal(failed.calls.some(call => call[0] === 'fontRemove'), false);
  assert.equal(failed.page.readerTypography().customFontId, asset.id, 'failed settings save rolls back selection');
  assert.equal(failed.page.readerFontImporting, false);
  assert.match(failed.page.noticeText, /无法确认保存字体切换/);

  const switched = createHarness();
  await switched.openReadyBook(bookFixture('font-delete-old'));
  prepareFontPanel(switched, [asset]);
  switched.page.readerFontPendingDeleteId = asset.id;
  const removeGate = deferred(); switched.hooks.fontRemove = () => removeGate.promise;
  const removing = switched.page.removeReaderFont(asset);
  for (let index = 0; index < 8 && !switched.calls.some(call => call[0] === 'fontRemove'); index++) await turn();
  switched.page.activeBook = bookFixture('font-delete-new'); switched.page.activeSessionId = 'font-delete-new-session';
  removeGate.resolve(); await removing;
  assert.equal(switched.page.readerFontImporting, false, 'operation token releases busy state after a session switch');
  assert.deepEqual(switched.page.readerFonts, []);
});

test('deleting a font after a pending generic selection waits for a second confirmed settings save', async () => {
  const asset = fontFixture();
  for (const secondWriteFails of [true, false]) {
    const h = createHarness();
    await h.openReadyBook(bookFixture('font-delete-pending-' + secondWriteFails));
    prepareFontPanel(h, [asset]);
    const selected = { ...modelModule.exports.defaultReaderSettings(), typography: {
      ...modelModule.exports.defaultReaderTypography(), customFontId: asset.id
    } };
    h.page.settings = selected;
    h.hooks.readerSettings = clone(selected);

    const firstWrite = deferred();
    const secondWrite = deferred();
    let writeCount = 0;
    h.hooks.saveSettings = () => (++writeCount === 1 ? firstWrite.promise : secondWrite.promise);

    h.page.selectReaderFontFamily('system');
    assert.equal(writeCount, 1, 'the generic selection starts the first pending write');
    assert.equal(h.page.readerTypography().customFontId, '', 'the UI optimistically shows the replacement');
    h.page.readerFontPendingDeleteId = asset.id;
    const removing = h.page.removeReaderFont(asset);
    assert.equal(writeCount, 2, 'deletion explicitly saves the currently visible replacement again');
    assert.deepEqual(h.savedReaderSettings[1].typography.customFontId, '');
    assert.equal(h.calls.some(call => call[0] === 'fontRemove'), false, 'the font stays until the second write settles');

    firstWrite.reject(new Error('first settings flush failed'));
    await turn();
    assert.equal(h.page.readerTypography().customFontId, '', 'the stale first failure cannot roll back the replacement');
    assert.equal(h.calls.some(call => call[0] === 'fontRemove'), false, 'the second write remains a deletion barrier');

    if (secondWriteFails) {
      secondWrite.reject(new Error('second settings flush failed'));
      await removing;
      assert.equal(h.hooks.readerSettings.typography.customFontId, asset.id, 'failed writes leave the persisted selection on A');
      assert.deepEqual(h.page.readerFonts, [asset], 'failed confirmation preserves A on disk');
      assert.equal(h.calls.some(call => call[0] === 'fontRemove'), false, 'unconfirmed settings never remove A');
    } else {
      secondWrite.resolve();
      await removing;
      assert.equal(h.page.readerTypography().customFontId, '', 'the confirmed replacement is not rolled back to A');
      assert.equal(h.hooks.readerSettings.typography.customFontId, '', 'the confirmed replacement is persisted');
      assert.deepEqual(h.page.readerFonts, [], 'A is removed only after the second write succeeds');
      const removeIndex = h.calls.findIndex(call => call[0] === 'fontRemove');
      const secondWriteIndex = h.calls.map(call => call[0]).lastIndexOf('saveSettings');
      assert.ok(removeIndex > secondWriteIndex, 'the removal follows the confirmed second write');
    }
    assert.equal(h.page.readerFontImporting, false, 'the delete operation releases its busy state');
  }
});

test('font failure stays visible until the selected font is applied successfully, and stale errors are ignored', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture('font-error'));
  const asset = fontFixture();
  h.page.readerFontLibraryReady = true;
  h.page.readerFonts = [asset];
  h.page.settings = { ...modelModule.exports.defaultReaderSettings(), typography: {
    ...modelModule.exports.defaultReaderTypography(), customFontId: asset.id
  } };
  await h.page.handleReaderEvent(eventFor(h.page, 'fontError', { fontAssetId: asset.id, message: '字体损坏' }));
  assert.equal(h.page.readerFontErrorId, asset.id);
  assert.equal(h.page.readerFontErrorText, '字体损坏');
  assert.match(h.page.noticeText, /字体损坏/);
  await h.page.handleReaderEvent(eventFor(h.page, 'fontError', { fontAssetId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', message: '旧字体错误' }));
  assert.equal(h.page.readerFontErrorId, asset.id, 'error for another asset does not replace current status');
  await h.page.handleReaderEvent(eventFor(h.page, 'fontApplied', { fontAssetId: asset.id }));
  assert.equal(h.page.readerFontErrorId, ''); assert.equal(h.page.readerFontErrorText, '');

  await h.page.handleReaderEvent(eventFor(h.page, 'fontError', { fontAssetId: asset.id, message: '字体损坏' }));
  h.page.selectReaderFontFamily('system');
  for (let index = 0; index < 4; index++) await turn();
  assert.equal(h.page.readerTypography().customFontId, '');
  h.page.readerFontPendingDeleteId = asset.id;
  await h.page.removeReaderFont(asset);
  assert.equal(h.calls.some(call => call[0] === 'fontRemove' && call[1] === asset.id), true,
    'a failed custom font remains available for explicit deletion after switching away');
  assert.deepEqual(h.page.readerFonts, []);
});

test('font reply rejects malformed or unselected requests and filters each read by its original reader session', async () => {
  const h = createHarness();
  await h.openReadyBook(bookFixture('font-reply'));
  const asset = fontFixture(); h.page.readerFonts = [asset];
  h.page.settings = { ...modelModule.exports.defaultReaderSettings(), typography: {
    ...modelModule.exports.defaultReaderTypography(), customFontId: asset.id
  } };
  await h.page.handleReaderEvent(eventFor(h.page, 'fontRequest', { requestId: 'bad-request', fontAssetId: asset.id }));
  await h.page.handleReaderEvent(eventFor(h.page, 'fontRequest', { requestId: 'font-1', fontAssetId: 'bad-id' }));
  assert.equal(h.calls.some(call => call[0] === 'fontChunk'), false);
  assert.equal(h.commands.some(command => command.type === 'fontChunk'), false);

  const commandGate = deferred(); h.hooks.command = command => command.type === 'fontChunk' ? commandGate.promise : 'accepted';
  h.hooks.fontChunk = async (_id, offset) => ({
    base64: Buffer.alloc(2, offset + 1).toString('base64'), offset, length: 2, total: 4, eof: false
  });
  const replying = h.page.handleReaderEvent(eventFor(h.page, 'fontRequest', { requestId: 'font-12', fontAssetId: asset.id }));
  for (let index = 0; index < 8 && !h.commands.some(command => command.type === 'fontChunk'); index++) await turn();
  const first = h.commands.find(command => command.type === 'fontChunk');
  assert.ok(first); assert.equal(first.offset, 0); assert.equal(first.bookId, 'font-reply');
  assert.equal(first.sessionId, h.page.activeSessionId);
  h.page.activeBook = bookFixture('font-reply-later'); h.page.activeSessionId = 'font-reply-later-session';
  commandGate.resolve('accepted'); await replying;
  assert.equal(h.calls.filter(call => call[0] === 'fontChunk').length, 1, 'no next chunk is read after the owning session ends');
  assert.equal(h.commands.filter(command => command.type === 'fontChunk').length, 1);
});

test('system bars target the current page window and track theme changes and failed-save rollback', async () => {
  const h = createHarness(); h.page.applicationVisible = true;
  h.page.syncSystemBarStyle();
  assert.deepEqual(h.calls.filter(c => c[0] === 'findWindow'), [['findWindow', 'paperboat-main']]);
  const initial = h.calls.find(c => c[0] === 'systemBars')[1];
  assert.equal(initial.statusBarColor, '#00000000'); assert.equal(initial.navigationBarColor, '#00000000');
  assert.equal(initial.statusBarContentColor, h.page.themeForeground());
  assert.equal(await h.page.updateSettings({ ...h.page.settings, theme: 'dark' }), true);
  const dark = h.calls.filter(c => c[0] === 'systemBars').at(-1)[1];
  assert.equal(dark.statusBarContentColor, h.page.themeForeground());
  assert.notEqual(dark.statusBarContentColor, initial.statusBarContentColor);
  h.hooks.saveSettings = async () => { throw new Error('write unavailable'); };
  assert.equal(await h.page.updateSettings({ ...h.page.settings, theme: 'paper' }), false);
  assert.equal(h.page.settings.theme, 'dark');
  assert.deepEqual(h.calls.filter(c => c[0] === 'systemBars').at(-1)[1], dark);
});

test('unavailable system-bar APIs never prevent settings persistence or modify another window', async () => {
  const h = createHarness(); h.page.applicationVisible = true;
  h.hooks.windowName = ''; h.page.syncSystemBarStyle();
  assert.equal(h.calls.some(c => c[0] === 'findWindow'), false);
  h.hooks.windowName = 'paperboat-main'; h.hooks.findWindow = () => { throw new Error('detached'); };
  assert.equal(await h.page.updateSettings({ ...h.page.settings, theme: 'dark' }), true);
  h.page.applicationVisible = false; h.calls.length = 0; h.page.syncSystemBarStyle();
  assert.equal(h.calls.some(c => c[0] === 'findWindow'), false);
});

test('cover animation preference persists and survives unrelated typography updates', async () => {
  const h = createHarness();
  await h.page.patchReaderEffects({ pageAnimation: 'cover' });
  assert.equal(h.page.readerEffects().pageAnimation, 'cover');
  await h.page.patchReaderTypography({ letterSpacing: 1.5 });
  assert.equal(h.savedReaderSettings.at(-1).effects.pageAnimation, 'cover');
});

test('a pending settings write never sends reader commands after the route changes', async () => {
  const h = createHarness();
  const gate = deferred(); h.hooks.saveSettings = () => gate.promise;
  h.page.route = 'reader'; h.page.activeBook = bookFixture('late-settings'); h.page.activeSessionId = 'late-session';
  const update = h.page.patchReaderTypography({ letterSpacing: 2 });
  await turn();
  h.page.route = 'shelf'; gate.resolve(); await update;
  assert.equal(h.savedReaderSettings.length, 1);
  assert.equal(h.commands.some(item => item.type === 'settings'), false);
});

test('a pending global settings write cannot address a later reader session', async () => {
  const h = createHarness();
  const gate = deferred(); h.hooks.saveSettings = () => gate.promise;
  h.page.route = 'reader'; h.page.activeBook = bookFixture('old-settings'); h.page.activeSessionId = 'old-settings-session';
  const update = h.page.patchReaderTypography({ topMargin: 36 });
  await turn();
  h.page.activeBook = bookFixture('new-settings'); h.page.activeSessionId = 'new-settings-session';
  gate.resolve(); await update;
  assert.equal(h.commands.some(item => item.type === 'settings'), false);
  assert.equal(h.savedReaderSettings.at(-1).typography.topMargin, 36, 'Global preference is still saved for the next open');
});

test('rapid settings saves only send the latest values and expose persistence failures', async () => {
  const h = createHarness();
  h.page.applicationVisible = true;
  const first = deferred(); const second = deferred();
  let writes = 0; h.hooks.saveSettings = () => (++writes === 1 ? first.promise : second.promise);
  h.page.route = 'reader'; h.page.activeBook = bookFixture('rapid-settings'); h.page.activeSessionId = 'rapid-session';
  const older = h.page.patchReaderTypography({ topMargin: 36 });
  const newer = h.page.patchReaderTypography({ bottomMargin: 72 });
  first.resolve(); await older;
  assert.equal(h.commands.some(item => item.type === 'settings'), false);
  second.resolve(); await newer;
  const sent = h.commands.filter(item => item.type === 'settings');
  assert.equal(sent.length, 1);
  assert.equal(sent[0].bookId, 'rapid-settings'); assert.equal(sent[0].sessionId, 'rapid-session');
  assert.equal(sent[0].settings.typography.topMargin, 36); assert.equal(sent[0].settings.typography.bottomMargin, 72);
  h.hooks.saveSettings = async () => { throw new Error('preference flush failed'); };
  await h.page.patchReaderTypography({ topMargin: 40 });
  assert.match(h.page.noticeText, /阅读设置未能确认保存/);
  assert.equal(h.commands.filter(item => item.type === 'settings').length, 1, 'Unconfirmed settings are not sent to the renderer');
});

function prepareCustomCssEditor(h, customCss) {
  h.page.applicationVisible = true;
  h.page.route = 'reader'; h.page.activeBook = bookFixture('css-book'); h.page.activeSessionId = 'css-session';
  h.page.panel = 'settings'; h.page.readerTypographyOpen = true;
  if (customCss) h.page.settings = { ...h.page.settings, customCss: clone(customCss) };
  h.page.openReaderCustomCss();
}

test('custom CSS edits remain a draft until saved, and closing or returning cancels them', async () => {
  const h = createHarness();
  h.page.openReaderCustomCss();
  assert.equal(h.page.readerCustomCssOpen, false, 'entry is scoped to the typography settings');
  prepareCustomCssEditor(h, { enabled: false, text: 'p { color: blue; }' });
  assert.equal(h.page.readerCustomCssOpen, true);
  h.page.editReaderCustomCss('p { color: red; }'); h.page.readerCustomCssEnabled = true;
  assert.equal(h.page.settings.customCss.text, 'p { color: blue; }');
  assert.equal(h.savedReaderSettings.length, 0);
  assert.equal(h.page.onBackPress(), true);
  assert.equal(h.page.readerCustomCssOpen, false);
  assert.equal(h.page.readerTypographyOpen, true, 'back closes the top editor first');
  h.page.openReaderCustomCss();
  assert.equal(h.page.readerCustomCssText, 'p { color: blue; }');
  assert.equal(h.page.readerCustomCssEnabled, false);
  h.page.closeReaderTypography();
  assert.equal(h.page.readerCustomCssOpen, false);
  assert.equal(h.page.readerCustomCssText, '');
});

test('custom CSS save preserves legacy and typography settings, while disabling keeps the text', async () => {
  const h = createHarness();
  h.page.settings = { ...modelModule.exports.defaultReaderSettings(), typography: modelModule.exports.defaultReaderTypography() };
  prepareCustomCssEditor(h);
  const typography = clone(h.page.settings.typography);
  h.page.readerCustomCssEnabled = true;
  h.page.editReaderCustomCss('p {\r\n  color: red !important;\r}\n');
  await h.page.saveReaderCustomCss();
  const expected = { enabled: true, text: 'p {\n  color: red !important;\n}\n' };
  assert.deepEqual(h.page.settings.customCss, expected);
  assert.deepEqual(h.savedReaderSettings.at(-1).customCss, expected);
  assert.deepEqual(h.commands.at(-1).settings.customCss, expected);
  assert.deepEqual(h.page.settings.typography, typography);
  h.page.readerCustomCssEnabled = false;
  await h.page.saveReaderCustomCss();
  assert.deepEqual(h.page.settings.customCss, { ...expected, enabled: false });
  await h.page.cycleTheme();
  await h.page.patchReaderTypography({ letterSpacing: 2 });
  assert.deepEqual(h.commands.at(-1).settings.customCss, { ...expected, enabled: false }, 'other controls preserve CSS');
  assert.match(h.page.readerCustomCssMessage, /已保存/);
});

test('invalid custom CSS payloads are bounded without truncation or implicit enablement', async () => {
  const { normalizeCustomCss, normalizeSettings } = readerValidationModule.exports;
  for (const value of [undefined, null, [], false, 'p {}', {}, { enabled: true, text: 1 },
    { enabled: true, text: 'x'.repeat(32769) }, { enabled: true, text: 'p\0{}' }]) {
    assert.deepEqual(normalizeCustomCss(value), { enabled: false, text: '' });
  }
  assert.deepEqual(normalizeCustomCss({ enabled: 'true', text: 'p{}' }), { enabled: false, text: 'p{}' });
  assert.equal(normalizeCustomCss({ enabled: true, text: 'x'.repeat(32768) }).text.length, 32768);
  assert.deepEqual(normalizeSettings(modelModule.exports.defaultReaderSettings()), modelModule.exports.defaultReaderSettings());
  const h = createHarness(); prepareCustomCssEditor(h);
  h.page.editReaderCustomCss('x'.repeat(32769)); await h.page.saveReaderCustomCss();
  assert.equal(h.savedReaderSettings.length, 0); assert.match(h.page.readerCustomCssMessage, /32768/);
  h.page.editReaderCustomCss('p\0{}'); await h.page.saveReaderCustomCss();
  assert.equal(h.savedReaderSettings.length, 0);
});

test('custom CSS failed writes keep the draft and never send unconfirmed styles', async () => {
  const h = createHarness(); prepareCustomCssEditor(h, { enabled: false, text: 'p{}' });
  h.hooks.saveSettings = async () => { throw new Error('disk unavailable'); };
  h.page.editReaderCustomCss('p { color: red; }'); h.page.readerCustomCssEnabled = true;
  await h.page.saveReaderCustomCss();
  assert.deepEqual(h.page.settings.customCss, { enabled: false, text: 'p{}' });
  assert.equal(h.page.readerCustomCssText, 'p { color: red; }');
  assert.equal(h.page.readerCustomCssSaving, false); assert.match(h.page.readerCustomCssMessage, /重试/);
  assert.equal(h.commands.some(item => item.type === 'settings'), false);
});

test('pending CSS saves ignore duplicate taps, later sessions and a reopened editor', async () => {
  const h = createHarness(); prepareCustomCssEditor(h);
  const gate = deferred(); h.hooks.saveSettings = () => gate.promise;
  h.page.editReaderCustomCss('p { color: red; }'); h.page.readerCustomCssEnabled = true;
  const saving = h.page.saveReaderCustomCss();
  await h.page.saveReaderCustomCss();
  assert.equal(h.savedReaderSettings.length, 1);
  h.page.editReaderCustomCss('late edit');
  assert.equal(h.page.readerCustomCssText, 'p { color: red; }', 'input is locked during save');
  h.page.closeReaderCustomCss();
  h.page.activeBook = bookFixture('css-new-book'); h.page.activeSessionId = 'css-new-session';
  h.page.openReaderCustomCss(); h.page.editReaderCustomCss('p { color: green; }');
  gate.resolve(); await saving;
  assert.equal(h.commands.some(item => item.type === 'settings'), false, 'no command targets the newer book');
  assert.equal(h.page.readerCustomCssText, 'p { color: green; }');
  assert.equal(h.page.readerCustomCssMessage, '', 'an old completion cannot label a new draft saved');
  assert.equal(h.savedReaderSettings[0].customCss.text, 'p { color: red; }');
});

function prepareControlsEditor(h) {
  h.page.applicationVisible = true;
  h.page.route = 'reader'; h.page.activeBook = bookFixture('controls-book'); h.page.activeSessionId = 'controls-session';
  h.page.panel = 'settings'; h.page.readerTypographyOpen = true;
  h.page.openReaderControls();
}

test('controls editor keeps drafts isolated and provides the five fixed upstream tap presets', () => {
  const h = createHarness();
  h.page.openReaderControls(); assert.equal(h.page.readerControlsOpen, false);
  prepareControlsEditor(h);
  const presets = [
    ['prev', 'toolbar', 'next', 'prev', 'toolbar', 'next', 'prev', 'toolbar', 'next'],
    ['prev', 'prev', 'next', 'prev', 'toolbar', 'next', 'prev', 'next', 'next'],
    ['prev', 'prev', 'next', 'prev', 'toolbar', 'next', 'next', 'next', 'next'],
    ['toolbar', 'toolbar', 'toolbar', 'prev', 'next', 'next', 'prev', 'next', 'next'],
    ['next', 'toolbar', 'next', 'next', 'prev', 'next', 'next', 'next', 'next']
  ];
  for (let index = 0; index < presets.length; index++) {
    h.page.chooseReaderControlsPreset(index);
    assert.deepEqual(h.page.readerControlsDraft.tapZones, presets[index]);
  }
  h.page.cycleReaderTapZone(0); assert.equal(h.page.readerControlsDraft.tapZones[0], 'toolbar');
  assert.equal(h.page.settings.controls, undefined); assert.equal(h.savedReaderSettings.length, 0);
  h.page.onBackPress(); assert.equal(h.page.readerControlsOpen, false); assert.equal(h.page.readerTypographyOpen, true);
  h.page.openReaderControls(); assert.deepEqual(h.page.readerControlsDraft, modelModule.exports.defaultReaderControls());
  h.page.readerControlsDraft.tapZones[0] = 'settings'; h.page.resetReaderControls();
  assert.deepEqual(h.page.readerControlsDraft, modelModule.exports.defaultReaderControls());
  h.page.closeReaderTypography(); assert.equal(h.page.readerControlsOpen, false);
});

test('controls saves retain typography and CSS, reject inaccessible menus and report failures', async () => {
  const h = createHarness(); prepareControlsEditor(h);
  const typography = modelModule.exports.defaultReaderTypography();
  const customCss = { enabled: true, text: 'p { color: red; }' };
  h.page.settings = { ...h.page.settings, typography: clone(typography), customCss: clone(customCss) };
  h.page.readerControlsDraft = { tapZones: Array(9).fill('none'), keyboardEnabled: false };
  await h.page.saveReaderControls();
  assert.equal(h.savedReaderSettings.length, 0); assert.match(h.page.readerControlsMessage, /菜单.*设置/);
  h.page.readerControlsDraft.tapZones[4] = 'settings';
  await h.page.saveReaderControls();
  const saved = h.savedReaderSettings.at(-1);
  assert.deepEqual(saved.controls, { tapZones: ['none', 'none', 'none', 'none', 'settings', 'none', 'none', 'none', 'none'], keyboardEnabled: false });
  assert.deepEqual(saved.typography, typography); assert.deepEqual(saved.customCss, customCss);
  assert.deepEqual(h.commands.at(-1).settings.controls, saved.controls);
  await h.page.cycleTheme(); await h.page.patchReaderTypography({ letterSpacing: 1 });
  assert.deepEqual(h.commands.at(-1).settings.controls, saved.controls);
  h.hooks.saveSettings = async () => { throw new Error('controls disk failure'); };
  h.page.chooseReaderControlsPreset(2); await h.page.saveReaderControls();
  assert.match(h.page.readerControlsMessage, /重试/); assert.equal(h.page.readerControlsSaving, false);
  assert.deepEqual(h.page.settings.controls, saved.controls);
});

test('controls pending saves ignore duplicate requests and cannot label a later session draft saved', async () => {
  const h = createHarness(); prepareControlsEditor(h);
  const gate = deferred(); h.hooks.saveSettings = () => gate.promise;
  h.page.chooseReaderControlsPreset(1); const before = clone(h.page.readerControlsDraft);
  const saving = h.page.saveReaderControls();
  await h.page.saveReaderControls(); h.page.cycleReaderTapZone(0); h.page.chooseReaderControlsPreset(3);
  assert.equal(h.savedReaderSettings.length, 1); assert.deepEqual(h.page.readerControlsDraft, before);
  h.page.closeReaderControls(); h.page.activeBook = bookFixture('other-controls'); h.page.activeSessionId = 'other-session';
  h.page.openReaderControls(); h.page.chooseReaderControlsPreset(4);
  gate.resolve(); await saving;
  assert.equal(h.commands.some(item => item.type === 'settings'), false);
  assert.equal(h.page.readerControlsMessage, ''); assert.equal(h.page.readerControlsDraft.tapZones[4], 'prev');
});

test('controls reader actions open only supported scoped panels and respect native overlays', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture('actions'));
  for (const action of ['toc', 'bookmarks', 'search', 'settings']) {
    h.page.panel = ''; h.page.readerToolbarVisible = true;
    await h.page.handleReaderEvent(eventFor(h.page, 'readerAction', { action }));
    assert.equal(h.page.panel, action); assert.equal(h.page.readerToolbarVisible, false);
  }
  h.page.panel = '';
  await h.page.handleReaderEvent(eventFor(h.page, 'readerAction', { action: 'unknown' }));
  assert.equal(h.page.panel, '');
  await h.page.handleReaderEvent(eventFor(h.page, 'readerAction', { action: 'toc', sessionId: 'stale' }));
  assert.equal(h.page.panel, '');
  for (const [field, value] of [['panel', 'selection'], ['imagePreviewOpen', true], ['readerLoading', true], ['closingReader', true]]) {
    h.page[field] = value; const panel = h.page.panel; const count = h.commands.length;
    await h.page.handleReaderEvent(eventFor(h.page, 'readerAction', { action: 'settings' }));
    await h.page.handleReaderEvent(eventFor(h.page, 'tap', { zone: 'next' }));
    assert.equal(h.page.panel, panel); assert.equal(h.commands.length, count);
    h.page[field] = typeof value === 'string' ? '' : false;
  }
});

test('selection copy writes the exact local text once and keeps the selection available', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture('copy'));
  const text = '  选中文本\n😀 second line  ';
  await h.page.handleReaderEvent(selectionEvent(h.page, { text }));
  h.page.annotationsReady = false;
  const gate = deferred(); h.hooks.pasteboardSet = () => gate.promise;
  const copying = h.page.copyReaderSelection(); await h.page.copyReaderSelection();
  assert.equal(h.pasteboardWrites.length, 1); assert.equal(h.pasteboardWrites[0].value, text);
  assert.equal(h.pasteboardWrites[0].getProperty().shareOption, 1);
  assert.equal(h.page.panel, 'selection'); assert.equal(h.page.selectionCopying, true);
  gate.resolve(); await copying;
  assert.equal(h.page.selectionCopying, false); assert.equal(h.page.panel, 'selection');
  assert.equal(h.toasts.at(-1).message, '选中文本已复制');
});

test('selection copy errors are visible only to the owning selection and stale completion is silent', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture('copy-owner'));
  await h.page.handleReaderEvent(selectionEvent(h.page));
  h.hooks.pasteboardSet = async () => { throw new Error('clipboard denied'); };
  await h.page.copyReaderSelection(); assert.match(h.page.noticeText, /复制失败.*clipboard denied/);
  h.page.noticeText = ''; h.toasts.length = 0;
  const gate = deferred(); h.hooks.pasteboardSet = () => gate.promise;
  const pending = h.page.copyReaderSelection();
  await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'selection-2', text: '新的选区' }));
  gate.reject(new Error('old clipboard error')); await pending;
  assert.equal(h.page.noticeText, ''); assert.equal(h.toasts.length, 0);
  const later = deferred(); h.hooks.pasteboardSet = () => later.promise;
  const copying = h.page.copyReaderSelection();
  h.page.clearSelectionPanel(); h.page.activeBook = bookFixture('copy-new'); h.page.activeSessionId = 'copy-new-session';
  later.resolve(); await copying;
  assert.equal(h.toasts.length, 0); assert.equal(h.page.selectionCopying, false);
});

test('selection search uses the exact short query and preserves overlong selections or unsaved thoughts', async () => {
  const h = createHarness(); await h.openReadyBook(bookFixture('selection-search'));
  await h.page.handleReaderEvent(selectionEvent(h.page, { text: '  needle😀  ' }));
  await h.page.searchReaderSelection();
  assert.equal(h.page.panel, 'search'); assert.equal(h.page.searchQuery, 'needle😀');
  assert.equal(h.commands.filter(item => item.type === 'search').at(-1).query, 'needle😀');
  assert.equal(h.page.selectedReaderSelection, null);
  h.page.cancelSearch(); h.page.panel = '';
  await h.page.handleReaderEvent(selectionEvent(h.page, { selectionId: 'long-selection', text: '字'.repeat(101) }));
  const count = h.commands.filter(item => item.type === 'search').length;
  await h.page.searchReaderSelection();
  assert.equal(h.page.panel, 'selection'); assert.equal(h.page.selectedReaderSelection.text.length, 101);
  assert.match(h.page.noticeText, /100/); assert.equal(h.commands.filter(item => item.type === 'search').length, count);
  h.page.selectedReaderSelection.text = 'short'; h.page.annotationThoughtOpen = true; h.page.annotationNote = '未保存想法';
  await h.page.searchReaderSelection(); assert.equal(h.page.panel, 'selection'); assert.match(h.page.noticeText, /先保存/);
  h.page.annotationThoughtOpen = false; h.page.readerLoading = true;
  await h.page.searchReaderSelection(); assert.equal(h.page.panel, 'selection');
  h.page.readerLoading = false; h.page.searchQuery = '字'.repeat(101); await h.page.startSearch();
  assert.equal(h.commands.filter(item => item.type === 'search').length, count, 'manual calls cannot silently truncate a query');
});
