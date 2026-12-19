'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const tsPath = process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js';
const ts = require(tsPath);
const project = path.resolve(__dirname, '..');
const cache = new Map();
function loadArkts(filename) {
  const absolute = path.resolve(filename);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const source = fs.readFileSync(absolute, 'utf8');
  const output = ts.transpileModule(source, {
    fileName: absolute.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} };
  cache.set(absolute, module);
  new Function('require', 'module', 'exports', output.outputText)(name => {
    if (name.startsWith('.')) return loadArkts(path.resolve(path.dirname(absolute), name + '.ets'));
    throw new Error('Unexpected test dependency ' + name);
  }, module, module.exports);
  return module.exports;
}
const transfer = loadArkts(path.join(project, 'entry/src/main/ets/data/NoteTransfer.ets'));
const model = loadArkts(path.join(project, 'entry/src/main/ets/model/AnnotationModels.ets'));
const MAX_BYTES = 10 * 1024 * 1024;
const validNote = () => ({
  cfi: 'epubcfi(/6/4!/4/2/1:8)', chapter: '第一章', type: 'highlight', color: '#66CCFF',
  content: '正文', readerNote: '想法', createTime: '2026-01-01T00:00:00.000Z', updateTime: '2026-01-02T00:00:00.000Z'
});
const payload = (notes = [validNote()]) => ({
  version: 1,
  book: { fileMd5: 'abc123', title: '纸舟', author: '作者', fileSize: 42, fileName: 'book.epub' },
  notes
});
const parse = value => transfer.parseAnxNotesJson(JSON.stringify(value));
function rejectsClearly(callback, expression) {
  assert.throws(callback, error => {
    assert.ok(error instanceof Error);
    assert.equal(error instanceof TypeError, false, 'malformed untrusted values receive an actionable error');
    assert.match(error.message, expression);
    return true;
  });
}

// Source schema verified against the exact pinned revision, not the latest branch:
// https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/notes/notes_json.dart
// notes_json.dart blob dc7950fcaa812e913ac2e77612cd3e1dde91406e.
test('pinned Anx notes v1 parses the fingerprint/note schema and round-trips it', () => {
  const parsed = parse(payload());
  assert.equal(parsed.version, 1);
  assert.deepEqual(parsed.book, payload().book);
  assert.equal(parsed.notes[0].color, '66ccff', 'Anx stores note colors without #');
  const encoded = transfer.serializeAnxNotesJson(parsed);
  assert.deepEqual(transfer.parseAnxNotesJson(encoded), parsed);
  assert.deepEqual(Object.keys(JSON.parse(encoded)).sort(), ['book', 'notes', 'version']);
});

test('v1 absent/null version and nullable optional fields retain upstream defaults', () => {
  for (const version of [undefined, null, 1]) {
    const parsed = parse({ version, book: {}, notes: [{
      cfi: validNote().cfi, color: '66ccff', content: 'text', type: null,
      chapter: null, readerNote: null, createTime: null, updateTime: 'invalid date'
    }] });
    assert.equal(parsed.version, 1);
    assert.deepEqual(parsed.book, { fileMd5: '', title: '', author: '', fileSize: 0, fileName: '' });
    assert.equal(parsed.notes[0].type, 'highlight');
    assert.equal(parsed.notes[0].chapter, '');
    assert.equal(parsed.notes[0].readerNote, '');
    assert.equal(parsed.notes[0].createTime, '');
    assert.ok(Number.isSafeInteger(Date.parse(parsed.notes[0].updateTime)));
    assert.ok(Math.abs(Date.now() - Date.parse(parsed.notes[0].updateTime)) < 5000);
    const serialized = JSON.parse(transfer.serializeAnxNotesJson(parsed));
    assert.equal(serialized.book.fileMd5, null);
    assert.equal(serialized.book.fileSize, null);
    assert.equal(serialized.book.fileName, null);
    assert.equal(serialized.notes[0].createTime, null, 'absent creation time is not an invalid empty ISO string on export');
    assert.deepEqual(parse(serialized), parsed);
  }
  const omitted = parse({ book: {}, notes: [{ cfi: validNote().cfi, color: 'ffd700', content: 'x' }] });
  assert.equal(omitted.notes[0].type, 'highlight');
  assert.equal(omitted.notes[0].createTime, '');
  assert.ok(Number.isSafeInteger(Date.parse(omitted.notes[0].updateTime)));
  assert.equal(parse({ book: { fileSize: 42.9 }, notes: [] }).book.fileSize, 42, 'upstream accepts num.toInt()');
});

