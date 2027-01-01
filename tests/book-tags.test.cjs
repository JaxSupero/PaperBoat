'use strict';
// Runs the actual ArkTS tag and shelf helpers. TypeScript is the host adapter;
// this suite does not emulate SQLite, ArkUI, system pickers or device behavior.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/APP/DevEco Studio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const sourceRoot = path.resolve(__dirname, '../entry/src/main/ets');
const modules = new Map();
function loadArkts(relative) {
  const filename = path.resolve(sourceRoot, relative);
  assert.ok(filename.startsWith(sourceRoot + path.sep), 'only load actual project modules');
  if (modules.has(filename)) return modules.get(filename).exports;
  const source = fs.readFileSync(filename, 'utf8');
  const compiled = ts.transpileModule(source, {
    fileName: filename.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (compiled.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const loaded = { exports: {} };
  modules.set(filename, loaded);
  new Function('require', 'module', 'exports', compiled.outputText)(name => {
    assert.ok(name.startsWith('.'), 'pure helper has no Kit dependency: ' + name);
    return loadArkts(path.relative(sourceRoot, path.resolve(path.dirname(filename), name + '.ets')));
  }, loaded, loaded.exports);
  return loaded.exports;
}
const tags = loadArkts('data/BookTags.ets');
const shelf = loadArkts('data/ShelfLibrary.ets');
function book(id, extra = {}) {
  return Object.freeze({ id, title: '书 ' + id, author: '作者', format: 'epub', path: '/private/' + id,
    size: 100, createdAt: 1, lastReadAt: 0, progress: 0, location: '', chapterLabel: '', encoding: '',
    manifestPath: '', fileMd5: '', ...extra });
}
function links(rows) {
  return Object.freeze(rows.map(([bookId, tagId]) => Object.freeze({ bookId, tagId })));
}
const ids = books => books.map(item => item.id);

test('five shelf sort fields honor explicit and legacy directions without reordering persisted books', () => {
  const source = Object.freeze([
    book('a', { title: 'C', author: 'A', progress: 0.4, createdAt: 10, lastReadAt: 30 }),
    book('b', { title: 'A', author: 'C', progress: 0.6, createdAt: 20, lastReadAt: 10 }),
    book('c', { title: 'B', author: 'B', progress: 0.2, createdAt: 30, lastReadAt: 20 })
  ]);
  const orders = { title: 'bca', author: 'acb', recent: 'bca', progress: 'cab', imported: 'abc' };
  for (const [sort, ascending] of Object.entries(orders)) {
    const options = { ...shelf.defaultShelfSettings(), sort };
    const descending = [...ascending].reverse().join('');
    for (const [direction, expected] of [['asc', ascending], ['desc', descending]]) {
      const settings = Object.freeze({ ...options, direction });
      assert.equal(ids(shelf.filterShelf(source, '', settings)).join(''), expected, sort + '/' + direction);
    }
    assert.equal(ids(shelf.filterShelf(source, '', options)).join(''),
      ['title', 'author'].includes(sort) ? ascending : descending, 'legacy direction for ' + sort);
  }
  assert.deepEqual(ids(source), ['a', 'b', 'c']);
});

test('author sorting combines with tags, text and groups and resolves ties deterministically', () => {
  const source = Object.freeze([book('b', { author: 'Ann', createdAt: 3 }), book('c', { author: 'Bea' }),
    book('a', { author: 'Ann', createdAt: 3 }), book('d', { author: 'Zoe' }), book('e', { author: 'Ann' })]);
  const groups = ['b', 'c', 'a', 'd'].map(bookId => ({ bookId, groupId: 'g' }));
  const selected = links([['a', 'one'], ['b', 'one'], ['c', 'one'], ['e', 'one']]);
  const options = { sort: 'author', direction: 'desc', format: 'epub', status: 'all', group: 'g' };
  const filtered = shelf.filterShelf(source, '书', options, groups);
  assert.deepEqual(ids(tags.filterTaggedBooks(filtered, ['one'], selected)), ['c', 'a', 'b']);
  assert.deepEqual(ids(shelf.filterShelf(source, 'ANN', options, groups)), ['a', 'b']);
});

test('ordinary multi-tag selection requires every selected tag on the same book', () => {
  const books = Object.freeze([book('only-red'), book('both'), book('only-blue'), book('neither')]);
  const relations = links([['only-red', 'red'], ['both', 'red'], ['both', 'blue'], ['only-blue', 'blue']]);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, ['red', 'blue'], relations)), ['both']);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, ['blue', 'red'], relations)), ['both']);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, ['red'], relations)), ['only-red', 'both']);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, ['red', 'missing'], relations)), []);
});

