'use strict';
// Runs the same ArkTS runtime/store/lifecycle sources with real SQLite files.
// Only Kits, time and timers are host adapters; no ArkUI or device lifecycle is emulated.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { test, after } = require('node:test');
const { DatabaseSync } = require('node:sqlite');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'paperboat-reading-stats-'));
const connections = new Set();
let sequence = 0;
const turn = () => new Promise(resolve => setImmediate(resolve));
const localTime = (year, month, day, hour = 12, minute = 0, second = 0, millisecond = 0) =>
  new Date(year, month - 1, day, hour, minute, second, millisecond).getTime();

function privatePath(value) {
  const absolute = path.resolve(value);
  assert.ok(absolute.startsWith(path.resolve(temporary) + path.sep), 'test writes only under its own temporary root');
  return absolute;
}
function resultSet(statement, args) {
  const rows = statement.all(...args);
  const columns = statement.columns().map(column => column.name);
  let index = -1;
  return {
    goToNextRow() { return ++index < rows.length; },
    getColumnIndex(name) { assert.ok(columns.includes(name), 'real SQL returned column ' + name); return columns.indexOf(name); },
    getString(column) { return String(rows[index][columns[column]] ?? ''); },
    getDouble(column) { return Number(rows[index][columns[column]] ?? 0); },
    close() {}
  };
}
function closeDatabase(db) {
  if (!connections.has(db)) return;
  db.close();
  connections.delete(db);
}

function harness(now = localTime(2026, 12, 10)) {
  const filesDir = privatePath(path.join(temporary, 'case-' + (++sequence)));
  fs.mkdirSync(filesDir);
  const state = { now, hooks: {}, timers: new Map(), nextTimer: 0, databases: [], trace: [] };
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }
  const kits = {
    '@kit.AbilityKit': { UIAbility: class {} },
    '@kit.ArkUI': {},
    '@kit.ImageKit': { image: {} },
    '@kit.PerformanceAnalysisKit': { hilog: { error() {} } },
    '@kit.ArkTS': { util: { generateRandomUUID() { return crypto.randomUUID(); } }, taskpool: {} },
    '@kit.CoreFileKit': { fileUri: {}, fileIo: {
      async access(value) { return fs.existsSync(value); },
      async mkdir(value, recursion) { fs.mkdirSync(privatePath(value), { recursive: !!recursion }); }
    } },
    '@kit.ArkData': {
      relationalStore: {
        SecurityLevel: { S1: 1 },
        async getRdbStore(context, config) {
          const db = new DatabaseSync(privatePath(path.join(context.filesDir, config.name)));
          connections.add(db);
          state.databases.push(db);
          return {
            get version() { return Number(db.prepare('PRAGMA user_version').get().user_version); },
            set version(value) {
              state.trace.push({ type: 'version', value });
              if (state.hooks.beforeVersion) state.hooks.beforeVersion(value, db);
              db.exec('PRAGMA user_version = ' + Number(value));
              if (state.hooks.afterVersion) state.hooks.afterVersion(value, db);
            },
            async executeSql(sql, args = []) {
              state.trace.push({ type: 'executeSql', sql, args: args.slice() });
              if (state.hooks.beforeSql) await state.hooks.beforeSql(sql, args, db);
              db.prepare(sql).run(...args);
              if (state.hooks.afterSql) await state.hooks.afterSql(sql, args, db);
            },
            async querySql(sql, args = []) {
              state.trace.push({ type: 'querySql', sql, args: args.slice() });
              if (state.hooks.beforeQuery) await state.hooks.beforeQuery(sql, args, db);
              return resultSet(db.prepare(sql), args);
            },
            beginTransaction() { state.trace.push({ type: 'beginTransaction' }); db.exec('BEGIN'); },
            commit() { state.trace.push({ type: 'commit' }); db.exec('COMMIT'); },
            rollBack() { state.trace.push({ type: 'rollBack' }); db.exec('ROLLBACK'); },
            async close() { closeDatabase(db); }
          };
        }
      },
      preferences: {
        async getPreferences(context, options) {
          const filename = privatePath(path.join(context.filesDir, options.name + '.json'));
          const values = fs.existsSync(filename) ? JSON.parse(fs.readFileSync(filename, 'utf8')) : {};
          return {
            async get(key, fallback) { return values[key] ?? fallback; },
            async put(key, value) { values[key] = value; },
            async flush() {
              if (state.hooks.beforePreferenceFlush) await state.hooks.beforePreferenceFlush();
              fs.writeFileSync(filename, JSON.stringify(values));
              if (state.hooks.afterPreferenceFlush) await state.hooks.afterPreferenceFlush();
            }
          };
        }
      }
    }
  };
  const cache = new Map();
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
      throw new Error('Unexpected ArkTS dependency: ' + name);
    };
    new Function('require', 'module', 'exports', 'Date', 'setTimeout', 'clearTimeout', output.outputText)(
      localRequire, module, module.exports, ClockDate,
      (callback, delay) => {
        const id = ++state.nextTimer;
        state.timers.set(id, { callback, delay, due: state.now + delay });
        return id;
      }, id => state.timers.delete(id));
    return module.exports;
  }
  const { ReaderStore } = loadArkts(path.join(root, 'data/ReaderStore.ets'));
  const { ReaderRuntime, readerRuntime } = loadArkts(path.join(root, 'data/ReaderRuntime.ets'));
  const { default: EntryAbility } = loadArkts(path.join(root, 'entryability/EntryAbility.ets'));
  const { readingDateKey } = loadArkts(path.join(root, 'model/ReaderModels.ets'));
  const statistics = loadArkts(path.join(root, 'data/ReadingStatistics.ets'));
  const dashboardStatistics = loadArkts(path.join(root, 'data/DashboardStatistics.ets'));
  const dashboardLayout = loadArkts(path.join(root, 'data/DashboardLayout.ets'));
  return {
    state, filesDir, ReaderStore, ReaderRuntime, readerRuntime, EntryAbility, readingDateKey, statistics, dashboardStatistics, dashboardLayout,
    async open() {
      this.runtime = new ReaderRuntime();
      await this.runtime.init({ filesDir });
      this.store = this.runtime.store;
      return this;
    },
    elapse(milliseconds) { state.now += milliseconds; },
    async advance(milliseconds) {
      const target = state.now + milliseconds;
      for (;;) {
        const next = [...state.timers.entries()].filter(([, timer]) => timer.due <= target)
          .sort((left, right) => left[1].due - right[1].due || left[0] - right[0])[0];
        if (!next) break;
        const [id, timer] = next;
        state.now = timer.due;
        state.timers.delete(id);
        timer.callback();
        await turn();
      }
      state.now = target;
    },
    sql(sql, args = []) { return state.databases.at(-1).prepare(sql).all(...args); },
    totalMs() { return this.sql('SELECT COALESCE(SUM(duration_ms),0) AS ms FROM reading_activity')[0].ms; },
    close() { for (const db of state.databases) closeDatabase(db); state.timers.clear(); }
  };
}

function seedBook(db) {
  db.exec(`CREATE TABLE books (
    id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL, format TEXT NOT NULL,
    path TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL,
    last_read_at INTEGER NOT NULL DEFAULT 0, progress REAL NOT NULL DEFAULT 0,
    location TEXT NOT NULL DEFAULT '', chapter_label TEXT NOT NULL DEFAULT '',
    encoding TEXT NOT NULL DEFAULT '', manifest_path TEXT NOT NULL DEFAULT '');
    INSERT INTO books VALUES ('old-book','旧书','作者','epub','/private/original.epub',128,100,200,0.4,'saved-cfi','第二章','','');
    CREATE TABLE bookmarks (id TEXT PRIMARY KEY, book_id TEXT NOT NULL, location TEXT NOT NULL,
    label TEXT NOT NULL, excerpt TEXT NOT NULL DEFAULT '', progress REAL NOT NULL, created_at INTEGER NOT NULL,
    UNIQUE(book_id, location), FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE);
    INSERT INTO bookmarks VALUES ('old-mark','old-book','saved-cfi','旧书签','原文',0.4,200);
    PRAGMA user_version = 1;`);
}

test('additive RDB upgrade preserves v1 books, bookmarks, progress and preferences; empty stats include seven local dates', async () => {
  const h = harness();
  const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
  seedBook(db);
  db.close();
  const reading = { fontSize: 23, lineHeight: 1.9, theme: 'sepia', flow: 'scrolled' };
  fs.writeFileSync(privatePath(path.join(h.filesDir, 'reader_settings.json')), JSON.stringify({ reading: JSON.stringify(reading) }));
  await h.open();
  assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
  assert.equal((await h.store.listBooks())[0].title, '旧书');
  assert.equal((await h.store.getBookmarks('old-book'))[0].excerpt, '原文');
  await h.store.saveProgress('old-book', 'new-cfi', 0.7, '第三章');
  assert.equal((await h.store.getBook('old-book')).location, 'new-cfi');
  assert.deepEqual(await h.store.loadSettings(), reading);
  const stats = await h.store.loadReadingStats();
  assert.deepEqual(stats, {
    totalSeconds: 0, sessionCount: 0, lastReadAt: 0, todaySeconds: 0,
    days: Array.from({ length: 7 }, (_, index) => ({ date: '2026-12-' + String(index + 4).padStart(2, '0'), seconds: 0 }))
  });
  h.close();
  const reopened = new h.ReaderStore();
  await reopened.init({ filesDir: h.filesDir });
  assert.equal((await reopened.getBook('old-book')).progress, 0.7);
  assert.equal((await reopened.getBookmarks('old-book')).length, 1);
  assert.deepEqual(await reopened.loadReadingStats(), stats);
  h.close();
});

test('runtime counts only started foreground sessions and ignores duplicate opened callbacks', async () => {
  const h = await harness().open();
  await h.advance(5000);
  h.runtime.startReading('');
  h.runtime.setForeground(false);
  h.runtime.startReading('session-a');
  await h.advance(5000);
  assert.equal((await h.store.loadReadingStats()).sessionCount, 0, 'background opening does not start the reading clock');
  h.runtime.setForeground(true);
  h.elapse(450);
  h.runtime.startReading('session-a');
  h.elapse(550);
  h.runtime.setForeground(false);
  h.elapse(60000);
  h.runtime.setForeground(false);
  h.runtime.setForeground(true);
  h.elapse(500);
  h.runtime.stopReading();
  h.runtime.stopReading();
  await h.runtime.flush();
  assert.equal(h.totalMs(), 1500);
  assert.equal((await h.store.loadReadingStats()).sessionCount, 1);
  h.elapse(10000);
  h.runtime.setForeground(true);
  await h.runtime.flush();
  assert.equal(h.totalMs(), 1500, 'a stopped session is not resumed by foreground events');
  h.close();
});

test('milliseconds survive frequent flushes, same-id restarts and a database reopen', async () => {
  const h = await harness().open();
  h.runtime.startReading('session-a');
  for (let index = 0; index < 10; index++) {
    h.elapse(250);
    await h.runtime.flush();
  }
  h.runtime.stopReading();
  await h.runtime.flush();
  assert.equal(h.totalMs(), 2500);
  assert.equal((await h.store.loadReadingStats()).totalSeconds, 2);
  h.runtime.startReading('session-a');
  h.elapse(200);
  h.runtime.stopReading();
  await h.runtime.flush();
  assert.equal((await h.store.loadReadingStats()).sessionCount, 1, 'the same session ID is counted once after stop/start');
  h.runtime.startReading('session-b');
  h.elapse(300);
  h.runtime.stopReading();
  await h.runtime.flush();
  const stats = await h.store.loadReadingStats();
  assert.equal(h.totalMs(), 3000);
  assert.equal(stats.totalSeconds, 3);
  assert.equal(stats.sessionCount, 2);
  h.close();
  const reopened = new h.ReaderStore();
  await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadReadingStats(), stats);
  h.close();
});

test('one foreground interval splits at local midnight without losing its subsecond remainder', async () => {
  const h = await harness(localTime(2026, 12, 9, 23, 59, 58, 750)).open();
  h.runtime.startReading('midnight-session');
  h.elapse(3750);
  h.runtime.stopReading();
  await h.runtime.flush();
  assert.deepEqual(h.sql('SELECT local_date, SUM(duration_ms) AS ms FROM reading_activity GROUP BY local_date ORDER BY local_date'), [
    { local_date: '2026-12-09', ms: 1250 }, { local_date: '2026-12-10', ms: 2500 }
  ].map(row => Object.assign(Object.create(null), row)));
  const stats = await h.store.loadReadingStats();
  assert.equal(stats.totalSeconds, 3);
  assert.equal(stats.todaySeconds, 2);
  assert.equal(stats.sessionCount, 1);
  assert.equal(stats.lastReadAt, h.state.now);
  assert.deepEqual(stats.days.slice(-2), [{ date: '2026-12-09', seconds: 1 }, { date: '2026-12-10', seconds: 2 }]);
  h.close();
});

test('aggregates all-time totals separately from a zero-filled trailing local week and keeps latest time', async () => {
  const h = await harness().open();
  for (const [batchId, sessionId, date, durationMs, lastReadAt] of [
    ['older', 'old-session', '2026-12-01', 12000, localTime(2026, 12, 1)],
    ['week-1', 'week-session', '2026-12-04', 1200, localTime(2026, 12, 4)],
    ['today-1', 'week-session', '2026-12-10', 1400, h.state.now],
    ['today-2', 'another-session', '2026-12-10', 650, h.state.now - 1000]
  ]) await h.store.saveReadingActivity({ batchId, sessionId, date, durationMs, lastReadAt });
  const stats = await h.store.loadReadingStats();
  assert.equal(stats.totalSeconds, 15);
  assert.equal(stats.todaySeconds, 2, 'rounds after adding the day, rather than once per batch');
  assert.equal(stats.sessionCount, 3, 'sessions spanning days still count once');
  assert.equal(stats.lastReadAt, h.state.now);
  assert.equal(stats.days.length, 7);
  assert.deepEqual(stats.days.map(day => day.seconds), [1, 0, 0, 0, 0, 0, 2]);
  h.close();
});