test('explicit unsupported versions are never silently treated as v1', () => {
  for (const version of [0, -1, 2, 1.5, '1', true, {}, [], 'future']) {
    rejectsClearly(() => parse({ ...payload(), version }), /只支持.*v1/);
    rejectsClearly(() => transfer.serializeAnxNotesJson({ ...payload(), version }), /只支持.*v1/);
  }
});

test('invalid JSON and every null/primitive/array root, book and note reject without TypeError', () => {
  rejectsClearly(() => transfer.parseAnxNotesJson('{'), /无法解析/);
  for (const raw of [undefined, null, 1, [], {}]) {
    rejectsClearly(() => transfer.parseAnxNotesJson(raw), /JSON 必须是文本/);
  }
  rejectsClearly(() => transfer.serializeAnxNotesJson(payload(new Array(1))), /每条笔记必须是对象/);
  for (const value of [null, false, true, 0, 1, '', 'text', [], [{}]]) {
    rejectsClearly(() => parse(value), /根.*对象/);
    rejectsClearly(() => transfer.serializeAnxNotesJson(value), /根.*对象/);
  }
  for (const book of [undefined, null, false, 42, 'book', [], [{}]]) {
    rejectsClearly(() => parse({ version: 1, book, notes: [] }), /书籍指纹对象/);
    rejectsClearly(() => transfer.serializeAnxNotesJson({ version: 1, book, notes: [] }), /书籍指纹对象/);
  }
  for (const notes of [undefined, null, false, 1, 'notes', {}]) {
    rejectsClearly(() => parse({ version: 1, book: {}, notes }), /笔记列表/);
  }
  for (const note of [null, false, true, 0, 42, 'note', [], [{}]]) {
    rejectsClearly(() => parse(payload([note])), /每条笔记必须是对象/);
    rejectsClearly(() => transfer.serializeAnxNotesJson(payload([note])), /每条笔记必须是对象/);
  }
});

test('wrong field types are rejected before string operations or date conversion', () => {
  const labels = { cfi: '位置', chapter: '章节', type: '样式', color: '颜色', content: '选中文本',
    readerNote: '想法', createTime: '创建时间', updateTime: '更新时间' };
  for (const [field, label] of Object.entries(labels)) {
    for (const value of [false, 12, {}, []]) {
      rejectsClearly(() => parse(payload([{ ...validNote(), [field]: value }])), new RegExp(label + '必须是文本'));
    }
  }
  for (const field of ['fileMd5', 'title', 'author', 'fileName']) {
    for (const value of [false, 12, {}, []]) {
      rejectsClearly(() => parse({ ...payload(), book: { [field]: value } }), /必须是文本/);
    }
  }
  for (const fileSize of [-1, '42', false, {}, [], Number.MAX_SAFE_INTEGER + 1]) {
    rejectsClearly(() => parse({ ...payload(), book: { fileSize } }), /文件大小无效/);
  }
});

test('MD5 conflicts are authoritative and never fall back to matching title/author', () => {
  const fingerprint = { fileMd5: '', title: '  PaperBoat ', author: ' Author ', fileSize: 0, fileName: '' };
  assert.equal(transfer.matchAnxNotesFingerprint(fingerprint, 'paperboat', 'author', 'different'), 'titleAuthor');
  assert.equal(transfer.matchAnxNotesFingerprint({ ...fingerprint, fileMd5: 'same' }, 'other', 'other', 'same'), 'exactMd5');
  assert.equal(transfer.matchAnxNotesFingerprint({ ...fingerprint, fileMd5: ' same ' }, 'paperboat', 'author', 'different'), 'none');
  assert.equal(transfer.matchAnxNotesFingerprint({ ...fingerprint, fileMd5: 'same' }, 'paperboat', 'author', ''), 'titleAuthor');
  assert.equal(transfer.matchAnxNotesFingerprint(fingerprint, 'other', 'author', ''), 'none');
  assert.equal(transfer.matchAnxNotesFingerprint({ ...fingerprint, fileMd5: ' ABCDEF0123456789ABCDEF0123456789 ' },
    'other', 'other', 'abcdef0123456789abcdef0123456789'), 'exactMd5');
  assert.equal(transfer.matchAnxNotesFingerprint({ ...fingerprint, title: '' }, '', 'author', ''), 'none');
});