test('tag links cannot leak between books, prefix-like IDs or unrelated missing books', () => {
  const books = Object.freeze([book('book'), book('book-1'), book('book-10'), book('untagged')]);
  const relations = links([['book', 'a'], ['book-1', 'b'], ['book-10', 'a'], ['book-10', 'b'],
    ['not-on-shelf', 'a'], ['not-on-shelf', 'b']]);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, ['a', 'b'], relations)), ['book-10']);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, [tags.NO_TAG_FILTER], relations)), ['untagged']);
});

test('no-tag means no relation for that book even when other books have many relations', () => {
  const books = Object.freeze([book('blank-a'), book('tagged'), book('blank-b')]);
  const relations = links([['tagged', 'x'], ['tagged', 'x'], ['outside', 'y']]);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, [tags.NO_TAG_FILTER], relations)), ['blank-a', 'blank-b']);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, [tags.NO_TAG_FILTER], links([['outside', 'x']]))),
    ['blank-a', 'tagged', 'blank-b']);
  assert.deepEqual(tags.filterTaggedBooks([], [tags.NO_TAG_FILTER], relations), []);
});

test('toggling no-tag and ordinary tags is mutually exclusive and can return to all off', () => {
  const original = Object.freeze(['red', 'blue']);
  const withoutTags = tags.toggleBookTagFilter(original, tags.NO_TAG_FILTER);
  assert.deepEqual(withoutTags, [tags.NO_TAG_FILTER]);
  assert.deepEqual(tags.toggleBookTagFilter(Object.freeze(withoutTags), tags.NO_TAG_FILTER), []);
  const ordinary = tags.toggleBookTagFilter(Object.freeze(withoutTags), 'blue');
  assert.deepEqual(ordinary, ['blue']);
  const both = tags.toggleBookTagFilter(Object.freeze(ordinary), 'red');
  assert.deepEqual(both, ['blue', 'red']);
  const redOnly = tags.toggleBookTagFilter(Object.freeze(both), 'blue');
  assert.deepEqual(redOnly, ['red']);
  assert.deepEqual(tags.toggleBookTagFilter(Object.freeze(redOnly), 'red'), []);
  assert.deepEqual(original, ['red', 'blue']);
  assert.deepEqual(withoutTags, [tags.NO_TAG_FILTER]);
});

test('duplicate selections and duplicate relations preserve book order without repeating results', () => {
  const books = Object.freeze([book('z'), book('a'), book('b')]);
  const selected = Object.freeze(['one', 'two', 'one']);
  const relations = links([['a', 'one'], ['z', 'one'], ['a', 'two'], ['z', 'two'],
    ['z', 'two'], ['b', 'one'], ['a', 'one']]);
  const result = tags.filterTaggedBooks(books, selected, relations);
  assert.deepEqual(ids(result), ['z', 'a']);
  assert.equal(result[0], books[0], 'filter preserves the book and all its metadata');
  assert.equal(result[1], books[1]);
  assert.deepEqual(ids(tags.filterTaggedBooks(books, selected, relations.slice().reverse())), ['z', 'a']);
  assert.deepEqual(selected, ['one', 'two', 'one']);
  assert.deepEqual(relations.map(item => [item.bookId, item.tagId]), [
    ['a', 'one'], ['z', 'one'], ['a', 'two'], ['z', 'two'], ['z', 'two'], ['b', 'one'], ['a', 'one']
  ]);
});

