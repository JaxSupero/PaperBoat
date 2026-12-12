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
  const trace = Array.isArray(context.sqliteTrace) ? context.sqliteTrace : null;
  connections.add(db);
  return {
    get version() { return Number(db.prepare('PRAGMA user_version').get().user_version); },
    set version(value) { if (context.beforeVersion) context.beforeVersion(value); db.exec('PRAGMA user_version = ' + Number(value)); },
    async executeSql(sql, args = []) {
      if (context.beforeSql) await context.beforeSql(sql, args);
      if (trace) trace.push({ type: 'executeSql', sql, args: args.slice() });
      db.prepare(sql).run(...args);
    },
    async querySql(sql, args = []) {
      if (trace) trace.push({ type: 'querySql', sql, args: args.slice() });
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
    beginTransaction() { if (trace) trace.push({ type: 'beginTransaction' }); db.exec('BEGIN'); },
    commit() { if (trace) trace.push({ type: 'commit' }); db.exec('COMMIT'); },
    rollBack() { if (trace) trace.push({ type: 'rollBack' }); db.exec('ROLLBACK'); },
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
  async stat(value) {
    const stat = typeof value === 'number' ? fs.fstatSync(value) : fs.statSync(value);
    return { size: stat.size, mtime: stat.mtimeMs, isFile: () => stat.isFile() };
  },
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
const fileHashHooks = {};
const hashKit = { async hash(filename, algorithm) {
  assert.equal(algorithm, 'md5'); safePrivatePath(filename);
  if (fileHashHooks.before) await fileHashHooks.before(filename);
  const digest = crypto.createHash(algorithm);
  for await (const bytes of fs.createReadStream(filename, { highWaterMark: 65536 })) digest.update(bytes);
  const value = digest.digest('hex').toUpperCase(); // Harmony's FileHash returns uppercase.
  if (fileHashHooks.after) await fileHashHooks.after(filename);
  return fileHashHooks.result ?? value;
} };
const kits = {
  '@kit.CoreFileKit': { fileIo, hash: hashKit, fileUri: { FileUri: class { constructor(uri) { this.name = path.basename(uri); } } } },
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
        async get(key, fallback) {
          if (context.preferencesTrace) context.preferencesTrace.push(['get', key]);
          return values[key] ?? fallback;
        },
        async put(key, value) {
          if (context.preferencesTrace) context.preferencesTrace.push(['put', key]);
          values[key] = value;
        },
        async flush() {
          if (context.preferencesTrace) context.preferencesTrace.push(['flush']);
          if (context.beforePreferenceFlush) await context.beforePreferenceFlush();
          fs.writeFileSync(filename, JSON.stringify(values));
        }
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
const { calculateBookMd5 } = loadArkts(path.join(sourceRoot, 'data/BookFingerprint.ets'));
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
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'recent', format: 'all', status: 'all', group: 'all' });
  const settings = { sort: 'progress', format: 'epub', status: 'finished', group: 'favorites' };
  await Promise.all([
    store.saveShelfSettings(settings),
    store.saveSettings({ fontSize: 24, lineHeight: 2, theme: 'sepia', flow: 'scrolled' })
  ]);
  assert.deepEqual(settings, { sort: 'progress', format: 'epub', status: 'finished', group: 'favorites' }, 'saving does not mutate the caller');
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
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'recent', format: 'all', status: 'all', group: 'all' });
  await store.saveShelfSettings({ sort: 'title', format: 'txt', status: 'unread', group: 'favorites' });
  await store.saveShelfSettings({ sort: 'unknown', format: 'epub', status: 'reading', group: 'too/unsafe' });
  await store.flush();
  closeConnections();
  store = new ReaderStore();
  await store.init({ filesDir });
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'recent', format: 'epub', status: 'reading', group: 'all' },
    'unknown fields fall back independently without discarding valid settings');
  for (const sort of ['recent', 'imported', 'title', 'progress']) {
    for (const format of ['all', 'txt', 'epub']) {
      for (const status of ['all', 'unread', 'reading', 'finished']) {
        for (const group of ['all', 'ungrouped', 'favorites']) {
          const value = { sort, format, status, group };
          await store.saveShelfSettings(value);
          assert.deepEqual(await store.loadShelfSettings(), value);
        }
      }
    }
  }
});

test('shelf preference reads normalize legacy or corrupt disk values on a fresh store', async () => {
  const cases = [
    ['unknown fields', JSON.stringify({ sort: 'future', format: 'txt', status: 'reading' }), { sort: 'recent', format: 'txt', status: 'reading', group: 'all' }],
    ['missing fields', JSON.stringify({ sort: 'imported' }), { sort: 'imported', format: 'all', status: 'all', group: 'all' }],
    ['malformed JSON', '{not-json', { sort: 'recent', format: 'all', status: 'all', group: 'all' }],
    ['JSON null', 'null', { sort: 'recent', format: 'all', status: 'all', group: 'all' }],
    ['non-string preference', 42, { sort: 'recent', format: 'all', status: 'all', group: 'all' }]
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

test('global notes view sort survives SQLite reopen without changing reading, shelf, book data or DB version', async () => {
  const filesDir = path.join(temp, 'notes-view-reopen-app'); fs.mkdirSync(filesDir);
  let store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.loadNotesViewPreferences(), { sortField: 'cfi', sortDirection: 'asc' });
  const source = path.join(temp, 'notes-view-book.txt'); fs.writeFileSync(source, '第一章\n笔记偏好');
  const book = await store.importUri(source);
  const reading = { fontSize: 23, lineHeight: 1.9, theme: 'dark', flow: 'scrolled' };
  const shelf = { sort: 'title', format: 'txt', status: 'reading', group: 'all' };
  await store.saveSettings(reading); await store.saveShelfSettings(shelf);
  await store.saveProgress(book.id, 'epubcfi(/6/2!/4/2/1:9)', 0.3, '第一章');
  const original = await store.getBook(book.id);
  const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
  const before = JSON.parse(fs.readFileSync(file, 'utf8'));
  const choices = { sortField: 'createdTime', sortDirection: 'desc', enabledTypeColors: [], showBookmarks: false };
  await store.saveNotesViewPreferences(choices); await store.flush();
  assert.equal(choices.showBookmarks, false, 'caller data remains untouched');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(saved.reading, before.reading); assert.equal(saved.shelf, before.shelf);
  assert.deepEqual({ sortField: saved.notesViewSortField, sortDirection: saved.notesViewSortDirection },
    { sortField: 'createdTime', sortDirection: 'desc' }, 'canonical global keys contain raw string values');
  assert.deepEqual(Object.keys(saved).sort(), ['notesViewSortDirection', 'notesViewSortField', 'reading', 'shelf'],
    'only the two sort fields are added; controller filters are transient');
  closeConnections(); store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.loadNotesViewPreferences(), { sortField: 'createdTime', sortDirection: 'desc' });
  assert.deepEqual(await store.loadSettings(), reading); assert.deepEqual(await store.loadShelfSettings(), shelf);
  assert.deepEqual(await store.getBook(book.id), original);
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 5); }
  finally { raw.close(); }
});