for (const failureStage of ['beforeSql', 'afterSql']) {
  test('failed ' + failureStage + ' activity writes retry with identical batch IDs and never double-count', async () => {
    const h = await harness().open();
    const attempts = [];
    let failed = false;
    h.state.hooks[failureStage] = async (sql, args) => {
      if (!sql.startsWith('INSERT OR IGNORE INTO reading_activity') || args[3] === 0) return;
      attempts.push(args.slice());
      if (!failed) { failed = true; throw new Error('injected ' + failureStage + ' failure'); }
    };
    h.runtime.startReading('retry-session');
    h.elapse(1750);
    h.runtime.stopReading();
    await assert.rejects(h.runtime.flush(), /injected/);
    assert.equal(h.totalMs(), failureStage === 'afterSql' ? 1750 : 0);
    await Promise.all([h.runtime.flush(), h.runtime.flush()]);
    assert.equal(h.totalMs(), 1750);
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], attempts[0], 'retry reuses immutable batch contents');
    assert.equal((await h.store.loadReadingStats()).sessionCount, 1);
    await h.runtime.flush();
    assert.equal(h.totalMs(), 1750);
    h.close();
  });
}

test('concurrent flushes drain newly captured activity and preserve the latest CFI while writes are in flight', async () => {
  const h = harness();
  const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
  seedBook(db);
  db.close();
  await h.open();
  let reached;
  let release;
  const entered = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  let paused = false;
  h.state.hooks.beforeSql = async (sql, args) => {
    if (sql.startsWith('INSERT OR IGNORE INTO reading_activity') && args[3] > 0 && !paused) {
      paused = true;
      reached();
      await blocked;
    }
  };
  h.runtime.startReading('session-a');
  h.elapse(1000);
  h.runtime.remember('old-book', 'older-cfi', 0.6, '旧章节');
  const flushing = h.runtime.flush();
  await entered;
  h.elapse(500);
  h.runtime.remember('old-book', 'latest-cfi', 0.9, '新章节');
  assert.equal(h.runtime.flush(), flushing);
  h.runtime.startReading('session-b');
  h.elapse(400);
  h.runtime.stopReading();
  release();
  await flushing;
  assert.equal(h.totalMs(), 1900);
  const stats = await h.store.loadReadingStats();
  assert.equal(stats.sessionCount, 2);
  assert.equal(stats.lastReadAt, h.state.now);
  const book = await h.store.getBook('old-book');
  assert.equal(book.location, 'latest-cfi');
  assert.equal(book.progress, 0.9);
  h.close();
});

for (const failureStage of ['beforeSql', 'afterSql']) {
  test('failed ' + failureStage + ' activity writes still persist the latest in-flight CFI before reporting the error', async () => {
    const h = harness();
    const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
    seedBook(db);
    db.close();
    await h.open();
    const attempts = [];
    let reached;
    let release;
    const entered = new Promise(resolve => { reached = resolve; });
    const blocked = new Promise(resolve => { release = resolve; });
    let failing = true;
    h.state.hooks[failureStage] = async (sql, args) => {
      if (!sql.startsWith('INSERT OR IGNORE INTO reading_activity') || args[3] === 0) return;
      attempts.push(args.slice());
      if (failing) {
        reached();
        await blocked;
        throw new Error('injected ' + failureStage + ' failure');
      }
    };
    h.runtime.startReading('isolated-retry-session');
    h.elapse(1750);
    h.runtime.stopReading();
    h.runtime.remember('old-book', 'older-cfi', 0.6, '旧章节');
    const flushing = h.runtime.flush();
    await entered;
    h.runtime.remember('old-book', 'latest-cfi', 0.9, '新章节');
    assert.equal(h.runtime.flush(), flushing);
    release();
    await assert.rejects(flushing, /injected/);
    const book = await h.store.getBook('old-book');
    assert.equal(book.location, 'latest-cfi', 'statistics failure cannot prevent the latest CFI from reaching SQLite');
    assert.equal(book.progress, 0.9);
    assert.equal(h.totalMs(), failureStage === 'afterSql' ? 1750 : 0);
    await h.advance(60000);
    assert.equal(attempts.length, 1, 'a failed flush leaves its batch pending instead of retrying forever');
    failing = false;
    await Promise.all([h.runtime.flush(), h.runtime.flush()]);
    assert.equal(attempts.length, 2);
    assert.deepEqual(attempts[1], attempts[0], 'isolated failure retains the original immutable batch for explicit retry');
    assert.equal(h.totalMs(), 1750);
    assert.equal((await h.store.loadReadingStats()).sessionCount, 1);
    h.close();
  });
}

test('flush waiters include activity and CFI queued between drain completion and lock release', async () => {
  const h = harness();
  const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
  seedBook(db);
  db.close();
  await h.open();
  const originalFlush = h.store.flush.bind(h.store);
  let lateFlush;
  let schedule = true;
  h.store.flush = () => {
    const pending = originalFlush();
    if (schedule) {
      schedule = false;
      // The first continuation lets drain observe empty queues; the second
      // arrives before its Promise settlement releases the shared flush lock.
      pending.then(() => Promise.resolve().then(() => {
        h.runtime.startReading('late-session');
        h.elapse(400);
        h.runtime.stopReading();
        h.runtime.remember('old-book', 'late-cfi', 0.9, '新章节');
        lateFlush = h.runtime.flush();
      }));
    }
    return pending;
  };
  h.runtime.startReading('first-session');
  h.elapse(1000);
  h.runtime.stopReading();
  h.runtime.remember('old-book', 'first-cfi', 0.6, '旧章节');
  await h.runtime.flush();
  assert.ok(lateFlush, 'the concurrent caller reached the settlement window');
  await lateFlush;
  const book = await h.store.getBook('old-book');
  assert.equal(book.location, 'late-cfi');
  assert.equal(book.progress, 0.9);
  assert.equal(h.totalMs(), 1400);
  assert.equal((await h.store.loadReadingStats()).sessionCount, 2);
  assert.equal(h.state.timers.size, 0, 'stopped sessions need no later timer to rescue an acknowledged flush');
  h.close();
});

test('static reading checkpoints every 30 seconds and background time is excluded', async () => {
  const h = await harness().open();
  h.runtime.startReading('static-session');
  await h.advance(60000);
  assert.equal(h.totalMs(), 60000, 'does not require page turns or explicit close');
  h.runtime.setForeground(false);
  await h.runtime.flush();
  await h.advance(60000);
  assert.equal(h.totalMs(), 60000);
  h.runtime.setForeground(true);
  await h.advance(30000);
  assert.equal(h.totalMs(), 90000);
  h.runtime.stopReading();
  await h.runtime.flush();
  assert.equal([...h.state.timers.values()].filter(timer => timer.delay === 30000).length, 0);
  assert.equal((await h.store.loadReadingStats()).sessionCount, 1);
  h.close();
});

test('EntryAbility foreground/background/destroy delegates pause, resume and final persistence to the same runtime', async () => {
  const h = harness();
  await h.readerRuntime.init({ filesDir: h.filesDir });
  const ability = new h.EntryAbility();
  ability.onForeground();
  h.readerRuntime.startReading('ability-session');
  h.elapse(1200);
  ability.onBackground();
  await h.readerRuntime.flush();
  h.elapse(10000);
  ability.onForeground();
  h.elapse(800);
  await ability.onDestroy();
  assert.equal(h.totalMs(), 2000);
  h.elapse(10000);
  ability.onForeground();
  await h.readerRuntime.flush();
  assert.equal(h.totalMs(), 2000, 'destroyed reading is not resumed later');
  const stats = await h.readerRuntime.store.loadReadingStats();
  assert.equal(stats.totalSeconds, 2);
  assert.equal(stats.sessionCount, 1);
  h.close();
});

test('store validates activity and keeps the first committed contents of a duplicate batch', async () => {
  const h = await harness().open();
  const first = { batchId: 'stable-batch', sessionId: 'stable-session', date: '2026-12-10', durationMs: 1500, lastReadAt: h.state.now };
  const saved = h.store.saveReadingActivity(first);
  first.durationMs = 9000;
  await saved;
  await h.store.saveReadingActivity(first);
  assert.equal(h.totalMs(), 1500, 'queued input is copied and the first insertion wins');
  for (const invalid of [
    { ...first, batchId: '' }, { ...first, sessionId: '' }, { ...first, date: 'not-a-date' },
    { ...first, durationMs: -1 }, { ...first, durationMs: 0.5 }, { ...first, lastReadAt: NaN }
  ]) await assert.rejects(h.store.saveReadingActivity(invalid), /无效/);
  assert.equal(h.totalMs(), 1500);
  h.close();
});

function seedV6(h) {
  const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
  seedBook(db);
  db.exec(`ALTER TABLE books ADD COLUMN file_md5 TEXT NOT NULL DEFAULT '';
    UPDATE books SET file_md5 = '0123456789abcdef0123456789abcdef';
    ALTER TABLE bookmarks ADD COLUMN note TEXT NOT NULL DEFAULT '';
    ALTER TABLE bookmarks ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0;
    UPDATE bookmarks SET note = '保留书签想法', updated_at = 987;
    CREATE TABLE chapters (book_id TEXT NOT NULL, chapter_index INTEGER NOT NULL, id TEXT NOT NULL,
      title TEXT NOT NULL, href TEXT NOT NULL, path TEXT NOT NULL DEFAULT '', char_count INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(book_id, chapter_index), FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE);
    INSERT INTO chapters VALUES ('old-book',0,'old-chapter','保留章节','chapter.xhtml','',123);
    CREATE TABLE shelf_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, created_at INTEGER NOT NULL);
    INSERT INTO shelf_groups VALUES ('old-group','保留分组',100);
    CREATE TABLE shelf_book_groups (book_id TEXT PRIMARY KEY, group_id TEXT NOT NULL,
      FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE,
      FOREIGN KEY(group_id) REFERENCES shelf_groups(id) ON DELETE CASCADE);
    INSERT INTO shelf_book_groups VALUES ('old-book','old-group');
    CREATE TABLE reading_annotations (id TEXT PRIMARY KEY, book_id TEXT NOT NULL, location TEXT NOT NULL,
      text TEXT NOT NULL, chapter TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL, color TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
      progress REAL NOT NULL, FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE);
    INSERT INTO reading_annotations VALUES ('old-note','old-book','epubcfi(/6/2!/4/2/1:1)',
      '保留原文','保留章节','highlight','#66ccff','保留批注想法',100,456,0.4);
    CREATE TABLE reading_activity (batch_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, local_date TEXT NOT NULL,
      duration_ms INTEGER NOT NULL CHECK(duration_ms >= 0), last_read_at INTEGER NOT NULL);
    PRAGMA user_version = 6;`);
  db.prepare('INSERT INTO reading_activity VALUES (?,?,?,?,?)')
    .run('old-batch-a', 'old-session', '2026-12-09', 1250, localTime(2026, 12, 9));
  db.prepare('INSERT INTO reading_activity VALUES (?,?,?,?,?)')
    .run('old-batch-b', 'old-session', '2026-12-10', 750, localTime(2026, 12, 10));
  const before = Object.fromEntries(['books', 'bookmarks', 'chapters', 'shelf_groups', 'shelf_book_groups', 'reading_annotations', 'reading_activity']
    .map(table => [table, db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()]));
  db.close();
  const preferences = { reading: JSON.stringify({ fontSize: 23, lineHeight: 1.9, theme: 'sepia', flow: 'scrolled' }),
    bottomNavigatorShowStatistics: false, bottomNavigatorShowNote: false, preserveUnrelated: 'untouched' };
  fs.writeFileSync(privatePath(path.join(h.filesDir, 'reader_settings.json')), JSON.stringify(preferences));
  return { before, preferences };
}

function insertBook(h, id, title = id, author = '作者') {
  h.sql('INSERT INTO books (id,title,author,format,path,size,created_at) VALUES (?,?,?,?,?,?,?)',
    [id, title, author, 'epub', h.filesDir + '/books/' + id + '/original.epub', 128, 100]);
}

function plainRows(h, sql, args = []) {
  return h.sql(sql, args).map(row => ({ ...row }));
}

test('calendar helpers validate real dates, zero-fill leap years and use Monday week boundaries', () => {
  const h = harness();
  const { isStatisticsDate, statisticsRange, shiftStatisticsAnchor, statisticsHeatLevel, statisticsWeeks } = h.statistics;
  for (const date of ['1900-01-01', '2000-02-29', '2024-02-29', '9998-12-31']) assert.equal(isStatisticsDate(date), true, date);
  for (const date of ['', '2026-2-01', '2026-02-30', '1900-02-29', '2023-02-29', '2026-04-31',
    '2026-00-10', '2026-13-10', '2026-12-00', '1899-12-31', '9999-01-01', '2026-12-10Z', null, 20261210]) {
    assert.equal(isStatisticsDate(date), false, String(date));
  }
  const day = statisticsRange('day', localTime(2024, 2, 29, 23, 59));
  assert.deepEqual(day.dates, ['2024-02-29']);
  assert.equal(day.startDate, day.endDate);
  assert.equal(new Date(day.anchor).getHours(), 12);
  const week = statisticsRange('week', localTime(2027, 1, 1));
  assert.equal(week.startDate, '2026-12-28');
  assert.equal(week.endDate, '2027-01-03');
  assert.equal(week.dates.length, 7);
  assert.equal(statisticsRange('month', localTime(2024, 2, 29)).dates.length, 29);
  assert.equal(statisticsRange('year', localTime(2024, 6, 1)).dates.length, 366);
  assert.equal(statisticsRange('year', localTime(2026, 6, 1)).dates.length, 365);
  assert.equal(h.readingDateKey(shiftStatisticsAnchor('month', localTime(2026, 1, 31), 1)), '2026-02-01');
  assert.equal(h.readingDateKey(shiftStatisticsAnchor('month', localTime(2024, 3, 31), -1)), '2024-02-01');
  assert.equal(h.readingDateKey(shiftStatisticsAnchor('year', localTime(2024, 2, 29), 1)), '2025-01-01');
  assert.equal(statisticsRange('week', shiftStatisticsAnchor('week', week.anchor, 1)).startDate, '2027-01-04');
  for (const [period, anchor] of [['invalid', Date.now()], ['day', NaN], ['week', 0.5], ['month', Infinity], ['year', localTime(1899, 12, 31)]]) {
    assert.throws(() => statisticsRange(period, anchor), /无效/);
  }
  assert.throws(() => shiftStatisticsAnchor('day', day.anchor, 0), /无效/);
  assert.throws(() => shiftStatisticsAnchor('year', localTime(9998, 1, 1), 1), /无效/);
  for (const [duration, level] of [[-1, 0], [NaN, 0], [Infinity, 0], [0, 0], [1, 1], [899999, 1],
    [900000, 2], [1799999, 2], [1800000, 3], [3599999, 3], [3600000, 4]]) assert.equal(statisticsHeatLevel(duration), level);
  const days = statisticsRange('month', localTime(2024, 2, 1)).dates.map(date => ({ date, durationMs: 0, sessionCount: 0 }));
  const weeks = statisticsWeeks(days);
  assert.equal(weeks.length, 5);
  assert.ok(weeks.every(value => value.days.length === 7));
  assert.deepEqual(weeks.flatMap(value => value.days).filter(value => value.date).map(value => value.date), days.map(value => value.date));
  assert.equal(weeks[0].days[3].date, '2024-02-01');
  assert.deepEqual(statisticsWeeks([]), []);
  h.close();
});