test('all-off filtering returns an independent array and never reorders persisted input', () => {
  const books = Object.freeze([book('b'), book('a')]);
  const result = tags.filterTaggedBooks(books, Object.freeze([]), links([['b', 'red']]));
  assert.deepEqual(ids(result), ['b', 'a']);
  assert.notEqual(result, books);
  result.reverse();
  result.pop();
  assert.deepEqual(ids(books), ['b', 'a']);
});

test('tag intersection composes with actual shelf author query, status, format and group filters', () => {
  const books = Object.freeze([
    book('kept', { author: 'Ada Reader', progress: 0.4, lastReadAt: 20 }),
    book('wrong-format', { author: 'Ada Reader', format: 'txt', progress: 0.4, lastReadAt: 90 }),
    book('unread', { author: 'Ada Reader' }),
    book('finished', { author: 'Ada Reader', progress: 1, lastReadAt: 100 }),
    book('wrong-group', { author: 'Ada Reader', progress: 0.4, lastReadAt: 80 }),
    book('wrong-query', { author: 'Different Author', progress: 0.4, lastReadAt: 70 }),
    book('missing-tag', { author: 'Ada Reader', progress: 0.4, lastReadAt: 60 }),
    book('newer', { author: 'ADA Reader', progress: 0.4, lastReadAt: 50 })
  ]);
  const relations = links(books.flatMap(item => item.id === 'missing-tag' ? [[item.id, 'red']] : [[item.id, 'red'], [item.id, 'blue']]));
  const assignments = Object.freeze(books.map(item => Object.freeze({
    bookId: item.id, groupId: item.id === 'wrong-group' ? 'other-group' : 'wanted-group'
  })));
  const settings = Object.freeze({ sort: 'recent', format: 'epub', status: 'reading', group: 'wanted-group' });
  const selected = Object.freeze(['red', 'blue']);
  const query = '  aDa  ';
  const taggedThenShelf = shelf.filterShelf(tags.filterTaggedBooks(books, selected, relations), query, settings, assignments);
  const shelfThenTagged = tags.filterTaggedBooks(shelf.filterShelf(books, query, settings, assignments), selected, relations);
  assert.deepEqual(ids(taggedThenShelf), ['newer', 'kept']);
  assert.deepEqual(ids(shelfThenTagged), ['newer', 'kept']);
  assert.deepEqual(ids(books), ['kept', 'wrong-format', 'unread', 'finished', 'wrong-group', 'wrong-query', 'missing-tag', 'newer']);
  assert.equal(books[0].progress, 0.4);
  assert.equal(books[0].author, 'Ada Reader');
});

test('no-tag combines with title search, unread status and ungrouped selection without broadening results', () => {
  const books = Object.freeze([
    book('target', { title: '海边随笔' }), book('tagged', { title: '海边随笔' }),
    book('grouped', { title: '海边随笔' }), book('reading', { title: '海边随笔', progress: 0.01 }),
    book('other-title', { title: '山间故事' })
  ]);
  const settings = Object.freeze({ ...shelf.defaultShelfSettings(), status: 'unread', group: 'ungrouped' });
  const assignments = Object.freeze([Object.freeze({ bookId: 'grouped', groupId: 'group-a' })]);
  const matching = shelf.filterShelf(books, '海边', settings, assignments);
  assert.deepEqual(ids(tags.filterTaggedBooks(matching, [tags.NO_TAG_FILTER], links([['tagged', 'tag-a']]))), ['target']);
});

test('tag name trims surrounding whitespace but preserves intentional interior spacing', () => {
  assert.equal(tags.normalizedTagName('  \t 科学  随笔 \n '), '科学  随笔');
  assert.equal(tags.normalizedTagName('A B  C'), 'A B  C');
  assert.equal(tags.normalizedTagName('甲'.repeat(40)), '甲'.repeat(40));
  assert.equal(tags.normalizedTagName('  ' + 'a'.repeat(40) + '  '), 'a'.repeat(40));
});

