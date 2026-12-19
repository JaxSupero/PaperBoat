'use strict';
// Execute the application's ArkTS against real temporary files and SQLite. ImageKit is a test double:
// it supplies dimensions, tracks ownership and writes PNG fixtures. Device decoding and rendering need device tests.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const { test } = require('node:test');
const { crc32, deflateSync } = require('node:zlib');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const dataDir = path.resolve(__dirname, '../entry/src/main/ets/data');
const compiled = new Map();
const MiB = 1024 * 1024;

// Small, complete RGB PNGs with different pixels distinguish the picker, first cover and replacement.
function png(pixel) {
  const chunk = (name, data) => {
    const bytes = Buffer.alloc(12 + data.length);
    bytes.writeUInt32BE(data.length);
    bytes.write(name, 4);
    data.copy(bytes, 8);
    bytes.writeUInt32BE(crc32(bytes.subarray(4, -4)), bytes.length - 4);
    return bytes;
  };
  return Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.from('00000001000000010802000000', 'hex')),
    chunk('IDAT', deflateSync(Buffer.from([0, pixel, 0, 0]))),
    chunk('IEND', Buffer.alloc(0))
  ]);
}
const picked = png(40);
const first = png(80);
const second = png(120);

function arkLoader(kits) {
  const modules = new Map();
  const load = filename => {
    if (modules.has(filename)) return modules.get(filename).exports;
    if (!compiled.has(filename)) {
      const source = fs.readFileSync(filename, 'utf8').replace(/^@Concurrent\s*$/gm, '');
      const output = ts.transpileModule(source, {
        fileName: filename.replace(/\.ets$/, '.ts'), reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS }
      });
      const errors = output.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error);
      assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
      compiled.set(filename, new Function('require', 'module', 'exports', output.outputText));
    }
    const module = { exports: {} };
    modules.set(filename, module);
    compiled.get(filename)(name => {
      if (kits[name]) return kits[name];
      if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), name + '.ets'));
      throw new Error('Unexpected module ' + name);
    }, module, module.exports);
    return module.exports;
  };
  return name => load(path.join(dataDir, name + '.ets'));
}

function sqlite(f, config) {
  const db = new DatabaseSync(f.safe(path.join(f.filesDir, config.name)));
  f.connections.push(db);
  return {
    get version() { return db.prepare('PRAGMA user_version').get().user_version; },
    set version(value) { db.exec('PRAGMA user_version = ' + Number(value)); },
    async executeSql(sql, args = []) { db.prepare(sql).run(...args); },
    async querySql(sql, args = []) {
      const stmt = db.prepare(sql);
      const rows = stmt.all(...args);
      const columns = stmt.columns().map(column => column.name);
      let i = -1;
      return {
        goToNextRow() { return ++i < rows.length; },
        getColumnIndex(name) { return columns.indexOf(name); },
        getString(index) { return String(rows[i][columns[index]] ?? ''); },
        getDouble(index) { return Number(rows[i][columns[index]] ?? 0); },
        close() {}
      };
    },
    beginTransaction() { db.exec('BEGIN'); f.events.push('begin'); },
    commit() { f.beforeCommit?.(db); db.exec('COMMIT'); f.events.push('commit'); },
    rollBack() { db.exec('ROLLBACK'); f.events.push('rollback'); }
  };
}