test('calendar stepping across spring and autumn DST preserves one entry per local day', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const h = harness(localTime(2026, 3, 8));
    const spring = h.statistics.statisticsRange('week', localTime(2026, 3, 8));
    assert.deepEqual(spring.dates, ['2026-03-02', '2026-03-03', '2026-03-04', '2026-03-05', '2026-03-06', '2026-03-07', '2026-03-08']);
    const beforeSpring = localTime(2026, 3, 7);
    const afterSpring = h.statistics.shiftStatisticsAnchor('day', beforeSpring, 1);
    assert.equal(afterSpring - beforeSpring, 23 * 3600000);
    assert.equal(h.readingDateKey(afterSpring), '2026-03-08');
    const beforeAutumn = localTime(2026, 10, 31);
    const afterAutumn = h.statistics.shiftStatisticsAnchor('day', beforeAutumn, 1);
    assert.equal(afterAutumn - beforeAutumn, 25 * 3600000);
    assert.equal(h.readingDateKey(afterAutumn), '2026-11-01');
    const autumn = h.statistics.statisticsRange('week', localTime(2026, 11, 1));
    assert.equal(autumn.dates.length, 7);
    assert.equal(new Set(autumn.dates).size, 7);
    h.close();
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('v6 to v9 keeps every old relation and preference and explicitly leaves legacy reading unassigned', async () => {
  const h = harness();
  const { before, preferences } = seedV6(h);
  await h.open();
  assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
  for (const [table, rows] of Object.entries(before)) {
    const expected = table === 'reading_activity' ? rows.map(row => Object.assign(Object.create(null), row, { book_id: '' })) : rows;
    assert.deepEqual(h.sql('SELECT * FROM ' + table + ' ORDER BY rowid'), expected, table);
  }
  assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  assert.deepEqual(h.sql('PRAGMA foreign_key_list(reading_activity)'), [], 'reading history has no cascading book foreign key');
  assert.ok(h.sql('PRAGMA index_list(reading_activity)').some(row => row.name === 'reading_activity_book_date'));
  const stats = await h.store.loadReadingStatistics('week', h.state.now);
  assert.equal(stats.totalDurationMs, 2000);
  assert.equal(stats.sessionCount, 1);
  assert.equal(stats.bookCount, 0);
  assert.equal(stats.unassignedDurationMs, 2000);
  assert.deepEqual(stats.books.map(({ bookId, title, removed, durationMs }) => ({ bookId, title, removed, durationMs })),
    [{ bookId: '', title: '历史未关联书籍', removed: false, durationMs: 2000 }]);
  assert.deepEqual(await h.store.loadSettings(), JSON.parse(preferences.reading));
  assert.deepEqual(await h.store.loadHomeNavigationPreferences(), { showStatistics: false, showNotes: false });
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')), preferences);
  h.close();
  const reopened = new h.ReaderStore();
  await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadReadingStatistics('week', h.state.now), stats);
  assert.equal((await reopened.getBook('old-book')).fileMd5, '0123456789abcdef0123456789abcdef');
  assert.equal((await reopened.getBookmarks('old-book'))[0].note, '保留书签想法');
  h.close();
});

for (const failureStage of ['beforeSql', 'afterSql', 'beforeVersion', 'afterVersion']) {
  test('v7 ' + failureStage + ' migration failure rolls back the column, index and version before a clean retry', async () => {
    const h = harness();
    const { before, preferences } = seedV6(h);
    h.state.hooks[failureStage] = value => {
      if ((typeof value === 'string' && value.startsWith('ALTER TABLE reading_activity ADD COLUMN book_id')) || value === 9) {
        throw new Error('injected v7 migration ' + failureStage);
      }
    };
    await assert.rejects(h.open(), /injected v7 migration/);
    assert.ok(h.state.databases.every(db => !connections.has(db)), 'failed initialization closes its database handle');
    const raw = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
    try {
      assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 6);
      assert.equal(raw.prepare('PRAGMA table_info(reading_activity)').all().some(row => row.name === 'book_id'), false);
      assert.equal(raw.prepare('PRAGMA index_list(reading_activity)').all().some(row => row.name === 'reading_activity_book_date'), false);
      for (const [table, rows] of Object.entries(before)) assert.deepEqual(raw.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all(), rows, table);
    } finally { raw.close(); }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')), preferences);
    delete h.state.hooks[failureStage];
    await h.open();
    assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
    assert.equal((await h.store.loadReadingStatistics('week', h.state.now)).unassignedDurationMs, 2000);
    h.close();
  });
}

test('future database version is rejected without executing schema or data SQL', async () => {
  const h = harness();
  const filename = privatePath(path.join(h.filesDir, 'reader.db'));
  let raw = new DatabaseSync(filename);
  raw.exec("CREATE TABLE future_payload (value TEXT); INSERT INTO future_payload VALUES ('preserve future data'); PRAGMA user_version = 10");
  const schema = raw.prepare('SELECT * FROM sqlite_master ORDER BY name').all();
  raw.close();
  await assert.rejects(h.open(), /数据版本较新/);
  assert.deepEqual(h.state.trace, []);
  assert.ok(h.state.databases.every(db => !connections.has(db)));
  raw = new DatabaseSync(filename);
  try {
    assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 10);
    assert.deepEqual(raw.prepare('SELECT * FROM sqlite_master ORDER BY name').all(), schema);
    assert.equal(raw.prepare('SELECT value FROM future_payload').get().value, 'preserve future data');
  } finally { raw.close(); }
  h.close();
});

test('day, Monday week, leap month and year aggregate milliseconds and distinct sessions from SQLite', async () => {
  const h = await harness(localTime(2024, 2, 29)).open();
  for (const id of ['book-a', 'book-b', 'book-c', 'book-zero']) insertBook(h, id, '书 ' + id);
  const batches = [
    ['jan', 'session-a', '2024-01-31', 7000, 'book-a'],
    ['legacy-month', 'legacy-month-session', '2024-02-01', 250, ''],
    ['week-a', 'session-a', '2024-02-26', 350, 'book-a'],
    ['week-a-later', 'session-a', '2024-02-28', 450, 'book-a'],
    ['day-b', 'session-b', '2024-02-29', 800, 'book-b'],
    ['day-c', 'session-c', '2024-02-29', 800, 'book-c'],
    ['legacy-day', 'legacy-day-session', '2024-02-29', 300, ''],
    ['march-b', 'session-b', '2024-03-01', 200, 'book-b'],
    ['marker', 'zero-session', '2024-03-03', 0, 'book-zero'],
    ['outside-week', 'session-a', '2024-03-04', 500, 'book-a']
  ];
  for (const [batchId, sessionId, date, durationMs, bookId] of batches) {
    await h.store.saveReadingActivity({ batchId, sessionId, date, durationMs, bookId, lastReadAt: h.state.now });
  }
  const week = await h.store.loadReadingStatistics('week', h.state.now);
  assert.equal(week.range.startDate, '2024-02-26');
  assert.equal(week.range.endDate, '2024-03-03');
  assert.equal(week.totalDurationMs, 2900);
  assert.equal(week.sessionCount, 5);
  assert.equal(week.activeDays, 4, 'zero markers count sessions but do not create an active reading day');
  assert.equal(week.bookCount, 4, 'known book IDs count even when their only batch is an opened marker');
  assert.equal(week.unassignedDurationMs, 300);
  assert.deepEqual(week.days.map(day => [day.date, day.durationMs, day.sessionCount]), [
    ['2024-02-26', 350, 1], ['2024-02-27', 0, 0], ['2024-02-28', 450, 1], ['2024-02-29', 1900, 3],
    ['2024-03-01', 200, 1], ['2024-03-02', 0, 0], ['2024-03-03', 0, 1]
  ]);
  assert.ok(week.days.reduce((sum, day) => sum + day.sessionCount, 0) > week.sessionCount,
    'the period session count deduplicates sessions across days');
  assert.deepEqual(week.books.map(book => [book.bookId, book.durationMs, book.sessionCount]),
    [['book-b', 1000, 1], ['book-a', 800, 1], ['book-c', 800, 1], ['', 300, 1], ['book-zero', 0, 1]]);
  assert.equal(week.rankingDurationMs, week.totalDurationMs);
  assert.equal(week.rankingDate, '');
  const selected = await h.store.loadReadingStatistics('week', h.state.now, '2024-02-29');
  assert.equal(selected.totalDurationMs, week.totalDurationMs);
  assert.equal(selected.sessionCount, week.sessionCount);
  assert.deepEqual(selected.days, week.days);
  assert.equal(selected.rankingDate, '2024-02-29');
  assert.equal(selected.rankingDurationMs, 1900);
  assert.deepEqual(selected.books.map(book => book.bookId), ['book-b', 'book-c', '']);
  const blank = await h.store.loadReadingStatistics('week', h.state.now, '2024-02-27');
  assert.equal(blank.totalDurationMs, week.totalDurationMs);
  assert.deepEqual(blank.books, []);
  assert.equal(blank.rankingDurationMs, 0);
  assert.equal((await h.store.loadReadingStatistics('day', h.state.now)).totalDurationMs, 1900);
  const month = await h.store.loadReadingStatistics('month', h.state.now);
  assert.equal(month.totalDurationMs, 2950);
  assert.equal(month.days.length, 29);
  assert.equal(month.unassignedDurationMs, 550);
  assert.equal((await h.store.loadReadingStatistics('year', h.state.now)).totalDurationMs, 10650);
  assert.equal((await h.store.loadReadingStatistics('year', h.state.now)).days.length, 366);
  for (const invalid of ['2024-02-30', '2024-03-04', '2024-02-25', "2024-02-29' OR 1=1 --"]) {
    await assert.rejects(async () => h.store.loadReadingStatistics('week', h.state.now, invalid), /无效/);
  }
  const before = h.sql('SELECT * FROM reading_activity ORDER BY batch_id');
  h.state.trace.length = 0;
  const first = await h.store.loadReadingStatistics('week', h.state.now);
  first.books[0].title = 'caller changed title';
  first.days[0].durationMs = -1;
  const confirmed = await h.store.loadReadingStatistics('week', h.state.now);
  assert.equal(confirmed.books[0].title, '书 book-b');
  assert.equal(confirmed.days[0].durationMs, 350);
  assert.ok(h.state.trace.every(operation => operation.type === 'querySql'), 'statistics queries issue no writes or version changes');
  assert.deepEqual(h.sql('SELECT * FROM reading_activity ORDER BY batch_id'), before);
  h.close();
  const reopened = new h.ReaderStore();
  await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadReadingStatistics('week', h.state.now), confirmed);
  h.close();
});

test('removing a book retains its reading ID, duration and session ranking without an FK cascade', async () => {
  const h = await harness().open();
  insertBook(h, 'book-deleted', '删除前真实书名');
  insertBook(h, 'book-live', '仍在书架');
  for (const [bookId, durationMs] of [['book-deleted', 1500], ['book-live', 500], ['', 250]]) {
    await h.store.saveReadingActivity({ batchId: 'delete-' + bookId, sessionId: 'session-' + bookId,
      date: '2026-12-10', durationMs, lastReadAt: h.state.now, bookId });
  }
  const before = await h.store.loadReadingStatistics('day', h.state.now);
  assert.equal(before.books[0].title, '删除前真实书名');
  const rows = h.sql('SELECT * FROM reading_activity ORDER BY batch_id');
  await h.store.removeBook('book-deleted');
  await assert.rejects(h.store.getBook('book-deleted'), /移除/);
  const stats = await h.store.loadReadingStatistics('day', h.state.now);
  assert.equal(stats.totalDurationMs, 2250);
  assert.equal(stats.sessionCount, 3);
  assert.equal(stats.bookCount, 2, 'deleted IDs remain in the period book count');
  assert.deepEqual(stats.books.map(book => [book.bookId, book.title, book.removed]),
    [['book-deleted', '已移除的书籍', true], ['book-live', '仍在书架', false], ['', '历史未关联书籍', false]]);
  assert.deepEqual(h.sql('SELECT * FROM reading_activity ORDER BY batch_id'), rows);
  assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  h.close();
});