test('tag name rejects empty names, internal control characters, invalid types and the first excess character', () => {
  for (const name of ['', ' ', '\t\r\n', 'a'.repeat(41), '甲'.repeat(41), null, undefined, 1, true, {}, []]) {
    assert.throws(() => tags.normalizedTagName(name), /标签名称|请输入标签/);
  }
  for (const control of ['\u0000', '\u0001', '\t', '\n', '\r', '\u001f', '\u007f']) {
    assert.throws(() => tags.normalizedTagName('前' + control + '后'), /无效字符/);
  }
});

test('tag color accepts exactly six hexadecimal digits with a hash and normalizes case', () => {
  assert.equal(tags.normalizedTagColor('#a1B2c3'), '#a1b2c3');
  assert.equal(tags.normalizedTagColor('#ABCDEF'), '#abcdef');
  assert.equal(tags.normalizedTagColor('#000000'), '#000000');
  assert.equal(tags.normalizedTagColor('#ffffff'), '#ffffff');
  for (const color of tags.TAG_COLORS) assert.equal(tags.normalizedTagColor(color), color);
});

test('tag color rejects shorthand, alpha, missing hash, whitespace, nonhex and nonstring values', () => {
  for (const color of ['#abc', '#12345', '#1234567', '#12345678', '123456', '#12345g',
    ' #123456', '#123456 ', '#123456\n', 'red', '', null, undefined, 123456, {}]) {
    assert.throws(() => tags.normalizedTagColor(color), /六位十六进制色值/);
  }
});

test('tag IDs deduplicate stably and return an independent snapshot including empty selections', () => {
  const current = Object.freeze(['z-2', 'a_1', 'z-2', 'B9', 'a_1']);
  const normalized = tags.normalizedTagIds(current);
  assert.deepEqual(normalized, ['z-2', 'a_1', 'B9']);
  assert.notEqual(normalized, current);
  normalized[0] = 'other';
  assert.deepEqual(current, ['z-2', 'a_1', 'z-2', 'B9', 'a_1']);
  assert.deepEqual(tags.normalizedTagIds(current), ['z-2', 'a_1', 'B9']);
  const empty = Object.freeze([]);
  assert.deepEqual(tags.normalizedTagIds(empty), []);
  assert.notEqual(tags.normalizedTagIds(empty), empty);
});

test('tag ID budgets accept exactly 200 entries and 80-character IDs; oversize input fails before deduplication', () => {
  const maximum = Object.freeze(Array.from({ length: 200 }, (_, index) => 'tag-' + index));
  assert.deepEqual(tags.normalizedTagIds(maximum), maximum);
  assert.deepEqual(tags.normalizedTagIds(['a'.repeat(80)]), ['a'.repeat(80)]);
  assert.deepEqual(tags.normalizedTagIds(Object.freeze(Array(200).fill('one'))), ['one']);
  assert.throws(() => tags.normalizedTagIds([...maximum, 'extra']), /数量无效/);
  assert.throws(() => tags.normalizedTagIds(Array(201).fill('same')), /数量无效/);
  assert.throws(() => tags.normalizedTagIds(['a'.repeat(81)]), /标签标识无效/);
});

test('invalid tag ID sequences are rejected without modifying their otherwise valid prefix', () => {
  for (const invalid of ['', ' white', 'white ', 'x/y', '../tag', 'a.b', '标签', 'x\n', null, undefined, 7, {}]) {
    const current = Object.freeze(['valid', invalid, 'another']);
    assert.throws(() => tags.normalizedTagIds(current), /标签标识无效/);
    assert.equal(current[0], 'valid');
    assert.equal(current[1], invalid);
    assert.equal(current[2], 'another');
  }
  for (const value of [null, undefined, 'one', 1, true, {}]) {
    assert.throws(() => tags.normalizedTagIds(value), /数量无效/);
  }
});