function fileKit(f) {
  const OpenMode = { READ_ONLY: 0, WRITE_ONLY: 1, CREATE: 64, TRUNC: 512, NOFOLLOW: 131072 };
  return {
    OpenMode,
    async open(filename, mode = 0) {
      const absolute = f.safe(filename);
      const write = !!(mode & OpenMode.WRITE_ONLY);
      if (write && filename.endsWith('.png')) f.beforeTargetOpen?.(absolute);
      if (mode & OpenMode.NOFOLLOW && fs.existsSync(absolute) && fs.lstatSync(absolute).isSymbolicLink()) {
        throw new Error('NOFOLLOW');
      }
      let flags = write ? fs.constants.O_WRONLY : fs.constants.O_RDONLY;
      if (mode & OpenMode.CREATE) flags |= fs.constants.O_CREAT;
      if (mode & OpenMode.TRUNC) flags |= fs.constants.O_TRUNC;
      const fd = fs.openSync(absolute, flags);
      f.fds.set(fd, absolute);
      f.opens.push({ filename, mode });
      return { fd };
    },
    async close(file) {
      const fd = typeof file === 'number' ? file : file.fd;
      if (!f.fds.delete(fd)) { f.extraCloses++; throw new Error('unexpected close'); }
      fs.closeSync(fd);
    },
    async read(fd, data, options = {}) {
      const length = options.length ?? data.byteLength;
      const shortRead = f.shortRead && f.fds.get(fd).endsWith('.png');
      return fs.readSync(fd, new Uint8Array(data), 0, shortRead ? length - 1 : length, options.offset ?? null);
    },
    async copyFile(source, target) { fs.writeFileSync(target, fs.readFileSync(source)); },
    async stat(value) {
      const s = typeof value === 'number' ? fs.fstatSync(value) : fs.statSync(f.safe(value));
      return { size: s.size, mtime: s.mtimeMs, isFile: () => s.isFile() };
    },
    async lstat(value) {
      const s = fs.lstatSync(f.safe(value));
      // Windows hosts may lack permission to create real file links. Simulate the Kit's symlink report.
      if (f.link === path.resolve(value)) s.isSymbolicLink = () => true;
      return s;
    },
    async fsync(fd) { fs.fsyncSync(fd); f.events.push('fsync'); if (f.failSync) throw new Error('sync failed'); },
    async access(value) { return fs.existsSync(f.safe(value)); },
    async mkdir(value, recursive) { fs.mkdirSync(f.safe(value), { recursive: !!recursive }); },
    async listFile(value) { return fs.readdirSync(f.safe(value)); },
    async rmdir(value) { fs.rmdirSync(f.safe(value)); },
    async unlink(value) {
      const absolute = f.safe(value);
      f.events.push('unlink ' + path.basename(absolute));
      f.beforeUnlink?.(absolute);
      fs.unlinkSync(absolute);
    }
  };
}

function imageKit(f) {
  const resource = (kind, methods) => {
    const item = { kind, releases: 0 };
    f.resources.push(item);
    return { ...methods, async release() {
      item.releases++;
      if (f.failRelease === kind) throw new Error(kind + ' release failed');
    } };
  };
  return {
    createImageSource(fd) {
      assert.ok(f.fds.has(fd));
      return resource('source', {
        async getImageInfo() {
          if (f.badImage) throw new Error('bad image');
          return { size: f.size };
        },
        async createPixelMap(options) {
          f.desired.push(options.desiredSize);
          if (f.badDecode) throw new Error('decode failed');
          return resource('pixel', { size: options.desiredSize });
        }
      });
    },
    createImagePacker() {
      return resource('packer', { async packToFile(pixel, fd, options) {
        assert.ok(f.fds.has(fd));
        assert.ok(pixel.size);
        f.packs.push(options);
        fs.writeFileSync(fd, f.output);
        if (f.outputSize) fs.ftruncateSync(fd, f.outputSize);
        if (f.failPack) throw new Error('pack failed');
      } });
    }
  };
}

function idle(f) {
  assert.deepEqual([...f.fds.values()], [], 'every opened descriptor must close');
  assert.equal(f.extraCloses, 0);
  assert.deepEqual(f.resources.filter(item => item.releases !== 1), [], 'each acquired resource releases exactly once');
}