test('CFI, selected text, thought text, chapter and palette share the store boundaries', () => {
  for (const cfi of ['epubcfi(x)', 'epubcfi(' + 'x'.repeat(16375) + ')']) {
    const note = parse(payload([{ ...validNote(), cfi }])).notes[0];
    assert.equal(note.cfi, cfi);
  }
  for (const cfi of ['', 'not-cfi', 'epubcfi()', 'epubcfi(' + 'x'.repeat(16376) + ')', 'EPUBCFI(x)']) {
    rejectsClearly(() => parse(payload([{ ...validNote(), cfi }])), /位置无效/);
  }
  const edge = parse(payload([{ ...validNote(), cfi: '  epubcfi(x)  ', content: 'x'.repeat(20000),
    readerNote: 'x'.repeat(10000), chapter: '中'.repeat(513) }])).notes[0];
  assert.equal(edge.cfi, 'epubcfi(x)');
  assert.equal(edge.content.length, 20000);
  assert.equal(edge.readerNote.length, 10000);
  assert.equal(edge.chapter.length, 512);
  rejectsClearly(() => parse(payload([{ ...validNote(), content: '' }])), /选中文本不能为空/);
  rejectsClearly(() => parse(payload([{ ...validNote(), content: 'x'.repeat(20001) }])), /选中文本过长/);
  rejectsClearly(() => parse(payload([{ ...validNote(), readerNote: 'x'.repeat(10001) }])), /想法过长/);
  for (const color of model.ANNOTATION_COLORS) {
    for (const type of model.ANNOTATION_KINDS) {
      const note = parse(payload([{ ...validNote(), color: color.toUpperCase(), type: ' ' + type.toUpperCase() + ' ' }])).notes[0];
      assert.equal(note.color, color.slice(1));
      assert.equal(note.type, type);
    }
  }
  for (const color of ['ffffff', '#000000', 'not-hex', '', 'ff66ccff', null]) {
    rejectsClearly(() => parse(payload([{ ...validNote(), color }])), /仅支持原版五色/);
  }
  for (const type of ['', 'strike', 'other']) {
    rejectsClearly(() => parse(payload([{ ...validNote(), type }])), /样式无效/);
  }
});

test('Dart ISO, local/SQLite, offset and microsecond timestamps normalize to valid store milliseconds', () => {
  const cases = [
    ['2026-01-01T00:00:00.123456Z', '2026-01-01T00:00:00.123Z'],
    ['2026-01-01 08:00:00.123456+0800', '2026-01-01T00:00:00.123Z'],
    ['20260101T080000,123456+08:00', '2026-01-01T00:00:00.123Z'],
    ['1970-01-01T00:00:00Z', '1970-01-01T00:00:00.000Z'],
    ['2026-01-01', new Date(2026, 0, 1).toISOString()],
    ['2026-01-01T00:00:00.123456', new Date(2026, 0, 1, 0, 0, 0, 123).toISOString()],
    ['2026-01-01 00:00:00', new Date(2026, 0, 1).toISOString()],
    ['+010000-01-01T00:00:00.000Z', '+010000-01-01T00:00:00.000Z']
  ];
  for (const [value, expected] of cases) {
    const note = parse(payload([{ ...validNote(), createTime: value, updateTime: value }])).notes[0];
    assert.equal(note.createTime, expected, value);
    assert.equal(note.updateTime, expected, value);
    assert.ok(Number.isSafeInteger(Date.parse(note.createTime)) && Date.parse(note.createTime) >= 0);
  }
  const fallback = parse(payload([{ ...validNote(), createTime: 'not a date', updateTime: 'not a date' }])).notes[0];
  assert.equal(fallback.createTime, '', 'invalid creation date follows DateTime.tryParse -> null');
  assert.ok(Math.abs(Date.now() - Date.parse(fallback.updateTime)) < 5000, 'invalid update date follows original now fallback');
  for (const field of ['createTime', 'updateTime']) {
    rejectsClearly(() => parse(payload([{ ...validNote(), [field]: '1969-12-31T23:59:59.999Z' }])), /时间超出支持范围/);
    rejectsClearly(() => parse(payload([{ ...validNote(), [field]: 123 }])), /时间必须是文本/);
  }
});

