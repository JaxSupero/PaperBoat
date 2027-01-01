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
  '@kit.ImageKit': { image: {} },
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
const { defaultReaderSettings, defaultReaderTypography, defaultReaderControls } = loadArkts(path.join(sourceRoot, 'model/ReaderModels.ets'));
const { normalizeSettings, normalizeTypography, normalizeControls } = loadArkts(path.join(sourceRoot, 'data/ReaderValidation.ets'));
const { ReaderStore } = loadArkts(path.join(sourceRoot, 'data/ReaderStore.ets'));
const { ReaderRuntime } = loadArkts(path.join(sourceRoot, 'data/ReaderRuntime.ets'));
const { parseAnxNotesJson, serializeAnxNotesJson } = loadArkts(path.join(sourceRoot, 'data/NoteTransfer.ets'));
const { prepareAnxNotesImport } = loadArkts(path.join(sourceRoot, 'data/NotesImport.ets'));
const { deriveNotesList, defaultNotesFilters, defaultNotesViewPreferences } = loadArkts(path.join(sourceRoot, 'data/NotesLibrary.ets'));
const { notesExportRecords, formatNotesJson } = loadArkts(path.join(sourceRoot, 'data/NotesExport.ets'));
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

test('typography defaults retain the original four reading settings and normalize invalid fields', () => {
  const defaults = {
    useBookStyles: false, paragraphSpacing: 0.65, letterSpacing: 0, wordSpacing: 0, fontWeight: 400, headingScale: 1, indent: 0,
    textAlign: 'justify', sideMargin: 8, topMargin: 24, bottomMargin: 24, maxColumnCount: 1,
    columnThreshold: 720, writingMode: 'auto', fontFamily: 'book', customFontId: ''
  };
  assert.deepEqual(defaultReaderSettings(), { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' });
  assert.deepEqual(defaultReaderTypography(), defaults);
  assert.deepEqual(Object.keys(normalizeSettings(defaultReaderSettings())).sort(), ['flow', 'fontSize', 'lineHeight', 'theme']);
  assert.deepEqual(normalizeTypography(null), defaults);
  assert.deepEqual(normalizeTypography([]), defaults);
  assert.deepEqual(normalizeTypography('bad'), defaults);
  assert.deepEqual(normalizeTypography({
    useBookStyles: 'true', paragraphSpacing: '2', letterSpacing: NaN, wordSpacing: '2', fontWeight: Infinity, headingScale: null,
    indent: [], textAlign: 'start', sideMargin: {}, topMargin: '24', bottomMargin: NaN, maxColumnCount: '2',
    columnThreshold: Infinity, writingMode: 'vertical-lr', fontFamily: 'comic'
  }), defaults, 'malformed values and numeric strings fall back field by field');
  assert.deepEqual(normalizeTypography({
    useBookStyles: true, paragraphSpacing: -5, letterSpacing: -5, wordSpacing: -5, fontWeight: 0, headingScale: 0,
    indent: -9, textAlign: 'left', sideMargin: -1, topMargin: -1, bottomMargin: 999,
    maxColumnCount: 0, columnThreshold: 100
  }), {
    useBookStyles: true, paragraphSpacing: 0, letterSpacing: -3, wordSpacing: -3, fontWeight: 100, headingScale: 0.5, indent: -0.5,
    textAlign: 'left', sideMargin: 0, topMargin: 0, bottomMargin: 200, maxColumnCount: 0,
    columnThreshold: 400, writingMode: 'auto', fontFamily: 'book', customFontId: ''
  }, 'lower bounds and negative indent normalization');
  assert.deepEqual(normalizeTypography({
    useBookStyles: false, paragraphSpacing: 9, letterSpacing: 9, wordSpacing: 9, fontWeight: 851, headingScale: 9,
    indent: 9, textAlign: 'center', sideMargin: 99, topMargin: 999, bottomMargin: 999,
    maxColumnCount: 2, columnThreshold: 9999, writingMode: 'vertical-rl', fontFamily: 'sans-serif'
  }), {
    useBookStyles: false, paragraphSpacing: 5, letterSpacing: 7, wordSpacing: 7, fontWeight: 900, headingScale: 2, indent: 8,
    textAlign: 'center', sideMargin: 20, topMargin: 200, bottomMargin: 200, maxColumnCount: 2,
    columnThreshold: 1200, writingMode: 'vertical-rl', fontFamily: 'sans-serif', customFontId: ''
  }, 'upper bounds and nearest hundred font weight');
  assert.equal(normalizeTypography({ ...defaults, fontWeight: 451 }).fontWeight, 500);
  assert.equal(normalizeTypography({ ...defaults, fontWeight: 449 }).fontWeight, 400);
  for (const count of [0, 1, 2]) assert.equal(normalizeTypography({ ...defaults, maxColumnCount: count }).maxColumnCount, count);
  assert.equal(normalizeTypography({ ...defaults, maxColumnCount: 3 }).maxColumnCount, 1);
  for (const field of ['paragraphSpacing', 'letterSpacing', 'wordSpacing', 'fontWeight', 'headingScale', 'indent', 'sideMargin',
    'topMargin', 'bottomMargin', 'maxColumnCount', 'columnThreshold']) {
    for (const invalid of [String(defaults[field]), NaN, Infinity, -Infinity, null, true, [], {}]) {
      const actual = normalizeTypography({ ...defaults, [field]: invalid });
      assert.deepEqual(actual, defaults, field + ' rejects malformed values without affecting the other fields');
    }
  }
  for (const textAlign of ['auto', 'left', 'center', 'right', 'justify']) {
    assert.equal(normalizeTypography({ ...defaults, textAlign }).textAlign, textAlign);
  }
  for (const writingMode of ['auto', 'horizontal-tb', 'vertical-rl']) {
    assert.equal(normalizeTypography({ ...defaults, writingMode }).writingMode, writingMode);
  }
  for (const fontFamily of ['book', 'system', 'serif', 'sans-serif']) {
    assert.equal(normalizeTypography({ ...defaults, fontFamily }).fontFamily, fontFamily);
  }
  for (const invalid of [undefined, null, false, true, 0, 1, 'bad', []]) {
    assert.deepEqual(normalizeTypography(invalid), defaults);
    assert.deepEqual(normalizeSettings(invalid), defaultReaderSettings());
  }
  const firstDefaults = defaultReaderTypography(); firstDefaults.sideMargin = 20;
  assert.deepEqual(defaultReaderTypography(), defaults, 'default typography objects are independent');
  assert.deepEqual(normalizeSettings({ fontSize: -1, lineHeight: 10, theme: 'bad', flow: 'bad' }),
    { fontSize: 14, lineHeight: 2.4, theme: 'paper', flow: 'paginated' }, 'old settings bounds remain unchanged');
});

test('controls validation normalizes nine whitelisted actions without changing legacy settings', () => {
  const defaults = defaultReaderControls();
  for (const invalid of [undefined, null, [], false, 'bad', 4]) assert.deepEqual(normalizeControls(invalid), defaults);
  for (const tapZones of [undefined, null, [], Array(8).fill('none'), Array(10).fill('none'), 'bad']) {
    assert.deepEqual(normalizeControls({ tapZones, keyboardEnabled: false }), { ...defaults, keyboardEnabled: false });
  }
  const input = { tapZones: ['prev', 'next', 'toolbar', 'toc', 'bookmarks', 'search', 'settings', 'none', 'bad'], keyboardEnabled: false };
  const safe = normalizeControls(input);
  assert.deepEqual(safe.tapZones, ['prev', 'next', 'toolbar', 'toc', 'bookmarks', 'search', 'settings', 'none', 'next']);
  assert.equal(safe.keyboardEnabled, false); input.tapZones[0] = 'none'; assert.equal(safe.tapZones[0], 'prev');
  assert.equal(normalizeControls({ ...safe, keyboardEnabled: 'false' }).keyboardEnabled, true);
  safe.tapZones[0] = 'none'; assert.deepEqual(defaultReaderControls(), defaults);
  for (const controls of [undefined, null, [], false, 'bad']) {
    assert.deepEqual(normalizeSettings({ ...defaultReaderSettings(), controls }), defaultReaderSettings());
  }
});

test('controls preferences survive real store restart together with CSS and typography', async () => {
  const filesDir = path.join(temp, 'controls-restart-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
  let store = new ReaderStore(); await store.init({ filesDir });
  const settings = { ...defaultReaderSettings(), theme: 'dark', typography: { ...defaultReaderTypography(), sideMargin: 12 },
    customCss: { enabled: true, text: 'p { color: red; }' },
    controls: { tapZones: ['toc', 'bookmarks', 'search', 'prev', 'toolbar', 'next', 'settings', 'none', 'next'], keyboardEnabled: false } };
  await store.saveSettings(settings); await store.flush(); closeConnections();
  store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.loadSettings(), settings);
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9); }
  finally { raw.close(); }
});