async function fixture(t, withCover = true) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paperboat-cover-'));
  const f = {
    dir, filesDir: path.join(dir, 'app'), input: path.join(dir, 'pick.bin'), epub: path.join(dir, 'book.epub'),
    fds: new Map(), extraCloses: 0, opens: [], resources: [], desired: [], packs: [], events: [], connections: [],
    size: { width: 3200, height: 4800 }, output: first,
    safe(value) {
      const absolute = path.resolve(value);
      assert.ok(absolute.startsWith(path.resolve(dir) + path.sep), 'file operation outside the fixture');
      return absolute;
    }
  };
  t.after(() => {
    try { idle(f); } finally {
      for (const fd of f.fds.keys()) fs.closeSync(fd);
      for (const db of f.connections) db.close();
      assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir()));
      assert.match(path.basename(dir), /^paperboat-cover-[A-Za-z0-9]+$/);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  fs.mkdirSync(f.filesDir);
  fs.writeFileSync(f.input, picked);
  // The store only checks the four-byte ZIP signature on EPUB import. No Web reader runs here.
  fs.writeFileSync(f.epub, Buffer.from('PK\x03\x04cover fixture'));
  f.fileIo = fileKit(f);
  const load = arkLoader({
    '@kit.ImageKit': { image: imageKit(f) },
    '@kit.AbilityKit': {},
    '@kit.ArkTS': { util: { generateRandomUUID: () => f.uuid ?? crypto.randomUUID() } },
    '@kit.CoreFileKit': { fileIo: f.fileIo, hash: { async hash(filename, algorithm) {
      return crypto.createHash(algorithm).update(fs.readFileSync(f.safe(filename))).digest('hex');
    } } },
    '@kit.ArkData': {
      relationalStore: { SecurityLevel: { S1: 1 }, async getRdbStore(context, config) { return sqlite(f, config); } },
      preferences: { async getPreferences() { return {}; } }
    }
  });
  f.cover = load('BookCover');
  const { ReaderStore } = load('ReaderStore');
  f.openStore = async () => {
    const store = new ReaderStore();
    await store.init({ filesDir: f.filesDir });
    return store;
  };
  f.store = await f.openStore();
  f.db = f.connections[0];
  f.book = await f.store.importUri(f.epub, '原始书名.epub');
  f.id = f.book.id;
  f.root = f.filesDir + '/books';
  f.covers = f.root + '/' + f.id + '/covers';
  f.row = (db = f.db) => db.prepare('SELECT * FROM book_details WHERE book_id = ?').get(f.id);
  f.replace = () => f.store.replaceBookCover(f.id, f.input);
  if (withCover) {
    await f.store.saveBookMetadata(f.id, '手改书名', '手改作者');
    await f.store.setBookRating(f.id, 4.5);
    await f.replace();
    f.before = f.row();
    f.old = f.before.cover_path;
    f.output = second;
    idle(f);
  }
  f.events.length = 0;
  return f;
}

async function preserved(f, extra = []) {
  assert.deepEqual(f.row(), f.before);
  assert.equal((await f.store.loadBookDetails(f.id)).coverPath, f.old);
  assert.deepEqual(fs.readFileSync(f.old), first);
  assert.deepEqual(fs.readdirSync(f.covers).sort(), [path.basename(f.old), ...extra].sort(), 'no leaked files or claims');
  idle(f);
}

test('a first PNG cover is private and independent of metadata and rating edits', async t => {
  const f = await fixture(t, false);
  assert.deepEqual(await f.store.listBookCovers(), []);
  await f.replace();
  const detail = await f.store.loadBookDetails(f.id);
  assert.deepEqual(detail.book, f.book);
  assert.equal(detail.rating, 0);
  assert.equal(detail.metadataEdited, false);
  assert.equal(path.dirname(detail.coverPath), f.covers);
  assert.match(path.basename(detail.coverPath), /^[A-Za-z0-9_-]{1,80}\.png$/);
  assert.deepEqual(fs.readFileSync(detail.coverPath), first);
  assert.deepEqual(fs.readFileSync(f.input), picked);
  assert.deepEqual(f.desired, [{ width: 1067, height: 1600 }]);
  assert.deepEqual(f.packs, [{ format: 'image/png', quality: 100 }]);
  assert.deepEqual(f.events, ['fsync', 'begin', 'commit']);
  assert.deepEqual(f.resources.map(item => item.kind), ['source', 'pixel', 'packer']);
  assert.equal(await f.store.updateMetadata(f.id, '自动书名', '自动作者'), true);
  await f.store.saveBookMetadata(f.id, '保留书名', '保留作者');
  await f.store.setBookRating(f.id, 3.5);
  assert.equal(f.row().cover_path, detail.coverPath);
  assert.deepEqual(await f.store.listBookCovers(), [{ bookId: f.id, coverPath: detail.coverPath }]);
});

