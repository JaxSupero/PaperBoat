'use strict';
// Execute the shipped synchronous directory adapter. These tests count resolver
// calls and verify output, without emulating publication layout or device time.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../entry/src/main/resources/rawfile/reader/reader.js'), 'utf8');
const start = source.indexOf('function flattenTOC(');
const end = source.indexOf('\nasync function emitDirectory(', start);
assert.ok(start > 0 && end > start, 'find the shipped directory adapter');
const flattenSource = source.slice(start, end);

function fixture(resolve) {
  const calls = [];
  const host = vm.createContext({ book: { resolveHref(href) { calls.push(href); return resolve(href); } } });
  vm.runInContext(flattenSource, host);
  return { host, calls, flatten: items => JSON.parse(JSON.stringify(host.flattenTOC(items))) };
}

test('nested duplicate links share resolution while preserving order, labels, fragments and depth', () => {
  const h = fixture(href => ({ index: { 'a.xhtml#top': 0, 'a.xhtml#second': 1, 'b.xhtml': 2 }[href] }));
  const items = [{ label: '卷一', href: 'a.xhtml#top', subitems: [
    { label: '正文', href: 'a.xhtml#top' }, { label: '第二节', href: 'a.xhtml#second' }
  ] }, { label: '卷二', href: 'b.xhtml' }, { label: '返回', href: 'a.xhtml#top' }];
  const before = JSON.stringify(items);
  assert.deepEqual(h.flatten(items), [
    { label: '卷一', href: 'a.xhtml#top', index: 0, level: 0 },
    { label: '正文', href: 'a.xhtml#top', index: 0, level: 1 },
    { label: '第二节', href: 'a.xhtml#second', index: 1, level: 1 },
    { label: '卷二', href: 'b.xhtml', index: 2, level: 0 },
    { label: '返回', href: 'a.xhtml#top', index: 0, level: 0 }
  ]);
  assert.deepEqual(h.calls, ['a.xhtml#top', 'a.xhtml#second', 'b.xhtml']);
  assert.equal(JSON.stringify(items), before);
});

test('a 20000-item repeated-link directory resolves only its 200 distinct complete links', () => {
  const h = fixture(href => ({ index: Number(href.match(/chapter-(\d+)/)[1]) }));
  const items = Array.from({ length: 20000 }, (_, i) => ({ label: '目录 ' + i,
    href: 'chapter-' + (i % 200) + '.xhtml#body' }));
  const result = h.flatten(items);
  assert.equal(result.length, 20000);
  assert.equal(h.calls.length, 200);
  assert.ok(result.every((item, index) => item.index === index % 200 && item.label === '目录 ' + index));
});

test('failed and absent locations retain fallback indexes and truncation rules', () => {
  const h = fixture(href => {
    if (href === 'broken') throw new Error('bad link');
    return href === 'missing' ? null : { index: 4 };
  });
  const longHref = 'x'.repeat(9000);
  const result = h.flatten([{ href: 'broken' }, { href: 'broken' }, { href: 'missing' },
    { href: 'missing' }, { label: '字'.repeat(600), href: longHref }, { href: undefined }, { href: null }]);
  assert.deepEqual(result.slice(0, 4).map(item => item.index), [-1, -1, -1, -1]);
  assert.equal(result[0].label, '未命名章节');
  assert.equal(result[4].label.length, 512);
  assert.equal(result[4].href.length, 8192);
  assert.equal(h.calls.filter(href => href === 'broken').length, 1);
  assert.equal(h.calls.filter(href => href === 'missing').length, 1);
  assert.equal(result[5].href, '');
  assert.equal(result[6].href, '');
});

test('caches expire after a traversal and cannot leak between replacement books', () => {
  const h = fixture(() => ({ index: 1 }));
  const items = [{ href: 'chapter.xhtml' }, { href: 'chapter.xhtml' }];
  assert.deepEqual(h.flatten(items).map(item => item.index), [1, 1]);
  h.host.book = { resolveHref: () => ({ index: 9 }) };
  assert.deepEqual(h.flatten(items).map(item => item.index), [9, 9]);
  assert.equal(h.calls.length, 1);
});

test('unique links retain exact resolver semantics and directory safety limits', () => {
  const h = fixture(href => ({ index: ['A.xhtml#x', 'a.xhtml#x', 'a.xhtml#%78', 'a.xhtml#x?z'].indexOf(href) }));
  const hrefs = ['A.xhtml#x', 'a.xhtml#x', 'a.xhtml#%78', 'a.xhtml#x?z'];
  assert.deepEqual(h.flatten(hrefs.map(href => ({ href }))).map(item => item.index), [0, 1, 2, 3]);
  assert.deepEqual(h.calls, hrefs);
  assert.throws(() => h.flatten(Array.from({ length: 20001 }, () => ({ href: 'x' }))), /超过 20000/);
  let deep = [{ href: 'x' }];
  for (let i = 0; i < 65; i++) deep = [{ href: 'x', subitems: deep }];
  assert.throws(() => h.flatten(deep), /层级过深/);
});