test('runtime preserves the old book at midnight and switches books while background time stays excluded', async () => {
  const h = await harness(localTime(2026, 12, 9, 23, 59, 59, 200)).open();
  h.runtime.startReading('session-a', 'book-a');
  h.elapse(1200);
  h.runtime.startReading('session-a', 'book-a');
  h.runtime.startReading('session-b', 'book-b');
  h.elapse(275);
  h.runtime.setForeground(false);
  h.elapse(10000);
  h.runtime.startReading('session-c', 'book-c');
  h.runtime.setForeground(true);
  h.elapse(125);
  h.runtime.stopReading();
  await h.runtime.flush();
  assert.deepEqual(plainRows(h, 'SELECT book_id, local_date, SUM(duration_ms) AS ms FROM reading_activity ' +
    'GROUP BY book_id, local_date ORDER BY book_id, local_date'), [
    { book_id: 'book-a', local_date: '2026-12-09', ms: 800 },
    { book_id: 'book-a', local_date: '2026-12-10', ms: 400 },
    { book_id: 'book-b', local_date: '2026-12-10', ms: 275 },
    { book_id: 'book-c', local_date: '2026-12-10', ms: 125 }
  ]);
  const stats = await h.store.loadReadingStatistics('week', h.state.now);
  assert.equal(stats.totalDurationMs, 1600);
  assert.equal(stats.sessionCount, 3);
  assert.equal(stats.unassignedDurationMs, 0);
  assert.equal((await h.store.loadReadingStatistics('day', h.state.now)).totalDurationMs, 800);
  assert.equal(h.sql("SELECT COUNT(*) AS n FROM reading_activity WHERE duration_ms = 0 AND book_id = 'book-a'")[0].n, 1,
    'a duplicate opened callback does not create a second marker');
  h.close();
});

for (const failureStage of ['beforeSql', 'afterSql']) {
  test('book ownership survives ' + failureStage + ' retry, concurrent flushes and a later book switch', async () => {
    const h = await harness().open();
    const attempts = [];
    let failed = false;
    h.state.hooks[failureStage] = async (sql, args) => {
      if (!sql.startsWith('INSERT OR IGNORE INTO reading_activity') || args[3] === 0) return;
      attempts.push(args.slice());
      if (!failed) { failed = true; throw new Error('injected book ownership failure'); }
    };
    h.runtime.startReading('retry-old-session', 'book-a');
    h.elapse(1750);
    h.runtime.stopReading();
    await assert.rejects(h.runtime.flush(), /injected book ownership/);
    h.runtime.startReading('next-session', 'book-b');
    h.elapse(250);
    h.runtime.stopReading();
    await Promise.all([h.runtime.flush(), h.runtime.flush()]);
    assert.equal(attempts.length, 3);
    assert.deepEqual(attempts[1], attempts[0]);
    assert.equal(attempts[0][5], 'book-a');
    assert.equal(attempts[2][5], 'book-b');
    assert.deepEqual(plainRows(h, 'SELECT book_id, SUM(duration_ms) AS ms FROM reading_activity GROUP BY book_id ORDER BY book_id'),
      [{ book_id: 'book-a', ms: 1750 }, { book_id: 'book-b', ms: 250 }]);
    assert.equal((await h.store.loadReadingStatistics('day', h.state.now)).sessionCount, 2);
    h.close();
  });
}

test('statistics queue waits for a pending write and snapshots the book ID before caller mutation', async () => {
  const h = await harness().open();
  let reached;
  let release;
  const entered = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  h.state.hooks.beforeSql = async sql => {
    if (sql.startsWith('INSERT OR IGNORE INTO reading_activity')) { reached(); await blocked; }
  };
  const batch = { batchId: 'queued-book-batch', sessionId: 'queued-book-session', bookId: 'book-original',
    date: '2026-12-10', durationMs: 750, lastReadAt: h.state.now };
  const writing = h.store.saveReadingActivity(batch);
  batch.bookId = 'book-mutated';
  batch.durationMs = 9999;
  await entered;
  h.state.trace.length = 0;
  const reading = h.store.loadReadingStatistics('day', h.state.now);
  await turn();
  assert.equal(h.state.trace.length, 0, 'queued statistics cannot overtake an in-flight write');
  release();
  await writing;
  const stats = await reading;
  assert.equal(stats.totalDurationMs, 750);
  assert.equal(stats.books[0].bookId, 'book-original');
  delete h.state.hooks.beforeSql;
  await h.store.saveReadingActivity(batch);
  assert.equal((await h.store.loadReadingStatistics('day', h.state.now)).books[0].bookId, 'book-original',
    'a duplicate batch ID cannot change the first committed book ownership');
  for (const invalid of ['2026-02-30', '2026-04-31', '1899-12-31', '9999-01-01']) {
    await assert.rejects(h.store.saveReadingActivity({ ...batch, batchId: 'invalid-' + invalid, date: invalid }), /无效/);
  }
  for (const bookId of [null, 42, '../book', 'has space', 'x'.repeat(81)]) {
    await assert.rejects(h.store.saveReadingActivity({ ...batch, batchId: 'invalid-book', bookId }), /无效/);
  }
  h.close();
});

test('home navigation preferences default to visible, snapshot inputs and survive SQLite reopen independently', async () => {
  const h = await harness().open();
  assert.deepEqual(await h.store.loadHomeNavigationPreferences(), { showStatistics: true, showNotes: true });
  const value = { showStatistics: false, showNotes: true };
  const saving = h.store.saveHomeNavigationPreferences(value);
  value.showStatistics = true;
  value.showNotes = false;
  await saving;
  assert.deepEqual(await h.store.loadHomeNavigationPreferences(), { showStatistics: false, showNotes: true });
  const preferenceFile = privatePath(path.join(h.filesDir, 'reader_settings.json'));
  const raw = JSON.parse(fs.readFileSync(preferenceFile, 'utf8'));
  assert.equal(raw.bottomNavigatorShowStatistics, false);
  assert.equal(raw.bottomNavigatorShowNote, true);
  h.close();
  const reopened = new h.ReaderStore();
  await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadHomeNavigationPreferences(), { showStatistics: false, showNotes: true });
  assert.equal((await reopened.loadReadingStatistics('week', h.state.now)).totalDurationMs, 0);
  h.close();
});

for (const stage of ['beforePreferenceFlush', 'afterPreferenceFlush']) {
  test('failed ' + stage + ' navigation save durably restores prior preferences before reporting failure', async () => {
    const h = await harness().open();
    await h.store.saveHomeNavigationPreferences({ showStatistics: false, showNotes: true });
    let attempts = 0;
    h.state.hooks[stage] = () => { if (++attempts === 1) throw new Error('injected preference failure'); };
    await assert.rejects(h.store.saveHomeNavigationPreferences({ showStatistics: true, showNotes: false }), /injected preference failure/);
    assert.equal(attempts, 2, 'restoring the previous values must be flushed before rejecting');
    const expected = { showStatistics: false, showNotes: true };
    assert.deepEqual(await h.store.loadHomeNavigationPreferences(), expected);
    const raw = JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8'));
    assert.equal(raw.bottomNavigatorShowStatistics, false); assert.equal(raw.bottomNavigatorShowNote, true);
    h.close();
    const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
    assert.deepEqual(await reopened.loadHomeNavigationPreferences(), expected);
    h.close();
  });
}

test('failed navigation recovery reports uncertain durable state and releases the serialized queue', async () => {
  const h = await harness().open();
  h.state.hooks.beforePreferenceFlush = () => { throw new Error('disk remains unavailable'); };
  await assert.rejects(h.store.saveHomeNavigationPreferences({ showStatistics: false, showNotes: false }), /保存和恢复均失败/);
  delete h.state.hooks.beforePreferenceFlush;
  await h.store.saveHomeNavigationPreferences({ showStatistics: true, showNotes: false });
  assert.deepEqual(await h.store.loadHomeNavigationPreferences(), { showStatistics: true, showNotes: false });
  h.close();
});

async function dashboardActivity(h, id, date, durationMs, bookId = '', sessionId = id, lastReadAt = h.state.now) {
  await h.store.saveReadingActivity({ batchId: id, sessionId, date, durationMs, bookId, lastReadAt });
}

function dashboardAnnotation(h, id, bookId, kind = 'highlight') {
  const value = { id, bookId, title: '笔记所属书', text: '真实摘录 ' + id, note: '真实想法 ' + id,
    location: 'epubcfi(/6/2!/4/2/1:7)' };
  h.sql('INSERT INTO reading_annotations (id,book_id,location,text,chapter,kind,color,note,created_at,updated_at,progress) ' +
    'VALUES (?,?,?,?,?,?,?,?,?,?,?)', [id, bookId, value.location, value.text, '真实章节', kind, '#66ccff', value.note, 100, 200, 0.5]);
  return value;
}

test('all-history totals and ranking span years while the selected heatmap stays within one bounded calendar year', async () => {
  const h = await harness(localTime(2026, 1, 4)).open();
  for (const id of ['book-a', 'book-b', 'book-zero']) insertBook(h, id, '真实 ' + id);
  for (const [id, date, duration, bookId, session] of [
    ['all-legacy', '2023-07-01', 500, '', 'legacy-session'],
    ['all-removed', '2024-02-29', 125, 'book-removed', 'removed-session'],
    ['all-before-year', '2025-12-31', 375, 'book-a', 'cross-year-session'],
    ['all-after-year', '2026-01-01', 625, 'book-a', 'cross-year-session'],
    ['all-zero', '2026-01-02', 0, 'book-zero', 'zero-session'],
    ['all-b-first', '2026-01-03', 250, 'book-b', 'book-b-session'],
    ['all-b-second', '2026-01-04', 125, 'book-b', 'book-b-session']
  ]) await dashboardActivity(h, id, date, duration, bookId, session);
  const all = await h.store.loadReadingStatistics('all', h.state.now);
  assert.equal(all.range.period, 'all');
  assert.equal(all.range.startDate, '2026-01-01');
  assert.equal(all.range.endDate, '2026-12-31');
  assert.match(all.range.label, /全部.*2026/);
  assert.equal(all.days.length, 365);
  assert.ok(all.days.every(day => day.date.startsWith('2026-')));
  assert.equal(all.days.reduce((sum, day) => sum + day.durationMs, 0), 1000, 'calendar days remain scoped to the anchor year');
  assert.equal(all.totalDurationMs, 2000, 'all-history summary includes years outside the displayed calendar');
  assert.equal(all.sessionCount, 5, 'a session spanning New Year is counted once');
  assert.equal(all.activeDays, 6, 'positive-duration dates count over the entire history');
  assert.equal(all.bookCount, 4, 'removed IDs and marker-only books remain known historical IDs');
  assert.equal(all.unassignedDurationMs, 500);
  assert.deepEqual(all.years, [2023, 2024, 2025, 2026]);
  assert.deepEqual(all.books.map(book => [book.bookId, book.durationMs]),
    [['book-a', 1000], ['', 500], ['book-b', 375], ['book-removed', 125], ['book-zero', 0]]);
  assert.equal(all.books.find(book => book.bookId === 'book-removed').removed, true);
  assert.equal(all.rankingDurationMs, 2000);
  const leap = await h.store.loadReadingStatistics('all', localTime(2024, 2, 29));
  assert.equal(leap.days.length, 366);
  assert.equal(leap.days.reduce((sum, day) => sum + day.durationMs, 0), 125);
  assert.equal(leap.totalDurationMs, all.totalDurationMs);
  assert.deepEqual(leap.books, all.books);
  assert.equal(h.readingDateKey(h.statistics.shiftStatisticsAnchor('all', leap.range.anchor, 1)), '2025-01-01');
  const selected = await h.store.loadReadingStatistics('all', h.state.now, '2026-01-03');
  assert.equal(selected.totalDurationMs, all.totalDurationMs);
  assert.equal(selected.activeDays, all.activeDays);
  assert.deepEqual(selected.days, all.days);
  assert.equal(selected.rankingDate, '2026-01-03');
  assert.equal(selected.rankingDurationMs, 250);
  assert.deepEqual(selected.books.map(book => book.bookId), ['book-b']);
  const blank = await h.store.loadReadingStatistics('all', h.state.now, '2026-01-05');
  assert.deepEqual(blank.books, []);
  assert.equal(blank.rankingDurationMs, 0);
  assert.equal(blank.totalDurationMs, 2000);
  const bounded = await h.store.loadReadingStatistics('year', h.state.now);
  assert.equal(bounded.totalDurationMs, 1000);
  assert.equal(bounded.activeDays, 3);
  assert.deepEqual(bounded.years, all.years, 'year navigation is derived from all historical record years');
  h.close();
  const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadReadingStatistics('all', localTime(2026, 1, 4)), all);
  h.close();
});

test('an empty dashboard returns complete zero-filled local date arrays and nullable book and note cards', async () => {
  const h = await harness(localTime(2027, 1, 4)).open();
  const expected = { totalDurationMs: 0, readingDays: 0, booksRead: 0, libraryBooks: 0, notesCount: 0,
    finishedBooks: 0, inProgressBooks: 0, currentStreak: 0, longestStreak: 0, weekDurationMs: 0, monthDurationMs: 0 };
  const summary = await h.store.loadDashboardSummary();
  for (const [key, value] of Object.entries(expected)) assert.equal(summary[key], value, key);
  for (const [key, count, first] of [['last7', 7, '2026-12-29'], ['last30', 30, '2026-12-06']]) {
    assert.equal(summary[key].length, count);
    assert.equal(summary[key][0].date, first);
    assert.equal(summary[key].at(-1).date, '2027-01-04');
    assert.ok(summary[key].every(day => day.durationMs === 0 && day.sessionCount === 0));
  }
  assert.equal(summary.topBook, null);
  assert.equal(summary.continueBook, null);
  assert.equal(summary.highlight, null);
  assert.deepEqual(summary.completionBooks, []);
  const all = await h.store.loadReadingStatistics('all', h.state.now);
  assert.deepEqual(all.years, []);
  assert.equal(all.days.length, 365);
  assert.equal(all.totalDurationMs, 0);
  summary.last7[0].durationMs = 99;
  assert.equal((await h.store.loadDashboardSummary()).last7[0].durationMs, 0, 'query results do not share mutable day objects');
  h.close();
});