test('replacement removes the old cover only after commit and reimport preserves manual details', async t => {
  const f = await fixture(t);
  const observer = new DatabaseSync(f.safe(path.join(f.filesDir, 'reader.db')), { readOnly: true });
  f.connections.push(observer);
  let pending;
  let visibleWhenRemoved;
  f.beforeCommit = db => {
    pending = f.row(db).cover_path;
    assert.notEqual(pending, f.old);
    assert.deepEqual(fs.readFileSync(pending), second);
    assert.deepEqual(fs.readFileSync(f.old), first);
    assert.equal(f.row(observer).cover_path, f.old);
  };
  f.beforeUnlink = filename => {
    if (filename === path.resolve(f.old)) visibleWhenRemoved = f.row(observer).cover_path;
  };
  await f.replace();
  assert.ok(pending);
  assert.equal(visibleWhenRemoved, pending);
  assert.equal(fs.existsSync(f.old), false);
  assert.deepEqual(f.events, ['fsync', 'begin', 'commit', 'unlink ' + path.basename(f.old)]);
  assert.deepEqual(fs.readdirSync(f.covers), [path.basename(pending)]);
  f.beforeCommit = undefined;
  const reimport = await f.store.importBook(f.epub, '重导.epub', 'reimport');
  assert.equal(reimport.outcome, 'reimported');
  assert.equal(reimport.book.id, f.id);
  assert.notEqual(reimport.book.path, f.book.path);
  const reopened = await f.openStore();
  assert.equal(await reopened.updateMetadata(f.id, '自动覆盖', '自动覆盖'), false);
  const detail = await reopened.loadBookDetails(f.id);
  assert.equal(detail.book.title, '手改书名');
  assert.equal(detail.book.author, '手改作者');
  assert.equal(detail.metadataEdited, true);
  assert.equal(detail.rating, 4.5);
  assert.equal(detail.coverPath, pending);
  assert.deepEqual(fs.readFileSync(pending), second);
  assert.deepEqual(await reopened.listBookCovers(), [{ bookId: f.id, coverPath: pending }]);
});

test('failed old-file cleanup does not undo or misreport a committed replacement', async t => {
  const f = await fixture(t);
  f.beforeUnlink = () => { throw new Error('cleanup failed'); };
  await f.replace();
  assert.equal(f.events.at(-1), 'unlink ' + path.basename(f.old));
  assert.notEqual(f.row().cover_path, f.old);
  assert.deepEqual(fs.readFileSync(f.row().cover_path), second);
  assert.deepEqual(fs.readFileSync(f.old), first);
  assert.deepEqual(fs.readdirSync(f.covers).sort(), [path.basename(f.old), path.basename(f.row().cover_path)].sort());
});

test('malformed or short PNG writes and short verification reads are rejected before SQL', async t => {
  const f = await fixture(t);
  const changed = (offset, value) => { const bytes = Buffer.from(second); bytes.writeUInt32BE(value, offset); return bytes; };
  for (const bytes of [Buffer.alloc(0), second.subarray(0, 8), second.subarray(0, -1), changed(0, 0),
    changed(12, 0), changed(16, 0), changed(20, 1601), changed(33, 0xffffffff), changed(37, 0),
    changed(second.length - 4, 0), Buffer.concat([second, Buffer.from('extra')])]) {
    f.output = bytes;
    await assert.rejects(f.replace(), /封面|PNG/);
    await preserved(f);
  }
  f.output = second;
  f.outputSize = 12 * MiB + 1;
  await assert.rejects(f.replace(), /大小/);
  await preserved(f);
  f.outputSize = 0;
  f.shortRead = true;
  await assert.rejects(f.replace(), /不完整/);
  await preserved(f);
  assert.ok(!f.events.includes('begin'));
});

test('bad images, excessive input and invalid dimensions leave the old cover untouched', async t => {
  const f = await fixture(t);
  const decodes = f.desired.length;
  for (const size of [0, 20 * MiB + 1]) {
    fs.truncateSync(f.input, size);
    await assert.rejects(f.replace(), /20 MB/);
    await preserved(f);
  }
  fs.writeFileSync(f.input, Buffer.from('not an image'));
  f.badImage = true;
  await assert.rejects(f.replace(), /bad image/);
  await preserved(f);
  f.badImage = false;
  fs.writeFileSync(f.input, picked);
  for (const [width, height] of [[0, 1], [1, -1], [1.5, 2], [1, NaN], [16001, 1], [1, 16001], [8000, 5001]]) {
    f.size = { width, height };
    await assert.rejects(f.replace(), /尺寸/);
    await preserved(f);
  }
  assert.equal(f.desired.length, decodes);
  assert.equal(f.events.length, 0);
});