test('legacy and malformed nested typography preferences keep exactly the original four settings', async () => {
  const legacy = { fontSize: 22, lineHeight: 2, theme: 'sepia', flow: 'scrolled' };
  const malformed = ['bad', null, [], false, true, 0, 1];
  const cases = [['legacy missing field', legacy], ...malformed.map((value, index) =>
    ['malformed nested value ' + index, { ...legacy, typography: value }])];
  for (const [label, reading] of cases) {
    const filesDir = path.join(temp, 'typography-legacy-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
    const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
    fs.writeFileSync(file, JSON.stringify({ reading: JSON.stringify(reading) }));
    const original = fs.readFileSync(file, 'utf8');
    const store = new ReaderStore(); await store.init({ filesDir });
    const settings = await store.loadSettings();
    assert.deepEqual(settings, legacy, label);
    assert.deepEqual(Object.keys(settings).sort(), ['flow', 'fontSize', 'lineHeight', 'theme'], label + ' keys');
    assert.equal(fs.readFileSync(file, 'utf8'), original, label + ' is not rewritten while loading');
    const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
    try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9); }
    finally { raw.close(); }
    closeConnections();
  }
});

test('valid nested preference objects normalize independently and discard extra fields without rewriting disk on read', async () => {
  const legacy = { fontSize: 24, lineHeight: 1.9, theme: 'dark', flow: 'scrolled' };
  const cases = [
    ['empty object', {}, defaultReaderTypography()],
    ['malformed fields', { useBookStyles: 1, paragraphSpacing: '1.5', fontWeight: null, sideMargin: '8',
      textAlign: 'LEFT', writingMode: 'sideways', fontFamily: 'fantasy', externalUrl: 'ignored' }, defaultReaderTypography()],
    ['known fields among malformed values', { useBookStyles: true, letterSpacing: -99, fontWeight: 549,
      textAlign: 'right', topMargin: 250, maxColumnCount: 2, writingMode: 'horizontal-tb', fontFamily: 'system' },
      { ...defaultReaderTypography(), useBookStyles: true, letterSpacing: -3, fontWeight: 500,
        textAlign: 'right', topMargin: 200, maxColumnCount: 2, writingMode: 'horizontal-tb', fontFamily: 'system' }]
  ];
  for (const [label, typography, expected] of cases) {
    const filesDir = path.join(temp, 'typography-nested-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
    const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
    fs.writeFileSync(file, JSON.stringify({ reading: JSON.stringify({ ...legacy, typography }) }));
    const original = fs.readFileSync(file, 'utf8');
    const store = new ReaderStore(); await store.init({ filesDir });
    const loaded = await store.loadSettings();
    assert.deepEqual(loaded, { ...legacy, typography: expected }, label);
    assert.equal(fs.readFileSync(file, 'utf8'), original, 'loading never rewrites preferences: ' + label);
    loaded.typography.sideMargin = 19;
    assert.deepEqual(await store.loadSettings(), { ...legacy, typography: expected }, 'loaded values are independent: ' + label);
    closeConnections();
  }
});

test('nested typography is copied before queueing, survives restart, and leaves books, notes and progress intact', async () => {
  const filesDir = path.join(temp, 'typography-roundtrip-app'); fs.mkdirSync(filesDir);
  const source = path.join(temp, 'typography-roundtrip.txt'); fs.writeFileSync(source, '第一章 排版\n正文内容\n第二章 保留进度');
  const context = { filesDir };
  let store = new ReaderStore(); await store.init(context);
  const book = await store.importUri(source);
  const location = 'epubcfi(/6/4!/4/2/1:8)';
  await store.saveProgress(book.id, location, 0.625, '第二章');
  await store.addBookmark(book.id, location, '第二章', 0.625, '保留书签');
  await store.saveAnnotation({ id: 'typography-note', bookId: book.id,
    location: 'epubcfi(/6/2!/4/2,/1:1,/1:4)', text: '正文内容', chapter: '第一章', kind: 'highlight',
    color: '#ffd700', note: '保留想法', createdAt: 1700000000000, updatedAt: 1700000000001, progress: 0.2 });
  const originalReading = { fontSize: 24, lineHeight: 1.9, theme: 'dark', flow: 'scrolled' };
  await store.saveSettings(originalReading);
  await store.saveShelfSettings({ sort: 'title', format: 'txt', status: 'reading', group: 'all' });
  await store.saveNotesViewPreferences({ sortField: 'createdTime', sortDirection: 'desc' });
  await store.saveAnnotationPreferences({ annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true });
  await store.flush();
  const before = { book: await store.getBook(book.id), bookmarks: await store.getBookmarks(book.id),
    annotations: await store.getAnnotations(book.id), chapters: await store.getChapters(book.id) };
  const originalBytes = fs.readFileSync(book.path);
  const preferenceFile = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
  const priorPreferences = JSON.parse(fs.readFileSync(preferenceFile, 'utf8'));

  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let flushCalls = 0;
  context.beforePreferenceFlush = async () => { if (++flushCalls === 1) await gate; };
  const trace = []; context.preferencesTrace = trace;
  let blockerSettled = false; let queuedSettled = false; let readSettled = false;
  const blocker = store.saveSettings(originalReading).then(() => { blockerSettled = true; });
  const draft = { ...originalReading, typography: {
    useBookStyles: true, paragraphSpacing: 1.25, letterSpacing: 0.5, wordSpacing: 1, fontWeight: 550, headingScale: 1.2,
    indent: 2, textAlign: 'center', sideMargin: 8, topMargin: 30, bottomMargin: 32,
    maxColumnCount: 2, columnThreshold: 800, writingMode: 'vertical-rl', fontFamily: 'serif',
    customFontId: 'A0B1C2D3-1111-4222-8333-ABCDEF012345'
  } };
  const expected = { ...originalReading, typography: {
    useBookStyles: true, paragraphSpacing: 1.25, letterSpacing: 0.5, wordSpacing: 1, fontWeight: 600, headingScale: 1.2,
    indent: 2, textAlign: 'center', sideMargin: 8, topMargin: 30, bottomMargin: 32,
    maxColumnCount: 2, columnThreshold: 800, writingMode: 'vertical-rl', fontFamily: 'serif',
    customFontId: 'a0b1c2d3-1111-4222-8333-abcdef012345'
  } };
  const queued = store.saveSettings(draft).then(() => { queuedSettled = true; });
  draft.fontSize = 14;
  draft.typography.paragraphSpacing = 4.75;
  draft.typography.textAlign = 'left';
  draft.typography.customFontId = '';
  const read = store.loadSettings().then(value => { readSettled = true; return value; });
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(trace, [['put', 'reading'], ['flush']], 'later writes and reads wait for the blocking flush');
    assert.equal(blockerSettled, false); assert.equal(queuedSettled, false); assert.equal(readSettled, false);
  } finally { release(); }
  await Promise.all([blocker, queued]);
  assert.deepEqual(await read, expected, 'queued write and read use the captured independent nested copy');
  assert.equal(draft.fontSize, 14, 'saving leaves caller-owned settings untouched');
  assert.deepEqual(draft.typography, {
    useBookStyles: true, paragraphSpacing: 4.75, letterSpacing: 0.5, wordSpacing: 1, fontWeight: 550, headingScale: 1.2,
    indent: 2, textAlign: 'left', sideMargin: 8, topMargin: 30, bottomMargin: 32,
    maxColumnCount: 2, columnThreshold: 800, writingMode: 'vertical-rl', fontFamily: 'serif', customFontId: ''
  });
  const savedPreferences = JSON.parse(fs.readFileSync(preferenceFile, 'utf8'));
  for (const key of Object.keys(priorPreferences)) {
    if (key !== 'reading') assert.deepEqual(savedPreferences[key], priorPreferences[key], 'preserved preference: ' + key);
  }
  const savedReading = JSON.parse(savedPreferences.reading);
  assert.deepEqual(Object.keys(savedReading).sort(), ['flow', 'fontSize', 'lineHeight', 'theme', 'typography']);
  assert.deepEqual(Object.keys(savedReading.typography).sort(), Object.keys(defaultReaderTypography()).sort());
  assert.deepEqual({ fontSize: savedReading.fontSize, lineHeight: savedReading.lineHeight,
    theme: savedReading.theme, flow: savedReading.flow }, originalReading, 'adding typography keeps the original four settings');
  await store.flush(); closeConnections();
  store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual(await store.loadSettings(), expected);
  assert.deepEqual(await store.getBook(book.id), before.book);
  assert.deepEqual(await store.getBookmarks(book.id), before.bookmarks);
  assert.deepEqual(await store.getAnnotations(book.id), before.annotations);
  assert.deepEqual(await store.getChapters(book.id), before.chapters);
  assert.deepEqual(fs.readFileSync(book.path), originalBytes, '排版偏好不改写原书文件');
  assert.deepEqual(await store.loadShelfSettings(), { sort: 'title', format: 'txt', status: 'reading', group: 'all' });
  assert.deepEqual(await store.loadNotesViewPreferences(), { sortField: 'createdTime', sortDirection: 'desc' });
  assert.deepEqual(await store.loadAnnotationPreferences(),
    { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true });
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9); }
  finally { raw.close(); }
});

