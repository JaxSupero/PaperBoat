'use strict';
// Exercise the real ArkTS store, worker, codecs and identity logic with temporary
// files and Node SQLite. Native Kit/taskpool scheduling and device acceptance are separate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { test, after } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const project = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'paperboat-dedup-'));
const connections = new Set();
const cache = new Map();
const descriptors = new Map();
const hooks = {};
let serial = 0;
function safe(value) {
  const absolute = path.resolve(value);
  assert.ok(absolute.startsWith(path.resolve(temp) + path.sep), 'fixture mutation stays under the test temp directory');
  return absolute;
}
function resultSet(rows, columns) {
  let cursor = -1;
  return {
    goToNextRow() { return ++cursor < rows.length; },
    getColumnIndex(name) { return columns.indexOf(name); },
    getString(index) { return String(rows[cursor][columns[index]] ?? ''); },
    getDouble(index) { return Number(rows[cursor][columns[index]] ?? 0); },
    close() {}
  };
}
function openSqlite(context, config) {
  const db = new DatabaseSync(safe(path.join(context.filesDir, config.name)));
  connections.add(db);
  return {
    get version() { return db.prepare('PRAGMA user_version').get().user_version; },
    set version(value) { db.exec('PRAGMA user_version = ' + Number(value)); },
    async executeSql(sql, args = []) {
      if (context.beforeSql) await context.beforeSql(sql, args);
      if (context.trace) context.trace.push({ sql, args: args.slice() });
      db.prepare(sql).run(...args);
    },
    async querySql(sql, args = []) {
      const statement = db.prepare(sql);
      return resultSet(statement.all(...args), statement.columns().map(column => column.name));
    },
    async batchInsert(table, rows) {
      if (context.beforeBatch) await context.beforeBatch(table, rows);
      for (const row of rows) {
        const keys = Object.keys(row);
        db.prepare('INSERT INTO ' + table + ' (' + keys.join(',') + ') VALUES (' + keys.map(() => '?').join(',') + ')')
          .run(...keys.map(key => row[key]));
      }
      return rows.length;
    },
    beginTransaction() { db.exec('BEGIN'); },
    commit() { if (context.beforeCommit) context.beforeCommit(); db.exec('COMMIT'); },
    rollBack() { db.exec('ROLLBACK'); },
    async close() { db.close(); connections.delete(db); }
  };
}
const fileIo = {
  OpenMode: { READ_ONLY: 0, WRITE_ONLY: 1, CREATE: 64, TRUNC: 512 },
  openSync(value, mode = 0) {
    if (mode !== 0) safe(value);
    const fd = fs.openSync(value, mode === 0 ? 'r' : 'w'); descriptors.set(fd, value); return { fd };
  },
  closeSync(value) { const fd = typeof value === 'number' ? value : value.fd; fs.closeSync(fd); descriptors.delete(fd); },
  readSync(fd, buffer, options = {}) { return fs.readSync(fd, new Uint8Array(buffer), 0, options.length ?? buffer.byteLength, options.offset ?? null); },
  writeSync(fd, buffer) { return fs.writeSync(fd, typeof buffer === 'string' ? buffer : new Uint8Array(buffer)); },
  mkdirSync(value, recursive) { fs.mkdirSync(safe(value), { recursive: !!recursive }); },
  async open(value, mode) { return this.openSync(value, mode); },
  async close(value) { this.closeSync(value); },
  async read(fd, buffer, options) { if (hooks.beforeRead) await hooks.beforeRead(descriptors.get(fd)); return this.readSync(fd, buffer, options); },
  async copyFile(source, target) {
    if (hooks.beforeCopy) await hooks.beforeCopy(descriptors.get(source), descriptors.get(target));
    const buffer = Buffer.alloc(65536);
    for (;;) {
      const count = fs.readSync(source, buffer, 0, buffer.length, null); if (!count) break;
      let written = 0; while (written < count) written += fs.writeSync(target, buffer, written, count - written);
    }
  },
  async stat(value) {
    const stat = typeof value === 'number' ? fs.fstatSync(value) : fs.statSync(value);
    return { size: stat.size, mtime: stat.mtimeMs, isFile: () => stat.isFile() };
  },
  async lstat(value) { return fs.lstatSync(safe(value)); },
  async access(value) { return fs.existsSync(value); },
  async mkdir(value, recursive) { this.mkdirSync(value, recursive); },
  async listFile(value) { return fs.readdirSync(safe(value)); },
  async unlink(value) { fs.unlinkSync(safe(value)); },
  async rmdir(value) { fs.rmdirSync(safe(value)); },
  async readText(value) { if (hooks.beforeReadText) await hooks.beforeReadText(value); return fs.readFileSync(value, 'utf8'); }
};
const util = {
  generateRandomUUID() { return crypto.randomUUID(); },
  TextDecoder: { create(encoding, options) { const decoder = new TextDecoder(encoding, options); return { decodeToString(value, options) { return decoder.decode(value, options); } }; } },
  TextEncoder: class { encodeInto(value) { return new TextEncoder().encode(value); } },
  Base64Helper: class { async encodeToString(value) { return Buffer.from(value).toString('base64'); } }
};
const kits = {
  '@kit.ImageKit': { image: {} },
  '@kit.CoreFileKit': { fileIo, fileUri: { FileUri: class { constructor(uri) { this.name = path.basename(uri); } } }, hash: { async hash(filename, algorithm) {
    assert.equal(algorithm, 'md5'); safe(filename); if (hooks.beforeHash) await hooks.beforeHash(filename);
    return crypto.createHash('md5').update(fs.readFileSync(filename)).digest('hex').toUpperCase();
  } } },
  '@kit.AbilityKit': {},
  '@kit.ArkTS': { util, taskpool: { Task: class { constructor(fn, ...args) { this.fn = fn; this.args = args; } }, async execute(task) {
    if (hooks.beforeTask) await hooks.beforeTask(task.args); return task.fn(...task.args);
  } } },
  '@kit.ArkData': { relationalStore: { SecurityLevel: { S1: 1 }, async getRdbStore(context, config) { return openSqlite(context, config); } },
    preferences: { async getPreferences(context, options) {
      const filename = safe(path.join(context.filesDir, options.name + '.json'));
      const values = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {};
      return { async get(key, fallback) { return values[key] ?? fallback; }, async put(key, value) { values[key] = value; }, async flush() { fs.writeFileSync(filename, JSON.stringify(values)); } };
    } } }
};
function loadArkts(filename) {
  const absolute = path.resolve(filename); if (cache.has(absolute)) return cache.get(absolute).exports;
  const source = fs.readFileSync(absolute, 'utf8').replace(/^@Concurrent\s*$/gm, '');
  const output = ts.transpileModule(source, { fileName: absolute.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }, reportDiagnostics: true });
  const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} }; cache.set(absolute, module);
  new Function('require', 'module', 'exports', output.outputText)(name => {
    if (kits[name]) return kits[name];
    if (name.startsWith('.')) return loadArkts(path.resolve(path.dirname(absolute), name + '.ets'));
    throw new Error('Unexpected dependency: ' + name);
  }, module, module.exports);
  return module.exports;
}
const { ReaderStore, BOOK_TRANSFER_CHUNK_BYTES } = loadArkts(path.join(project, 'entry/src/main/ets/data/ReaderStore.ets'));
async function fixture(bytes = Buffer.from('第一章 初读\n原文字节\n第二章 保留\n末尾😀'), extension = 'txt') {
  const directory = path.join(temp, 'case-' + (++serial)); fs.mkdirSync(directory);
  const filesDir = path.join(directory, 'app'); fs.mkdirSync(filesDir);
  const picker = path.join(directory, 'picked.' + extension); fs.writeFileSync(picker, bytes);
  const context = { filesDir, trace: [] }; const store = new ReaderStore(); await store.init(context);
  return { directory, filesDir, picker, context, store, bytes };
}
function database(f, operation) {
  const db = new DatabaseSync(safe(path.join(f.filesDir, 'reader.db')));
  try { return operation(db); } finally { db.close(); }
}
function roots(f) { return fs.readdirSync(path.join(f.filesDir, 'books')).sort(); }
function revisions(book) {
  const root = path.join(path.dirname(book.path), 'revisions'); return fs.existsSync(root) ? fs.readdirSync(root) : [];
}
const location = 'epubcfi(/6/4!/4/2/1:8)';
async function enrich(f, book) {
  await f.store.updateMetadata(book.id, '保留的原书名', '原作者');
  await f.store.saveProgress(book.id, location, 0.625, '第二章');
  await f.store.addBookmark(book.id, location, '书签章节', 0.625, '书签摘录');
  await f.store.saveAnnotation({ id: 'keep-note', bookId: book.id, location, text: '原选文', chapter: '第二章', kind: 'underline',
    color: '#ff0000', note: '独立想法', createdAt: 1000, updatedAt: 2000, progress: 0.625 });
  const group = await f.store.createShelfGroup('保留分组'); await f.store.setBookShelfGroup(book.id, group.id);
  await f.store.saveReadingActivity({ batchId: 'keep-reading', sessionId: 'keep-session', date: '2026-12-12', durationMs: 5000, lastReadAt: 100000 });
  await f.store.flush();
  return { book: await f.store.getBook(book.id), marks: await f.store.getBookmarks(book.id), annotations: await f.store.getAnnotations(book.id),
    groups: await f.store.listShelfBookGroups(), stats: database(f, db => db.prepare('SELECT * FROM reading_activity').all()) };
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }

test('default MD5 skip ignores filename while same-title different bytes produce a separate book', async () => {
  const f = await fixture(); const first = await f.store.importBook(f.picker, '一.txt'); assert.equal(first.outcome, 'imported');
  const enriched = await enrich(f, first.book);
  const skipped = await f.store.importBook(f.picker, '另外的名字.txt');
  assert.equal(skipped.outcome, 'skipped'); assert.deepEqual(skipped.book, enriched.book);
  assert.deepEqual(roots(f), [first.book.id]); assert.equal((await f.store.listBooks()).length, 1);
  assert.deepEqual(await f.store.getBookmarks(first.book.id), enriched.marks);
  assert.deepEqual(await f.store.getAnnotations(first.book.id), enriched.annotations);
  const compat = await f.store.importUri(f.picker, '兼容包装.txt'); assert.deepEqual(compat, enriched.book);
  const other = path.join(f.directory, 'other.txt'); fs.writeFileSync(other, Buffer.concat([f.bytes, Buffer.from('\n不同正文')]));
  const distinct = await f.store.importBook(other, '一.txt'); assert.equal(distinct.outcome, 'imported');
  assert.notEqual(distinct.book.id, first.book.id); assert.notEqual(distinct.book.fileMd5, first.book.fileMd5);
  assert.equal((await f.store.listBooks()).length, 2); assert.equal(roots(f).length, 2);
});