test('decode, pack, and fsync failures release native resources and discard partial files', async t => {
  const f = await fixture(t);
  f.failRelease = 'source';
  for (const [flag, message] of [['badDecode', /decode failed/], ['failPack', /pack failed/], ['failSync', /sync failed/]]) {
    f[flag] = true;
    await assert.rejects(f.replace(), message);
    f[flag] = false;
    await preserved(f);
  }
  assert.ok(!f.events.includes('begin'));
  await f.replace();
  assert.deepEqual(fs.readFileSync(f.row().cover_path), second);
});

test('SQLite constraint and commit failures roll back, remove only the new file and allow retry', async t => {
  const f = await fixture(t);
  f.db.exec("CREATE TRIGGER reject_cover BEFORE UPDATE OF cover_path ON book_details BEGIN SELECT RAISE(ABORT,'blocked cover'); END");
  await assert.rejects(f.replace(), /blocked cover/);
  await preserved(f);
  f.db.exec('DROP TRIGGER reject_cover');
  f.beforeCommit = db => {
    assert.notEqual(f.row(db).cover_path, f.old);
    assert.deepEqual(fs.readFileSync(f.old), first);
    throw new Error('commit failed');
  };
  await assert.rejects(f.replace(), /commit failed/);
  await preserved(f);
  assert.deepEqual(f.events.filter(event => !event.startsWith('unlink ')),
    ['fsync', 'begin', 'rollback', 'fsync', 'begin', 'rollback']);
  f.beforeCommit = undefined;
  await f.replace();
  assert.equal(fs.existsSync(f.old), false);
  assert.deepEqual(fs.readFileSync(f.row().cover_path), second);
});

test('a collision or failed target open never claims or removes a foreign file', async t => {
  const f = await fixture(t);
  f.uuid = path.basename(f.old, '.png');
  await assert.rejects(f.replace(), /已存在/);
  await preserved(f);
  f.uuid = 'other-writer';
  f.beforeTargetOpen = filename => {
    fs.writeFileSync(filename, 'owned by another writer');
    throw new Error('open failed');
  };
  await assert.rejects(f.replace(), /open failed/);
  await preserved(f, ['other-writer.png']);
  assert.equal(fs.readFileSync(f.covers + '/other-writer.png', 'utf8'), 'owned by another writer');
  assert.deepEqual(f.events, []);
});

test('details, shelf and cleanup exclude stale, linked, mismatched and out-of-book paths', async t => {
  const f = await fixture(t);
  const outside = f.dir + '/outside.png';
  fs.writeFileSync(outside, picked);
  const valid = f.cover.isControlledBookCoverPath;
  assert.equal(valid(f.old, f.root, f.id), true);
  assert.equal(valid(f.old, f.root, 'another-book'), false);
  const posixRoot = '/app/files/books';
  assert.equal(valid(posixRoot + '\\' + f.id + '\\covers\\keep.png', posixRoot, f.id), false,
    'POSIX filesystem paths must not accept a backslash alias outside the controlled directory');
  assert.equal(valid(posixRoot + '/' + f.id + '/covers\\keep.png', posixRoot, f.id), false,
    'backslashes inside the cover path are literal POSIX filename characters');
  const set = value => f.db.prepare('UPDATE book_details SET cover_path = ? WHERE book_id = ?').run(value, f.id);
  const hidden = async () => {
    assert.equal((await f.store.loadBookDetails(f.id)).coverPath, '');
    assert.deepEqual(await f.store.listBookCovers(), []);
  };
  for (const name of [outside, f.covers + '/../keep.png', f.covers + '/nested/keep.png', f.covers + '/bad.jpg',
    f.root + '/other/covers/keep.png', f.covers + '/bad\\..\\keep.png', f.covers + '/' + 'x'.repeat(81) + '.png']) {
    assert.equal(valid(name, f.root, f.id), false);
    set(name);
    await hidden();
  }
  set(f.covers + '/missing.png');
  await hidden();
  set(f.old);
  for (const name of [f.old, f.covers, f.root + '/' + f.id, f.root]) {
    f.link = path.resolve(name);
    await hidden();
    if (name !== f.old) await assert.rejects(f.replace(), /目录/);
  }
  f.link = undefined;
  set(outside);
  await f.replace();
  assert.deepEqual(fs.readFileSync(outside), picked);
  assert.deepEqual(fs.readFileSync(f.row().cover_path), second);
  assert.ok(!f.events.includes('unlink outside.png'));
});