test('10,000 note count is accepted but the next entry is rejected before iteration', () => {
  const note = { cfi: 'epubcfi(x)', color: '66ccff', content: 'x', updateTime: validNote().updateTime };
  const source = { version: 1, book: {}, notes: Array.from({ length: 10000 }, () => note) };
  assert.equal(parse(source).notes.length, 10000);
  source.notes.push(null);
  rejectsClearly(() => parse(source), /不能超过 10000 条/);
  rejectsClearly(() => transfer.serializeAnxNotesJson(source), /不能超过 10000 条/);
});

test('10 MB JSON text budget counts actual UTF-8 bytes and also bounds serialized output', () => {
  const base = JSON.stringify({ version: 1, book: {}, notes: [] });
  const exactAscii = base + ' '.repeat(MAX_BYTES - Buffer.byteLength(base));
  assert.deepEqual(transfer.parseAnxNotesJson(exactAscii).notes, []);
  rejectsClearly(() => transfer.parseAnxNotesJson(exactAscii + ' '), /不能超过 10 MB/);
  const chineseBase = JSON.stringify({ version: 1, book: { title: '中' }, notes: [] });
  const asciiPadding = MAX_BYTES - Buffer.byteLength(chineseBase);
  const exactChinese = chineseBase + ' '.repeat(asciiPadding);
  assert.equal(Buffer.byteLength(exactChinese), MAX_BYTES);
  assert.equal(transfer.parseAnxNotesJson(exactChinese).book.title, '中');
  rejectsClearly(() => transfer.parseAnxNotesJson(exactChinese.replace('中', '😀')), /不能超过 10 MB/);
  rejectsClearly(() => transfer.parseAnxNotesJson(JSON.stringify({ version: 1, book: { title: '中'.repeat(3500000) }, notes: [] })), /不能超过 10 MB/);
  const many = Array.from({ length: 530 }, () => ({ ...validNote(), content: 'x'.repeat(20000) }));
  rejectsClearly(() => transfer.serializeAnxNotesJson(payload(many)), /不能超过 10 MB/);
});


test('bookmark JSON accepts empty excerpts and preserves thought, chapter, progress and times across mixed roundtrip', () => {
  const bookmark = { ...validNote(), type: 'bookmark', color: '0.625', content: '', readerNote: '书签想法' };
  const mixed = parse(payload([validNote(), { ...validNote(), type: 'underline', color: 'ffd700' }, bookmark]));
  assert.deepEqual(mixed.notes.map(note => note.type), ['highlight', 'underline', 'bookmark']);
  assert.equal(mixed.notes[2].content, ''); assert.equal(mixed.notes[2].color, '0.625');
  assert.equal(mixed.notes[2].readerNote, '书签想法');
  assert.deepEqual(transfer.parseAnxNotesJson(transfer.serializeAnxNotesJson(mixed)), mixed);
  for (const color of [null, undefined, '']) {
    const decoded = parse(payload([{ ...bookmark, color, chapter: null, readerNote: null }]));
    assert.equal(transfer.parseAnxBookmarkProgress(decoded.notes[0].color), 0);
    assert.equal(decoded.notes[0].chapter, ''); assert.equal(decoded.notes[0].readerNote, '');
  }
});

test('bookmark progress accepts finite ratios including endpoints but rejects malformed or out-of-range imported values', () => {
  for (const [color, expected] of [['0', 0], ['1', 1], ['.5', .5], ['1e-3', .001], [' 0.25 ', .25]]) {
    const note = parse(payload([{ ...validNote(), type: 'bookmark', color, content: '' }])).notes[0];
    assert.equal(transfer.parseAnxBookmarkProgress(note.color), expected);
  }
  for (const color of ['-0.1', '1.001', 'NaN', 'Infinity', '1e999', '0x1', '25%', '0.5x', 'abc', '#ffd700']) {
    rejectsClearly(() => parse(payload([{ ...validNote(), type: 'bookmark', color }])), /书签进度无效/);
  }
  rejectsClearly(() => parse(payload([validNote(), { ...validNote(), type: 'bookmark', color: 'NaN' }])), /书签进度无效/);
  rejectsClearly(() => parse(payload([{ ...validNote(), type: 'bookmark', color: '0.5', content: 'x'.repeat(20001) }])), /选中文本过长/);
});