test('custom CSS preferences reject malformed payloads without rewriting legacy files on load', async () => {
  const legacy = { fontSize: 23, lineHeight: 1.9, theme: 'sepia', flow: 'scrolled' };
  const disabled = { enabled: false, text: '' };
  const boundary = '😀'.repeat(16384);
  assert.equal(boundary.length, 32768, 'the CSS size limit counts UTF-16 code units');
  const cases = [
    ['legacy missing field', legacy, legacy],
    ...[null, [], true, 1, 'p {}'].map((customCss, index) =>
      ['invalid nested object ' + index, { ...legacy, customCss }, legacy]),
    ['missing text', { ...legacy, customCss: { enabled: true } }, { ...legacy, customCss: disabled }],
    ['non-string text', { ...legacy, customCss: { enabled: true, text: 42 } }, { ...legacy, customCss: disabled }],
    ['NUL text', { ...legacy, customCss: { enabled: true, text: 'p { color: red; }\u0000' } }, { ...legacy, customCss: disabled }],
    ['over limit', { ...legacy, customCss: { enabled: true, text: boundary + 'x' } }, { ...legacy, customCss: disabled }],
    ['exact limit', { ...legacy, customCss: { enabled: true, text: boundary } },
      { ...legacy, customCss: { enabled: true, text: boundary } }],
    ['strict boolean and normalized newlines',
      { ...legacy, customCss: { enabled: 'true', text: 'p {}\r\nh1 {}\rdiv {}', future: 'ignored' } },
      { ...legacy, customCss: { enabled: false, text: 'p {}\nh1 {}\ndiv {}' } }],
    ['numeric truthy value', { ...legacy, customCss: { enabled: 1, text: 'p {}' } },
      { ...legacy, customCss: { enabled: false, text: 'p {}' } }]
  ];
  for (const [label, reading, expected] of cases) {
    const filesDir = path.join(temp, 'custom-css-load-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
    const file = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
    fs.writeFileSync(file, JSON.stringify({ reading: JSON.stringify(reading), futurePreference: 'preserve' }));
    const original = fs.readFileSync(file);
    const store = new ReaderStore(); await store.init({ filesDir });
    assert.deepEqual(await store.loadSettings(), expected, label);
    assert.deepEqual(fs.readFileSync(file), original, 'loading preserves exact preference bytes: ' + label);
    closeConnections();
  }
});

test('custom CSS is captured before queueing and survives real reopen beside typography, preferences and book progress', async () => {
  const filesDir = path.join(temp, 'custom-css-roundtrip-app'); fs.mkdirSync(filesDir);
  const source = path.join(temp, 'custom-css-roundtrip.txt'); fs.writeFileSync(source, '第一章 样式\n保留正文与阅读进度');
  const context = { filesDir };
  let store = new ReaderStore(); await store.init(context);
  const book = await store.importUri(source);
  await store.saveProgress(book.id, 'epubcfi(/6/2!/4/2/1:7)', 0.375, '第一章');
  const originalBook = await store.getBook(book.id);
  const originalBytes = fs.readFileSync(book.path);
  const reading = { fontSize: 25, lineHeight: 2, theme: 'dark', flow: 'scrolled',
    typography: { ...defaultReaderTypography(), useBookStyles: true, paragraphSpacing: 1.25, textAlign: 'left' } };
  const shelf = { sort: 'progress', format: 'txt', status: 'reading', group: 'all' };
  const notes = { sortField: 'createdTime', sortDirection: 'desc' };
  const annotations = { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true };
  await store.saveSettings(reading); await store.saveShelfSettings(shelf);
  await store.saveNotesViewPreferences(notes); await store.saveAnnotationPreferences(annotations); await store.flush();
  const preferenceFile = safePrivatePath(path.join(filesDir, 'reader_settings.json'));
  const preferencesBefore = JSON.parse(fs.readFileSync(preferenceFile, 'utf8'));
  const databaseFile = safePrivatePath(path.join(filesDir, 'reader.db'));
  const schema = () => {
    const raw = new DatabaseSync(databaseFile);
    try {
      assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9);
      return raw.prepare('SELECT type,name,sql FROM sqlite_master ORDER BY type,name').all();
    } finally { raw.close(); }
  };
  const schemaBefore = schema();
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  let flushCalls = 0;
  context.beforePreferenceFlush = async () => { if (++flushCalls === 1) await gate; };
  const blocker = store.saveSettings(reading);
  const draft = { ...reading, customCss: { enabled: false, text: 'p { text-indent: 2em; }\r\nh1 { color: green; }\r' } };
  const expected = { ...reading, customCss: { enabled: false, text: 'p { text-indent: 2em; }\nh1 { color: green; }\n' } };
  const queued = store.saveSettings(draft);
  draft.customCss.enabled = true; draft.customCss.text = 'body { display: none; }';
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(flushCalls, 1, 'the CSS write is still queued behind the first flush');
  } finally { release(); }
  await Promise.all([blocker, queued]);
  assert.deepEqual(await store.loadSettings(), expected, 'disabled CSS retains the captured, normalized text');
  const savedPreferences = JSON.parse(fs.readFileSync(preferenceFile, 'utf8'));
  for (const key of Object.keys(preferencesBefore)) {
    if (key !== 'reading') assert.deepEqual(savedPreferences[key], preferencesBefore[key], 'unrelated preference: ' + key);
  }
  assert.deepEqual(JSON.parse(savedPreferences.reading), expected, 'only the normalized CSS copy reaches disk');
  await store.flush(); closeConnections();
  store = new ReaderStore(); await store.init({ filesDir });
  const reopened = await store.loadSettings();
  assert.deepEqual(reopened, expected);
  reopened.customCss.enabled = true; reopened.customCss.text = 'changed after loading';
  assert.deepEqual(await store.loadSettings(), expected, 'loaded CSS objects do not alias stored preferences');
  assert.deepEqual(await store.loadShelfSettings(), shelf);
  assert.deepEqual(await store.loadNotesViewPreferences(), notes);
  assert.deepEqual(await store.loadAnnotationPreferences(), annotations);
  assert.deepEqual(await store.getBook(book.id), originalBook);
  assert.deepEqual(fs.readFileSync(book.path), originalBytes);
  assert.deepEqual(schema(), schemaBefore, 'CSS preferences leave the v9 database schema unchanged');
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

test('all shelf sort fields and both directions survive restart independently of the existing filters', async () => {
  const filesDir = path.join(temp, 'shelf-direction-restart');
  fs.mkdirSync(filesDir);
  for (const sort of ['author', 'title', 'recent', 'progress', 'imported']) {
    for (const direction of ['asc', 'desc']) {
      const store = new ReaderStore();
      await store.init({ filesDir });
      const saved = { sort, direction, format: 'epub', status: 'reading', group: 'favorites' };
      const draft = { ...saved };
      const writing = store.saveShelfSettings(draft);
      draft.direction = 'bad';
      await writing;
      closeConnections();
      const reopened = new ReaderStore();
      await reopened.init({ filesDir });
      assert.deepEqual(await reopened.loadShelfSettings(), saved);
      closeConnections();
    }
  }
});

test('shelf preference reads normalize legacy or corrupt disk values on a fresh store', async () => {
  const cases = [
    ['unknown fields', JSON.stringify({ sort: 'future', format: 'txt', status: 'reading' }), { sort: 'recent', format: 'txt', status: 'reading', group: 'all' }],
    ['missing fields', JSON.stringify({ sort: 'imported' }), { sort: 'imported', format: 'all', status: 'all', group: 'all' }],
    ['invalid direction', JSON.stringify({ sort: 'author', direction: 'future' }), { sort: 'author', format: 'all', status: 'all', group: 'all' }],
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
  try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9); }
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

async function dropGroupFixture(contextOptions = {}) {
  const filesDir = path.join(temp, 'drop-groups-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
  const context = { filesDir, sqliteTrace: [], ...contextOptions };
  const store = new ReaderStore(); await store.init(context);
  const books = [];
  for (let index = 0; index < 4; index++) {
    const source = path.join(filesDir, 'picked-' + index + '.txt');
    fs.writeFileSync(source, '第一章 拖放\n独立内容 ' + index);
    books.push(await store.importUri(source));
  }
  context.sqliteTrace.length = 0;
  return { filesDir, context, store, books };
}

test('dropping books creates one atomic group and preserves payload, notes, tags, progress and history across reopen', async () => {
  const h = await dropGroupFixture(); const [a, b] = h.books;
  const location = 'epubcfi(/6/4!/4/2/1:8)';
  await h.store.saveProgress(a.id, location, 0.625, '保留章节');
  await h.store.addBookmark(a.id, location, '书签', 0.625, '摘录');
  await h.store.saveAnnotation({ id: 'drop-note', bookId: a.id, location, text: '引用', chapter: '保留章节',
    kind: 'highlight', color: '#66ccff', note: '想法', createdAt: 1, updatedAt: 2, progress: 0.625 });
  await h.store.saveReadingActivity({ batchId: 'drop-batch', sessionId: 'drop-session', bookId: a.id,
    date: '2026-12-15', durationMs: 4321, lastReadAt: 12345 });
  const tag = await h.store.createBookTag('保留标签', '#123456'); await h.store.addBookTag(a.id, tag.id);
  await h.store.saveBookMetadata(a.id, '手改书名', '作者'); await h.store.setBookRating(a.id, 4.5);
  const raw = new DatabaseSync(safePrivatePath(path.join(h.filesDir, 'reader.db')));
  const tables = ['books', 'chapters', 'bookmarks', 'reading_annotations', 'reading_activity', 'book_tags', 'book_tag_links', 'book_details'];
  const snapshot = () => Object.fromEntries(tables.map(table => [table, raw.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()]));
  try {
    const before = snapshot(); const payload = fs.readFileSync(a.path);
    h.context.sqliteTrace.length = 0;
    const group = await h.store.dropBookOntoBook(a.id, b.id);
    assert.equal(group.name, '未命名分组'); assert.ok(group.id); assert.ok(group.createdAt > 0);
    assert.deepEqual(h.context.sqliteTrace.filter(item => ['beginTransaction', 'commit', 'rollBack'].includes(item.type)).map(item => item.type),
      ['beginTransaction', 'commit']);
    assert.deepEqual(await h.store.listShelfGroups(), [group]);
    const expected = [a, b].map(book => ({ bookId: book.id, groupId: group.id })).sort((x, y) => x.bookId.localeCompare(y.bookId));
    assert.deepEqual(await h.store.listShelfBookGroups(), expected);
    assert.deepEqual(snapshot(), before); assert.deepEqual(fs.readFileSync(a.path), payload);
    await h.store.flush(); closeConnections();
    const reopened = new ReaderStore(); await reopened.init({ filesDir: h.filesDir });
    assert.deepEqual(await reopened.listShelfGroups(), [group]);
    assert.deepEqual(await reopened.listShelfBookGroups(), expected);
    assert.deepEqual(snapshot(), before); assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9);
  } finally { raw.close(); }
});

test('dropping into a one-book group moves only the source and same-group drops issue no membership writes', async () => {
  const h = await dropGroupFixture(); const [a, b, c] = h.books;
  const old = await h.store.createShelfGroup('旧组'); const target = await h.store.createShelfGroup('目标组');
  await h.store.setBookShelfGroup(a.id, old.id); await h.store.setBookShelfGroup(c.id, old.id);
  await h.store.setBookShelfGroup(b.id, target.id);
  assert.deepEqual(await h.store.dropBookOntoBook(a.id, b.id), target);
  const expected = [a, b].map(book => ({ bookId: book.id, groupId: target.id }))
    .concat({ bookId: c.id, groupId: old.id }).sort((x, y) => x.bookId.localeCompare(y.bookId));
  assert.deepEqual(await h.store.listShelfBookGroups(), expected);
  assert.equal((await h.store.listShelfGroups()).length, 2);
  const raw = new DatabaseSync(safePrivatePath(path.join(h.filesDir, 'reader.db')));
  try {
    raw.exec("CREATE TRIGGER no_reinsert BEFORE INSERT ON shelf_book_groups BEGIN SELECT RAISE(ABORT, 'unexpected insert'); END");
    raw.exec("CREATE TRIGGER no_rewrite BEFORE UPDATE ON shelf_book_groups BEGIN SELECT RAISE(ABORT, 'unexpected update'); END");
    raw.exec("CREATE TRIGGER no_delete BEFORE DELETE ON shelf_book_groups BEGIN SELECT RAISE(ABORT, 'unexpected delete'); END");
    assert.deepEqual(await h.store.dropBookOntoBook(a.id, b.id), target);
    assert.deepEqual(await h.store.listShelfBookGroups(), expected);
  } finally { raw.close(); }
});

test('book drops reject invalid, identical and absent books without changing groups and the queue remains usable', async () => {
  const h = await dropGroupFixture(); const [a, b] = h.books;
  for (const id of ['', '../bad', 'x'.repeat(81), 'bad id']) {
    await assert.rejects(h.store.dropBookOntoBook(id, b.id), /^Error: 书籍标识无效$/);
    await assert.rejects(h.store.dropBookOntoBook(a.id, id), /^Error: 书籍标识无效$/);
  }
  await assert.rejects(h.store.dropBookOntoBook(a.id, a.id), /^Error: 不能将书籍拖到自身$/);
  await assert.rejects(h.store.dropBookOntoBook('missing-book', b.id), /^Error: 这本书已从书架移除$/);
  await assert.rejects(h.store.dropBookOntoBook(a.id, 'missing-book'), /^Error: 这本书已从书架移除$/);
  assert.deepEqual(await h.store.listShelfGroups(), []); assert.deepEqual(await h.store.listShelfBookGroups(), []);
  assert.equal((await h.store.dropBookOntoBook(a.id, b.id)).name, '未命名分组');
});

test('real SQLite trigger failures roll back group creation, both memberships and moves while hiding SQL details', async () => {
  for (const stage of ['group', 'target', 'source-new', 'source-move']) {
    const h = await dropGroupFixture(); const [a, b, c] = h.books;
    const old = await h.store.createShelfGroup('原组');
    await h.store.setBookShelfGroup(a.id, old.id); await h.store.setBookShelfGroup(c.id, old.id);
    if (stage === 'source-move') {
      const target = await h.store.createShelfGroup('既有目标'); await h.store.setBookShelfGroup(b.id, target.id);
    }
    const groups = await h.store.listShelfGroups(); const assignments = await h.store.listShelfBookGroups();
    const raw = new DatabaseSync(safePrivatePath(path.join(h.filesDir, 'reader.db')));
    try {
      const trigger = stage === 'group' ? 'BEFORE INSERT ON shelf_groups' : stage === 'source-move' ?
        "BEFORE UPDATE ON shelf_book_groups WHEN NEW.book_id = '" + a.id + "'" :
        "BEFORE INSERT ON shelf_book_groups WHEN NEW.book_id = '" + (stage === 'target' ? b.id : a.id) + "'";
      raw.exec("CREATE TRIGGER fail_drop " + trigger + " BEGIN SELECT RAISE(ABORT, 'private SQL detail'); END");
      await assert.rejects(h.store.dropBookOntoBook(a.id, b.id), /^Error: 无法保存书籍分组，请稍后重试$/);
      assert.deepEqual(await h.store.listShelfGroups(), groups, stage + ' restores groups');
      assert.deepEqual(await h.store.listShelfBookGroups(), assignments, stage + ' restores both memberships');
      assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
      raw.exec('DROP TRIGGER fail_drop');
      await h.store.dropBookOntoBook(a.id, b.id);
      assert.equal((await h.store.listShelfBookGroups()).find(item => item.bookId === a.id).groupId,
        (await h.store.listShelfBookGroups()).find(item => item.bookId === b.id).groupId);
    } finally { raw.close(); }
  }
});

test('concurrent book drops serialize before checking target membership and create only one group', async () => {
  const h = await dropGroupFixture(); const [a, b, c] = h.books;
  let release; const gate = new Promise(resolve => { release = resolve; });
  let entered; const firstInsert = new Promise(resolve => { entered = resolve; });
  h.context.beforeSql = async sql => {
    if (sql.startsWith('INSERT INTO shelf_groups ')) { entered(); await gate; }
  };
  const first = h.store.dropBookOntoBook(a.id, b.id); await firstInsert;
  const second = h.store.dropBookOntoBook(c.id, b.id);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(h.context.sqliteTrace.filter(item => item.type === 'beginTransaction').length, 1);
  release(); const results = await Promise.all([first, second]);
  assert.deepEqual(results[0], results[1]); assert.equal((await h.store.listShelfGroups()).length, 1);
  assert.equal((await h.store.listShelfBookGroups()).length, 3);
  assert.deepEqual(h.context.sqliteTrace.filter(item => ['beginTransaction', 'commit', 'rollBack'].includes(item.type)).map(item => item.type),
    ['beginTransaction', 'commit', 'beginTransaction', 'commit']);
});

test('book drops choose a free default name and enforce 100 groups only when creating a group', async () => {
  const h = await dropGroupFixture(); const [a, b, c, d] = h.books;
  const first = await h.store.createShelfGroup('未命名分组'); await h.store.createShelfGroup('未命名分组 2');
  const generated = await h.store.dropBookOntoBook(a.id, b.id); assert.equal(generated.name, '未命名分组 3');
  await h.store.setBookShelfGroup(c.id, first.id);
  await Promise.all(Array.from({ length: 97 }, (_, index) => h.store.createShelfGroup('填充 ' + index)));
  const before = await h.store.listShelfBookGroups(); assert.equal((await h.store.listShelfGroups()).length, 100);
  await assert.rejects(h.store.dropBookOntoBook(a.id, d.id), /^Error: 最多可创建 100 个分组$/);
  assert.deepEqual(await h.store.listShelfBookGroups(), before);
  assert.deepEqual(await h.store.dropBookOntoBook(d.id, c.id), first, 'a one-book group accepts another book at the limit');
  assert.deepEqual(await h.store.dropBookOntoBook(a.id, c.id), first, 'an existing source membership can move at the limit');
  assert.equal((await h.store.listShelfGroups()).length, 100);
  await h.store.deleteShelfGroup(first.id);
  await h.store.setBookShelfGroup(d.id, '');
  assert.equal((await h.store.dropBookOntoBook(a.id, d.id)).name, '未命名分组', 'a released base name is reused');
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
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, 9);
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
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, 9);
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
  try { assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9); }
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
    fs.writeFileSync(source, '第一章 ' + title + '\n正文 ' + title + ' ' + fixtureNumber.toString()); return store.importUri(source);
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
  try { assert.equal(check.prepare('PRAGMA user_version').get().user_version, 9); }
  finally { check.close(); }
});

