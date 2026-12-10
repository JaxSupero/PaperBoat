'use strict';
// Runs the actual ArkTS data/worker sources through the installed TypeScript
// compiler. Kit adapters use real files, WHATWG codecs and Node's SQLite engine.
// This checks data behavior on the host; it does not emulate ArkUI/taskpool.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { test, after } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const tsPath = process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js';
const ts = require(tsPath);
const project = path.resolve(__dirname, '..');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'harmony-reader-text-'));
const connections = new Set();
const cache = new Map();

function safePrivatePath(value) {
  const absolute = path.resolve(value);
  assert.ok(absolute.startsWith(path.resolve(temp) + path.sep), 'test mutation stays in its own fixture directory');
  return absolute;
}
function sqliteResult(rows, columns) {
  let cursor = -1;
  return {
    goToNextRow() { cursor++; return cursor < rows.length; },
    getColumnIndex(name) { return columns.indexOf(name); },
    getString(index) { return String(rows[cursor][columns[index]] ?? ''); },
    getDouble(index) { return Number(rows[cursor][columns[index]] ?? 0); },
    close() {}
  };
}
function openSqlite(context, config) {
  const db = new DatabaseSync(safePrivatePath(path.join(context.filesDir, config.name)));
  connections.add(db);
  return {
    get version() { return Number(db.prepare('PRAGMA user_version').get().user_version); },
    set version(value) { db.exec('PRAGMA user_version = ' + Number(value)); },
    async executeSql(sql, args = []) { db.prepare(sql).run(...args); },
    async querySql(sql, args = []) {
      const statement = db.prepare(sql);
      return sqliteResult(statement.all(...args), statement.columns().map(item => item.name));
    },
    async batchInsert(table, rows) {
      for (const row of rows) {
        const keys = Object.keys(row);
        db.prepare('INSERT INTO ' + table + ' (' + keys.join(',') + ') VALUES (' + keys.map(() => '?').join(',') + ')')
          .run(...keys.map(key => row[key]));
      }
      return rows.length;
    },
    beginTransaction() { db.exec('BEGIN'); },
    commit() { db.exec('COMMIT'); },
    rollBack() { db.exec('ROLLBACK'); },
    async close() { db.close(); connections.delete(db); }
  };
}
function closeConnections() {
  for (const connection of connections) connection.close();
  connections.clear();
}
const fileIo = {
  OpenMode: { READ_ONLY: 0, WRITE_ONLY: 1, CREATE: 64, TRUNC: 512 },
  openSync(value, mode = 0) {
    if (mode !== 0) safePrivatePath(value);
    return { fd: fs.openSync(value, mode === 0 ? 'r' : 'w') };
  },
  closeSync(value) { fs.closeSync(typeof value === 'number' ? value : value.fd); },
  readSync(fd, buffer, options = {}) {
    return fs.readSync(fd, new Uint8Array(buffer), 0, options.length ?? buffer.byteLength, options.offset ?? null);
  },
  writeSync(fd, buffer) { return fs.writeSync(fd, typeof buffer === 'string' ? buffer : new Uint8Array(buffer)); },
  mkdirSync(value, recursion) { fs.mkdirSync(safePrivatePath(value), { recursive: !!recursion }); },
  async open(value, mode) { return this.openSync(value, mode); },
  async close(value) { this.closeSync(value); },
  async read(fd, buffer, options) { return this.readSync(fd, buffer, options); },
  async copyFile(sourceFd, targetFd) {
    const bytes = Buffer.alloc(65536);
    for (;;) {
      const length = fs.readSync(sourceFd, bytes, 0, bytes.length, null);
      if (!length) break;
      let written = 0;
      while (written < length) written += fs.writeSync(targetFd, bytes, written, length - written);
    }
  },
  async stat(value) { return typeof value === 'number' ? fs.fstatSync(value) : fs.statSync(value); },
  async lstat(value) { return fs.lstatSync(safePrivatePath(value)); },
  async access(value) { return fs.existsSync(value); },
  async mkdir(value, recursion) { this.mkdirSync(value, recursion); },
  async listFile(value) { return fs.readdirSync(safePrivatePath(value)); },
  async unlink(value) { fs.unlinkSync(safePrivatePath(value)); },
  async rmdir(value) { fs.rmdirSync(safePrivatePath(value)); },
  async readText(value) { return fs.readFileSync(value, 'utf8'); }
};
const util = {
  TextDecoder: { create(encoding, options) {
    const decoder = new TextDecoder(encoding, options);
    return { decodeToString(value, options) { return decoder.decode(value, options); } };
  } },
  TextEncoder: class { encodeInto(value) { return new TextEncoder().encode(value); } },
  Base64Helper: class { async encodeToString(value) { return Buffer.from(value).toString('base64'); } },
  generateRandomUUID() { return crypto.randomUUID(); }
};
const kits = {
  '@kit.CoreFileKit': { fileIo, fileUri: { FileUri: class { constructor(uri) { this.name = path.basename(uri); } } } },
  '@kit.ArkTS': { util, taskpool: {
    Task: class { constructor(fn, ...args) { this.fn = fn; this.args = args; } },
    async execute(task) { return task.fn(...task.args); }
  } },
  '@kit.AbilityKit': {},
  '@kit.ArkData': {
    relationalStore: { SecurityLevel: { S1: 1 }, async getRdbStore(context, config) { return openSqlite(context, config); } },
    preferences: { async getPreferences(context, options) {
      const filename = safePrivatePath(path.join(context.filesDir, options.name + '.json'));
      const values = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {};
      return {
        async get(key, fallback) { return values[key] ?? fallback; },
        async put(key, value) { values[key] = value; },
        async flush() { fs.writeFileSync(filename, JSON.stringify(values)); }
      };
    } }
  }
};
function loadArkts(filename) {
  const absolute = path.resolve(filename);
  if (cache.has(absolute)) return cache.get(absolute).exports;
  const source = fs.readFileSync(absolute, 'utf8').replace(/^@Concurrent\s*$/gm, '');
  const output = ts.transpileModule(source, {
    fileName: absolute.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} };
  cache.set(absolute, module);
  const localRequire = name => {
    if (kits[name]) return kits[name];
    if (name.startsWith('.')) return loadArkts(path.resolve(path.dirname(absolute), name + '.ets'));
    throw new Error('Unexpected test dependency ' + name);
  };
  new Function('require', 'module', 'exports', output.outputText)(localRequire, module, module.exports);
  return module.exports;
}
const sourceRoot = path.join(project, 'entry/src/main/ets');
const { prepareTxtImport } = loadArkts(path.join(sourceRoot, 'workers/TxtImportWorker.ets'));
const { TxtSegmenter, isChapterHeading } = loadArkts(path.join(sourceRoot, 'data/TxtText.ets'));
const { ReaderStore } = loadArkts(path.join(sourceRoot, 'data/ReaderStore.ets'));
const { ReaderRuntime } = loadArkts(path.join(sourceRoot, 'data/ReaderRuntime.ets'));
let fixtureNumber = 0;
function importFixture(bytes, label = 'fixture') {
  const dir = path.join(temp, 'fixture-' + (++fixtureNumber));
  fs.mkdirSync(dir);
  const source = path.join(dir, 'original.txt');
  fs.writeFileSync(source, bytes);
  const result = JSON.parse(prepareTxtImport(source, path.join(dir, 'text'), label, label));
  const manifest = JSON.parse(fs.readFileSync(result.manifestPath, 'utf8'));
  const text = result.chapters.map(chapter => fs.readFileSync(chapter.path, 'utf8')).join('');
  for (const chapter of result.chapters) {
    const value = fs.readFileSync(chapter.path, 'utf8');
    assert.ok(value.length <= 32768, 'bounded chapter cache');
    assert.equal(value.length, chapter.charCount);
    assert.ok(!/^[\uDC00-\uDFFF]|[\uD800-\uDBFF]$/.test(value), 'no split Unicode surrogate pair');
  }
  assert.equal(manifest.totalCharacters, text.length);
  assert.equal(manifest.chapters.length, result.chapters.length);
  return { result, manifest, text };
}