test('dashboard counts recorded zero days, removed books, notes and cross-year streaks with exact last7 and last30 totals', async () => {
  const h = await harness(localTime(2027, 1, 4)).open();
  for (const id of ['book-a', 'book-b', 'book-zero', 'book-unused', 'book-gone']) insertBook(h, id, '真实 ' + id);
  h.sql('UPDATE books SET progress = 1 WHERE id = ?', ['book-a']);
  h.sql('UPDATE books SET progress = 0.998999 WHERE id = ?', ['book-b']);
  h.sql('UPDATE books SET progress = 0.5 WHERE id = ?', ['book-unused']);
  for (const [id, date, ms, bookId, session] of [
    ['dash-old', '2025-07-01', 100, '', 'old'],
    ['dash-before30', '2026-12-05', 200, 'book-gone', 'gone'],
    ['dash-first30', '2026-12-06', 300, 'book-a', 'a-first'],
    ['dash-before7', '2026-12-28', 400, 'book-a', 'a-before7'],
    ['dash-first7', '2026-12-29', 0, 'book-zero', 'zero'],
    ['dash-a-part1', '2026-12-30', 200, 'book-a', 'a-same-day'],
    ['dash-a-part2', '2026-12-30', 400, 'book-a', 'a-same-day'],
    ['dash-year-end', '2026-12-31', 0, 'book-a', 'year-end'],
    ['dash-year-start', '2027-01-01', 700, 'book-b', 'year-start'],
    ['dash-after-gap', '2027-01-03', 0, 'book-b', 'after-gap'],
    ['dash-today-part1', '2027-01-04', 250, 'book-b', 'today-one'],
    ['dash-today-part2', '2027-01-04', 650, 'book-b', 'today-two']
  ]) {
    const [year, month, day] = date.split('-').map(Number);
    await dashboardActivity(h, id, date, ms, bookId, session, localTime(year, month, day));
  }
  dashboardAnnotation(h, 'dash-highlight', 'book-a', 'highlight');
  dashboardAnnotation(h, 'dash-underline', 'book-b', 'underline');
  await h.store.addBookmark('book-a', 'epubcfi(/6/2!/4/2/1:8)', '真实书签A', 0.5, '真实书签摘录');
  await h.store.addBookmark('book-b', 'epubcfi(/6/2!/4/2/1:9)', '空摘录书签B', 0.5, '');
  await h.store.removeBook('book-gone');
  h.state.trace.length = 0;
  const summary = await h.store.loadDashboardSummary(h.state.now);
  assert.equal(summary.totalDurationMs, 3200);
  assert.equal(summary.readingDays, 10, 'opened markers are recorded days even when their duration is zero');
  assert.equal(summary.booksRead, 4, 'distinct nonempty historical IDs include removed and marker-only books');
  assert.equal(summary.libraryBooks, 4);
  assert.equal(summary.finishedBooks, 1);
  assert.equal(summary.inProgressBooks, 2);
  assert.equal(summary.notesCount, 4, 'highlights, underlines and bookmarks each contribute one note');
  assert.equal(summary.currentStreak, 2);
  assert.equal(summary.longestStreak, 5, 'Dec 28 through Jan 1 includes zero-duration opened days');
  assert.equal(summary.weekDurationMs, 900, 'natural Monday week is clipped at the anchor date');
  assert.equal(summary.monthDurationMs, 1600);
  assert.deepEqual(summary.last7.map(day => [day.date, day.durationMs, day.sessionCount]), [
    ['2026-12-29', 0, 1], ['2026-12-30', 600, 1], ['2026-12-31', 0, 1], ['2027-01-01', 700, 1],
    ['2027-01-02', 0, 0], ['2027-01-03', 0, 1], ['2027-01-04', 900, 2]
  ]);
  assert.equal(summary.last7.reduce((sum, day) => sum + day.durationMs, 0), 2200);
  assert.equal(summary.last30.length, 30);
  assert.equal(summary.last30[0].date, '2026-12-06');
  assert.equal(summary.last30[0].durationMs, 300);
  assert.equal(summary.last30.reduce((sum, day) => sum + day.durationMs, 0), 2900);
  assert.equal(summary.topBook.bookId, 'book-b');
  assert.equal(summary.topBook.durationMs, 1600);
  assert.equal(summary.continueBook.bookId, 'book-b');
  assert.equal(summary.completionBooks.length, 0, 'completion candidates use the specified 60% to 93% interval');
  assert.ok(['dash-highlight', 'dash-underline'].includes(summary.highlight.id) || summary.highlight.location.endsWith(':8)') || summary.highlight.location.endsWith(':9)'));
  assert.ok(h.state.trace.every(operation => operation.type === 'querySql'), 'dashboard loading is read-only');
  const yesterday = await h.store.loadDashboardSummary(localTime(2027, 1, 5));
  assert.equal(yesterday.currentStreak, 2, 'a streak remains current until the day after its most recent recorded day');
  const broken = await h.store.loadDashboardSummary(localTime(2027, 1, 6));
  assert.equal(broken.currentStreak, 0);
  assert.equal(broken.longestStreak, 5);
  await h.store.removeBook('book-a');
  const removed = await h.store.loadDashboardSummary(h.state.now);
  assert.equal(removed.totalDurationMs, 3200);
  assert.equal(removed.booksRead, 4);
  assert.equal(removed.readingDays, 10);
  assert.equal(removed.libraryBooks, 3);
  assert.equal(removed.finishedBooks, 0);
  assert.equal(removed.notesCount, 2, 'book deletion removes its notes but retains historical reading IDs');
  h.close();
});

test('dashboard streak helpers deduplicate local calendar dates across New Year and both DST transitions', () => {
  const h = harness();
  const { dashboardReadingStreak, trailingReadingDays } = h.dashboardStatistics;
  const dates = ['2027-01-04', '2026-12-31', '2027-01-01', '2026-12-30', '2027-01-03', '2026-12-31'];
  assert.deepEqual(dashboardReadingStreak(dates, '2027-01-04'), { current: 2, longest: 3 });
  assert.deepEqual(dashboardReadingStreak(dates, '2027-01-05'), { current: 2, longest: 3 });
  assert.deepEqual(dashboardReadingStreak(dates, '2027-01-06'), { current: 0, longest: 3 });
  assert.deepEqual(dashboardReadingStreak([], '2027-01-04'), { current: 0, longest: 0 });
  assert.equal(trailingReadingDays(localTime(2027, 1, 4), 30)[0].date, '2026-12-06');
  const previous = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    assert.deepEqual(dashboardReadingStreak(['2026-03-07', '2026-03-08', '2026-03-09'], '2026-03-09'), { current: 3, longest: 3 });
    assert.deepEqual(dashboardReadingStreak(['2026-10-31', '2026-11-01', '2026-11-02'], '2026-11-02'), { current: 3, longest: 3 });
    assert.deepEqual(trailingReadingDays(localTime(2026, 3, 9), 4).map(day => day.date),
      ['2026-03-06', '2026-03-07', '2026-03-08', '2026-03-09']);
    assert.deepEqual(trailingReadingDays(localTime(2026, 11, 2), 4).map(day => day.date),
      ['2026-10-30', '2026-10-31', '2026-11-01', '2026-11-02']);
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
    h.close();
  }
});

for (const kind of ['highlight', 'underline', 'bookmark']) {
  test('dashboard random ' + kind + ' card preserves its unique real CFI and fields including an empty bookmark', async () => {
    const h = await harness().open();
    insertBook(h, 'note-book', '笔记所属书');
    let expected;
    if (kind === 'bookmark') {
      const mark = await h.store.addBookmark('note-book', 'epubcfi(/6/8!/4/2/1:23)', '没有摘录的书签', 0.7, '');
      expected = { id: mark.id, bookId: mark.bookId, title: '笔记所属书', text: '', note: '', location: mark.location };
    } else {
      expected = dashboardAnnotation(h, 'only-' + kind, 'note-book', kind);
    }
    const summary = await h.store.loadDashboardSummary();
    assert.equal(summary.notesCount, 1);
    assert.deepEqual(summary.highlight, expected, 'one real source row makes the random result deterministic without replacing RANDOM()');
    h.close();
    const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
    assert.deepEqual((await reopened.loadDashboardSummary()).highlight, expected);
    h.close();
  });
}

test('completion candidates apply the inclusive 60% and exclusive 93% thresholds and return only five in stable order', async () => {
  const h = await harness().open();
  for (const [id, progress] of [['fresh', 0], ['below', 0.599999], ['ceiling', 0.93], ['finished', 0.999], ['full', 1],
    ['low', 0.6], ['mid', 0.7], ['tie-a', 0.85], ['tie-b', 0.85], ['high', 0.9], ['limit', 0.929999]]) {
    insertBook(h, id, '真实进度 ' + id);
    h.sql('UPDATE books SET progress = ? WHERE id = ?', [progress, id]);
  }
  const summary = await h.store.loadDashboardSummary();
  assert.equal(summary.libraryBooks, 11);
  assert.equal(summary.finishedBooks, 2);
  assert.equal(summary.inProgressBooks, 8);
  assert.deepEqual(summary.completionBooks.map(book => book.bookId), ['limit', 'high', 'tie-a', 'tie-b', 'mid']);
  assert.ok(summary.completionBooks.every(book => book.progress >= 0.6 && book.progress < 0.93 && book.durationMs === 0 && !book.removed));
  h.sql('UPDATE books SET progress = 0.93 WHERE id = ?', ['high']);
  const after = await h.store.loadDashboardSummary();
  assert.deepEqual(after.completionBooks.map(book => book.bookId), ['limit', 'tie-a', 'tie-b', 'mid', 'low']);
  assert.equal(after.completionBooks.at(-1).progress, 0.6);
  assert.equal(after.totalDurationMs, 0, 'progress is never converted to invented reading duration');
  h.close();
});

test('continue reading prefers real activity on living books and falls back to saved read time then import time', async () => {
  const h = await harness().open();
  for (const id of ['fallback-a', 'fallback-b', 'fallback-c', 'removed-latest']) insertBook(h, id);
  h.sql('UPDATE books SET last_read_at = 500, created_at = 200 WHERE id = ?', ['fallback-a']);
  h.sql('UPDATE books SET last_read_at = 500, created_at = 300 WHERE id = ?', ['fallback-b']);
  h.sql('UPDATE books SET last_read_at = 0, created_at = 9999 WHERE id = ?', ['fallback-c']);
  h.sql('UPDATE books SET last_read_at = 0, created_at = 1 WHERE id = ?', ['removed-latest']);
  assert.equal((await h.store.loadDashboardSummary()).continueBook.bookId, 'fallback-b');
  await dashboardActivity(h, 'continue-a', '2026-12-09', 250, 'fallback-a', 'continue-a', 100);
  await dashboardActivity(h, 'continue-removed', '2026-12-10', 5000, 'removed-latest', 'continue-removed', 10000);
  await h.store.removeBook('removed-latest');
  const recorded = await h.store.loadDashboardSummary();
  assert.equal(recorded.continueBook.bookId, 'fallback-a', 'activity timestamp wins over a larger book.last_read_at with no recorded activity');
  assert.equal(recorded.continueBook.durationMs, 250);
  assert.equal(recorded.topBook.bookId, 'fallback-a', 'removed activity cannot become an actionable book card');
  assert.equal(recorded.booksRead, 2, 'the historical reading count still retains the removed ID');
  await dashboardActivity(h, 'continue-b', '2026-12-10', 0, 'fallback-b', 'continue-b', 200);
  assert.equal((await h.store.loadDashboardSummary()).continueBook.bookId, 'fallback-b', 'a later opened marker is a real recent reading record');
  h.sql('UPDATE books SET last_read_at = 0 WHERE id IN (?, ?)', ['fallback-a', 'fallback-b']);
  h.sql('DELETE FROM reading_activity');
  assert.equal((await h.store.loadDashboardSummary()).continueBook.bookId, 'fallback-c', 'when all saved reading times are zero the newest import is available');
  h.close();
});

test('dashboard reads wait for queued activity snapshots and exclude notes queued after the summary starts', async () => {
  const h = await harness().open();
  insertBook(h, 'queue-dashboard');
  let entered;
  let release;
  let reached = new Promise(resolve => { entered = resolve; });
  let blocked = new Promise(resolve => { release = resolve; });
  h.state.hooks.beforeSql = async sql => {
    if (sql.startsWith('INSERT OR IGNORE INTO reading_activity')) { entered(); await blocked; }
  };
  const activity = { batchId: 'dashboard-queued', sessionId: 'dashboard-queued', bookId: 'queue-dashboard',
    date: '2026-12-10', durationMs: 750, lastReadAt: h.state.now };
  const writing = h.store.saveReadingActivity(activity);
  activity.bookId = 'mutated-book'; activity.durationMs = 99999;
  await reached;
  h.state.trace.length = 0;
  const reading = h.store.loadDashboardSummary(h.state.now);
  await turn();
  assert.deepEqual(h.state.trace, [], 'dashboard queries cannot overtake a queued write');
  release(); await writing;
  const first = await reading;
  assert.equal(first.totalDurationMs, 750);
  assert.equal(first.topBook.bookId, 'queue-dashboard');
  delete h.state.hooks.beforeSql;
  reached = new Promise(resolve => { entered = resolve; });
  blocked = new Promise(resolve => { release = resolve; });
  h.state.hooks.beforeQuery = async sql => {
    if (sql.startsWith('SELECT COALESCE(SUM(duration_ms),0) AS total_ms, COUNT(DISTINCT local_date)')) { entered(); await blocked; }
  };
  const snapshot = h.store.loadDashboardSummary(h.state.now);
  await reached;
  const note = h.store.saveAnnotation({ id: 'later-dashboard-note', bookId: 'queue-dashboard', location: 'epubcfi(/6/2!/4/2/1:7)',
    text: '稍后排队的真实摘录', chapter: '章节', kind: 'highlight', color: '#66ccff', note: '想法', createdAt: 100, updatedAt: 100, progress: 0.5 });
  release();
  const beforeNote = await snapshot;
  assert.equal(beforeNote.notesCount, 0);
  assert.equal(beforeNote.highlight, null, 'all dashboard subqueries observe the same serialized read position');
  await note;
  delete h.state.hooks.beforeQuery;
  const afterNote = await h.store.loadDashboardSummary(h.state.now);
  assert.equal(afterNote.notesCount, 1);
  assert.equal(afterNote.highlight.id, 'later-dashboard-note');
  h.close();
});