async function librarySearchFixture(label) {
  const filesDir = path.join(temp, 'library-search-' + label + '-' + (++fixtureNumber)); fs.mkdirSync(filesDir);
  const trace = []; const store = new ReaderStore(); await store.init({ filesDir, sqliteTrace: trace });
  const createBook = async (title = 'Plain title', author = '') => {
    const source = path.join(temp, 'library-search-source-' + (++fixtureNumber) + '.txt');
    fs.writeFileSync(source, '第一章\n普通正文 ' + fixtureNumber.toString());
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
    assert.deepEqual(snapshot(), before); assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9);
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
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9);
    assert.equal(raw.prepare('SELECT duration_ms FROM reading_activity').get().duration_ms, 1234);
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { raw.close(); }
});

test('failed v5 version update rolls back the new column and can retry without losing the v4 book', async () => {
  const f = await v4IdentityFixture('identity-migration-rollback');
  const store = new ReaderStore();
  await assert.rejects(store.init({ filesDir: f.filesDir, beforeVersion: value => { if (value === 9) throw new Error('injected migration failure'); } }), /injected migration failure/);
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

test('mixed Anx highlight, underline and bookmarks export, re-import and preserve every field across SQLite reopen', async () => {
  const filesDir = path.join(temp, 'mixed-notes-roundtrip-app'); fs.mkdirSync(filesDir);
  const source = path.join(temp, 'mixed-notes-roundtrip-source.txt'); fs.writeFileSync(source, '第一章\n混合笔记原文');
  const targetSource = path.join(temp, 'mixed-notes-roundtrip-target.txt'); fs.writeFileSync(targetSource, '另一份真实文件\n目标书');
  let store = new ReaderStore(); await store.init({ filesDir });
  const book = await store.importUri(source);
  const targetBook = await store.importUri(targetSource);
  const longExcerpt = '长摘录😀中文'.repeat(1200);
  const longThought = '书签想法'.repeat(1200);
  const sourcePayload = {
    version: 1,
    book: { fileMd5: book.fileMd5, title: book.title, author: '', fileSize: book.size, fileName: 'mixed-notes-roundtrip-source.txt' },
    notes: [
      { cfi: 'epubcfi(/6/2!/4/2,/1:1,/1:5)', chapter: '第一章', type: 'highlight', color: '66ccff',
        content: '高亮原文', readerNote: '高亮想法', createTime: '1970-01-01T00:00:00.000Z',
        updateTime: '1970-01-01T00:00:00.001Z' },
      { cfi: 'epubcfi(/6/2!/4/2,/1:1,/1:5)', chapter: '第一章', type: 'underline', color: 'ff0000',
        content: '下划线原文', readerNote: '', createTime: '2024-01-02T03:04:05.006Z',
        updateTime: '2024-01-02T03:04:06.007Z' },
      { cfi: 'epubcfi(/6/2!/4/2,/1:1,/1:5)', chapter: '书签标签', type: 'bookmark', color: '0.625',
        content: longExcerpt, readerNote: longThought, createTime: '2023-05-06T07:08:09.010Z',
        updateTime: '2025-06-07T08:09:10.011Z' },
      { cfi: 'epubcfi(/6/2!/4/2,/1:11,/1:12)', chapter: '', type: 'bookmark', color: '0',
        content: '', readerNote: '', createTime: '1970-01-01T00:00:00.000Z', updateTime: '1970-01-01T00:00:00.000Z' }
    ]
  };
  const parsedSource = parseAnxNotesJson(serializeAnxNotesJson(sourcePayload));
  const preparedSource = prepareAnxNotesImport(parsedSource, book.id);
  const firstImport = await store.importNotes(book.id, preparedSource.annotations, preparedSource.bookmarks);
  assert.equal(firstImport.annotations.length, 2);
  assert.equal(firstImport.bookmarks.length, 2);
  assert.equal(firstImport.skippedDuplicates, 0);
  assert.equal(firstImport.skippedConflicts, 0);
  const storedBefore = await store.loadNotesBook(book.id);
  assert.equal(storedBefore.annotations.find(item => item.text === '高亮原文')?.createdAt, 0,
    'epoch-zero annotation creation time survives SQLite');
  assert.equal(storedBefore.bookmarks.find(item => item.excerpt === '')?.createdAt, 0);
  assert.equal(storedBefore.bookmarks.find(item => item.excerpt === '')?.updatedAt, 0, 'epoch-zero update time is not replaced by createdAt or now');
  assert.equal(storedBefore.bookmarks.find(item => item.excerpt === longExcerpt)?.excerpt, longExcerpt);
  assert.equal(storedBefore.bookmarks.find(item => item.excerpt === longExcerpt)?.note, longThought);

  const exportedItems = deriveNotesList(storedBefore.annotations, storedBefore.bookmarks, book.id,
    defaultNotesFilters(), defaultNotesViewPreferences());
  const exportedJson = formatNotesJson(storedBefore.book, notesExportRecords(exportedItems));
  const reparsed = parseAnxNotesJson(exportedJson);
  assert.deepEqual(reparsed.notes.map(item => item.type).sort(), ['bookmark', 'bookmark', 'highlight', 'underline']);
  const preparedTarget = prepareAnxNotesImport(reparsed, targetBook.id);
  const secondImport = await store.importNotes(targetBook.id, preparedTarget.annotations, preparedTarget.bookmarks);
  assert.equal(secondImport.annotations.length, 2);
  assert.equal(secondImport.bookmarks.length, 2);
  assert.equal(secondImport.skippedDuplicates, 0);
  assert.equal(secondImport.skippedConflicts, 0);
  const targetBeforeRestart = await store.loadNotesBook(targetBook.id);
  assert.equal(targetBeforeRestart.annotations.some(item => item.kind === 'highlight'), true);
  assert.equal(targetBeforeRestart.annotations.some(item => item.kind === 'underline'), true);
  assert.equal(targetBeforeRestart.bookmarks.some(item => item.location === targetBeforeRestart.annotations[0].location), true,
    'bookmark and annotation may coexist at the same CFI in separate tables');
  assert.equal(targetBeforeRestart.annotations.find(item => item.text === '高亮原文')?.createdAt, 0,
    'export and re-import retain target highlight epoch creation time');
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === '')?.createdAt, 0);
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === '')?.updatedAt, 0,
    'export and re-import retain target empty-bookmark epoch update time');
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.progress, 0.625);
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.createdAt,
    Date.parse('2023-05-06T07:08:09.010Z'));
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.updatedAt,
    Date.parse('2025-06-07T08:09:10.011Z'));
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.label, '书签标签');
  assert.equal(targetBeforeRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.note, longThought);
  assert.equal(targetBeforeRestart.annotations.find(item => item.text === '下划线原文')?.color, '#ff0000');
  assert.equal(targetBeforeRestart.annotations.find(item => item.text === '下划线原文')?.createdAt,
    Date.parse('2024-01-02T03:04:05.006Z'));
  assert.equal(targetBeforeRestart.annotations.find(item => item.text === '下划线原文')?.updatedAt,
    Date.parse('2024-01-02T03:04:06.007Z'));
  const comparableAnnotations = (items) => items.map(item => ({ location: item.location, text: item.text,
    chapter: item.chapter, kind: item.kind, color: item.color, note: item.note, createdAt: item.createdAt,
    updatedAt: item.updatedAt, progress: item.progress })).sort((left, right) =>
      (left.kind + left.location + left.text).localeCompare(right.kind + right.location + right.text));
  const comparableBookmarks = (items) => items.map(item => ({ location: item.location, label: item.label,
    excerpt: item.excerpt, note: item.note, progress: item.progress, createdAt: item.createdAt,
    updatedAt: item.updatedAt })).sort((left, right) => (left.location + left.excerpt).localeCompare(right.location + right.excerpt));
  assert.deepEqual(comparableAnnotations(targetBeforeRestart.annotations), comparableAnnotations(storedBefore.annotations),
    'target annotations retain every exported field apart from generated ID and destination book ID');
  assert.deepEqual(comparableBookmarks(targetBeforeRestart.bookmarks), comparableBookmarks(storedBefore.bookmarks),
    'target bookmarks retain every exported field apart from generated ID and destination book ID');
  await store.flush(); closeConnections(); store = new ReaderStore(); await store.init({ filesDir });
  const sourceAfterRestart = await store.loadNotesBook(book.id);
  const targetAfterRestart = await store.loadNotesBook(targetBook.id);
  assert.deepEqual(sourceAfterRestart.annotations, storedBefore.annotations);
  assert.deepEqual(sourceAfterRestart.bookmarks, storedBefore.bookmarks);
  assert.deepEqual(targetAfterRestart.annotations, targetBeforeRestart.annotations);
  assert.deepEqual(targetAfterRestart.bookmarks, targetBeforeRestart.bookmarks);
  assert.equal(targetAfterRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.excerpt.length, longExcerpt.length);
  assert.equal(targetAfterRestart.bookmarks.find(item => item.excerpt === longExcerpt)?.note.length, longThought.length);
});