test('canonical notes view keys fall back independently for missing, malformed and unrecognized values', async () => {
  const defaults = { sortField: 'cfi', sortDirection: 'asc' };
  const cases = [
    ['both old missing', undefined, undefined, defaults],
    ['unknown strings', 'chapterName', 'up', defaults],
    ['JSON fragments are not parsed', '{bad', '"desc"', defaults],
    ['non-string values', 42, false, defaults],
    ['null and array', null, [], defaults],
    ['known direction only', 'future', 'desc', { sortField: 'cfi', sortDirection: 'desc' }],
    ['known field only', 'createdTime', undefined, { sortField: 'createdTime', sortDirection: 'asc' }],
    ['invalid field type preserves direction', { field: 'cfi' }, 'desc', { sortField: 'cfi', sortDirection: 'desc' }],
    ['invalid direction type preserves field', 'createdTime', 1, { sortField: 'createdTime', sortDirection: 'asc' }],
    ['canonical values', 'createdTime', 'desc', { sortField: 'createdTime', sortDirection: 'desc' }]
  ];
  const oldReading = JSON.stringify({ fontSize: 22, lineHeight: 2, theme: 'sepia', flow: 'paginated' });
  const oldShelf = JSON.stringify({ sort: 'progress', format: 'epub', status: 'finished', group: 'all' });
  for (const [label, field, direction, expected] of cases) {
    const filesDir = path.join(temp, 'notes-view-disk-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
    const values = { reading: oldReading, shelf: oldShelf };
    if (field !== undefined) values.notesViewSortField = field;
    if (direction !== undefined) values.notesViewSortDirection = direction;
    const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
    fs.writeFileSync(file, JSON.stringify(values));
    const before = fs.readFileSync(file, 'utf8');
    const store = new ReaderStore(); await store.init({ filesDir });
    assert.deepEqual(await store.loadNotesViewPreferences(), expected, label);
    assert.equal(fs.readFileSync(file, 'utf8'), before, 'loading never rewrites legacy preferences');
    assert.equal((await store.loadSettings()).fontSize, 22); assert.equal((await store.loadShelfSettings()).sort, 'progress');
    await store.saveNotesViewPreferences({ sortField: 'unsupported', sortDirection: 'up', extra: true }); await store.flush();
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(saved.notesViewSortField, 'cfi'); assert.equal(saved.notesViewSortDirection, 'asc');
    assert.equal(saved.reading, oldReading); assert.equal(saved.shelf, oldShelf);
    assert.equal(Object.hasOwn(saved, 'notesView'), false);
  }
});

test('notes sort writes and reads share the store queue, flush waits, and caller mutations do not change pending writes', async () => {
  const filesDir = path.join(temp, 'notes-view-queue-app'); fs.mkdirSync(filesDir);
  let release; const gate = new Promise(resolve => { release = resolve; });
  const trace = []; let flushCalls = 0;
  const store = new ReaderStore();
  await store.init({ filesDir, preferencesTrace: trace, beforePreferenceFlush: async () => { if (++flushCalls === 1) await gate; } });
  const firstChoice = { sortField: 'createdTime', sortDirection: 'desc' };
  const first = store.saveNotesViewPreferences(firstChoice);
  firstChoice.sortField = 'cfi'; firstChoice.sortDirection = 'asc';
  const read = store.loadNotesViewPreferences();
  const second = store.saveNotesViewPreferences({ sortField: 'cfi', sortDirection: 'desc' });
  let settled = false; const allFlushed = store.flush().then(() => { settled = true; });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(trace, [['put', 'notesViewSortField'], ['put', 'notesViewSortDirection'], ['flush']],
    'both canonical puts share one queue entry and later read/write cannot pass their flush');
  assert.equal(settled, false);
  release(); await first;
  assert.deepEqual(await read, { sortField: 'createdTime', sortDirection: 'desc' }, 'saved snapshot precedes caller mutation and second queued write');
  await second; await allFlushed;
  assert.equal(settled, true);
  assert.deepEqual(await store.loadNotesViewPreferences(), { sortField: 'cfi', sortDirection: 'desc' });
  const values = JSON.parse(fs.readFileSync(path.join(filesDir, 'reader_settings.json'), 'utf8'));
  assert.deepEqual({ sortField: values.notesViewSortField, sortDirection: values.notesViewSortDirection },
    { sortField: 'cfi', sortDirection: 'desc' });
  assert.equal(Object.hasOwn(values, 'notesView'), false);
});

test('shelf groups persist across restart and deleting groups or books preserves unrelated reading data', async () => {
  const filesDir = path.join(temp, 'group-restart-app'); fs.mkdirSync(filesDir);
  let store = new ReaderStore();
  await store.init({ filesDir });
  const picker = path.join(temp, 'group-book.txt');
  fs.writeFileSync(picker, '第一章 分组测试\n正文');
  const book = await store.importUri(picker);
  await store.saveProgress(book.id, 'epubcfi(/6/4!/4/2/1:8)', 0.625, '第一章');
  const bookmark = await store.addBookmark(book.id, 'epubcfi(/6/4!/4/2/1:8)', '第一章', 0.625, '正文');
  const chapters = await store.getChapters(book.id);
  const group = await store.createShelfGroup('  我的   收藏  ');
  assert.equal(group.name, '我的 收藏');
  await store.setBookShelfGroup(book.id, group.id);
  await store.saveShelfSettings({ sort: 'title', format: 'txt', status: 'reading', group: group.id });
  await store.flush();
  closeConnections();
  store = new ReaderStore();
  await store.init({ filesDir });
  assert.deepEqual(await store.listShelfGroups(), [group]);
  assert.deepEqual(await store.listShelfBookGroups(), [{ bookId: book.id, groupId: group.id }]);
  assert.equal((await store.loadShelfSettings()).group, group.id);
  const beforeRemoval = await store.getBook(book.id);
  await store.deleteShelfGroup(group.id);
  assert.deepEqual(await store.listShelfGroups(), []);
  assert.deepEqual(await store.listShelfBookGroups(), []);
  assert.deepEqual(await store.getBook(book.id), beforeRemoval, 'group removal leaves progress and metadata unchanged');
  assert.equal((await store.getBookmarks(book.id))[0].id, bookmark.id);
  assert.deepEqual(await store.getChapters(book.id), chapters);
  assert.equal(fs.existsSync(book.path), true, 'group removal does not delete the private original');
  const secondGroup = await store.createShelfGroup('待删除');
  await store.setBookShelfGroup(book.id, secondGroup.id);
  await store.setBookShelfGroup(book.id, '');
  assert.deepEqual(await store.listShelfBookGroups(), [], 'empty group means ungrouped');
  await store.setBookShelfGroup(book.id, secondGroup.id);
  await store.removeBook(book.id);
  assert.deepEqual(await store.listShelfBookGroups(), []);
  assert.deepEqual(await store.listShelfGroups(), [secondGroup], 'book deletion leaves its group');
  assert.equal((await store.listBooks()).length, 0);
});

test('group names normalize whitespace, reject invalid or duplicate names and bound the number of groups', async () => {
  const filesDir = path.join(temp, 'group-validation-app'); fs.mkdirSync(filesDir);
  const store = new ReaderStore(); await store.init({ filesDir });
  const first = await store.createShelfGroup('  My\t  Shelf  ');
  assert.equal(first.name, 'My Shelf');
  await assert.rejects(store.createShelfGroup('my shelf'), /^Error: 分组名称已存在$/);
  await assert.rejects(store.createShelfGroup(' My   Shelf '), /^Error: 分组名称已存在$/);
  for (const invalid of ['', '  \t\n', 'x'.repeat(41), 'bad\u0000name']) {
    await assert.rejects(store.createShelfGroup(invalid), /不能为空|不能超过 40|无效字符/);
    await assert.rejects(store.renameShelfGroup(first.id, invalid), /不能为空|不能超过 40|无效字符/);
  }
  await store.renameShelfGroup(first.id, ' My Shelf ');
  const second = await store.createShelfGroup('Other');
  await assert.rejects(store.renameShelfGroup(second.id, 'MY SHELF'), /^Error: 分组名称已存在$/);
  await assert.rejects(store.renameShelfGroup('missing-group', 'New'), /所选分组已不存在/);
  await assert.rejects(store.deleteShelfGroup('missing-group'), /所选分组已不存在/);
  await store.renameShelfGroup(second.id, '  已 改名  ');
  assert.equal((await store.listShelfGroups()).find(item => item.id === second.id).name, '已 改名');
  await Promise.all(Array.from({ length: 98 }, (_, index) => store.createShelfGroup('Group ' + index)));
  assert.equal((await store.listShelfGroups()).length, 100);
  await assert.rejects(store.createShelfGroup('Overflow'), /最多可创建 100/);
  await store.deleteShelfGroup(second.id);
  await store.createShelfGroup('Freed slot');
  assert.equal((await store.listShelfGroups()).length, 100, 'queue recovers after a rejected operation');
});

test('real SQLite rollback restores old membership after missing targets, injected inserts and failed group deletion', async () => {
  const filesDir = path.join(temp, 'group-rollback-app'); fs.mkdirSync(filesDir);
  const store = new ReaderStore(); await store.init({ filesDir });
  const picker = path.join(temp, 'group-rollback-book.txt'); fs.writeFileSync(picker, '第一章\n正文');
  const book = await store.importUri(picker);
  const first = await store.createShelfGroup('First');
  const second = await store.createShelfGroup('Second');
  await store.setBookShelfGroup(book.id, first.id);
  const expected = [{ bookId: book.id, groupId: first.id }];
  await assert.rejects(store.setBookShelfGroup(book.id, 'missing-group'), /所选分组已不存在/);
  assert.deepEqual(await store.listShelfBookGroups(), expected);
  await assert.rejects(store.setBookShelfGroup('missing-book', second.id), /这本书已从书架移除/);
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    raw.exec("CREATE TRIGGER fail_group_insert BEFORE INSERT ON shelf_book_groups BEGIN SELECT RAISE(ABORT, 'internal SQL detail'); END");
    await assert.rejects(store.setBookShelfGroup(book.id, second.id), error => {
      assert.equal(error.message, '无法保存书籍分组，请稍后重试');
      return true;
    });
    assert.deepEqual(await store.listShelfBookGroups(), expected, 'insert failure after DELETE rolls back the original group');
    raw.exec('DROP TRIGGER fail_group_insert');
    raw.exec("CREATE TRIGGER fail_group_delete BEFORE DELETE ON shelf_groups BEGIN SELECT RAISE(ABORT, 'internal SQL detail'); END");
    await assert.rejects(store.deleteShelfGroup(first.id), /^Error: 无法删除分组，请稍后重试$/);
    assert.deepEqual(await store.listShelfBookGroups(), expected, 'failed group deletion restores memberships');
    assert.equal((await store.listShelfGroups()).length, 2);
    raw.exec('DROP TRIGGER fail_group_delete');
    await store.setBookShelfGroup(book.id, second.id);
    assert.deepEqual(await store.listShelfBookGroups(), [{ bookId: book.id, groupId: second.id }]);
  } finally { raw.close(); }
});

