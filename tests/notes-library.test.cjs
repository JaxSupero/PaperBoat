'use strict';
// Execute the owned ArkTS helpers. Host TypeScript translation checks behavior,
// not ArkUI or the authoritative Hvigor/ArkTS compiler.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const sourceRoot = path.resolve(__dirname, '../entry/src/main/ets');
const modules = new Map();
function loadArkts(filename) {
  const absolute = path.resolve(filename);
  if (modules.has(absolute)) return modules.get(absolute).exports;
  const result = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {
    fileName: absolute.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (result.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} }; modules.set(absolute, module);
  new Function('require', 'module', 'exports', result.outputText)(name => {
    assert.ok(name.startsWith('.'), 'helpers must not require device kits');
    return loadArkts(path.resolve(path.dirname(absolute), name + '.ets'));
  }, module, module.exports);
  return module.exports;
}
const library = loadArkts(path.join(sourceRoot, 'data/NotesLibrary.ets'));
const { defaultNotesViewPreferences, normalizeNotesViewPreferences, defaultNotesFilters, notesTypeColorKey,
  toggleNotesTypeColor, toggleNotesTypeColors, toggleNotesViewSort, compareAnxNotesCfi, deriveNotesList } = library;
const clone = value => JSON.parse(JSON.stringify(value));
const sortedKeys = value => value.enabledTypeColors.slice().sort();
function annotation(id, location, values = {}) {
  return { id, bookId: 'book-a', location, text: '正文' + id, chapter: '章' + id, kind: 'highlight', color: '#66ccff',
    note: '想法' + id, createdAt: 1000, updatedAt: 2000, progress: 0.25, ...values };
}
function bookmark(id, location, values = {}) {
  return { id, bookId: 'book-a', location, label: '书签章' + id, excerpt: '书签原文' + id,
    progress: 0.5, createdAt: 1500, ...values };
}

// Expected values are pinned upstream scenarios, not a second copy of the algorithm.
test('new notes controllers start with global CFI ascending and ten independent type/color cells', () => {
  assert.deepEqual(defaultNotesViewPreferences(), { sortField: 'cfi', sortDirection: 'asc' });
  const filters = defaultNotesFilters();
  assert.equal(filters.showBookmarks, true);
  assert.deepEqual(sortedKeys(filters), [
    'highlight#00FF00', 'highlight#66CCFF', 'highlight#EB3BFF', 'highlight#FF0000', 'highlight#FFD700',
    'underline#00FF00', 'underline#66CCFF', 'underline#EB3BFF', 'underline#FF0000', 'underline#FFD700'
  ]);
  filters.enabledTypeColors.length = 0;
  assert.equal(defaultNotesFilters().enabledTypeColors.length, 10, 'fresh controller state cannot share an earlier array');
  assert.equal(notesTypeColorKey('highlight', '#eB3bFF'), 'highlight#EB3BFF');
  assert.equal(notesTypeColorKey('underline', 'ff0000'), 'underline#FF0000');
});

test('notes preference normalization keeps recognized fields and drops unsupported or corrupt values', () => {
  for (const input of [null, undefined, false, 5, 'createdTime', [], {}, { sortField: 'chapterName', sortDirection: 'up' }]) {
    assert.deepEqual(normalizeNotesViewPreferences(input), { sortField: 'cfi', sortDirection: 'asc' });
  }
  assert.deepEqual(normalizeNotesViewPreferences({ sortField: 'createdTime', sortDirection: 'desc', showBookmarks: false }),
    { sortField: 'createdTime', sortDirection: 'desc' });
  assert.deepEqual(normalizeNotesViewPreferences({ sortField: 'future', sortDirection: 'desc' }), { sortField: 'cfi', sortDirection: 'desc' });
  assert.deepEqual(normalizeNotesViewPreferences({ sortField: 'createdTime', sortDirection: 'DESC' }), { sortField: 'createdTime', sortDirection: 'asc' });
});

test('the list reverses direction on every sort click including switching fields', () => {
  const initial = Object.freeze(defaultNotesViewPreferences());
  const first = toggleNotesViewSort(initial, 'createdTime');
  assert.deepEqual(first, { sortField: 'createdTime', sortDirection: 'desc' });
  assert.deepEqual(toggleNotesViewSort(first, 'createdTime'), { sortField: 'createdTime', sortDirection: 'asc' });
  assert.deepEqual(toggleNotesViewSort(first, 'cfi'), { sortField: 'cfi', sortDirection: 'asc' });
  assert.deepEqual(toggleNotesViewSort(initial, 'cfi'), { sortField: 'cfi', sortDirection: 'desc' });
  assert.deepEqual(initial, { sortField: 'cfi', sortDirection: 'asc' });
});