test('UTF-8 BOM, CRLF normalization and Chinese / English chapter recognition', () => {
  const text = '\uFEFF前言\r\n介绍😀\r\n第一章 出发\r\n正文一\r\nChapter II: A new day\r\n正文二';
  const { result, text: actual } = importFixture(Buffer.from(text));
  assert.equal(result.encoding, 'utf-8');
  assert.equal(actual, text.substring(1).replace(/\r\n/g, '\n'));
  assert.deepEqual(result.chapters.map(item => item.title), ['前言', '第一章 出发', 'Chapter II: A new day']);
  assert.equal(isChapterHeading('这是普通正文，不是章节标题。'), false);
});

test('GBK bytes, including a non-UTF8 sequence after a 64 KiB ASCII prefix', () => {
  // Fixed GBK bytes for 第一章 / 中文正文 (not generated by the implementation).
  const chinese = Buffer.from('b5dad2bbd5c20ad6d0cec4d5fdcec4', 'hex');
  const initial = importFixture(chinese, 'gbk');
  assert.equal(initial.result.encoding, 'gb18030');
  assert.equal(initial.text, '第一章\n中文正文');
  const prefix = Buffer.from('a'.repeat(65536) + '\n');
  const late = importFixture(Buffer.concat([prefix, chinese]), 'late-gbk');
  assert.equal(late.result.encoding, 'gb18030');
  assert.equal(late.text, prefix.toString() + '第一章\n中文正文');
});