test('annotations v4 are isolated, idempotent, bounded, transactional and deleted with books', async () => {
  const filesDir = path.join(temp, 'annotation-app'); fs.mkdirSync(filesDir);
  let store = new ReaderStore(); await store.init({ filesDir });
  const firstPath = path.join(temp, 'annotation-first.txt'); fs.writeFileSync(firstPath, '第一章 批注\n正文一');
  const secondPath = path.join(temp, 'annotation-second.txt'); fs.writeFileSync(secondPath, '第一章 第二本\n正文二');
  const first = await store.importUri(firstPath);
  const second = await store.importUri(secondPath);
  const createdAt = 1700000000000;
  const annotation = await store.saveAnnotation({
    id: 'annotation-one', bookId: first.id, location: 'epubcfi(/6/4!/4/2/1:8)', text: '正文一',
    chapter: '第一章 批注', kind: 'highlight', color: '#66CCFF', note: '我的想法',
    createdAt: createdAt, updatedAt: createdAt, progress: 0.4
  });
  assert.equal(annotation.color, '#66ccff');
  assert.equal(annotation.createdAt, createdAt);
  assert.deepEqual((await store.getAnnotations(first.id)).map(item => item.id), ['annotation-one']);
  assert.equal((await store.getAnnotations(second.id)).length, 0);
  const updated = await store.saveAnnotation({ ...annotation, text: '正文一改写', kind: 'underline', color: '#FF0000', note: '' });
  assert.equal(updated.createdAt, createdAt, 'upsert preserves createdAt');
  assert.equal(updated.text, '正文一改写');
  assert.equal((await store.getAnnotations()).length, 1, 'empty bookId lists globally');
  const generated = await store.saveAnnotation({ ...annotation, id: '', text: '第二条', location: 'epubcfi(/6/4!/4/4/1:2)' });
  assert.notEqual(generated.id, '');
  await assert.rejects(store.saveAnnotation({ ...annotation, id: annotation.id, bookId: second.id }), /批注标识已属于其他书籍/);
  for (const invalid of [
    { ...annotation, kind: 'note' }, { ...annotation, color: '#ffffff' },
    { ...annotation, location: 'https://example.invalid/cfi' },
    { ...annotation, text: 'x'.repeat(20001) }, { ...annotation, note: 'x'.repeat(10001) }
  ]) await assert.rejects(store.saveAnnotation(invalid));
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    raw.exec("CREATE TRIGGER fail_annotation_delete BEFORE DELETE ON reading_annotations BEGIN SELECT RAISE(ABORT, 'internal annotation detail'); END");
    await assert.rejects(store.removeAnnotations([annotation.id, generated.id]), /批注删除失败/);
    assert.equal((await store.getAnnotations(first.id)).length, 2, 'failed deletion rolls back all IDs');
    raw.exec('DROP TRIGGER fail_annotation_delete');
  } finally { raw.close(); }
  await store.removeAnnotations([annotation.id, generated.id]);
  assert.equal((await store.getAnnotations(first.id)).length, 0);
  const remaining = await store.saveAnnotation({ ...annotation, id: 'delete-with-book', text: '会随书删除' });
  await store.removeBook(first.id);
  await assert.rejects(store.getAnnotations(first.id), /批注所属书籍无效|这本书已从书架移除/);
  assert.equal((await store.getAnnotations(second.id)).length, 0);
  assert.equal(remaining.bookId, first.id);
  closeConnections();
  store = new ReaderStore(); await store.init({ filesDir });
  const check = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, 5);
    assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(check.prepare('SELECT COUNT(*) AS n FROM reading_annotations').get().n, 0);
  } finally { check.close(); }
});

test('actual v2 schema gains group and annotation tables while keeping books, progress, bookmarks, statistics and legacy preferences', async () => {
  const filesDir = path.join(temp, 'group-v2-app'); fs.mkdirSync(filesDir);
  let store = new ReaderStore(); await store.init({ filesDir });
  const picker = path.join(temp, 'group-v2-book.txt'); fs.writeFileSync(picker, '第一章 旧库\n正文');
  const book = await store.importUri(picker);
  await store.saveProgress(book.id, 'old-v2-cfi', 0.25, '第一章');
  const bookmark = await store.addBookmark(book.id, 'old-v2-cfi', '旧书签', 0.25);
  await store.saveReadingActivity({ batchId: 'v2-batch', sessionId: 'v2-session', date: '2026-12-10', durationMs: 2500, lastReadAt: 1796860800000 });
  const originalBook = await store.getBook(book.id);
  const originalStats = await store.loadReadingStats();
  await store.flush(); closeConnections();
  const db = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  db.exec('DROP TABLE shelf_book_groups; DROP TABLE shelf_groups; DROP TABLE reading_annotations; PRAGMA user_version = 2;');
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name IN ('shelf_groups','shelf_book_groups','reading_annotations')").get().n, 0);
  db.close();
  const preferenceFile = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
  const values = JSON.parse(fs.readFileSync(preferenceFile, 'utf8'));
  values.shelf = JSON.stringify({ sort: 'title', format: 'txt', status: 'reading' });
  fs.writeFileSync(preferenceFile, JSON.stringify(values));
  store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.getBook(book.id), originalBook);
  assert.equal((await store.getBookmarks(book.id))[0].id, bookmark.id);
  assert.deepEqual(await store.loadReadingStats(), originalStats);
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'title', format: 'txt', status: 'reading', group: 'all' });
  const group = await store.createShelfGroup('迁移组');
  await store.setBookShelfGroup(book.id, group.id);
  const check = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, 5);
    assert.deepEqual(check.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { check.close(); }
  assert.deepEqual(await store.listShelfBookGroups(), [{ bookId: book.id, groupId: group.id }]);
});

test('Anx annotation batch import preserves source dates and skips identical content including missing-date fallbacks', async () => {
  const filesDir = path.join(temp, 'annotation-import-app'); fs.mkdirSync(filesDir);
  let store = new ReaderStore(); await store.init({ filesDir });
  const source = path.join(temp, 'annotation-import.txt'); fs.writeFileSync(source, '第一章\n导入正文');
  const book = await store.importUri(source);
  const base = { id: 'source-note', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '导入正文', chapter: '第一章',
    kind: 'underline', color: '#FF0000', note: '原想法', createdAt: 1700000000000, updatedAt: 1700086400000, progress: 0 };
  const inserted = await store.importAnnotations(book.id, [base, { ...base, id: 'same-content-different-id' }]);
  assert.equal(inserted.length, 1); assert.equal(inserted[0].color, '#ff0000');
  assert.equal(inserted[0].createdAt, base.createdAt); assert.equal(inserted[0].updatedAt, base.updatedAt);
  assert.deepEqual(await store.importAnnotations(book.id, [{ ...base, id: 'repeat-new-id' }]), []);
  const fallback = { ...base, id: 'fallback-new-id', createdAt: base.createdAt + 100000000, updatedAt: base.updatedAt + 200000000 };
  assert.notEqual(fallback.createdAt, base.createdAt); assert.notEqual(fallback.updatedAt, base.updatedAt);
  assert.deepEqual(await store.importAnnotations(book.id, [fallback]), [],
    'different fallback dates cannot duplicate identical source content');
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    const rows = raw.prepare('SELECT id,created_at,updated_at FROM reading_annotations WHERE book_id = ?').all(book.id);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].id, base.id);
    assert.equal(rows[0].created_at, base.createdAt); assert.equal(rows[0].updated_at, base.updatedAt);
  } finally { raw.close(); }
  await store.flush(); closeConnections(); store = new ReaderStore(); await store.init({ filesDir });
  const saved = await store.getAnnotations(book.id); assert.equal(saved.length, 1);
  assert.equal(saved[0].createdAt, base.createdAt); assert.equal(saved[0].updatedAt, base.updatedAt);
});