test('one red highlighter switch never changes the red underline and turning it back restores the original view', () => {
  const initial = defaultNotesFilters(); const original = clone(initial);
  Object.freeze(initial.enabledTypeColors); Object.freeze(initial);
  const next = toggleNotesTypeColor(initial, 'highlight', '#ff0000');
  assert.equal(next.enabledTypeColors.includes('highlight#FF0000'), false);
  assert.equal(next.enabledTypeColors.includes('underline#FF0000'), true);
  assert.equal(next.enabledTypeColors.length, 9); assert.deepEqual(initial, original);
  assert.deepEqual(sortedKeys(toggleNotesTypeColor(next, 'highlight', 'FF0000')), sortedKeys(original));
  assert.deepEqual(sortedKeys(toggleNotesTypeColor(initial, 'unknown', '#ff0000')), sortedKeys(original));
});

test('a mixed type row flips each of five cells instead of selecting all and preserves bookmark visibility', () => {
  const mixed = { enabledTypeColors: ['highlight#66CCFF', 'highlight#00FF00', 'highlight#FFD700', 'underline#FF0000'], showBookmarks: false };
  const before = clone(mixed);
  const inverted = toggleNotesTypeColors(mixed, 'highlight');
  assert.deepEqual(sortedKeys(inverted), ['highlight#EB3BFF', 'highlight#FF0000', 'underline#FF0000']);
  assert.equal(inverted.showBookmarks, false); assert.deepEqual(mixed, before);
  assert.deepEqual(sortedKeys(toggleNotesTypeColors(inverted, 'highlight')), sortedKeys(mixed));
  assert.deepEqual(sortedKeys(toggleNotesTypeColors(defaultNotesFilters(), 'highlight')),
    ['underline#00FF00', 'underline#66CCFF', 'underline#EB3BFF', 'underline#FF0000', 'underline#FFD700']);
});

test('filter cells use OR, unknown types/colors stay excluded, and bookmarks bypass every color switch', () => {
  const items = [annotation('red-highlight', 'epubcfi(/6/2)', { color: '#FF0000' }),
    annotation('red-underline', 'epubcfi(/6/4)', { kind: 'underline', color: '#ff0000' }),
    annotation('blue-highlight', 'epubcfi(/6/6)'), annotation('unknown-type', 'epubcfi(/6/8)', { kind: 'future' }),
    annotation('unknown-color', 'epubcfi(/6/10)', { color: '#FFFFFF' }),
    annotation('other-book', 'epubcfi(/6/1)', { bookId: 'book-b' })];
  const marks = [bookmark('same-red', 'epubcfi(/6/12)'), bookmark('other-book', 'epubcfi(/6/1)', { bookId: 'book-b' })];
  const filters = { enabledTypeColors: ['highlight#FF0000', 'underline#66CCFF', 'future#66CCFF', 'highlight#FFFFFF'], showBookmarks: true };
  assert.deepEqual(deriveNotesList(items, marks, 'book-a', filters, defaultNotesViewPreferences()).map(item => item.id),
    ['red-highlight', 'same-red'], 'independent cells do not become a type-by-color cartesian product');
  assert.deepEqual(deriveNotesList(items, marks, 'book-a', { enabledTypeColors: [], showBookmarks: true }, defaultNotesViewPreferences()).map(item => item.id),
    ['same-red']);
  assert.deepEqual(deriveNotesList(items, marks, 'book-a', { enabledTypeColors: [], showBookmarks: false }, defaultNotesViewPreferences()), []);
  assert.equal(deriveNotesList(items, marks, 'book-a', defaultNotesFilters(), defaultNotesViewPreferences()).length, 4);
});

test('derived list items preserve original anchors and use distinct annotation and bookmark namespaces', () => {
  const note = annotation('same-id', 'epubcfi(/6/2!/4/2,/1:2,/1:10)');
  const mark = bookmark('same-id', 'epubcfi(/6/4!/4/2/1:5)');
  const source = clone([note, mark]); Object.freeze(note); Object.freeze(mark);
  const notes = Object.freeze([note]); const marks = Object.freeze([mark]);
  const derived = deriveNotesList(notes, marks, 'book-a', defaultNotesFilters(), defaultNotesViewPreferences());
  assert.deepEqual(derived.map(item => item.key), ['annotation:same-id', 'bookmark:same-id']);
  assert.deepEqual(derived[0], { key: 'annotation:same-id', ...source[0] });
  assert.deepEqual(derived[1], { key: 'bookmark:same-id', id: mark.id, bookId: mark.bookId, location: mark.location,
    text: mark.excerpt, chapter: mark.label, kind: 'bookmark', color: '', note: '',
    createdAt: mark.createdAt, updatedAt: mark.createdAt, progress: mark.progress });
  derived[0].text = 'only view changed'; assert.equal(note.text, source[0].text);
  assert.equal(deriveNotesList([], [bookmark('empty', 'epubcfi(/6/2)', { excerpt: '' })], 'book-a', defaultNotesFilters(), defaultNotesViewPreferences())[0].text, '书签章empty');
});

