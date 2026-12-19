'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const tsPath = process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js';
const ts = require(tsPath);
const sourceRoot = path.resolve(__dirname, '../entry/src/main/ets');
const cache = new Map();
function loadEts(relative) {
  const filename = path.resolve(sourceRoot, relative.endsWith('.ets') ? relative : relative + '.ets');
  if (cache.has(filename)) return cache.get(filename).exports;
  const source = fs.readFileSync(filename, 'utf8');
  const result = ts.transpileModule(source, {
    fileName: filename.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (result.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} };
  cache.set(filename, module);
  const localRequire = request => {
    if (!request.startsWith('.')) throw new Error('Unexpected external dependency: ' + request);
    const target = path.resolve(path.dirname(filename), request);
    const relativeTarget = path.relative(sourceRoot, target).replace(/\\/g, '/');
    return loadEts(relativeTarget);
  };
  new Function('require', 'module', 'exports', result.outputText)(localRequire, module, module.exports);
  return module.exports;
}
const api = loadEts('data/NotesExport');
function book() {
  return { id: 'book-a', title: 'Title', author: 'Author', format: 'epub', path: '/books/demo.epub', size: 123,
    createdAt: 1, lastReadAt: 0, progress: 0.25, location: '', chapterLabel: '', encoding: '', manifestPath: '' };
}
function record(chapter, content, readerNote, cfi = 'epubcfi(/6/2!/4/2/1:1)', createTime = '2026-01-01T00:00:00.000Z') {
  return { cfi, chapter, type: 'highlight', color: '66ccff', content, readerNote,
    createTime, updateTime: '2026-01-02T00:00:00.000Z' };
}

test('Copy, Markdown, and Text match the pinned plain/markdown whitespace', () => {
  const item = record('C', 'Q', 'T');
  assert.equal(api.formatNotesCopy(book(), [item]), 'Title\n\tAuthor\n\nC\n\tQ\n\t\tT');
  assert.equal(api.formatNotesText([item]), 'C\n\tQ\n\t\tT');
  assert.equal(api.formatNotesMarkdown(book(), [item]), '# Title\n\n *Author*\n\n## C\n\n> Q\n\nT\n\n\n');
  assert.equal(api.formatNotesText([record('', 'Q', '')]), 'Q', 'plain group trim removes leading indentation for an empty chapter');
});

test('chapter merging only combines adjacent exact chapter strings', () => {
  const records = [record('A', '1', ''), record('A', '2', ''), record('B', '3', ''), record('A', '4', '')];
  const merged = api.formatNotesText(records, true);
  assert.equal(merged, 'A\n\t1\n\n\t2\n\nB\n\t3\n\nA\n\t4');
  const unmerged = api.formatNotesText(records, false);
  assert.equal((unmerged.match(/^A$/gm) || []).length, 3);
});

test('CSV has exact header, CRLF separators, quoting, and no trailing line ending', () => {
  const raw = api.formatNotesCsv(book(), [record('Ch,apter', 'say "yes"\nnext', '', 'cfi', '2026-01-01T00:00:00.000Z')]);
  const rows = raw.split('\r\n');
  assert.equal(rows.length, 2);
  assert.equal(rows[0], 'Book,Author,Chapter,Content,Reader Note,Type,Color,Create Time,Update Time');
  assert.equal(rows[1], 'Title,Author,"Ch,apter","say ""yes""\nnext",,highlight,#66ccff,2026-01-01T00:00:00.000Z,2026-01-02T00:00:00.000Z');
  assert.equal(raw.endsWith('\r\n'), false);
});

test('JSON v1 retains ordered fields, nullable creation time, and bookmark progress color', () => {
  const bookmark = record('Saved', 'excerpt', '', 'epubcfi(/6/4!/4/2/1:8)', null);
  bookmark.type = 'bookmark';
  bookmark.color = '0.5';
  const parsed = JSON.parse(api.formatNotesJson(book(), [bookmark]));
  assert.deepEqual(Object.keys(parsed), ['version', 'book', 'notes']);
  assert.equal(parsed.version, 1);
  assert.deepEqual(Object.keys(parsed.book), ['fileMd5', 'title', 'author', 'fileSize', 'fileName']);
  assert.equal(parsed.book.fileMd5, null);
  assert.equal(parsed.book.fileName, 'demo.epub');
  assert.deepEqual(Object.keys(parsed.notes[0]), ['cfi', 'chapter', 'type', 'color', 'content', 'readerNote', 'createTime', 'updateTime']);
  assert.equal(parsed.notes[0].type, 'bookmark');
  assert.equal(parsed.notes[0].color, '0.5');
  assert.equal(parsed.notes[0].createTime, null);
  assert.equal(api.formatNotesJson(book(), [bookmark]).endsWith('\n'), false);
});

test('view export preserves epoch timestamps while invalid creation times stay nullable', () => {
  const item = { location: 'epubcfi(/6/4!/4/2/1:8)', chapter: '', kind: 'bookmark', color: '', progress: 0,
    text: '', note: 'epoch thought', createdAt: 0, updatedAt: 0 };
  const epoch = api.notesExportRecords([item])[0];
  assert.equal(epoch.createTime, '1970-01-01T00:00:00.000Z');
  assert.equal(epoch.updateTime, '1970-01-01T00:00:00.000Z');
  assert.equal(epoch.readerNote, 'epoch thought'); assert.equal(epoch.content, '');
  assert.equal(api.notesExportRecords([{ ...item, createdAt: Number.NaN }])[0].createTime, null);
});

test('JSON export includes the original MD5 normalized to lowercase while keeping absent identities nullable', () => {
  const identified = { ...book(), fileMd5: '0123456789ABCDEF0123456789ABCDEF' };
  assert.equal(JSON.parse(api.formatNotesJson(identified, [])).book.fileMd5, '0123456789abcdef0123456789abcdef');
  assert.equal(JSON.parse(api.formatNotesJson({ ...book(), fileMd5: '' }, [])).book.fileMd5, null);
});

test('export sort is independent, uses CFI/date keys, and does not mutate source order', () => {
  const later = record('B', 'later', '', 'epubcfi(/6/4!/4/2/1:10)', '2026-02-01T00:00:00.000Z');
  const earlier = record('A', 'earlier', '', 'epubcfi(/6/2!/4/2/1:1)', '2026-01-01T00:00:00.000Z');
  const input = [later, earlier];
  const byCfi = api.sortNotesExportRecords(input, 'cfi', 'asc');
  assert.deepEqual(byCfi.map(item => item.content), ['earlier', 'later']);
  const byTimeDesc = api.sortNotesExportRecords(input, 'createdTime', 'desc');
  assert.deepEqual(byTimeDesc.map(item => item.content), ['later', 'earlier']);
  assert.deepEqual(input.map(item => item.content), ['later', 'earlier']);
  assert.deepEqual(api.toggleNotesExportSort(api.defaultNotesExportPreferences(), 'createdTime'),
    { sortField: 'createdTime', sortDirection: 'asc', mergeChapters: true }, 'switching field preserves direction');
  assert.deepEqual(api.toggleNotesExportSort(api.defaultNotesExportPreferences(), 'cfi'),
    { sortField: 'cfi', sortDirection: 'desc', mergeChapters: true }, 'reselecting current field toggles direction');
});

test('filenames and format labels match the selected export type', () => {
  const item = book();
  item.title = 'Title\nPart';
  assert.equal(api.notesExportFileName(item, 'markdown'), 'Title Part.md');
  assert.equal(api.notesExportFileName(item, 'text'), 'Title\nPart.txt');
  assert.equal(api.notesExportFileName(item, 'csv'), 'Title\nPart.csv');
  assert.equal(api.notesExportFileName(item, 'json'), 'Title Part.notes.json');
  assert.equal(api.notesExportLabel('csv'), 'GBK CSV');
});