test('mixed import distinguishes duplicates from bookmark conflicts, validates suffix before writes, and rolls back annotation prefix', async () => {
  const filesDir = path.join(temp, 'mixed-notes-atomic-app'); fs.mkdirSync(filesDir);
  const sqliteTrace = [];
  const store = new ReaderStore(); await store.init({ filesDir, sqliteTrace });
  const source = path.join(temp, 'mixed-notes-atomic-source.txt'); fs.writeFileSync(source, '第一章\n跨类型与冲突');
  const book = await store.importUri(source);
  const sharedCfi = 'epubcfi(/6/2!/4/2,/1:1,/1:5)';
  const firstAnnotation = { id: 'mixed-existing-annotation', bookId: book.id, location: sharedCfi, text: '共享CFI正文',
    chapter: '第一章', kind: 'highlight', color: '#66ccff', note: '批注想法', createdAt: 100, updatedAt: 101, progress: 0.2 };
  const firstBookmark = { id: 'mixed-existing-bookmark', bookId: book.id, location: sharedCfi, label: '共享CFI书签',
    excerpt: '书签摘录', note: 'bookmark-thought-search-token', progress: 0.2, createdAt: 200, updatedAt: 201 };
  const initial = await store.importNotes(book.id, [firstAnnotation], [firstBookmark]);
  assert.equal(initial.annotations.length, 1);
  assert.equal(initial.bookmarks.length, 1);
  assert.equal((await store.getAnnotations(book.id)).length, 1);
  assert.equal((await store.getBookmarks(book.id)).length, 1);

  const validAnnotation = { ...firstAnnotation, id: 'must-not-write-prefix', location: 'epubcfi(/6/2!/4/2,/1:6,/1:9)', text: '必须整体拒绝' };
  const invalidBookmark = { ...firstBookmark, id: 'invalid-suffix', location: 'epubcfi(/6/2!/4/2,/1:10,/1:14)', note: '想法'.repeat(5001) };
  sqliteTrace.length = 0;
  await assert.rejects(store.importNotes(book.id, [validAnnotation], [invalidBookmark]), /书签想法过长/);
  assert.deepEqual(sqliteTrace, [], 'invalid bookmark suffix is refused before database queries or writes');
  assert.equal((await store.getAnnotations(book.id)).length, 1);

  const incomingAnnotation = { ...firstAnnotation, id: 'mixed-new-annotation', location: 'epubcfi(/6/2!/4/2,/1:15,/1:19)', text: '新批注' };
  const newBookmark = { ...firstBookmark, id: 'mixed-new-bookmark', location: 'epubcfi(/6/2!/4/2,/1:20,/1:24)', label: '新增书签' };
  const counts = await store.importNotes(book.id,
    [ { ...firstAnnotation, id: 'same-existing-note' }, incomingAnnotation, { ...incomingAnnotation, id: 'same-batch-note' } ],
    [ { ...firstBookmark, id: 'same-existing-bookmark-copy' }, { ...firstBookmark, id: 'conflicting-bookmark', note: 'conflicting thought' },
      newBookmark, { ...newBookmark, id: 'same-batch-bookmark-copy' } ]);
  assert.deepEqual(counts.annotations.map(item => item.id), [incomingAnnotation.id]);
  assert.deepEqual(counts.bookmarks.map(item => item.id), [newBookmark.id]);
  assert.equal(counts.skippedDuplicates, 4, 'existing and within-batch duplicate identities are counted');
  assert.equal(counts.skippedConflicts, 1, 'same bookmark CFI with different content is preserved and counted as conflict');
  const unchangedBookmark = (await store.getBookmarks(book.id)).find(item => item.id === firstBookmark.id);
  assert.deepEqual(unchangedBookmark, firstBookmark, 'a conflicting bookmark never overwrites the existing fields or ID');
  const search = await store.searchLibrary('bookmark-thought-search-token');
  assert.equal(search.noteGroups.flatMap(group => group.notes).some(item => item.kind === 'bookmark' &&
    item.note === firstBookmark.note && item.location === sharedCfi), true, 'bookmark thoughts participate in library search');

  const rollbackAnnotation = { ...incomingAnnotation, id: 'mixed-rollback-prefix', location: 'epubcfi(/6/2!/4/2,/1:30,/1:34)' };
  const rollbackBookmark = { ...newBookmark, id: 'mixed-injected-bookmark-failure', location: 'epubcfi(/6/2!/4/2,/1:35,/1:39)' };
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    raw.exec("CREATE TRIGGER fail_mixed_bookmark BEFORE INSERT ON bookmarks WHEN NEW.id='mixed-injected-bookmark-failure' BEGIN SELECT RAISE(ABORT, 'secret bookmark SQL detail'); END");
    sqliteTrace.length = 0;
    await assert.rejects(store.importNotes(book.id, [rollbackAnnotation], [rollbackBookmark]), error => {
      assert.equal(error.message, '笔记导入失败，未写入任何批注或书签，请重试');
      assert.ok(!error.message.includes('secret bookmark SQL detail'));
      return true;
    });
    const writes = sqliteTrace.filter(item => item.type === 'executeSql' && /INSERT INTO (reading_annotations|bookmarks)/.test(item.sql));
    assert.deepEqual(writes.map(item => item.args[0]), [rollbackAnnotation.id, rollbackBookmark.id],
      'SQLite accepts annotation prefix before injected bookmark failure');
    assert.deepEqual(sqliteTrace.filter(item => ['beginTransaction', 'commit', 'rollBack'].includes(item.type))
      .map(item => item.type), ['beginTransaction', 'rollBack']);
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM reading_annotations WHERE id=?').get(rollbackAnnotation.id).n, 0,
      'independent SQLite connection confirms annotation prefix rollback');
    assert.equal(raw.prepare('SELECT COUNT(*) AS n FROM bookmarks WHERE id=?').get(rollbackBookmark.id).n, 0);
    raw.exec('DROP TRIGGER fail_mixed_bookmark');
  } finally { raw.close(); }
  const retried = await store.importNotes(book.id, [rollbackAnnotation], [rollbackBookmark]);
  assert.equal(retried.annotations.length, 1);
  assert.equal(retried.bookmarks.length, 1, 'queue and mixed transaction recover after rollback');
});