test('time order uses creation time rather than update time and resetting filters does not reset the separate sort', () => {
  const items = [annotation('created-later', 'epubcfi(/6/2)', { createdAt: 5000, updatedAt: 10 }),
    annotation('created-first', 'epubcfi(/6/10)', { createdAt: 1000, updatedAt: 90000 })];
  const marks = [bookmark('middle', 'epubcfi(/6/4)', { createdAt: 3000 })];
  const order = { sortField: 'createdTime', sortDirection: 'asc' };
  assert.deepEqual(deriveNotesList(items, marks, 'book-a', defaultNotesFilters(), order).map(item => item.id), ['created-first', 'middle', 'created-later']);
  assert.deepEqual(deriveNotesList(items, marks, 'book-a', defaultNotesFilters(), { sortField: 'createdTime', sortDirection: 'desc' }).map(item => item.id),
    ['created-later', 'middle', 'created-first']);
  assert.deepEqual(order, { sortField: 'createdTime', sortDirection: 'asc' });
});

test('CFI chapter component 2 precedes 10 and offsets compare numerically after indirection', () => {
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2!/4/2/1:100)', 'epubcfi(/6/10!/4/2/1:1)'), -1);
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2!/4/2/1:2)', 'epubcfi(/6/2!/4/2/1:10)'), -1);
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2!/4/2/99:2)', 'epubcfi(/6/2!/4/2/1:10)'), -1,
    'both-colon branch intentionally ignores the differing node number');
  const input = [annotation('ten', 'epubcfi(/6/10)'), annotation('two', 'epubcfi(/6/2)'), annotation('four', 'epubcfi(/6/4)')];
  assert.deepEqual(deriveNotesList(input, [], 'book-a', defaultNotesFilters(), defaultNotesViewPreferences()).map(item => item.id), ['two', 'four', 'ten']);
  assert.deepEqual(input.map(item => item.id), ['ten', 'two', 'four']);
});

test('pinned multi-range behavior removes commas and returns on the first differing range component', () => {
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2!/4/2,/1:2,/1:90)', 'epubcfi(/6/2!/4/2,/1:10,/1:1)'), -1);
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2!/4/2,/1:2,/1:2)', 'epubcfi(/6/2!/4/2,/1:2,/1:10)'), -1);
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2,10)', 'epubcfi(/6/30)'), 1,
    'comma deletion concatenates 2 and 10 into 210; this is compatible simplification, not a full range parser');
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2!/4)', 'epubcfi(/6/2!/4/2)'), -1, 'equal prefix uses component count');
  assert.equal(compareAnxNotesCfi('epubcfi(/6//4)', 'epubcfi(/6/2/4)'), 0, 'an empty compared component is skipped');
});

test('invalid assertion components use strict tryParse fallback zero and may stop before later differences', () => {
  assert.equal(compareAnxNotesCfi('epubcfi(/6/2[assertion]/4)', 'epubcfi(/6/10/4)'), -1, '2[assertion] is not numeric prefix 2');
  assert.equal(compareAnxNotesCfi('epubcfi(/6/bad-a/10)', 'epubcfi(/6/bad-b/2)'), 0, 'two invalid differences return zero immediately');
  assert.equal(compareAnxNotesCfi('epubcfi(/6/1:bad/10)', 'epubcfi(/6/1:badder/2)'), 0);
  assert.equal(compareAnxNotesCfi('epubcfi(/6/1:2[assertion])', 'epubcfi(/6/1:10)'), -1);
  assert.equal(compareAnxNotesCfi('epubcfi(/6/1:10/4)', 'epubcfi(/6/2/4)'), -1, 'one-colon branch parses the whole component and falls back zero');
  assert.equal(compareAnxNotesCfi('epubcfi(/6/0xA)', 'epubcfi(/6/2)'), 1, 'Dart no-radix parser recognizes hexadecimal');
});