test('dashboard layout normalizes an ordered set, snapshots caller input and survives a fresh store', async () => {
  const h = harness();
  const preferences = { statisticsDashboardTiles: JSON.stringify(['notesTotal', 'unknown', 'totalTime', 'notesTotal', null, 42]),
    preserveUnrelated: 'must survive layout writes' };
  fs.writeFileSync(privatePath(path.join(h.filesDir, 'reader_settings.json')), JSON.stringify(preferences));
  await h.open();
  assert.deepEqual(await h.store.loadDashboardTiles(), ['notesTotal', 'totalTime']);
  const values = ['continueReading', 'ghost', 'readingStreak', 'continueReading', 'booksTotal'];
  const saving = h.store.saveDashboardTiles(values);
  values.splice(0, values.length, 'totalTime');
  await saving;
  const expected = ['continueReading', 'readingStreak', 'booksTotal'];
  assert.deepEqual(await h.store.loadDashboardTiles(), expected);
  const loaded = await h.store.loadDashboardTiles(); loaded.reverse(); loaded.push('unknown');
  assert.deepEqual(await h.store.loadDashboardTiles(), expected);
  const raw = JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8'));
  assert.equal(raw.statisticsDashboardTiles, JSON.stringify(expected), 'canonical preference is an ordered JSON string');
  assert.equal(raw.preserveUnrelated, preferences.preserveUnrelated);
  h.close();
  const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadDashboardTiles(), expected);
  h.close();
});

test('empty, unknown and malformed dashboard layouts use independent default arrays', async () => {
  const expected = ['readingDaysTotal', 'booksTotal', 'periodSummary', 'topBook', 'readingStreak',
    'randomHighlight', 'completionProgress', 'readingDurationLast7', 'readingDurationLast30'];
  for (const stored of ['', '[]', '["unknown"]', '{"not":"an array"}', 'not valid JSON', 42]) {
    const h = harness();
    fs.writeFileSync(privatePath(path.join(h.filesDir, 'reader_settings.json')), JSON.stringify({ statisticsDashboardTiles: stored }));
    await h.open();
    assert.deepEqual(await h.store.loadDashboardTiles(), expected);
    assert.deepEqual(h.dashboardLayout.normalizeDashboardTiles([]), expected);
    const normalized = h.dashboardLayout.normalizeDashboardTiles(['topBook', 'topBook', 'unknown', 'notesTotal']);
    assert.deepEqual(normalized, ['topBook', 'notesTotal']);
    normalized.push('randomHighlight');
    assert.deepEqual(h.dashboardLayout.normalizeDashboardTiles(['topBook', 'notesTotal']), ['topBook', 'notesTotal']);
    await h.store.saveDashboardTiles([]);
    assert.deepEqual(await h.store.loadDashboardTiles(), expected);
    assert.equal(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')).statisticsDashboardTiles, JSON.stringify(expected));
    h.close();
  }
});

for (const stage of ['beforePreferenceFlush', 'afterPreferenceFlush']) {
  test('dashboard ' + stage + ' save failure durably restores the previous ordered layout', async () => {
    const h = await harness().open();
    const previous = ['continueReading', 'notesTotal', 'totalTime'];
    await h.store.saveDashboardTiles(previous);
    let attempts = 0;
    h.state.hooks[stage] = () => { if (++attempts === 1) throw new Error('injected dashboard preference failure'); };
    await assert.rejects(h.store.saveDashboardTiles(['topBook', 'readingStreak']), /injected dashboard preference failure/);
    assert.equal(attempts, 2, 'restoration is flushed even when the failed save already reached disk');
    assert.deepEqual(await h.store.loadDashboardTiles(), previous);
    const raw = JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8'));
    assert.equal(raw.statisticsDashboardTiles, JSON.stringify(previous));
    h.close();
    const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
    assert.deepEqual(await reopened.loadDashboardTiles(), previous);
    h.close();
  });
}

test('a failed dashboard layout recovery reports uncertainty and releases the queue for a subsequent save', async () => {
  const h = await harness().open();
  const previous = ['notesTotal', 'readingDaysTotal'];
  await h.store.saveDashboardTiles(previous);
  h.state.hooks.beforePreferenceFlush = () => { throw new Error('dashboard disk remains unavailable'); };
  await assert.rejects(h.store.saveDashboardTiles(['totalTime']), /仪表板保存和恢复均失败/);
  assert.deepEqual(await h.store.loadDashboardTiles(), previous);
  delete h.state.hooks.beforePreferenceFlush;
  await h.store.saveDashboardTiles(['continueReading', 'topBook']);
  assert.deepEqual(await h.store.loadDashboardTiles(), ['continueReading', 'topBook']);
  h.close();
  const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.loadDashboardTiles(), ['continueReading', 'topBook']);
  h.close();
});

test('per-book dashboard history isolates books, deduplicates sessions and zero-fills exactly the trailing 30 local dates', async () => {
  const h = await harness(localTime(2027, 1, 4)).open();
  insertBook(h, 'history-a'); insertBook(h, 'history-b');
  for (const [id, date, ms, bookId, session] of [
    ['history-a-before', '2026-12-05', 9000, 'history-a', 'outside'],
    ['history-a-first1', '2026-12-06', 125, 'history-a', 'same-first-session'],
    ['history-a-first2', '2026-12-06', 175, 'history-a', 'same-first-session'],
    ['history-b-first', '2026-12-06', 7000, 'history-b', 'same-first-session'],
    ['history-a-marker', '2027-01-03', 0, 'history-a', 'marker-session'],
    ['history-a-today1', '2027-01-04', 250, 'history-a', 'today-session-one'],
    ['history-a-today2', '2027-01-04', 400, 'history-a', 'today-session-two'],
    ['history-b-today', '2027-01-04', 8000, 'history-b', 'today-session-one'],
    ['history-a-future', '2027-01-05', 11000, 'history-a', 'future-session'],
    ['history-legacy', '2027-01-04', 12000, '', 'legacy-session']
  ]) await dashboardActivity(h, id, date, ms, bookId, session);
  const days = await h.store.loadDashboardBookDays('history-a');
  assert.equal(days.length, 30);
  assert.equal(days[0].date, '2026-12-06');
  assert.equal(days.at(-1).date, '2027-01-04');
  assert.equal(new Set(days.map(day => day.date)).size, 30);
  assert.deepEqual(days.filter(day => day.durationMs > 0 || day.sessionCount > 0), [
    { date: '2026-12-06', durationMs: 300, sessionCount: 1 },
    { date: '2027-01-03', durationMs: 0, sessionCount: 1 },
    { date: '2027-01-04', durationMs: 650, sessionCount: 2 }
  ]);
  assert.equal(days.reduce((sum, day) => sum + day.durationMs, 0), 950, 'before-window, future, other-book and unassigned data are excluded');
  assert.equal(days.filter(day => day.sessionCount === 0 && day.durationMs === 0).length, 27);
  const other = await h.store.loadDashboardBookDays('history-b', h.state.now);
  assert.equal(other.reduce((sum, day) => sum + day.durationMs, 0), 15000);
  assert.equal(other[0].sessionCount, 1);
  assert.equal(other.at(-1).sessionCount, 1);
  const missing = await h.store.loadDashboardBookDays('history-missing', h.state.now);
  assert.equal(missing.length, 30);
  assert.ok(missing.every(day => day.durationMs === 0 && day.sessionCount === 0));
  days[0].durationMs = -1;
  assert.equal((await h.store.loadDashboardBookDays('history-a', h.state.now))[0].durationMs, 300);
  h.close();
});

function seedV7(h) {
  const fixture = seedV6(h);
  const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
  db.exec(`ALTER TABLE reading_activity ADD COLUMN book_id TEXT NOT NULL DEFAULT '';
    UPDATE reading_activity SET book_id = 'old-book' WHERE batch_id = 'old-batch-a';
    CREATE INDEX IF NOT EXISTS bookmarks_book ON bookmarks(book_id, created_at DESC);
    CREATE INDEX IF NOT EXISTS reading_activity_date ON reading_activity(local_date);
    CREATE INDEX IF NOT EXISTS reading_activity_session ON reading_activity(session_id);
    CREATE INDEX IF NOT EXISTS reading_activity_book_date ON reading_activity(book_id, local_date);
    CREATE INDEX IF NOT EXISTS shelf_book_groups_group ON shelf_book_groups(group_id);
    CREATE INDEX IF NOT EXISTS reading_annotations_book_updated ON reading_annotations(book_id, updated_at DESC);
    CREATE INDEX IF NOT EXISTS reading_annotations_location ON reading_annotations(book_id, location);
    PRAGMA user_version = 7;`);
  const before = Object.fromEntries(Object.keys(fixture.before).map(table => [table, db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all()]));
  const columns = db.prepare('PRAGMA table_info(books)').all();
  db.close();
  const preferences = { ...fixture.preferences,
    shelf: JSON.stringify({ sort: 'title', format: 'epub', status: 'reading', group: 'old-group' }),
    notesViewSortField: 'createdTime', notesViewSortDirection: 'desc',
    notesExportSortField: 'createdTime', notesExportSortDirection: 'asc', notesExportMergeChapters: false,
    annotationType: 'underline', annotationColor: 'FF0000', autoMarkSelection: false,
    statisticsDashboardTiles: JSON.stringify(['continueReading', 'notesTotal', 'topBook']) };
  fs.writeFileSync(privatePath(path.join(h.filesDir, 'reader_settings.json')), JSON.stringify(preferences));
  return { before, preferences, columns };
}

function seedV8(h) {
  const fixture = seedV7(h);
  const db = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
  db.exec(`CREATE TABLE book_tags (id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, color TEXT NOT NULL, created_at INTEGER NOT NULL);
    CREATE TABLE book_tag_links (book_id TEXT NOT NULL, tag_id TEXT NOT NULL, PRIMARY KEY(book_id,tag_id),
      FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE,
      FOREIGN KEY(tag_id) REFERENCES book_tags(id) ON DELETE CASCADE);
    CREATE INDEX book_tag_links_tag ON book_tag_links(tag_id);
    INSERT INTO book_tags VALUES ('keep-tag','keep tag','#123456',800);
    INSERT INTO book_tag_links VALUES ('old-book','keep-tag');
    PRAGMA user_version = 8;`);
  fixture.tags = db.prepare('SELECT * FROM book_tags ORDER BY rowid').all().map(row => ({ ...row }));
  fixture.links = db.prepare('SELECT * FROM book_tag_links ORDER BY rowid').all().map(row => ({ ...row }));
  db.close();
  return fixture;
}

test('real v8 upgrade adds only the v9 book detail extension and preserves tags across reopen', async () => {
  const h = harness();
  const fixture = seedV8(h);
  await h.open();
  assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
  assert.deepEqual(plainRows(h, 'SELECT * FROM book_tags ORDER BY rowid'), fixture.tags);
  assert.deepEqual(plainRows(h, 'SELECT * FROM book_tag_links ORDER BY rowid'), fixture.links);
  assert.deepEqual(h.sql('SELECT * FROM book_details'), []);
  assert.deepEqual(plainRows(h, 'PRAGMA table_info(book_details)').map(row => row.name),
    ['book_id', 'rating', 'cover_path', 'metadata_edited', 'updated_at']);
  assert.deepEqual(plainRows(h, 'PRAGMA foreign_key_list(book_details)').map(row => [row.table, row.from, row.to, row.on_delete]),
    [['books', 'book_id', 'id', 'CASCADE']]);
  assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  h.close();
  const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(plainRows(h, 'SELECT * FROM book_tags ORDER BY rowid'), fixture.tags);
  assert.deepEqual(plainRows(h, 'SELECT * FROM book_tag_links ORDER BY rowid'), fixture.links);
  assert.deepEqual(h.sql('SELECT * FROM book_details'), []);
  h.close();
});

for (const hook of ['beforeSql', 'afterSql']) {
  test('v9 details DDL ' + hook + ' failure rolls back the v8 database and retries safely', async () => {
    const h = harness();
    const fixture = seedV8(h);
    h.state.hooks[hook] = sql => {
      if (typeof sql === 'string' && sql.startsWith('CREATE TABLE IF NOT EXISTS book_details')) {
        throw new Error('injected v9 detail migration failure');
      }
    };
    await assert.rejects(h.open(), /injected v9 detail migration failure/);
    const raw = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
    try {
      assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 8);
      assert.equal(raw.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE name='book_details'").get().n, 0);
      assert.deepEqual(raw.prepare('SELECT * FROM book_tags ORDER BY rowid').all().map(row => ({ ...row })), fixture.tags);
      assert.deepEqual(raw.prepare('SELECT * FROM book_tag_links ORDER BY rowid').all().map(row => ({ ...row })), fixture.links);
    } finally { raw.close(); }
    assert.ok(h.state.databases.every(db => !connections.has(db)), 'failed initialization closes its database handle');
    delete h.state.hooks[hook];
    await h.open();
    assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
    assert.deepEqual(h.sql('SELECT * FROM book_details'), []);
    h.close();
  });
}

test('automatic and manual metadata preserve letters and isolate ratings from book state', async () => {
  const h = await harness().open();
  insertBook(h, 'detail-metadata-book', 'Original title');
  const before = await h.store.getBook('detail-metadata-book');
  assert.equal(await h.store.updateMetadata(before.id, 'Dune', 'Frank Herbert'), true);
  assert.equal((await h.store.getBook(before.id)).title, 'Dune', 'ordinary r/n letters stay intact');
  assert.equal(await h.store.updateMetadata(before.id, 'Dune\r\nMessiah', 'Frank\nHerbert'), true);
  assert.deepEqual([(await h.store.getBook(before.id)).title, (await h.store.getBook(before.id)).author],
    ['Dune Messiah', 'Frank Herbert']);
  await h.store.saveBookMetadata(before.id, 'Manual Dune', 'A Reader');
  assert.equal(await h.store.updateMetadata(before.id, 'EPUB title', 'EPUB author'), false);
  await h.store.setBookRating(before.id, 4.5);
  const details = await h.store.loadBookDetails(before.id);
  assert.deepEqual([details.book.title, details.book.author, details.rating, details.book.lastReadAt, details.book.progress],
    ['Manual Dune', 'A Reader', 4.5, before.lastReadAt, before.progress]);
  await assert.rejects(h.store.setBookRating(before.id, 4.25), /半星/);
  await assert.rejects(h.store.setBookRating(before.id, 5.5), /半星/);
  h.close();
});