async function v5BookmarkMigrationFixture(label) {
  const filesDir = path.join(temp, label + '-app'); fs.mkdirSync(filesDir);
  const source = path.join(temp, label + '.txt'); fs.writeFileSync(source, '第一章\nv5旧书签');
  const store = new ReaderStore(); await store.init({ filesDir });
  const book = await store.importUri(source);
  const bookmark = await store.addBookmark(book.id, 'epubcfi(/6/2!/4/2,/1:1,/1:4)', 'v5标签', 0.375, 'v5摘录');
  await store.flush(); closeConnections();
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    raw.exec('ALTER TABLE bookmarks DROP COLUMN note; ALTER TABLE bookmarks DROP COLUMN updated_at; PRAGMA user_version=5');
    assert.deepEqual(raw.prepare('PRAGMA table_info(bookmarks)').all().map(item => item.name)
      .filter(name => name === 'note' || name === 'updated_at'), []);
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 5);
  } finally { raw.close(); }
  return { filesDir: filesDir, bookId: book.id, legacyBookmark: bookmark };
}

test('v5 bookmark migration adds note and updated_at, seeds update time from creation, and survives reopen', async () => {
  const fixture = await v5BookmarkMigrationFixture('bookmark-v5-success');
  let store = new ReaderStore(); await store.init({ filesDir: fixture.filesDir });
  const expected = { ...fixture.legacyBookmark, note: '', updatedAt: fixture.legacyBookmark.createdAt };
  assert.deepEqual(await store.getBookmarks(fixture.bookId), [expected]);
  const raw = new DatabaseSync(safePrivatePath(path.join(fixture.filesDir, 'reader.db')));
  try {
    const columns = raw.prepare('PRAGMA table_info(bookmarks)').all().map(item => item.name);
    assert.ok(columns.includes('note')); assert.ok(columns.includes('updated_at'));
    const row = raw.prepare('SELECT note,created_at,updated_at FROM bookmarks WHERE id=?').get(expected.id);
    assert.equal(row.note, '');
    assert.equal(row.created_at, expected.createdAt);
    assert.equal(row.updated_at, expected.createdAt);
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9);
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { raw.close(); }
  await store.flush(); closeConnections(); store = new ReaderStore(); await store.init({ filesDir: fixture.filesDir });
  assert.deepEqual(await store.getBookmarks(fixture.bookId), [expected]);
});