test('UTF-16 little / big endian BOM and conservative BOM-less inference', () => {
  const text = '第一章 你好\r\nHello 世界 😀';
  const le = Buffer.from(text, 'utf16le');
  const be = Buffer.from(le); be.swap16();
  for (const [encoding, bytes] of [
    ['utf-16le', Buffer.concat([Buffer.from([0xff, 0xfe]), le])],
    ['utf-16be', Buffer.concat([Buffer.from([0xfe, 0xff]), be])]
  ]) {
    const imported = importFixture(bytes, encoding);
    assert.equal(imported.result.encoding, encoding);
    assert.equal(imported.text, text.replace(/\r\n/g, '\n'));
  }
  const ascii = 'Chapter 1\nHello native reader\n';
  const inferred = importFixture(Buffer.from(ascii, 'utf16le'));
  assert.equal(inferred.result.encoding, 'utf-16le');
  assert.equal(inferred.text, ascii);
});

test('UTF-8 sequence split across byte reads and long unbroken paragraphs keep every character', () => {
  const text = 'x'.repeat(65535) + '😀中文\n' + '没有换行😀'.repeat(150000);
  const imported = importFixture(Buffer.from(text), 'large');
  assert.equal(imported.result.encoding, 'utf-8');
  assert.equal(imported.text, text);
  assert.ok(imported.result.chapters.length > 20);
});

test('segmenter normalizes CR/LF across calls and preserves headings across decoded chunks', () => {
  const output = [];
  const segmenter = new TxtSegmenter((title, text) => output.push({ title, text }), 256);
  for (const chunk of ['\uFEFF序', '章\r', '\n你好\r', '第', '一章 新', '章\n', '末尾😀']) segmenter.push(chunk);
  segmenter.finish();
  assert.equal(output.map(item => item.text).join(''), '序章\n你好\n第一章 新章\n末尾😀');
  assert.deepEqual(output.map(item => item.title), ['序章', '第一章 新章']);
});

test('rejects empty, whitespace-only, binary and unsupported UTF-32 text', () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from(' \r\n\t '), Buffer.from([65, 0, 66]), Buffer.from([0xff, 0xfe, 0, 0, 65, 0, 0, 0])]) {
    assert.throws(() => importFixture(bytes));
  }
});

