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
  const state = { now, hooks: {}, timers: new Map(), nextTimer: 0, databases: [] };
  class ClockDate extends Date {
    constructor(...args) { super(...(args.length ? args : [state.now])); }
    static now() { return state.now; }
  }
  const kits = {
    '@kit.AbilityKit': { UIAbility: class {} },
    '@kit.ArkUI': {},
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
            set version(value) { db.exec('PRAGMA user_version = ' + Number(value)); },
            async executeSql(sql, args = []) {
              if (state.hooks.beforeSql) await state.hooks.beforeSql(sql, args, db);
              db.prepare(sql).run(...args);
              if (state.hooks.afterSql) await state.hooks.afterSql(sql, args, db);
            },
            async querySql(sql, args = []) { return resultSet(db.prepare(sql), args); },
            beginTransaction() { db.exec('BEGIN'); },
            commit() { db.exec('COMMIT'); },
            rollBack() { db.exec('ROLLBACK'); },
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
            async flush() { fs.writeFileSync(filename, JSON.stringify(values)); }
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
  return {
    state, filesDir, ReaderStore, ReaderRuntime, readerRuntime, EntryAbility, readingDateKey,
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
  assert.equal(h.sql('PRAGMA user_version')[0].user_version, 5);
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

after(() => {
  for (const db of connections) db.close();
  connections.clear();
  const absolute = path.resolve(temporary);
  assert.equal(path.dirname(absolute), path.resolve(os.tmpdir()));
  assert.ok(path.basename(absolute).startsWith('paperboat-reading-stats-'));
  fs.rmSync(absolute, { recursive: true, force: true });
});