test('manual edits roll back as one unit and never claim an unsuccessful edit or clear other fields', async () => {
  const h = await harness().open();
  try {
    insertBook(h, 'detail-rollback', 'Before');
    const id = 'detail-rollback';
    await h.store.setBookRating(id, 3.5);
    const before = await h.store.loadBookDetails(id);
    h.state.hooks.afterSql = sql => {
      if (sql.startsWith('INSERT INTO book_details (book_id,metadata_edited')) throw new Error('detail write interrupted');
    };
    await assert.rejects(h.store.saveBookMetadata(id, 'After', 'Someone'), /detail write interrupted/);
    delete h.state.hooks.afterSql;
    assert.deepEqual(await h.store.loadBookDetails(id), before);
    assert.equal(await h.store.updateMetadata(id, 'Automatic', 'Writer'), true);
    for (const title of ['  ', 'a'.repeat(513), 'bad\u0000title']) await assert.rejects(h.store.saveBookMetadata(id, title, 'Writer'));
    await assert.rejects(h.store.saveBookMetadata(id, 'Title', 'bad\u0000name'));
    await h.store.saveBookMetadata(id, ' My\r\nTitle ', '');
    await h.store.setBookRating(id, 0);
    const saved = await h.store.loadBookDetails(id);
    assert.deepEqual([saved.book.title, saved.book.author, saved.rating, saved.metadataEdited], ['My Title', '', 0, true]);
    h.close();
    await h.open();
    assert.deepEqual(await h.store.loadBookDetails(id), saved);
    assert.equal(await h.store.updateMetadata(id, 'Unwanted', 'Author'), false);
    await assert.rejects(h.store.setBookRating('absent', 4));
    await assert.rejects(h.store.loadBookDetails('absent'));
    assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  } finally { h.close(); }
});

test('book detail daily history is isolated by book and paginated by 50 actual reading dates', async () => {
  const h = await harness().open();
  insertBook(h, 'detail-history-book', 'History');
  insertBook(h, 'detail-history-other', 'Other');
  const firstDate = new Date(2026, 0, 1, 12);
  for (let index = 0; index < 61; index++) {
    const day = new Date(firstDate.getFullYear(), firstDate.getMonth(), firstDate.getDate() + index, 12);
    const key = day.getFullYear().toString() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
    h.sql('INSERT INTO reading_activity (batch_id,session_id,local_date,duration_ms,last_read_at,book_id) VALUES (?,?,?,?,?,?)',
      ['detail-day-' + index, 'detail-session-' + (index % 3), key, index === 0 ? 0 : 1000, day.getTime(), 'detail-history-book']);
  }
  h.sql('INSERT INTO reading_activity (batch_id,session_id,local_date,duration_ms,last_read_at,book_id) VALUES (?,?,?,?,?,?)',
    ['other-detail-day', 'other-session', '2026-01-01', 9999, firstDate.getTime(), 'detail-history-other']);
  const firstPage = await h.store.loadBookDetails('detail-history-book', 0);
  assert.equal(firstPage.dayCount, 61);
  assert.equal(firstPage.days.length, 50);
  assert.equal(firstPage.dayOffset, 0);
  assert.equal(firstPage.days[0].date, '2026-03-02');
  const lastPage = await h.store.loadBookDetails('detail-history-book', 50);
  assert.equal(lastPage.days.length, 11);
  assert.equal(lastPage.days.at(-1).date, '2026-01-01');
  assert.equal(lastPage.totalDurationMs, 60000);
  assert.equal((await h.store.loadBookDetails('detail-history-book', 999)).dayOffset, 50);
  await assert.rejects(h.store.loadBookDetails('detail-history-book', -1), /分页/);
  await assert.rejects(h.store.loadBookDetails('detail-history-book', 0.5), /分页/);
  const other = await h.store.loadBookDetails('detail-history-other');
  assert.equal(other.totalDurationMs, 9999);
  assert.equal(other.dayCount, 1);
  h.close();
});

function tagCoreSnapshot(h) {
  const tables = ['books', 'chapters', 'bookmarks', 'reading_annotations', 'reading_activity', 'shelf_groups', 'shelf_book_groups'];
  return { tables: Object.fromEntries(tables.map(table => [table, h.sql('SELECT * FROM ' + table + ' ORDER BY rowid')])),
    preferences: fs.existsSync(path.join(h.filesDir, 'reader_settings.json')) ? fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8') : '' };
}

async function tagFixture() {
  const h = await harness().open();
  insertBook(h, 'tag-book-a', '标签书A'); insertBook(h, 'tag-book-b', '标签书B');
  await h.store.saveProgress('tag-book-a', 'epubcfi(/6/2!/4/2/1:5)', 0.5, '保留章节');
  dashboardAnnotation(h, 'tag-note', 'tag-book-a');
  await h.store.addBookmark('tag-book-a', 'epubcfi(/6/2!/4/2/1:6)', '保留书签', 0.5, '摘录');
  await dashboardActivity(h, 'tag-activity', '2026-12-10', 1250, 'tag-book-a');
  h.group = await h.store.createShelfGroup('与标签独立的分组');
  await h.store.setBookShelfGroup('tag-book-a', h.group.id);
  await h.store.saveSettings({ fontSize: 22, lineHeight: 1.9, theme: 'sepia', flow: 'scrolled' });
  return h;
}

test('real v7 upgrade adds local tag and detail tables and preserves prior data through reopen', async () => {
  const h = harness();
  const fixture = seedV7(h);
  await h.open();
  assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
  for (const [table, rows] of Object.entries(fixture.before)) assert.deepEqual(h.sql('SELECT * FROM ' + table + ' ORDER BY rowid'), rows, table);
  assert.deepEqual(h.sql('PRAGMA table_info(books)'), fixture.columns, 'Book columns and persisted values are unchanged');
  assert.deepEqual(await h.store.listBookTags(), []);
  assert.deepEqual(await h.store.listBookTagLinks(), []);
  assert.deepEqual(h.sql('SELECT * FROM book_details'), [], 'the additive detail table starts empty');
  assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  assert.deepEqual(plainRows(h, 'PRAGMA foreign_key_list(book_tag_links)').map(row => [row.table, row.from, row.to, row.on_delete]).sort(),
    [['book_tags', 'tag_id', 'id', 'CASCADE'], ['books', 'book_id', 'id', 'CASCADE']]);
  assert.ok(h.sql('PRAGMA index_list(book_tag_links)').some(row => row.name === 'book_tag_links_tag'));
  assert.deepEqual(plainRows(h, 'PRAGMA table_info(book_tag_links)').filter(row => row.pk > 0).map(row => [row.name, row.pk]),
    [['book_id', 1], ['tag_id', 2]]);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')), fixture.preferences);
  assert.deepEqual(await h.store.loadDashboardTiles(), ['continueReading', 'notesTotal', 'topBook']);
  assert.deepEqual(await h.store.loadHomeNavigationPreferences(), { showStatistics: false, showNotes: false });
  const writes = h.state.trace;
  const begin = writes.findIndex(item => item.type === 'beginTransaction');
  const end = writes.findIndex(item => item.type === 'commit');
  for (const prefix of ['CREATE TABLE IF NOT EXISTS book_tags ', 'CREATE TABLE IF NOT EXISTS book_tag_links ',
    'CREATE INDEX IF NOT EXISTS book_tag_links_tag ', 'CREATE TABLE IF NOT EXISTS book_details ']) {
    const index = writes.findIndex(item => item.type === 'executeSql' && item.sql.startsWith(prefix));
    assert.ok(index > begin && index < end, prefix + ' stays within the migration transaction');
  }
  const versionWrite = writes.findIndex(item => item.type === 'version' && item.value === 9);
  assert.ok(versionWrite > begin && versionWrite < end, 'the v9 version write is inside the migration transaction');
  h.close();
  const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.getBookmarks('old-book'), [{ id: 'old-mark', bookId: 'old-book', location: 'saved-cfi',
    label: '旧书签', excerpt: '原文', note: '保留书签想法', progress: 0.4, createdAt: 200, updatedAt: 987 }]);
  assert.deepEqual(await reopened.listBookTags(), []);
  assert.equal((await reopened.loadReadingStatistics('all', h.state.now)).totalDurationMs, 2000);
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')), fixture.preferences);
  h.close();
});

const tagMigrationStages = [
  ['tags-table', 'CREATE TABLE IF NOT EXISTS book_tags '],
  ['links-table', 'CREATE TABLE IF NOT EXISTS book_tag_links '],
  ['links-index', 'CREATE INDEX IF NOT EXISTS book_tag_links_tag ']
];
for (const [stage, prefix] of tagMigrationStages) {
  for (const hook of ['beforeSql', 'afterSql']) {
    test('v8 ' + stage + ' ' + hook + ' failure rolls back all tag schema changes and retries from a real v7 database', async () => {
      const h = harness();
      const fixture = seedV7(h);
      h.state.hooks[hook] = sql => { if (sql.startsWith(prefix)) throw new Error('injected v8 tag migration failure'); };
      await assert.rejects(h.open(), /injected v8 tag migration/);
      assert.ok(h.state.databases.every(db => !connections.has(db)));
      const raw = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
      try {
        assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 7);
        assert.deepEqual(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('book_tags','book_tag_links','book_tag_links_tag')").all(), []);
        for (const [table, rows] of Object.entries(fixture.before)) assert.deepEqual(raw.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all(), rows, table);
      } finally { raw.close(); }
      assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')), fixture.preferences);
      delete h.state.hooks[hook];
      await h.open();
      assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
      assert.deepEqual(await h.store.listBookTags(), []);
      assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
      h.close();
    });
  }
}
for (const hook of ['beforeVersion', 'afterVersion']) {
  test('v9 ' + hook + ' failure rolls back tag and detail schema and version before a clean retry', async () => {
    const h = harness(); const fixture = seedV7(h);
    h.state.hooks[hook] = value => { if (value === 9) throw new Error('injected v9 version failure'); };
    await assert.rejects(h.open(), /injected v9 version/);
    const raw = new DatabaseSync(privatePath(path.join(h.filesDir, 'reader.db')));
    try {
      assert.equal(raw.prepare('PRAGMA user_version').get().user_version, 7);
      assert.deepEqual(raw.prepare("SELECT name FROM sqlite_master WHERE name IN ('book_tags','book_tag_links','book_tag_links_tag','book_details')").all(), []);
      for (const [table, rows] of Object.entries(fixture.before)) assert.deepEqual(raw.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all(), rows, table);
    } finally { raw.close(); }
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.filesDir, 'reader_settings.json'), 'utf8')), fixture.preferences);
    delete h.state.hooks[hook]; await h.open();
    assert.equal(h.sql('PRAGMA user_version')[0].user_version, 9);
    assert.deepEqual(await h.store.listBookTagLinks(), []);
    h.close();
  });
}

test('tag create trims names, canonicalizes colors and returns the first case-insensitive duplicate without changing its ID or color', async () => {
  const h = await tagFixture(); const before = tagCoreSnapshot(h);
  const first = await h.store.createBookTag('  History  ', '#AaBBcC');
  assert.deepEqual(first, { id: first.id, name: 'History', color: '#aabbcc', bookCount: 0 });
  const created = h.sql('SELECT * FROM book_tags WHERE id = ?', [first.id]);
  const duplicate = await h.store.createBookTag('history', '#112233');
  assert.deepEqual(duplicate, first);
  assert.deepEqual(h.sql('SELECT * FROM book_tags WHERE id = ?', [first.id]), created);
  const concurrent = await Promise.all([h.store.createBookTag('Concurrent', '#ABCDEF'), h.store.createBookTag(' concurrent ', '#000000')]);
  assert.equal(concurrent[0].id, concurrent[1].id);
  assert.equal(concurrent[1].color, '#abcdef');
  assert.equal((await h.store.listBookTags()).length, 2);
  for (const name of ['', '   ', 'x'.repeat(41), 'in\u0000side', 'in\u001fside', 'in\u007fside', null, 12]) {
    await assert.rejects(h.store.createBookTag(name, '#123456'), /标签|名称|字符/);
  }
  for (const color of ['#abc', '#12345678', '123456', 'red', '#xyzxyz', '', null, 12]) {
    await assert.rejects(h.store.createBookTag('valid', color), /颜色/);
  }
  assert.equal((await h.store.createBookTag('中'.repeat(40), '#000000')).name.length, 40);
  assert.deepEqual(tagCoreSnapshot(h), before, 'tag CRUD does not write books, progress, groups, notes, statistics or preferences');
  h.close();
});

test('tag rename may collide without merging IDs or links and same-name creation still returns the oldest matching tag', async () => {
  const h = await tagFixture(); const before = tagCoreSnapshot(h);
  const first = await h.store.createBookTag('One', '#112233');
  const second = await h.store.createBookTag('Two', '#445566');
  await h.store.addBookTag('tag-book-a', first.id);
  await h.store.addBookTag('tag-book-b', second.id);
  const links = await h.store.listBookTagLinks();
  const timestamps = h.sql('SELECT id,created_at FROM book_tags ORDER BY rowid');
  await h.store.updateBookTag(second.id, '  ONE  ', '#AABBCC');
  const tags = await h.store.listBookTags();
  assert.deepEqual(tags.map(tag => [tag.id, tag.name, tag.color, tag.bookCount]),
    [[first.id, 'One', '#112233', 1], [second.id, 'ONE', '#aabbcc', 1]]);
  assert.deepEqual(await h.store.listBookTagLinks(), links);
  assert.deepEqual(h.sql('SELECT id,created_at FROM book_tags ORDER BY rowid'), timestamps);
  assert.equal((await h.store.createBookTag('one', '#FFFFFF')).id, first.id);
  await assert.rejects(h.store.updateBookTag('missing-tag', 'Name', '#123456'), /不存在/);
  await assert.rejects(h.store.updateBookTag(first.id, 'bad\u0001name', '#123456'), /字符/);
  await assert.rejects(h.store.updateBookTag(first.id, 'Valid', '#abc'), /颜色/);
  assert.deepEqual(tagCoreSnapshot(h), before);
  h.close();
});