test('concurrent same-byte imports recheck under the queue and leave one payload', async () => {
  const f = await fixture(); const gate = deferred(); const seen = deferred(); let hashes = 0;
  hooks.beforeHash = async filename => { if (filename.startsWith(f.filesDir)) { if (++hashes === 2) seen.resolve(); await gate.promise; } };
  try {
    const one = f.store.importBook(f.picker, '并发一.txt'); const two = f.store.importBook(f.picker, '并发二.txt');
    await seen.promise; gate.resolve(); const results = await Promise.all([one, two]);
    assert.deepEqual(results.map(item => item.outcome).sort(), ['imported', 'skipped']);
    assert.equal(results[0].book.id, results[1].book.id); assert.equal((await f.store.listBooks()).length, 1);
    assert.deepEqual(roots(f), [results[0].book.id]);
  } finally { delete hooks.beforeHash; gate.resolve(); }
});

test('old missing fingerprints are hashed and backfilled without nested queue calls; missing old files do not block new books', async () => {
  const f = await fixture(); const original = await f.store.importUri(f.picker);
  database(f, db => db.prepare("UPDATE books SET file_md5 = '' WHERE id = ?").run(original.id));
  const skipped = await f.store.importBook(f.picker); assert.equal(skipped.outcome, 'skipped');
  assert.equal(skipped.book.fileMd5, crypto.createHash('md5').update(f.bytes).digest('hex'));
  assert.equal(database(f, db => db.prepare('SELECT file_md5 FROM books WHERE id = ?').get(original.id).file_md5), skipped.book.fileMd5);
  database(f, db => db.prepare("UPDATE books SET file_md5 = '' WHERE id = ?").run(original.id));
  fs.unlinkSync(safe(original.path));
  const another = path.join(f.directory, 'new.txt'); fs.writeFileSync(another, '第一章 新书\n不受旧文件缺失影响');
  assert.equal((await f.store.importBook(another)).outcome, 'imported');
  assert.equal((await f.store.getBook(original.id)).fileMd5, '');
  await assert.rejects(f.store.getBookWithFingerprint(original.id));
});