test('Anx annotation import validates all items and SQLite rolls back an injected second-row failure', async () => {
  const filesDir = path.join(temp, 'annotation-batch-rollback-app'); fs.mkdirSync(filesDir);
  const sqliteTrace = [];
  const store = new ReaderStore(); await store.init({ filesDir, sqliteTrace });
  const source = path.join(temp, 'annotation-batch-rollback.txt'); fs.writeFileSync(source, '第一章\n正文');
  const book = await store.importUri(source);
  const first = { id: 'atomic-one', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '正文一', chapter: '第一章',
    kind: 'highlight', color: '#66ccff', note: '', createdAt: 1700000000000, updatedAt: 1700000000001, progress: 0 };
  const second = { ...first, id: 'atomic-two', text: '正文二' };
  sqliteTrace.length = 0;
  await assert.rejects(store.importAnnotations(book.id, [first, { ...second, color: '#ffffff' }]), /批注颜色无效/);
  assert.deepEqual(sqliteTrace, [], 'full validation rejects the suffix before any database work or transaction');
  assert.deepEqual(await store.getAnnotations(book.id), [], 'invalid suffix never persists a prefix');
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    raw.exec("CREATE TRIGGER fail_second_import BEFORE INSERT ON reading_annotations WHEN NEW.id='atomic-two' BEGIN SELECT RAISE(ABORT, 'secret SQL detail'); END");
    sqliteTrace.length = 0;
    await assert.rejects(store.importAnnotations(book.id, [first, second]), error => {
      assert.equal(error.message, '笔记导入失败，未写入任何批注，请重试');
      assert.ok(!error.message.includes('secret SQL detail'));
      return true;
    });
    assert.deepEqual(sqliteTrace.filter(item => item.type === 'executeSql').map(item => item.args[0]), ['atomic-one', 'atomic-two'],
      'first INSERT executes and second INSERT reaches the SQLite trigger');
    assert.deepEqual(sqliteTrace.filter(item => ['beginTransaction', 'commit', 'rollBack'].includes(item.type)).map(item => item.type),
      ['beginTransaction', 'rollBack']);
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reading_annotations WHERE book_id = ?').get(book.id).n, 0,
      'an independent SQLite connection sees the prefix rollback');
    assert.deepEqual(await store.getAnnotations(book.id), [], 'SQL failure rolls back earlier inserts');
    raw.exec('DROP TRIGGER fail_second_import');
    sqliteTrace.length = 0;
    assert.equal((await store.importAnnotations(book.id, [first, second])).length, 2, 'retry commits each item once');
    assert.deepEqual(sqliteTrace.filter(item => ['beginTransaction', 'commit', 'rollBack'].includes(item.type)).map(item => item.type),
      ['beginTransaction', 'commit'], 'the queue and transaction recover after rollback');
    sqliteTrace.length = 0;
    await assert.rejects(store.importAnnotations(book.id, [{ ...first, id: 'cross-owner', bookId: 'wrong-book' }]), /批注所属书籍无效/);
    assert.deepEqual(sqliteTrace, [], 'cross-book input is rejected before reaching SQLite');
    assert.equal((await store.getAnnotations(book.id)).length, 2);
  } finally { raw.close(); }
});

test('Anx batch import respects existing capacity atomically and duplicate imports do not use a slot', async () => {
  const filesDir = path.join(temp, 'annotation-capacity-app'); fs.mkdirSync(filesDir);
  const store = new ReaderStore(); await store.init({ filesDir });
  const source = path.join(temp, 'annotation-capacity.txt'); fs.writeFileSync(source, '第一章\n正文');
  const book = await store.importUri(source);
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  const base = { id: 'new-one', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '新正文', chapter: '第一章',
    kind: 'highlight', color: '#66ccff', note: '', createdAt: 1, updatedAt: 2, progress: 0 };
  try {
    const insert = raw.prepare('INSERT INTO reading_annotations VALUES (?,?,?,?,?,?,?,?,?,?,?)');
    raw.exec('BEGIN');
    for (let i = 0; i < 9999; i++) insert.run('seed-' + i, book.id, base.location, 'seed-' + i, base.chapter, base.kind, base.color, '', 1, 2, 0);
    raw.exec('COMMIT');
    await assert.rejects(store.importAnnotations(book.id, [base, { ...base, id: 'new-two', text: '另一正文' }]), /达到上限/);
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reading_annotations').get().n, 9999);
    const existingDuplicate = { ...base, id: 'existing-seed-copy', text: 'seed-0' };
    const sameBatchDuplicate = { ...base, id: 'same-batch-copy', createdAt: 1000, updatedAt: 2000 };
    const inserted = await store.importAnnotations(book.id, [existingDuplicate, base, sameBatchDuplicate]);
    assert.deepEqual(inserted.map(item => item.id), [base.id], 'existing and within-batch duplicates leave the last slot for one unique item');
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reading_annotations WHERE book_id = ?').get(book.id).n, 10000);
    assert.deepEqual(await store.importAnnotations(book.id, [{ ...base, id: 'repeat-at-limit' }, existingDuplicate]), [],
      'a full book can re-import duplicate content without consuming another slot');
    await assert.rejects(store.importAnnotations(book.id, [{ ...base, id: 'unique-at-limit', text: '满额新正文' }]), /达到上限/);
    await assert.rejects(store.importAnnotations(book.id, Array.from({ length: 10001 }, (_, i) => ({ ...base, id: 'over-' + i }))), /达到上限/);
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reading_annotations').get().n, 10000);
  } finally { raw.close(); }
});

test('global annotation defaults survive real reopen and preserve old preferences, DB v4 and existing book records', async () => {
  const filesDir = path.join(temp, 'annotation-defaults-reopen-app'); fs.mkdirSync(filesDir);
  const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
  const reading = { fontSize: 24, lineHeight: 1.9, theme: 'dark', flow: 'scrolled' };
  const shelf = { sort: 'title', format: 'txt', status: 'reading', group: 'all' };
  const notesView = { sortField: 'createdTime', sortDirection: 'desc' };
  const prior = { reading: JSON.stringify(reading), shelf: JSON.stringify(shelf),
    notesViewSortField: notesView.sortField, notesViewSortDirection: notesView.sortDirection,
    notesView: '{"legacy":"preserve as opaque data"}' };
  fs.writeFileSync(file, JSON.stringify(prior));
  let store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.loadAnnotationPreferences(),
    { annotationType: 'highlight', annotationColor: '#66ccff', autoMarkSelection: false });
  const source = path.join(temp, 'annotation-defaults-book.txt'); fs.writeFileSync(source, '第一章 旧书\n已保存正文\n第二章\n继续阅读');
  const book = await store.importUri(source);
  const location = 'epubcfi(/6/4!/4/2/1:8)';
  await store.saveProgress(book.id, location, 0.625, '第二章');
  await store.addBookmark(book.id, location, '第二章', 0.625, '已保存书签');
  await store.saveAnnotation({ id: 'old-annotation', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)',
    text: '原批注', chapter: '第一章', kind: 'highlight', color: '#ffd700', note: '原想法',
    createdAt: 1700000000000, updatedAt: 1700000001000, progress: 0.2 });
  const before = { book: await store.getBook(book.id), chapters: await store.getChapters(book.id),
    bookmarks: await store.getBookmarks(book.id), annotations: await store.getAnnotations(book.id) };
  const originalBytes = fs.readFileSync(book.path);
  const choice = { annotationType: 'underline', annotationColor: '#eB3bFf', autoMarkSelection: true,
    bookId: book.id, annotationId: 'current-draft', note: 'must not become a preference' };
  await store.saveAnnotationPreferences(choice); await store.flush();
  assert.equal(choice.annotationColor, '#eB3bFf', 'saving does not mutate caller data');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const [key, value] of Object.entries(prior)) assert.equal(saved[key], value, 'preserved old key: ' + key);
  assert.deepEqual({ annotationType: saved.annotationType, annotationColor: saved.annotationColor,
    autoMarkSelection: saved.autoMarkSelection }, { annotationType: 'underline', annotationColor: 'EB3BFF', autoMarkSelection: true });
  assert.equal(typeof saved.autoMarkSelection, 'boolean', 'canonical automatic preference is a raw boolean');
  assert.deepEqual(Object.keys(saved).sort(), [...Object.keys(prior), 'annotationType', 'annotationColor', 'autoMarkSelection'].sort(),
    'only three global canonical keys are added, never book IDs or draft fields');
  closeConnections(); store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.loadAnnotationPreferences(),
    { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true });
  assert.deepEqual(await store.loadSettings(), reading); assert.deepEqual(await store.loadShelfSettings(), shelf);
  assert.deepEqual(await store.loadNotesViewPreferences(), notesView);
  assert.deepEqual(await store.getBook(book.id), before.book); assert.deepEqual(await store.getChapters(book.id), before.chapters);
  assert.deepEqual(await store.getBookmarks(book.id), before.bookmarks); assert.deepEqual(await store.getAnnotations(book.id), before.annotations);
  assert.deepEqual(fs.readFileSync(book.path), originalBytes, 'changing defaults never modifies the book file');
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 5); }
  finally { raw.close(); }
});