test('real SQLite stores import, bookmarks, CFI progress and settings across a simulated restart', async () => {
  const filesDir = path.join(temp, 'app'); fs.mkdirSync(filesDir);
  const picker = path.join(temp, '选中的书.txt');
  fs.writeFileSync(picker, '第一章 初读\n你好\n第二章 重开\n再见😀');
  let store = new ReaderStore();
  await store.init({ filesDir });
  const book = await store.importUri(picker);
  assert.notEqual(book.path, picker);
  assert.equal(await store.hasBookFile(book.id), true);
  assert.equal((await store.listBooks()).length, 1);
  assert.equal((await store.getTxtManifest(book.id)).chapters.length, 2);
  assert.equal(await store.readTxtChapter(book.id, 1), '第二章 重开\n再见😀');
  const location = 'epubcfi(/6/4!/4/2/1:8)';
  await Promise.all([
    store.saveProgress(book.id, 'older-location', 0.1, '第一章'),
    store.saveProgress(book.id, location, 0.625, '第二章')
  ]);
  const bookmark = await store.addBookmark(book.id, location, '第二章', 0.625, '再见😀');
  const same = await store.addBookmark(book.id, location, '重复书签', 0.9);
  assert.equal(bookmark.id, same.id);
  await store.saveSettings({ fontSize: 26, lineHeight: 2.1, theme: 'dark', flow: 'scrolled' });
  await store.flush();
  closeConnections();
  store = new ReaderStore();
  await store.init({ filesDir });
  const resumed = await store.getBook(book.id);
  assert.equal(resumed.location, location);
  assert.equal(resumed.progress, 0.625);
  assert.equal(resumed.chapterLabel, '第二章');
  assert.equal((await store.getBookmarks(book.id))[0].excerpt, '再见😀');
  assert.deepEqual(await store.loadSettings(), { fontSize: 26, lineHeight: 2.1, theme: 'dark', flow: 'scrolled' });
  const chunk = await store.readBookBase64Chunk(book.id, 4, 9);
  assert.deepEqual(Buffer.from(chunk.base64, 'base64'), fs.readFileSync(book.path).subarray(4, 13));
  await assert.rejects(store.readBookBase64Chunk(book.id, 0, NaN));
  const original = fs.readFileSync(book.path);
  fs.truncateSync(safePrivatePath(book.path), 0);
  await assert.rejects(store.readBookBase64Chunk(book.id, 0), /不完整/);
  fs.writeFileSync(safePrivatePath(book.path), original);
  await assert.rejects(store.readTxtChapter(book.id, -1));
  await store.removeBookmark(bookmark.id);
  assert.equal((await store.getBookmarks(book.id)).length, 0);
  await store.removeBook(book.id);
  assert.equal((await store.listBooks()).length, 0);
  assert.equal(fs.existsSync(path.dirname(book.path)), false);
});

test('ReaderRuntime coalesces rapid and in-flight position updates and restores the latest CFI', async () => {
  const filesDir = path.join(temp, 'runtime-app'); fs.mkdirSync(filesDir);
  const picker = path.join(temp, 'runtime.txt'); fs.writeFileSync(picker, '第一章\n正文');
  const runtime = new ReaderRuntime();
  await runtime.init({ filesDir });
  const book = await runtime.store.importUri(picker);
  runtime.remember(book.id, 'epubcfi(old)', 0.2, '旧位置');
  runtime.remember(book.id, 'epubcfi(queued)', 0.6, '排队位置');
  const inFlight = runtime.flush();
  runtime.remember(book.id, 'epubcfi(latest)', 0.91, '最新位置');
  await Promise.all([inFlight, runtime.flush(), runtime.flush()]);
  closeConnections();
  const restoredStore = new ReaderStore();
  await restoredStore.init({ filesDir });
  const resumed = await restoredStore.getBook(book.id);
  assert.equal(resumed.location, 'epubcfi(latest)');
  assert.equal(resumed.progress, 0.91);
  assert.equal(resumed.chapterLabel, '最新位置');
});

test('failed imports leave no library row and unsupported files/settings are handled', async () => {
  const filesDir = path.join(temp, 'failed-app'); fs.mkdirSync(filesDir);
  const store = new ReaderStore(); await store.init({ filesDir });
  const invalid = path.join(temp, 'binary.txt'); fs.writeFileSync(invalid, Buffer.from([1, 0, 2]));
  await assert.rejects(store.importUri(invalid));
  const lateBinary = path.join(temp, 'late-binary.txt');
  fs.writeFileSync(lateBinary, Buffer.concat([Buffer.from('x'.repeat(65536)), Buffer.from([0, 65])]));
  await assert.rejects(store.importUri(lateBinary), /二进制/);
  assert.equal((await store.listBooks()).length, 0);
  assert.deepEqual(fs.readdirSync(path.join(filesDir, 'books')), []);
  const unsupported = path.join(temp, 'book.pdf'); fs.writeFileSync(unsupported, 'test');
  await assert.rejects(store.importUri(unsupported), /TXT.*EPUB/);
  const fakeEpub = path.join(temp, 'broken.epub'); fs.writeFileSync(fakeEpub, 'not an epub');
  await assert.rejects(store.importUri(fakeEpub), /EPUB/);
  await store.saveSettings({ fontSize: 999, lineHeight: 0, theme: 'invalid', flow: 'invalid' });
  assert.deepEqual(await store.loadSettings(), { fontSize: 36, lineHeight: 1.2, theme: 'paper', flow: 'paginated' });
});