test('detail and shelf decodes have independent bounded PixelMaps owned by their callers', async t => {
  const f = await fixture(t);
  const load = f.cover.loadBookCoverPixelMap;
  const detail = await load(f.old);
  const thumbnail = await load(f.old, true);
  assert.notEqual(detail, thumbnail);
  assert.deepEqual(detail.size, { width: 1067, height: 1600 });
  assert.deepEqual(thumbnail.size, { width: 171, height: 256 });
  assert.equal(f.fds.size, 0);
  assert.deepEqual(f.resources.filter(item => !item.releases).map(item => item.kind), ['pixel', 'pixel']);
  assert.ok(f.opens.slice(-2).every(open => open.mode & f.fileIo.OpenMode.NOFOLLOW));
  await detail.release();
  await thumbnail.release();
  idle(f);
  f.size = { width: 80, height: 40 };
  const small = await load(f.old, true);
  assert.deepEqual(small.size, f.size);
  await small.release();
});

test('cache read rejects bad paths, files, dimensions and decode errors without leaking resources', async t => {
  const f = await fixture(t);
  const load = f.cover.loadBookCoverPixelMap;
  const opens = f.opens.length;
  await assert.rejects(load(f.covers + '/../outside.png'), /路径/);
  await assert.rejects(load(f.covers + '/bad.jpg'), /路径/);
  f.link = path.resolve(f.old);
  await assert.rejects(load(f.old), /不可用/);
  f.link = undefined;
  for (const size of [0, 12 * MiB + 1]) {
    fs.truncateSync(f.old, size);
    await assert.rejects(load(f.old), /不可用/);
    assert.deepEqual(await f.store.listBookCovers(), []);
  }
  assert.equal(f.opens.length, opens);
  fs.writeFileSync(f.old, first);
  f.size = { width: 8001, height: 5000 };
  await assert.rejects(load(f.old), /尺寸/);
  idle(f);
  f.size = { width: 1, height: 1 };
  f.badDecode = true;
  f.failRelease = 'source';
  await assert.rejects(load(f.old, true), /decode failed/);
  idle(f);
});

test('shelf visibility releases late thumbnails and retains only the current PixelMap', async () => {
  const source = fs.readFileSync(path.join(dataDir, '../components/ShelfCover.ets'), 'utf8');
  const boundary = source.search(/^  build\(\)\s*\{/m);
  assert.ok(boundary > 0);
  const logic = source.slice(0, boundary).replace(/^@Component\s*$/m, '')
    .replace(/@(State|Prop)\s+/g, '').replace('export struct ShelfCover', 'export class ShelfCover') + '\n}';
  const output = ts.transpileModule(logic, { fileName: 'ShelfCover.ts', reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
  assert.deepEqual(output.diagnostics, []);
  const loads = []; const releases = []; const exported = {};
  new Function('exports', 'require', output.outputText)(exported, name => {
    assert.equal(name, '../data/BookCover');
    return { loadBookCoverPixelMap: (file, thumbnail) => new Promise((resolve, reject) => loads.push({ file, thumbnail, resolve, reject })) };
  });
  const item = new exported.ShelfCover();
  const turn = () => new Promise(resolve => setImmediate(resolve));
  item.setVisible(true); item.setVisible(false);
  assert.equal(loads.length, 0);
  item.coverPath = 'one.png'; item.setVisible(true); item.setVisible(true);
  assert.equal(loads.length, 1); assert.equal(loads[0].thumbnail, true);
  item.setVisible(false); item.setVisible(true);
  const current = { async release() { releases.push('current'); } };
  loads[1].resolve(current); await turn();
  loads[0].resolve({ async release() { releases.push('late'); } }); await turn();
  assert.equal(item.pixels, current); assert.deepEqual(releases, ['late']);
  item.aboutToDisappear(); item.aboutToDisappear(); await turn();
  assert.equal(item.pixels, null); assert.deepEqual(releases, ['late', 'current']);
  item.setVisible(true); item.aboutToDisappear();
  loads[2].resolve({ async release() { releases.push('gone'); } }); await turn();
  assert.equal(item.pixels, null); assert.deepEqual(releases, ['late', 'current', 'gone']);
  item.setVisible(true); loads[3].reject(new Error('bad cover')); await turn();
  assert.equal(item.pixels, null);
});