test('TXT reimport retains identity, metadata, location, notes, activity and groups and rebuilds final manifest paths', async () => {
  const f = await fixture(); const original = await f.store.importUri(f.picker); const before = await enrich(f, original);
  const chaptersBefore = await f.store.getChapters(original.id);
  const changed = await f.store.importBook(f.picker, '不覆盖的名字.txt', 'reimport');
  assert.equal(changed.outcome, 'reimported'); const current = await f.store.getBook(original.id);
  for (const key of ['id', 'title', 'author', 'format', 'size', 'createdAt', 'lastReadAt', 'progress', 'location', 'chapterLabel', 'fileMd5']) {
    assert.equal(current[key], before.book[key], key + ' preserved');
  }
  assert.match(current.path.replaceAll('\\', '/'), new RegExp('/' + original.id + '/revisions/[A-Za-z0-9_-]+/original\\.txt$'));
  assert.notEqual(current.path, original.path); assert.equal(fs.existsSync(original.path), false);
  assert.equal(fs.existsSync(path.join(path.dirname(original.path), 'text')), false);
  assert.deepEqual(roots(f), [original.id]); assert.equal(await f.store.hasBookFile(original.id), true);
  const manifest = await f.store.getTxtManifest(original.id); assert.equal(manifest.bookId, original.id); assert.equal(manifest.title, before.book.title);
  const chapters = await f.store.getChapters(original.id); assert.equal(chapters.length, chaptersBefore.length);
  for (const chapter of chapters) { assert.equal(chapter.bookId, original.id); assert.ok(chapter.path.startsWith(path.dirname(current.path) + '/text/')); }
  assert.equal(await f.store.readTxtChapter(original.id, 1), '第二章 保留\n末尾😀');
  assert.deepEqual(Buffer.from((await f.store.readBookBase64Chunk(original.id, 0, 65536)).base64, 'base64'), f.bytes);
  assert.equal((await f.store.getBookWithFingerprint(original.id)).fileMd5, before.book.fileMd5);
  assert.deepEqual(await f.store.getBookmarks(original.id), before.marks); assert.deepEqual(await f.store.getAnnotations(original.id), before.annotations);
  assert.deepEqual(await f.store.listShelfBookGroups(), before.groups);
  assert.deepEqual(database(f, db => db.prepare('SELECT * FROM reading_activity').all()), before.stats);
  const previousRevision = path.dirname(current.path); const again = await f.store.importBook(f.picker, '第三次.txt', 'reimport');
  assert.equal(again.book.id, original.id); assert.notEqual(again.book.path, current.path); assert.equal(fs.existsSync(previousRevision), false);
  assert.equal(fs.existsSync(again.book.path), true); assert.equal((await f.store.listBooks()).length, 1);
  const reopened = new ReaderStore(); await reopened.init(f.context);
  assert.equal((await reopened.getTxtManifest(original.id)).bookId, original.id);
  assert.equal(await reopened.readTxtChapter(original.id, 1), '第二章 保留\n末尾😀');
});

test('a failed UPDATE/chapters transaction rolls back metadata and payload, then a retry succeeds', async () => {
  const f = await fixture(); const original = await f.store.importUri(f.picker); const before = await enrich(f, original);
  const chapters = await f.store.getChapters(original.id);
  f.context.beforeSql = async sql => { if (sql === 'DELETE FROM chapters WHERE book_id = ?') throw new Error('injected chapter suffix'); };
  await assert.rejects(f.store.importBook(f.picker, '重试.txt', 'reimport'), /injected chapter suffix/); delete f.context.beforeSql;
  assert.deepEqual(await f.store.getBook(original.id), before.book); assert.deepEqual(await f.store.getChapters(original.id), chapters);
  assert.deepEqual(await f.store.getBookmarks(original.id), before.marks); assert.deepEqual(await f.store.getAnnotations(original.id), before.annotations);
  assert.equal(fs.existsSync(original.path), true); assert.equal(await f.store.readTxtChapter(original.id, 0), '第一章 初读\n原文字节\n');
  assert.equal(revisions(original).length, 0); assert.deepEqual(roots(f), [original.id]);
  const retry = await f.store.importBook(f.picker, '重试.txt', 'reimport'); assert.equal(retry.outcome, 'reimported'); assert.equal(retry.book.id, original.id);
});