test('failed v6 bookmark migration rolls back both columns and version, then retries without losing v5 rows', async () => {
  const fixture = await v5BookmarkMigrationFixture('bookmark-v5-failure');
  const store = new ReaderStore();
  await assert.rejects(store.init({ filesDir: fixture.filesDir, beforeVersion: value => {
    if (value === 9) throw new Error('injected v6 bookmark migration failure');
  } }), /injected v6 bookmark migration failure/);
  const raw = new DatabaseSync(safePrivatePath(path.join(fixture.filesDir, 'reader.db')));
  try {
    const columns = raw.prepare('PRAGMA table_info(bookmarks)').all().map(item => item.name);
    assert.equal(columns.includes('note'), false);
    assert.equal(columns.includes('updated_at'), false);
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 5);
    assert.equal(raw.prepare('SELECT id,label,excerpt,created_at FROM bookmarks').get().id, fixture.legacyBookmark.id);
    assert.equal(raw.prepare('SELECT location FROM books WHERE id=?').get(fixture.bookId).location, '');
  } finally { raw.close(); }
  await store.init({ filesDir: fixture.filesDir });
  const retried = await store.getBookmarks(fixture.bookId);
  assert.deepEqual(retried, [{ ...fixture.legacyBookmark, note: '', updatedAt: fixture.legacyBookmark.createdAt }]);
  const verify = new DatabaseSync(safePrivatePath(path.join(fixture.filesDir, 'reader.db')));
  try { assert.equal(verify.prepare('PRAGMA user_version').get().user_version, 9); }
  finally { verify.close(); }
});