test('canonical annotation preference fields fall back independently without parsing truthy or malformed disk values', async () => {
  const defaults = { annotationType: 'highlight', annotationColor: '#66ccff', autoMarkSelection: false };
  const cases = [
    ['old missing keys', {}, defaults],
    ['unrecognized values', { annotationType: 'bookmark', annotationColor: '#ffffff', autoMarkSelection: 'true' }, defaults],
    ['invalid type preserves color and automatic', { annotationType: 'Underline', annotationColor: 'FF0000', autoMarkSelection: true },
      { annotationType: 'highlight', annotationColor: '#ff0000', autoMarkSelection: true }],
    ['invalid color preserves type and automatic', { annotationType: 'underline', annotationColor: '66CCFF88', autoMarkSelection: true },
      { annotationType: 'underline', annotationColor: '#66ccff', autoMarkSelection: true }],
    ['string automatic is not enabled', { annotationType: 'underline', annotationColor: '00FF00', autoMarkSelection: 'true' },
      { annotationType: 'underline', annotationColor: '#00ff00', autoMarkSelection: false }],
    ['number automatic is not enabled', { annotationType: 'underline', annotationColor: 'FFD700', autoMarkSelection: 1 },
      { annotationType: 'underline', annotationColor: '#ffd700', autoMarkSelection: false }],
    ['non-string type and color', { annotationType: 42, annotationColor: ['FF0000'], autoMarkSelection: true },
      { annotationType: 'highlight', annotationColor: '#66ccff', autoMarkSelection: true }],
    ['nulls and objects', { annotationType: null, annotationColor: { value: 'FF0000' }, autoMarkSelection: {} }, defaults],
    ['JSON fragments remain strings', { annotationType: '"underline"', annotationColor: '"FFD700"', autoMarkSelection: '[true]' }, defaults],
    ['color-only legacy record', { annotationColor: 'EB3BFF' },
      { annotationType: 'highlight', annotationColor: '#eb3bff', autoMarkSelection: false }],
    ['type-only legacy record', { annotationType: 'underline' },
      { annotationType: 'underline', annotationColor: '#66ccff', autoMarkSelection: false }],
    ['automatic-only legacy record', { autoMarkSelection: true },
      { annotationType: 'highlight', annotationColor: '#66ccff', autoMarkSelection: true }],
    ['prefixed mixed case accepted on read', { annotationType: 'underline', annotationColor: ' #fFd700 ', autoMarkSelection: false },
      { annotationType: 'underline', annotationColor: '#ffd700', autoMarkSelection: false }],
    ['canonical raw values', { annotationType: 'underline', annotationColor: 'EB3BFF', autoMarkSelection: true },
      { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true }]
  ];
  const prior = { reading: JSON.stringify({ fontSize: 22, lineHeight: 2, theme: 'sepia', flow: 'paginated' }),
    shelf: JSON.stringify({ sort: 'progress', format: 'epub', status: 'finished', group: 'all' }),
    notesViewSortField: 'createdTime', notesViewSortDirection: 'desc', notesView: '{"unknown":"retained"}' };
  for (const [label, fields, expected] of cases) {
    const filesDir = path.join(temp, 'annotation-defaults-disk-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
    const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
    fs.writeFileSync(file, JSON.stringify({ ...prior, ...fields }));
    const original = fs.readFileSync(file, 'utf8');
    const store = new ReaderStore(); await store.init({ filesDir });
    assert.deepEqual(await store.loadAnnotationPreferences(), expected, label);
    assert.equal(fs.readFileSync(file, 'utf8'), original, 'loading never rewrites old preferences: ' + label);
    assert.equal((await store.loadSettings()).fontSize, 22); assert.equal((await store.loadShelfSettings()).sort, 'progress');
    assert.deepEqual(await store.loadNotesViewPreferences(), { sortField: 'createdTime', sortDirection: 'desc' });
    await store.saveAnnotationPreferences({ annotationType: 'future', annotationColor: '#ffffff', autoMarkSelection: 'true', bookId: 'ignored' });
    await store.flush();
    const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.deepEqual({ annotationType: saved.annotationType, annotationColor: saved.annotationColor,
      autoMarkSelection: saved.autoMarkSelection }, { annotationType: 'highlight', annotationColor: '66CCFF', autoMarkSelection: false });
    for (const [key, value] of Object.entries(prior)) assert.equal(saved[key], value, 'preserved old key: ' + key);
    assert.deepEqual(Object.keys(saved).sort(), [...Object.keys(prior), 'annotationType', 'annotationColor', 'autoMarkSelection'].sort());
  }
});

test('annotation preference writes capture all fields before queueing and three puts plus flush cannot be interleaved', async () => {
  const filesDir = path.join(temp, 'annotation-defaults-queue-app'); fs.mkdirSync(filesDir);
  const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
  let release; const gate = new Promise(resolve => { release = resolve; });
  const trace = []; let flushCalls = 0;
  const store = new ReaderStore();
  await store.init({ filesDir, preferencesTrace: trace,
    beforePreferenceFlush: async () => { if (++flushCalls === 1) await gate; } });
  const firstChoice = { annotationType: 'underline', annotationColor: 'eB3bFF', autoMarkSelection: true };
  let firstSettled = false; let readSettled = false; let secondSettled = false; let flushSettled = false;
  const first = store.saveAnnotationPreferences(firstChoice).then(() => { firstSettled = true; });
  firstChoice.annotationType = 'highlight'; firstChoice.annotationColor = '#ff0000'; firstChoice.autoMarkSelection = false;
  const read = store.loadAnnotationPreferences().then(value => { readSettled = true; return value; });
  const second = store.saveAnnotationPreferences({ annotationType: 'highlight', annotationColor: '#FfD700', autoMarkSelection: false })
    .then(() => { secondSettled = true; });
  const allFlushed = store.flush().then(() => { flushSettled = true; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(trace, [['put', 'annotationType'], ['put', 'annotationColor'], ['put', 'autoMarkSelection'], ['flush']],
      'later queued reads/writes do not pass the first flush');
    assert.equal(firstSettled, false); assert.equal(readSettled, false); assert.equal(secondSettled, false); assert.equal(flushSettled, false);
    assert.equal(fs.existsSync(file), false, 'gated preference flush has not written its snapshot to disk');
  } finally { release(); }
  await first;
  assert.deepEqual(await read, { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true },
    'all original values survive caller mutation and precede the later queued write');
  await second; await allFlushed;
  assert.equal(firstSettled, true); assert.equal(readSettled, true); assert.equal(secondSettled, true); assert.equal(flushSettled, true);
  assert.deepEqual(trace, [
    ['put', 'annotationType'], ['put', 'annotationColor'], ['put', 'autoMarkSelection'], ['flush'],
    ['get', 'annotationType'], ['get', 'annotationColor'], ['get', 'autoMarkSelection'],
    ['put', 'annotationType'], ['put', 'annotationColor'], ['put', 'autoMarkSelection'], ['flush'], ['flush']
  ], 'the three canonical puts remain together and explicit flush waits for earlier work');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(saved, { annotationType: 'highlight', annotationColor: 'FFD700', autoMarkSelection: false });
  assert.deepEqual(await store.loadAnnotationPreferences(),
    { annotationType: 'highlight', annotationColor: '#ffd700', autoMarkSelection: false });
});


test('global notes groups books by SQL count across annotations and bookmarks while excluding empty and removed books', async () => {
  const filesDir = path.join(temp, 'global-notes-counts-app'); fs.mkdirSync(filesDir);
  const store = new ReaderStore(); await store.init({ filesDir });
  const paths = [];
  const create = async (title) => {
    const source = path.join(temp, 'global-notes-' + (++fixtureNumber) + '.txt'); paths.push(source);
    fs.writeFileSync(source, '第一章 ' + title + '\n正文 ' + title); return store.importUri(source);
  };
  const many = await create('同名'); const sameTitle = await create('同名'); const one = await create('单条');
  const bookmarkOnly = await create('仅书签'); const empty = await create('空书');
  await store.updateMetadata(many.id, '同名', ''); await store.updateMetadata(sameTitle.id, '同名', '');
  await store.updateMetadata(one.id, '单条', ''); await store.updateMetadata(bookmarkOnly.id, '仅书签', ''); await store.updateMetadata(empty.id, '空书', '');
  await store.saveAnnotation({ id: 'many-a', bookId: many.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:2)', text: '一', chapter: '第一章', kind: 'highlight', color: '#66ccff', note: '', createdAt: 1, updatedAt: 1, progress: 0 });
  await store.saveAnnotation({ id: 'many-b', bookId: many.id, location: 'epubcfi(/6/2!/4/2,/1:3,/1:4)', text: '二', chapter: '第一章', kind: 'underline', color: '#ff0000', note: '', createdAt: 2, updatedAt: 2, progress: 0 });
  await store.addBookmark(many.id, 'epubcfi(/6/2!/4/2,/1:5,/1:6)', '第三', 0, '三');
  await store.saveAnnotation({ id: 'one-a', bookId: one.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:2)', text: '一', chapter: '第一章', kind: 'highlight', color: '#00ff00', note: '', createdAt: 3, updatedAt: 3, progress: 0 });
  await store.addBookmark(bookmarkOnly.id, 'epubcfi(/6/2!/4/2,/1:1,/1:2)', '书签', 0, '书签');
  await store.addBookmark(sameTitle.id, 'epubcfi(/6/2!/4/2,/1:3,/1:4)', '同名书签', 0, '同名书签');
  const summaries = await store.listNotesBooks();
  const tied = [one, bookmarkOnly, sameTitle].sort((left, right) => left.id < right.id ? -1 : left.id > right.id ? 1 : 0);
  assert.deepEqual(summaries.map(item => [item.book.id, item.numberOfNotes]), [[many.id, 3], ...tied.map(book => [book.id, 1])], 'count desc includes both note tables and local ties use IDs');
  assert.equal(summaries.filter(item => item.book.title === '同名').length, 2, 'same titles with notes remain separate cards');
  assert.equal(summaries.some(item => item.book.id === empty.id), false);
  await store.removeBook(one.id);
  assert.deepEqual((await store.listNotesBooks()).map(item => item.book.id), [many.id, ...tied.filter(book => book.id !== one.id).map(book => book.id)], 'hard-deleted books disappear from the current-books join');
});

test('loadNotesBook returns one book snapshot with annotations and bookmarks, without changing any stored data', async () => {
  const filesDir = path.join(temp, 'global-notes-single-app'); fs.mkdirSync(filesDir);
  const store = new ReaderStore(); await store.init({ filesDir });
  const source = path.join(temp, 'global-notes-single.txt'); fs.writeFileSync(source, '第一章\n正文');
  const book = await store.importUri(source);
  const annotation = { id: 'single-note', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '正文', chapter: '第一章', kind: 'highlight', color: '#ffd700', note: '想法', createdAt: 1700000000000, updatedAt: 1700000000001, progress: 0.4 };
  await store.saveAnnotation(annotation);
  const bookmark = await store.addBookmark(book.id, 'epubcfi(/6/4!/4/2,/1:1,/1:2)', '第二章', 0.7, '摘录');
  const before = { book: await store.getBook(book.id), annotations: await store.getAnnotations(book.id), bookmarks: await store.getBookmarks(book.id) };
  const loaded = await store.loadNotesBook(book.id);
  assert.deepEqual(loaded.book, before.book); assert.deepEqual(loaded.annotations, before.annotations); assert.deepEqual(loaded.bookmarks, before.bookmarks);
  assert.equal(loaded.annotations[0].id, annotation.id); assert.equal(loaded.bookmarks[0].id, bookmark.id);
  assert.deepEqual({ book: await store.getBook(book.id), annotations: await store.getAnnotations(book.id), bookmarks: await store.getBookmarks(book.id) }, before);
  await assert.rejects(store.loadNotesBook(''), /批注所属书籍无效/);
  await assert.rejects(store.loadNotesBook('bad id'), /批注所属书籍无效/);
  await assert.rejects(store.loadNotesBook('missing-book'), /这本书已从书架移除/);
});

test('global notes reads serialize behind writes and return committed records without changing database version', async () => {
  const filesDir = path.join(temp, 'global-notes-queue-app'); fs.mkdirSync(filesDir);
  const trace = []; const store = new ReaderStore(); await store.init({ filesDir, sqliteTrace: trace });
  const source = path.join(temp, 'global-notes-queue.txt'); fs.writeFileSync(source, '第一章\n正文');
  const book = await store.importUri(source); trace.length = 0;
  const annotation = { id: 'queued-note', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '正文', chapter: '第一章', kind: 'underline', color: '#eb3bff', note: '', createdAt: 5, updatedAt: 5, progress: 0 };
  const writing = store.saveAnnotation(annotation); const reading = store.listNotesBooks(); const single = store.loadNotesBook(book.id);
  await writing; const summaries = await reading; const loaded = await single;
  assert.deepEqual(summaries.map(item => [item.book.id, item.numberOfNotes]), [[book.id, 1]]);
  assert.equal(loaded.annotations.length, 1); assert.equal(loaded.annotations[0].id, annotation.id);
  assert.ok(trace.findIndex(item => item.type === 'executeSql' && item.sql.includes('INSERT INTO reading_annotations')) < trace.findIndex(item => item.type === 'querySql' && item.sql.includes('UNION ALL')));
  const check = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 5); }
  finally { check.close(); }
});

async function librarySearchFixture(label) {
  const filesDir = path.join(temp, 'library-search-' + label + '-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
  const trace = []; const store = new ReaderStore(); await store.init({ filesDir, sqliteTrace: trace });
  const createBook = async (title = 'Plain title', author = '') => {
    const source = path.join(temp, 'library-search-source-' + (++fixtureNumber) + '.txt');
    fs.writeFileSync(source, '第一章\n普通正文');
    const imported = await store.importUri(source); await store.updateMetadata(imported.id, title, author);
    return store.getBook(imported.id);
  };
  const addNote = async (book, id, fields = {}) => {
    const note = { id, bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: 'Plain excerpt', chapter: 'Plain chapter',
      kind: 'highlight', color: '#66ccff', note: '', createdAt: 100, updatedAt: 200, progress: 0.25, ...fields };
    await store.importAnnotations(book.id, [note]); return note;
  };
  return { filesDir, trace, store, createBook, addNote };
}

const libraryHitIds = result => result.noteGroups.flatMap(group => group.notes.map(note => note.id));

test('library search trims empty queries without scanning and caps trimmed query text at 256 units', async () => {
  const h = await librarySearchFixture('empty-budget');
  const long = 'x'.repeat(256); const book = await h.createBook(long + '-tail');
  await h.addNote(book, 'budget-note', { text: long + '-tail' }); h.trace.length = 0;
  assert.deepEqual(await h.store.searchLibrary(''), { books: [], noteGroups: [] });
  assert.deepEqual(await h.store.searchLibrary(' \n\t '), { books: [], noteGroups: [] });
  assert.equal(h.trace.length, 0, 'empty trimmed search performs no SQL scans');
  const result = await h.store.searchLibrary('  ' + long + 'unused-tail  ');
  assert.deepEqual(result.books.map(item => item.id), [book.id]); assert.deepEqual(libraryHitIds(result), ['budget-note']);
  assert.ok(h.trace.filter(item => item.type === 'querySql').every(item => item.args.every(value => value === '%' + long + '%')));
  assert.deepEqual(await h.store.searchLibrary('absent-text'), { books: [], noteGroups: [] });
});

test('library search books match only title or author with the documented local time ordering', async () => {
  const h = await librarySearchFixture('book-fields');
  const title = await h.createBook('Needle in title'); const author = await h.createBook('Other title', 'NEEDLE author');
  const recentImport = await h.createBook('Another needle title'); const older = await h.createBook('Old needle title');
  await h.addNote(title, 'unmatched-note', { text: 'Unrelated excerpt' });
  const raw = new DatabaseSync(safePrivatePath(path.join(h.filesDir, 'reader.db')));
  try {
    for (const [book, lastRead, created] of [[title, 50, 10], [author, 100, 1], [recentImport, 50, 30], [older, 0, 90]]) {
      raw.prepare('UPDATE books SET last_read_at = ?, created_at = ? WHERE id = ?').run(lastRead, created, book.id);
    }
  } finally { raw.close(); }
  h.trace.length = 0; const result = await h.store.searchLibrary('  nEeDlE \t');
  assert.deepEqual(result.books.map(item => item.id), [author.id, recentImport.id, title.id, older.id]);
  assert.deepEqual(result.noteGroups, [], 'a title/author hit never turns an unrelated note into a note hit');
  assert.equal(h.trace.filter(item => item.type === 'querySql').length, 2, 'one books and one notes query');
  assert.deepEqual(h.trace.filter(item => item.type === 'querySql').map(item => item.args), [['%nEeDlE%', '%nEeDlE%'], ['%nEeDlE%', '%nEeDlE%', '%nEeDlE%']]);
});

test('library search annotation text, thought and chapter match independently and retain original fields', async () => {
  const h = await librarySearchFixture('note-fields'); const book = await h.createBook();
  const text = await h.addNote(book, 'field-text', { text: 'TextToken excerpt', updatedAt: 300 });
  const thought = await h.addNote(book, 'field-thought', { text: 'Other excerpt', note: 'ThoughtToken idea', kind: 'underline', color: '#eb3bff', updatedAt: 200 });
  const chapter = await h.addNote(book, 'field-chapter', { text: 'Third excerpt', chapter: 'ChapterToken heading', updatedAt: 100 });
  for (const [query, expected] of [['texttoken', text], ['thoughttoken', thought], ['chaptertoken', chapter]]) {
    const result = await h.store.searchLibrary(query);
    assert.deepEqual(result.books, []); assert.equal(result.noteGroups.length, 1);
    assert.equal(result.noteGroups[0].book.id, book.id); assert.deepEqual(result.noteGroups[0].notes, [expected]);
  }
});

test('library search includes bookmarks by label and excerpt with explicit v4 projection', async () => {
  const h = await librarySearchFixture('bookmark-fields'); const book = await h.createBook();
  const bookmark = await h.store.addBookmark(book.id, 'epubcfi(/6/4!/4/2/1:5)', 'LabelToken chapter', 0.75, 'ExcerptToken line');
  const expected = { id: bookmark.id, bookId: book.id, location: bookmark.location, text: bookmark.excerpt, chapter: bookmark.label,
    kind: 'bookmark', color: '', note: '', createdAt: bookmark.createdAt, updatedAt: bookmark.createdAt, progress: bookmark.progress };
  for (const query of ['labeltoken', 'excerpttoken']) {
    const result = await h.store.searchLibrary(query); assert.deepEqual(result.books, []);
    assert.equal(result.noteGroups[0].book.id, book.id); assert.deepEqual(result.noteGroups[0].notes, [expected]);
  }
});

test('library search preserves descending hit-time group order and group-internal order across books', async () => {
  const h = await librarySearchFixture('group-order');
  const a = await h.createBook('Same title'); const b = await h.createBook('Same title'); const c = await h.createBook('Last title');
  await h.addNote(b, 'b-old', { text: 'OrderToken oldest', updatedAt: 100 });
  await h.addNote(a, 'a-new', { text: 'OrderToken newest', updatedAt: 900 });
  await h.addNote(b, 'b-new', { text: 'OrderToken middle', updatedAt: 700 });
  await h.addNote(a, 'a-old', { text: 'OrderToken older', updatedAt: 600 });
  await h.addNote(c, 'c-note', { text: 'OrderToken second', updatedAt: 800 });
  const result = await h.store.searchLibrary('OrderToken');
  assert.deepEqual(result.noteGroups.map(group => group.book.id), [a.id, c.id, b.id]);
  assert.deepEqual(result.noteGroups.map(group => group.notes.map(note => [note.id, note.updatedAt])),
    [[['a-new', 900], ['a-old', 600]], [['c-note', 800]], [['b-new', 700], ['b-old', 100]]]);
});

test('library search excludes hard-deleted books and orphaned note rows without changing deletion behavior', async () => {
  const h = await librarySearchFixture('deleted'); const live = await h.createBook('DeleteToken live'); const gone = await h.createBook('DeleteToken removed');
  await h.addNote(live, 'live-note', { text: 'DeleteToken live note' }); await h.addNote(gone, 'removed-note', { text: 'DeleteToken removed note' });
  await h.store.addBookmark(gone.id, 'epubcfi(/6/4!/4/2/1:7)', 'DeleteToken bookmark', 0.5, 'DeleteToken excerpt');
  await h.store.removeBook(gone.id);
  const raw = new DatabaseSync(safePrivatePath(path.join(h.filesDir, 'reader.db')));
  try {
    raw.exec('PRAGMA foreign_keys = OFF');
    raw.prepare('INSERT INTO bookmarks (id, book_id, location, label, excerpt, progress, created_at) VALUES (?,?,?,?,?,?,?)')
      .run('orphan-bookmark', 'missing-book', 'epubcfi(/6/8!/4/2/1:1)', 'DeleteToken orphan', '', 0, 999);
  } finally { raw.close(); }
  const result = await h.store.searchLibrary('DeleteToken');
  assert.deepEqual(result.books.map(book => book.id), [live.id]); assert.deepEqual(result.noteGroups.map(group => group.book.id), [live.id]);
  assert.deepEqual(libraryHitIds(result), ['live-note']);
});

test('library search binds quotes and preserves SQL LIKE percent and underscore wildcard semantics', async () => {
  const h = await librarySearchFixture('wildcards'); const book = await h.createBook('AlphaBeta volume');
  await h.addNote(book, 'wildcard-note', { text: 'AlphaBeta excerpt' });
  for (const query of ['%', '_', 'A_ph%']) {
    const result = await h.store.searchLibrary(query); assert.deepEqual(result.books.map(item => item.id), [book.id]);
    assert.deepEqual(libraryHitIds(result), ['wildcard-note']);
  }
  const quote = "' OR 1=1 --"; h.trace.length = 0;
  assert.deepEqual(await h.store.searchLibrary(quote), { books: [], noteGroups: [] });
  for (const operation of h.trace) {
    assert.equal(operation.sql.includes(quote), false); assert.ok(operation.args.every(value => value === '%' + quote + '%'));
  }
});

test('library search is read-only, preserves DB v4 and queued writes are visible before a subsequent search', async () => {
  const h = await librarySearchFixture('readonly-queue'); const book = await h.createBook();
  const annotation = { id: 'queued-search-note', bookId: book.id, location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: 'QueueToken excerpt',
    chapter: 'Chapter', kind: 'underline', color: '#ff0000', note: 'QueueToken thought', createdAt: 400, updatedAt: 400, progress: 0.4 };
  h.trace.length = 0; const writing = h.store.saveAnnotation(annotation); const searching = h.store.searchLibrary('QueueToken');
  await writing; const result = await searching; assert.deepEqual(libraryHitIds(result), [annotation.id]);
  const insert = h.trace.findIndex(item => item.type === 'executeSql' && item.sql.includes('INSERT INTO reading_annotations'));
  const scan = h.trace.findIndex(item => item.type === 'querySql' && item.sql.includes('WHERE title LIKE'));
  assert.ok(insert >= 0 && scan > insert, 'search queue runs after the pending write');
  const raw = new DatabaseSync(safePrivatePath(path.join(h.filesDir, 'reader.db')));
  const snapshot = () => {
    const tables = ['books', 'chapters', 'bookmarks', 'reading_annotations', 'reading_activity', 'shelf_groups', 'shelf_book_groups'];
    return tables.map(table => [table, raw.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()]);
  };
  try {
    const before = snapshot(); const fileBytes = fs.readFileSync(book.path); h.trace.length = 0;
    const first = await h.store.searchLibrary('QueueToken'); first.noteGroups[0].book.title = 'caller mutation'; first.noteGroups[0].notes[0].text = 'caller mutation';
    const second = await h.store.searchLibrary('QueueToken');
    assert.equal(second.noteGroups[0].book.title, book.title); assert.equal(second.noteGroups[0].notes[0].text, annotation.text);
    assert.deepEqual(snapshot(), before); assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 5);
    assert.deepEqual(fs.readFileSync(book.path), fileBytes); assert.ok(h.trace.every(item => item.type === 'querySql'));
  } finally { raw.close(); }
});


test('new book fingerprint uses every original byte before TXT decoding and survives reopen', async () => {
  const filesDir = path.join(temp, 'full-byte-md5-app'); fs.mkdirSync(filesDir);
  const source = path.join(temp, 'full-byte-md5.txt');
  const original = Buffer.from('\uFEFF第一章\r\n' + 'x'.repeat(70000) + '中文😀');
  fs.writeFileSync(source, original);
  let store = new ReaderStore(); await store.init({ filesDir });
  const book = await store.importUri(source);
  const expected = crypto.createHash('md5').update(original).digest('hex');
  assert.equal(book.fileMd5, expected);
  assert.notEqual(book.fileMd5, crypto.createHash('md5').update(original.subarray(0, 65536)).digest('hex'));
  assert.equal((await store.getBookWithFingerprint(book.id)).fileMd5, expected);
  await store.flush(); closeConnections(); store = new ReaderStore(); await store.init({ filesDir });
  assert.equal((await store.getBook(book.id)).fileMd5, expected);
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try { assert.equal(raw.prepare('SELECT file_md5 FROM books WHERE id=?').get(book.id).file_md5, expected); }
  finally { raw.close(); }
});

test('hash failure or invalid native digest leaves no imported row or private copy', async () => {
  for (const mode of ['error', 'invalid']) {
    const filesDir = path.join(temp, 'hash-failure-' + mode); fs.mkdirSync(filesDir);
    const source = path.join(temp, 'hash-failure-' + mode + '.txt'); fs.writeFileSync(source, '第一章\n正文');
    const store = new ReaderStore(); await store.init({ filesDir });
    try {
      if (mode === 'error') fileHashHooks.before = () => { throw new Error('native hash unavailable'); };
      else fileHashHooks.result = 'not-a-digest';
      await assert.rejects(store.importUri(source), /native hash unavailable|MD5 计算结果无效/);
    } finally { delete fileHashHooks.before; delete fileHashHooks.result; }
    assert.deepEqual(await store.listBooks(), []);
    assert.deepEqual(fs.readdirSync(path.join(filesDir, 'books')), []);
    assert.equal(fs.readFileSync(source, 'utf8'), '第一章\n正文', 'picker source is untouched');
  }
});

test('missing, resized, same-length changed, and mid-hash changed originals cannot replace an established identity', async () => {
  const filesDir = path.join(temp, 'hash-change-app'); fs.mkdirSync(filesDir);
  const source = path.join(temp, 'hash-change.txt'); fs.writeFileSync(source, '第一章\noriginal');
  const store = new ReaderStore(); await store.init({ filesDir }); const book = await store.importUri(source);
  const original = fs.readFileSync(book.path);
  fs.writeFileSync(safePrivatePath(book.path), Buffer.from(original).fill(0x78));
  await assert.rejects(store.getBookWithFingerprint(book.id), /已保存的 MD5 不一致/);
  assert.equal((await store.getBook(book.id)).fileMd5, book.fileMd5);
  fs.writeFileSync(safePrivatePath(book.path), original.subarray(1));
  await assert.rejects(store.getBookWithFingerprint(book.id), /大小已变化/);
  fs.writeFileSync(safePrivatePath(book.path), original);
  fileHashHooks.after = filename => fs.appendFileSync(safePrivatePath(filename), 'x');
  try { await assert.rejects(store.getBookWithFingerprint(book.id), /核验期间发生变化/); }
  finally { delete fileHashHooks.after; }
  fs.unlinkSync(safePrivatePath(book.path));
  await assert.rejects(store.getBookWithFingerprint(book.id));
  assert.equal((await store.getBook(book.id)).fileMd5, book.fileMd5);
});

async function v4IdentityFixture(label) {
  const filesDir = path.join(temp, label); fs.mkdirSync(filesDir);
  const source = path.join(temp, label + '.txt'); fs.writeFileSync(source, '第一章\n迁移原文');
  const store = new ReaderStore(); await store.init({ filesDir }); const book = await store.importUri(source);
  await store.saveProgress(book.id, 'epubcfi(/6/2!/4/2/1:2)', 0.7, '第一章');
  const mark = await store.addBookmark(book.id, book.location || 'epubcfi(/6/2!/4/2/1:1)', '旧书签', 0.4, '旧摘录');
  const annotation = await store.saveAnnotation({ id: 'old-identity-note', bookId: book.id, location: mark.location,
    text: '旧原文', chapter: '第一章', kind: 'highlight', color: '#66ccff', note: '旧想法', createdAt: 100, updatedAt: 100, progress: 0.4 });
  const group = await store.createShelfGroup('保留组'); await store.setBookShelfGroup(book.id, group.id);
  await store.saveReadingActivity({ batchId: 'identity-batch', sessionId: 'identity-session', date: '2026-12-11', durationMs: 1234, lastReadAt: 1796918400000 });
  await store.saveSettings({ fontSize: 25, lineHeight: 2, theme: 'dark', flow: 'scrolled' });
  const saved = await store.getBook(book.id); await store.flush(); closeConnections();
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  raw.exec('ALTER TABLE books DROP COLUMN file_md5; PRAGMA user_version = 4'); raw.close();
  return { filesDir, book, saved, mark, annotation, group };
}

test('v4 additive migration preserves every existing relation and backfills identity only on demand', async () => {
  const f = await v4IdentityFixture('identity-migration-v4');
  let store = new ReaderStore(); await store.init({ filesDir: f.filesDir });
  assert.deepEqual(await store.getBook(f.book.id), { ...f.saved, fileMd5: '' });
  assert.deepEqual(await store.getBookmarks(f.book.id), [f.mark]);
  assert.deepEqual(await store.getAnnotations(f.book.id), [f.annotation]);
  assert.deepEqual(await store.listShelfBookGroups(), [{ bookId: f.book.id, groupId: f.group.id }]);
  assert.deepEqual(await store.loadSettings(), { fontSize: 25, lineHeight: 2, theme: 'dark', flow: 'scrolled' });
  const before = await store.getBook(f.book.id);
  const verified = await store.getBookWithFingerprint(f.book.id);
  assert.deepEqual(verified, { ...before, fileMd5: f.book.fileMd5 });
  closeConnections(); store = new ReaderStore(); await store.init({ filesDir: f.filesDir });
  assert.equal((await store.getBook(f.book.id)).fileMd5, f.book.fileMd5);
  const raw = new DatabaseSync(safePrivatePath(path.join(f.filesDir, 'reader.db')));
  try {
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 5);
    assert.equal(raw.prepare('SELECT duration_ms FROM reading_activity').get().duration_ms, 1234);
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { raw.close(); }
});

test('failed v5 version update rolls back the new column and can retry without losing the v4 book', async () => {
  const f = await v4IdentityFixture('identity-migration-rollback');
  const store = new ReaderStore();
  await assert.rejects(store.init({ filesDir: f.filesDir, beforeVersion: value => { if (value === 5) throw new Error('injected migration failure'); } }), /injected migration failure/);
  const raw = new DatabaseSync(safePrivatePath(path.join(f.filesDir, 'reader.db')));
  try {
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 4);
    assert.equal(raw.prepare('PRAGMA table_info(books)').all().some(row => row.name === 'file_md5'), false);
    assert.equal(raw.prepare('SELECT note FROM reading_annotations').get().note, '旧想法');
    assert.equal(raw.prepare('SELECT location FROM books').get().location, f.saved.location);
  } finally { raw.close(); }
  await store.init({ filesDir: f.filesDir });
  assert.deepEqual(await store.getBook(f.book.id), { ...f.saved, fileMd5: '' });
});

after(() => {
  closeConnections();
  // Verify the resolved temporary root and the unique prefix before recursive cleanup.
  const absolute = path.resolve(temp);
  assert.equal(path.dirname(absolute), path.resolve(os.tmpdir()));
  assert.ok(path.basename(absolute).startsWith('harmony-reader-text-'));
  fs.rmSync(absolute, { recursive: true, force: true });
});