test('failed revision copy, final TXT preparation and commit all preserve old readable files', async () => {
  for (const stage of ['copy', 'worker', 'commit']) {
    const f = await fixture(); const book = await f.store.importUri(f.picker); const chapters = await f.store.getChapters(book.id);
    if (stage === 'copy') hooks.beforeCopy = async (_source, target) => { if (target.includes('/revisions/')) throw new Error('injected copy'); };
    if (stage === 'worker') hooks.beforeTask = async args => { if (args[0].includes('/revisions/')) throw new Error('injected worker'); };
    if (stage === 'commit') f.context.beforeCommit = () => { throw new Error('injected commit'); };
    try { await assert.rejects(f.store.importBook(f.picker, '', 'reimport'), new RegExp('injected ' + stage)); }
    finally { delete hooks.beforeCopy; delete hooks.beforeTask; delete f.context.beforeCommit; }
    assert.deepEqual(await f.store.getBook(book.id), book); assert.deepEqual(await f.store.getChapters(book.id), chapters);
    assert.equal(fs.existsSync(book.path), true); assert.equal(revisions(book).length, 0); assert.deepEqual(roots(f), [book.id]);
    assert.equal((await f.store.getBookWithFingerprint(book.id)).fileMd5, book.fileMd5);
    assert.equal(await f.store.readTxtChapter(book.id, 1), '第二章 保留\n末尾😀');
  }
});

test('EPUB flat and revision payloads are readable; replacing payload only clears rendered chapters after commit', async () => {
  const bytes = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('epub header fixture and bytes')]);
  const f = await fixture(bytes, 'epub'); const first = await f.store.importBook(f.picker); const original = first.book;
  await f.store.replaceChapters(original.id, [{ bookId: original.id, id: 'old-toc', index: 0, title: '旧目录', href: 'chapter.xhtml', path: '', charCount: 0 }]);
  assert.equal(await f.store.hasBookFile(original.id), true);
  assert.deepEqual(Buffer.from((await f.store.readBookBase64Chunk(original.id, 2, 9)).base64, 'base64'), bytes.subarray(2, 11));
  const updated = await f.store.importBook(f.picker, '重新.epub', 'reimport');
  assert.equal(updated.outcome, 'reimported'); assert.equal(updated.book.id, original.id); assert.equal(fs.existsSync(original.path), false);
  assert.deepEqual(await f.store.getChapters(original.id), []); assert.equal(await f.store.hasBookFile(original.id), true);
  assert.deepEqual(Buffer.from((await f.store.readBookBase64Chunk(original.id, 0, 65536)).base64, 'base64'), bytes);
  assert.equal((await f.store.getBookWithFingerprint(original.id)).fileMd5, original.fileMd5);
  await assert.rejects(f.store.getTxtManifest(original.id), /TXT/);
});

test('larger EPUB transfer chunks stay within bridge limits and reconstruct every original byte', async () => {
  const bytes = Buffer.alloc(BOOK_TRANSFER_CHUNK_BYTES * 3 + 17);
  for (let i = 0; i < bytes.length; i++) bytes[i] = i % 251;
  bytes.set([0x50, 0x4b, 3, 4]);
  const f = await fixture(bytes, 'epub'); const book = await f.store.importUri(f.picker);
  const parts = []; let offset = 0;
  while (offset < bytes.length) {
    const chunk = await f.store.readBookBase64Chunk(book.id, offset);
    assert.equal(chunk.offset, offset); assert.equal(chunk.total, bytes.length);
    assert.equal(chunk.length, Math.min(BOOK_TRANSFER_CHUNK_BYTES, bytes.length - offset));
    assert.ok(chunk.base64.length <= 300000, 'accepted by the Web command bridge');
    parts.push(Buffer.from(chunk.base64, 'base64')); offset += chunk.length;
    assert.equal(chunk.eof, offset === bytes.length);
  }
  assert.equal(parts.length, 4); assert.deepEqual(Buffer.concat(parts), bytes);
  const capped = await f.store.readBookBase64Chunk(book.id, 0, BOOK_TRANSFER_CHUNK_BYTES * 100);
  assert.equal(capped.length, BOOK_TRANSFER_CHUNK_BYTES);
  const end = await f.store.readBookBase64Chunk(book.id, bytes.length);
  assert.equal(end.length, 0); assert.equal(end.base64, ''); assert.equal(end.eof, true);
});