test('shelf preferences survive a restart independently of reading settings', async () => {
  const filesDir = path.join(temp, 'shelf-restart-app');
  fs.mkdirSync(filesDir);
  let store = new ReaderStore();
  await store.init({ filesDir });
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'recent', format: 'all', status: 'all' });
  const settings = { sort: 'progress', format: 'epub', status: 'finished' };
  await Promise.all([
    store.saveShelfSettings(settings),
    store.saveSettings({ fontSize: 24, lineHeight: 2, theme: 'sepia', flow: 'scrolled' })
  ]);
  assert.deepEqual(settings, { sort: 'progress', format: 'epub', status: 'finished' }, 'saving does not mutate the caller');
  await store.flush();
  closeConnections();
  store = new ReaderStore();
  await store.init({ filesDir });
  assert.deepEqual(await store.loadShelfSettings(), settings);
  assert.deepEqual(await store.loadSettings(), { fontSize: 24, lineHeight: 2, theme: 'sepia', flow: 'scrolled' });
});

test('shelf preference writes normalize unknown values and persist only recognized choices', async () => {
  const filesDir = path.join(temp, 'shelf-normalize-app');
  fs.mkdirSync(filesDir);
  let store = new ReaderStore();
  await store.init({ filesDir });
  await store.saveShelfSettings({ sort: 'future-sort', format: 'pdf', status: 'future-status' });
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'recent', format: 'all', status: 'all' });
  await store.saveShelfSettings({ sort: 'title', format: 'txt', status: 'unread' });
  await store.saveShelfSettings({ sort: 'unknown', format: 'epub', status: 'reading' });
  await store.flush();
  closeConnections();
  store = new ReaderStore();
  await store.init({ filesDir });
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'recent', format: 'epub', status: 'reading' },
    'unknown fields fall back independently without discarding valid settings');
  for (const sort of ['recent', 'imported', 'title', 'progress']) {
    for (const format of ['all', 'txt', 'epub']) {
      for (const status of ['all', 'unread', 'reading', 'finished']) {
        const value = { sort, format, status };
        await store.saveShelfSettings(value);
        assert.deepEqual(await store.loadShelfSettings(), value);
      }
    }
  }
});

test('shelf preference reads normalize legacy or corrupt disk values on a fresh store', async () => {
  const cases = [
    ['unknown fields', JSON.stringify({ sort: 'future', format: 'txt', status: 'reading' }), { sort: 'recent', format: 'txt', status: 'reading' }],
    ['missing fields', JSON.stringify({ sort: 'imported' }), { sort: 'imported', format: 'all', status: 'all' }],
    ['malformed JSON', '{not-json', { sort: 'recent', format: 'all', status: 'all' }],
    ['JSON null', 'null', { sort: 'recent', format: 'all', status: 'all' }],
    ['non-string preference', 42, { sort: 'recent', format: 'all', status: 'all' }]
  ];
  for (const [label, stored, expected] of cases) {
    const filesDir = path.join(temp, 'shelf-disk-' + (++fixtureNumber));
    fs.mkdirSync(filesDir);
    fs.writeFileSync(safePrivatePath(path.join(filesDir, 'reader_settings.json')), JSON.stringify({ shelf: stored }));
    const store = new ReaderStore();
    await store.init({ filesDir });
    assert.deepEqual(await store.loadShelfSettings(), expected, label);
  }
});

after(() => {
  closeConnections();
  // Verify the resolved temporary root and the unique prefix before recursive cleanup.
  const absolute = path.resolve(temp);
  assert.equal(path.dirname(absolute), path.resolve(os.tmpdir()));
  assert.ok(path.basename(absolute).startsWith('harmony-reader-text-'));
  fs.rmSync(absolute, { recursive: true, force: true });
});