test('local tags on an imported TXT survive reopen without rewriting its payload, metadata, progress, notes or group', async () => {
  const filesDir = path.join(temp, 'tags-import-reopen-app'); fs.mkdirSync(filesDir);
  const source = safePrivatePath(path.join(temp, 'tags-import-reopen-source.txt'));
  const originalBytes = Buffer.from('第一章 标签独立\n真实原文😀\n第二章 重开\n继续阅读');
  fs.writeFileSync(source, originalBytes);
  let store = new ReaderStore(); await store.init({ filesDir });
  const book = await store.importUri(source);
  const location = 'epubcfi(/6/2!/4/2/1:9)';
  await store.saveProgress(book.id, location, 0.625, '第二章');
  const bookmark = await store.addBookmark(book.id, location, '保留书签', 0.625, '保留摘录');
  const annotation = await store.saveAnnotation({ id: 'tag-import-note', bookId: book.id, location, text: '保留原文',
    chapter: '第二章', kind: 'underline', color: '#66ccff', note: '保留想法', createdAt: 100, updatedAt: 100, progress: 0.625 });
  const group = await store.createShelfGroup('导入分组'); await store.setBookShelfGroup(book.id, group.id);
  await store.saveReadingActivity({ batchId: 'tag-import-batch', sessionId: 'tag-import-session', date: '2026-12-12',
    durationMs: 1234, lastReadAt: 1797033600000, bookId: book.id });
  await store.saveSettings({ fontSize: 23, lineHeight: 1.9, theme: 'sepia', flow: 'scrolled' });
  const beforeBook = await store.getBook(book.id);
  const beforeStats = await store.loadReadingStats();
  const preferences = fs.readFileSync(path.join(filesDir, 'reader_settings.json'), 'utf8');
  const privateBytes = fs.readFileSync(book.path);
  const first = await store.createBookTag('  Imported  ', '#ABCDEF');
  const second = await store.createBookTag('Second', '#123456');
  await store.setBookTags(book.id, [first.id, second.id, first.id]);
  await store.updateBookTag(second.id, '重命名', '#654321');
  assert.deepEqual(await store.getBook(book.id), beforeBook);
  assert.deepEqual(await store.getBookmarks(book.id), [bookmark]);
  assert.deepEqual(await store.getAnnotations(book.id), [annotation]);
  assert.deepEqual(await store.loadReadingStats(), beforeStats);
  assert.deepEqual(await store.listShelfBookGroups(), [{ bookId: book.id, groupId: group.id }]);
  assert.equal(fs.readFileSync(path.join(filesDir, 'reader_settings.json'), 'utf8'), preferences);
  assert.deepEqual(fs.readFileSync(book.path), privateBytes);
  assert.deepEqual(fs.readFileSync(source), originalBytes);
  await store.flush(); closeConnections(); store = new ReaderStore(); await store.init({ filesDir });
  assert.deepEqual((await store.listBookTags()).map(tag => [tag.id, tag.name, tag.color, tag.bookCount]),
    [[first.id, 'Imported', '#abcdef', 1], [second.id, '重命名', '#654321', 1]]);
  assert.deepEqual((await store.listBookTagLinks()).map(link => link.tagId).sort(), [first.id, second.id].sort());
  assert.deepEqual(await store.getBook(book.id), beforeBook);
  await store.deleteBookTag(first.id);
  assert.deepEqual(await store.getBook(book.id), beforeBook);
  assert.deepEqual(await store.getBookmarks(book.id), [bookmark]);
  assert.deepEqual(await store.getAnnotations(book.id), [annotation]);
  assert.deepEqual(await store.loadReadingStats(), beforeStats);
  assert.deepEqual(fs.readFileSync(book.path), privateBytes);
  const raw = new DatabaseSync(safePrivatePath(path.join(filesDir, 'reader.db')));
  try {
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 9);
    assert.deepEqual(raw.prepare('PRAGMA foreign_key_check').all(), []);
  } finally { raw.close(); }
});

after(() => {
  closeConnections();
  // Verify the resolved temporary root and the unique prefix before recursive cleanup.
  const absolute = path.resolve(temp);
  assert.equal(path.dirname(absolute), path.resolve(os.tmpdir()));
  assert.ok(path.basename(absolute).startsWith('harmony-reader-text-'));
  fs.rmSync(absolute, { recursive: true, force: true });
});