test('the entire TXT file read stays in the queue until completed before an old revision is reclaimed', async () => {
  const f = await fixture(); const book = await f.store.importUri(f.picker); const entered = deferred(); const gate = deferred();
  hooks.beforeReadText = async filename => { if (filename === path.dirname(book.path) + '/text/chapter-1.txt') { entered.resolve(); await gate.promise; } };
  try {
    const reading = f.store.readTxtChapter(book.id, 1); await entered.promise;
    const replacing = f.store.importBook(f.picker, '', 'reimport');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(fs.existsSync(book.path), true); assert.equal(f.context.trace.some(item => item.sql.startsWith('UPDATE books SET path')), false);
    gate.resolve(); assert.equal(await reading, '第二章 保留\n末尾😀'); await replacing;
    assert.equal(fs.existsSync(book.path), false); assert.equal(await f.store.readTxtChapter(book.id, 1), '第二章 保留\n末尾😀');
  } finally { gate.resolve(); delete hooks.beforeReadText; }
});

test('the entire bounded binary read holds the queue until close before reimport cleanup', async () => {
  const bytes = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), Buffer.from('binary reader lease')]);
  const f = await fixture(bytes, 'epub'); const book = await f.store.importUri(f.picker); const entered = deferred(); const gate = deferred();
  hooks.beforeRead = async filename => { if (filename === book.path) { entered.resolve(); await gate.promise; } };
  try {
    const reading = f.store.readBookBase64Chunk(book.id, 0, 8); await entered.promise;
    const replacing = f.store.importBook(f.picker, '', 'reimport'); await new Promise(resolve => setImmediate(resolve));
    assert.equal(fs.existsSync(book.path), true); gate.resolve();
    assert.deepEqual(Buffer.from((await reading).base64, 'base64'), bytes.subarray(0, 8)); await replacing;
    assert.equal(fs.existsSync(book.path), false);
  } finally { gate.resolve(); delete hooks.beforeRead; }
});

test('cross-book, traversal and mismatched TXT paths are rejected before filesystem access', async () => {
  const f = await fixture(); const book = await f.store.importUri(f.picker); const original = book.path;
  for (const invalid of [original.replace(book.id, 'another-book'), path.dirname(original) + '/revisions/../original.txt',
    path.dirname(original) + '/revisions/one/two/original.txt', path.dirname(original) + '/revisions/one/original.epub']) {
    database(f, db => db.prepare('UPDATE books SET path = ? WHERE id = ?').run(invalid, book.id));
    await assert.rejects(f.store.getBookWithFingerprint(book.id), /路径无效/);
    await assert.rejects(f.store.hasBookFile(book.id), /路径无效/);
    await assert.rejects(f.store.readBookBase64Chunk(book.id, 0, 8), /路径无效/);
    await assert.rejects(f.store.readTxtChapter(book.id, 0), /路径无效/);
  }
  database(f, db => db.prepare('UPDATE books SET path = ?, manifest_path = ? WHERE id = ?').run(original, path.dirname(original) + '/revisions/other/text/manifest.json', book.id));
  await assert.rejects(f.store.getTxtManifest(book.id), /缓存路径无效/); await assert.rejects(f.store.readTxtChapter(book.id, 0), /缓存路径无效/);
});

test('cleanup after a committed reimport is best effort and never removes its active revision', async () => {
  const f = await fixture(); const book = await f.store.importUri(f.picker); const normalUnlink = fileIo.unlink;
  fileIo.unlink = async value => { if (value === book.path) throw new Error('injected old cleanup'); return normalUnlink(value); };
  let result; try { result = await f.store.importBook(f.picker, '', 'reimport'); } finally { fileIo.unlink = normalUnlink; }
  assert.equal(result.outcome, 'reimported'); assert.equal((await f.store.getBook(book.id)).path, result.book.path);
  assert.equal(fs.existsSync(result.book.path), true); assert.equal(fs.existsSync(book.path), true);
  assert.equal(await f.store.readTxtChapter(book.id, 1), '第二章 保留\n末尾😀');
});