test('tags are many-to-many, add and remove are idempotent, counts survive reopen and groups remain independent', async () => {
  const h = await tagFixture(); const before = tagCoreSnapshot(h);
  const alpha = await h.store.createBookTag('Alpha', '#123456');
  const beta = await h.store.createBookTag('Beta', '#654321');
  await Promise.all([h.store.addBookTag('tag-book-a', alpha.id), h.store.addBookTag('tag-book-a', alpha.id)]);
  await h.store.addBookTag('tag-book-a', beta.id);
  await h.store.addBookTag('tag-book-b', alpha.id);
  const expected = [{ bookId: 'tag-book-a', tagId: alpha.id }, { bookId: 'tag-book-a', tagId: beta.id },
    { bookId: 'tag-book-b', tagId: alpha.id }].sort((a, b) => a.bookId.localeCompare(b.bookId) || a.tagId.localeCompare(b.tagId));
  assert.deepEqual(await h.store.listBookTagLinks(), expected);
  assert.deepEqual((await h.store.listBookTags()).map(tag => [tag.name, tag.bookCount]), [['Alpha', 2], ['Beta', 1]]);
  const tags = await h.store.listBookTags(); tags[0].name = 'caller mutation';
  const links = await h.store.listBookTagLinks(); links[0].bookId = 'caller mutation';
  assert.equal((await h.store.listBookTags())[0].name, 'Alpha');
  assert.deepEqual(await h.store.listBookTagLinks(), expected);
  await h.store.removeBookTag('tag-book-a', beta.id); await h.store.removeBookTag('tag-book-a', beta.id);
  assert.deepEqual((await h.store.listBookTags()).map(tag => [tag.name, tag.bookCount]), [['Alpha', 2], ['Beta', 0]]);
  assert.deepEqual(tagCoreSnapshot(h), before);
  const confirmed = await h.store.listBookTagLinks();
  h.close(); const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual(await reopened.listBookTagLinks(), confirmed);
  assert.deepEqual((await reopened.listBookTags()).map(tag => [tag.name, tag.bookCount]), [['Alpha', 2], ['Beta', 0]]);
  assert.deepEqual(await reopened.listShelfBookGroups(), [{ bookId: 'tag-book-a', groupId: h.group.id }]);
  h.close();
});

test('tag creation enforces the 200 global limit while an existing name remains reusable at capacity', async () => {
  const h = await harness().open();
  let first;
  for (let index = 0; index < 200; index++) {
    const tag = await h.store.createBookTag('Tag ' + index, '#123456');
    if (index === 0) first = tag;
  }
  assert.equal((await h.store.listBookTags()).length, 200);
  await assert.rejects(h.store.createBookTag('Overflow', '#abcdef'), /200/);
  assert.deepEqual(await h.store.createBookTag('tag 0', '#ffffff'), first);
  await h.store.deleteBookTag(first.id);
  assert.equal((await h.store.createBookTag('Replacement', '#abcdef')).name, 'Replacement');
  assert.equal((await h.store.listBookTags()).length, 200);
  h.close();
});

for (const hook of ['beforeSql', 'afterSql']) {
  test('failed ' + hook + ' tag deletion restores the tag and every book link without changing other data', async () => {
    const h = await tagFixture();
    const tag = await h.store.createBookTag('Delete me', '#abcdef');
    await h.store.addBookTag('tag-book-a', tag.id); await h.store.addBookTag('tag-book-b', tag.id);
    const core = tagCoreSnapshot(h); const beforeTags = await h.store.listBookTags(); const beforeLinks = await h.store.listBookTagLinks();
    h.state.hooks[hook] = sql => { if (sql.startsWith('DELETE FROM book_tags WHERE id')) throw new Error('injected delete failure'); };
    await assert.rejects(h.store.deleteBookTag(tag.id), /无法删除标签/);
    assert.deepEqual(await h.store.listBookTags(), beforeTags);
    assert.deepEqual(await h.store.listBookTagLinks(), beforeLinks);
    assert.deepEqual(tagCoreSnapshot(h), core);
    delete h.state.hooks[hook]; await h.store.deleteBookTag(tag.id);
    assert.deepEqual(await h.store.listBookTags(), []);
    assert.deepEqual(await h.store.listBookTagLinks(), []);
    assert.deepEqual(tagCoreSnapshot(h), core);
    h.close();
  });
}

test('tag attachment validates both endpoints and failed insert rolls back cleanly before a retry', async () => {
  const h = await tagFixture(); const tag = await h.store.createBookTag('Attach', '#123456');
  for (const [bookId, tagId] of [['missing-book', tag.id], ['tag-book-a', 'missing-tag']]) {
    await assert.rejects(h.store.addBookTag(bookId, tagId), /移除|不存在/);
  }
  h.state.hooks.afterSql = sql => { if (sql.startsWith('INSERT OR IGNORE INTO book_tag_links')) throw new Error('injected attach failure'); };
  await assert.rejects(h.store.addBookTag('tag-book-a', tag.id), /无法添加书籍标签/);
  assert.deepEqual(await h.store.listBookTagLinks(), []);
  delete h.state.hooks.afterSql; await h.store.addBookTag('tag-book-a', tag.id);
  assert.equal((await h.store.listBookTags())[0].bookCount, 1);
  assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  h.close();
});

test('setBookTags snapshots, deduplicates and validates every ID before atomically replacing only one book', async () => {
  const h = await tagFixture(); const core = tagCoreSnapshot(h);
  const tags = await Promise.all(['A', 'B', 'C'].map(name => h.store.createBookTag(name, '#123456')));
  await h.store.addBookTag('tag-book-a', tags[0].id); await h.store.addBookTag('tag-book-b', tags[0].id);
  const previous = await h.store.listBookTagLinks();
  h.state.trace.length = 0;
  await assert.rejects(h.store.setBookTags('tag-book-a', [tags[1].id, 'missing-tag']), /不存在/);
  assert.ok(!h.state.trace.some(item => item.type === 'executeSql' && /^(DELETE|INSERT).*book_tag_links/.test(item.sql)), 'invalid suffix is validated before any replacement write');
  assert.deepEqual(await h.store.listBookTagLinks(), previous);
  await assert.rejects(h.store.setBookTags('missing-book', [tags[0].id]), /移除/);
  for (const ids of [[tags[0].id, '../bad'], Array.from({ length: 201 }, (_, index) => 'tag-' + index), null]) {
    await assert.rejects(h.store.setBookTags('tag-book-a', ids), /标签|标识/);
  }
  let reached; let release;
  const entered = new Promise(resolve => { reached = resolve; }); const blocked = new Promise(resolve => { release = resolve; });
  let paused = false;
  h.state.hooks.beforeQuery = async sql => {
    if (!paused && sql.startsWith('SELECT * FROM books WHERE id')) { paused = true; reached(); await blocked; }
  };
  const ids = [tags[1].id, tags[1].id, tags[2].id];
  const saving = h.store.setBookTags('tag-book-a', ids); ids.splice(0, ids.length, tags[0].id);
  await entered; const reading = h.store.listBookTagLinks(); release(); await saving;
  const links = await reading;
  assert.deepEqual(links.filter(link => link.bookId === 'tag-book-a').map(link => link.tagId).sort(), [tags[1].id, tags[2].id].sort());
  assert.deepEqual(links.filter(link => link.bookId === 'tag-book-b'), [{ bookId: 'tag-book-b', tagId: tags[0].id }]);
  delete h.state.hooks.beforeQuery;
  await h.store.setBookTags('tag-book-a', []);
  assert.deepEqual(await h.store.listBookTagLinks(), [{ bookId: 'tag-book-b', tagId: tags[0].id }]);
  assert.deepEqual(tagCoreSnapshot(h), core);
  h.close();
});

for (const hook of ['beforeSql', 'afterSql']) {
  test('setBookTags ' + hook + ' suffix failure restores the original full set and leaves another book untouched', async () => {
    const h = await tagFixture(); const tags = await Promise.all(['Old', 'New prefix', 'New suffix'].map(name => h.store.createBookTag(name, '#123456')));
    await h.store.addBookTag('tag-book-a', tags[0].id); await h.store.addBookTag('tag-book-b', tags[0].id);
    const before = await h.store.listBookTagLinks();
    h.state.hooks[hook] = (sql, args) => {
      if (sql.startsWith('INSERT INTO book_tag_links') && args[1] === tags[2].id) throw new Error('injected replacement suffix failure');
    };
    await assert.rejects(h.store.setBookTags('tag-book-a', [tags[1].id, tags[2].id]), /无法保存书籍标签/);
    assert.deepEqual(await h.store.listBookTagLinks(), before);
    delete h.state.hooks[hook]; await h.store.setBookTags('tag-book-a', [tags[1].id, tags[2].id]);
    assert.equal((await h.store.listBookTagLinks()).length, 3);
    assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
    h.close();
  });
}

test('removing a tagged book cascades only its links and preserves global tags, the other book, groups and reading history', async () => {
  const h = await tagFixture();
  const shared = await h.store.createBookTag('Shared', '#123456');
  const exclusive = await h.store.createBookTag('Exclusive', '#abcdef');
  await h.store.setBookTags('tag-book-a', [shared.id, exclusive.id]); await h.store.addBookTag('tag-book-b', shared.id);
  const history = h.sql('SELECT * FROM reading_activity ORDER BY batch_id');
  const other = await h.store.getBook('tag-book-b'); const groups = await h.store.listShelfGroups();
  await h.store.removeBook('tag-book-a');
  assert.deepEqual(await h.store.listBookTagLinks(), [{ bookId: 'tag-book-b', tagId: shared.id }]);
  assert.deepEqual((await h.store.listBookTags()).map(tag => [tag.id, tag.name, tag.bookCount]),
    [[shared.id, 'Shared', 1], [exclusive.id, 'Exclusive', 0]]);
  assert.deepEqual(await h.store.getBook('tag-book-b'), other);
  assert.deepEqual(await h.store.listShelfGroups(), groups);
  assert.deepEqual(h.sql('SELECT * FROM reading_activity ORDER BY batch_id'), history);
  assert.equal((await h.store.loadReadingStatistics('all', h.state.now)).totalDurationMs, 1250);
  assert.deepEqual(h.sql('PRAGMA foreign_key_check'), []);
  h.close(); const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.equal((await reopened.listBookTags()).length, 2);
  assert.deepEqual(await reopened.listBookTagLinks(), [{ bookId: 'tag-book-b', tagId: shared.id }]);
  h.close();
});

test('independent tag rename and recolor preserve the other field after stale snapshots, a failed refresh and queued writes', async () => {
  const h = await tagFixture();
  const core = tagCoreSnapshot(h);
  const original = await h.store.createBookTag('Original name', '#123456');
  await h.store.addBookTag('tag-book-a', original.id);
  const staleNameEditor = { ...(await h.store.listBookTags())[0] };
  const staleColorEditor = { ...staleNameEditor };
  await h.store.recolorBookTag(staleColorEditor.id, '#AABBCC');
  h.state.hooks.beforeQuery = sql => {
    if (sql.includes('FROM book_tags t ORDER BY t.rowid')) throw new Error('injected tag refresh failure');
  };
  await assert.rejects(h.store.listBookTags(), /injected tag refresh failure/);
  delete h.state.hooks.beforeQuery;
  await h.store.renameBookTag(staleNameEditor.id, '  Renamed after failed refresh  ');
  assert.deepEqual((await h.store.listBookTags())[0], { id: original.id, name: 'Renamed after failed refresh', color: '#aabbcc', bookCount: 1 },
    'renaming from an older editor cannot restore its stale color');
  await h.store.recolorBookTag(staleColorEditor.id, '#DDEEFF');
  assert.equal((await h.store.listBookTags())[0].name, 'Renamed after failed refresh',
    'recoloring from an older editor cannot restore its stale name');
  let reached; let release; let paused = false;
  const entered = new Promise(resolve => { reached = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  h.state.hooks.beforeSql = async sql => {
    if (!paused && sql.startsWith('UPDATE book_tags SET name = ? WHERE id = ?')) {
      paused = true; reached(); await blocked;
    }
  };
  const renaming = h.store.renameBookTag(original.id, 'Queued final name');
  await entered;
  const recoloring = h.store.recolorBookTag(staleColorEditor.id, '#ABCDEF');
  release();
  await Promise.all([renaming, recoloring]);
  delete h.state.hooks.beforeSql;
  const expected = { id: original.id, name: 'Queued final name', color: '#abcdef', bookCount: 1 };
  assert.deepEqual((await h.store.listBookTags())[0], expected);
  assert.deepEqual(tagCoreSnapshot(h), core, 'independent tag edits do not touch book data or preferences');
  await assert.rejects(h.store.renameBookTag('missing-tag', 'Name'), /不存在/);
  await assert.rejects(h.store.recolorBookTag('missing-tag', '#123456'), /不存在/);
  h.close();
  const reopened = new h.ReaderStore(); await reopened.init({ filesDir: h.filesDir });
  assert.deepEqual((await reopened.listBookTags())[0], expected);
  h.close();
});

after(() => {
  for (const db of connections) db.close();
  connections.clear();
  const absolute = path.resolve(temporary);
  assert.equal(path.dirname(absolute), path.resolve(os.tmpdir()));
  assert.ok(path.basename(absolute).startsWith('paperboat-reading-stats-'));
  fs.rmSync(absolute, { recursive: true, force: true });
});