test('a junction under the controlled revision path cannot redirect book reads to another book', async () => {
  const f = await fixture(); const book = await f.store.importUri(f.picker);
  const otherPicker = path.join(f.directory, 'other.txt'); fs.writeFileSync(otherPicker, '第一章 另一本\n不能读取这里');
  const other = await f.store.importUri(otherPicker);
  const ownRoot = path.dirname(book.path); const revisionsRoot = path.join(ownRoot, 'revisions'); fs.mkdirSync(revisionsRoot);
  const junction = path.join(revisionsRoot, 'linked');
  fs.symlinkSync(path.dirname(other.path), junction, process.platform === 'win32' ? 'junction' : 'dir');
  database(f, db => db.prepare('UPDATE books SET path = ?, manifest_path = ? WHERE id = ?')
    .run(ownRoot + '/revisions/linked/original.txt', ownRoot + '/revisions/linked/text/manifest.json', book.id));
  await assert.rejects(f.store.getBookWithFingerprint(book.id), /缓存目录无效/);
  await assert.rejects(f.store.hasBookFile(book.id), /缓存目录无效/);
  await assert.rejects(f.store.readBookBase64Chunk(book.id, 0, 8), /缓存目录无效/);
  await assert.rejects(f.store.getTxtManifest(book.id), /缓存目录无效/);
  await assert.rejects(f.store.readTxtChapter(book.id, 0), /缓存目录无效/);
  assert.equal(await f.store.readTxtChapter(other.id, 0), '第一章 另一本\n不能读取这里');
  fs.unlinkSync(safe(junction));
});

test('concurrent reimports keep one original identity and one live complete revision', async () => {
  const f = await fixture(); const book = await f.store.importUri(f.picker); const before = await enrich(f, book);
  const results = await Promise.all([f.store.importBook(f.picker, 'a.txt', 'reimport'), f.store.importBook(f.picker, 'b.txt', 'reimport')]);
  assert.ok(results.every(result => result.outcome === 'reimported' && result.book.id === book.id));
  const current = await f.store.getBook(book.id); assert.equal(fs.existsSync(current.path), true);
  assert.equal(fs.readdirSync(path.join(path.dirname(book.path), 'revisions')).length, 1);
  assert.deepEqual(roots(f), [book.id]); assert.equal((await f.store.listBooks()).length, 1);
  assert.deepEqual(await f.store.getAnnotations(book.id), before.annotations); assert.deepEqual(await f.store.getBookmarks(book.id), before.marks);
  assert.deepEqual(await f.store.listShelfBookGroups(), before.groups); assert.equal((await f.store.getTxtManifest(book.id)).bookId, book.id);
});

test('failed book deletion keeps both the database relationships and original payload readable', async () => {
  for (const failure of ['delete', 'commit']) {
    const f = await fixture(); const book = await f.store.importUri(f.picker); const before = await enrich(f, book);
    if (failure === 'delete') database(f, db => db.exec("CREATE TRIGGER reject_book_deletion BEFORE DELETE ON books BEGIN SELECT RAISE(ABORT,'injected delete failure'); END"));
    else f.context.beforeCommit = () => { throw new Error('injected commit failure'); };
    await assert.rejects(f.store.removeBook(book.id), /injected (delete|commit) failure/);
    assert.deepEqual(await f.store.getBook(book.id), before.book);
    assert.equal(fs.existsSync(book.path), true);
    assert.equal(await f.store.readTxtChapter(book.id, 1), '第二章 保留\n末尾😀');
    assert.deepEqual(await f.store.getAnnotations(book.id), before.annotations);
    assert.deepEqual(await f.store.getBookmarks(book.id), before.marks);
    assert.deepEqual(await f.store.listShelfBookGroups(), before.groups);
    if (failure === 'delete') database(f, db => db.exec('DROP TRIGGER reject_book_deletion'));
    else delete f.context.beforeCommit;
    await f.store.removeBook(book.id);
    assert.deepEqual(await f.store.listBooks(), []); assert.equal(fs.existsSync(path.dirname(book.path)), false);
  }
});

test('a committed book deletion remains successful if private-file cleanup fails', async () => {
  const f = await fixture(); const book = await f.store.importUri(f.picker); const normalUnlink = fileIo.unlink;
  fileIo.unlink = async value => { if (value === book.path) throw new Error('injected cleanup failure'); return normalUnlink(value); };
  try { await f.store.removeBook(book.id); } finally { fileIo.unlink = normalUnlink; }
  assert.deepEqual(await f.store.listBooks(), []); assert.equal(fs.existsSync(book.path), true);
});

after(() => {
  for (const connection of connections) connection.close(); connections.clear();
  assert.equal(descriptors.size, 0, 'all file descriptors closed');
  const resolved = path.resolve(temp); assert.ok(resolved.startsWith(path.resolve(os.tmpdir()) + path.sep));
  assert.ok(path.basename(resolved).startsWith('paperboat-dedup-'));
  fs.rmSync(resolved, { recursive: true, force: true });
});
