'use strict';
// Execute the real ArkTS library and parser with real temporary files and Node crypto.
// renameSync deliberately rejects an existing destination: native replace-existing behavior is not assumed.
// These structural/storage checks do not emulate a font decoder; real FontFace tests run separately.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { fileURLToPath, pathToFileURL } = require('node:url');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const sourceRoot = path.resolve(__dirname, '../entry/src/main/ets');
const compiled = new Map();
const MiB = 1024 * 1024;

function checksum(bytes, skip = -1) {
  let value = 0;
  for (let i = 0; i < bytes.length; i += 4) {
    let word = 0;
    for (let j = 0; j < 4; j++) word = word * 256 + (i + j < bytes.length && !(skip >= 0 && i + j >= skip && i + j < skip + 4) ? bytes[i + j] : 0);
    value = (value + word) >>> 0;
  }
  return value;
}
function tables(bytes) {
  const result = new Map();
  for (let i = 0; i < bytes.readUInt16BE(4); i++) {
    const at = 12 + i * 16;
    result.set(bytes.toString('ascii', at, at + 4), { at, offset: bytes.readUInt32BE(at + 8), length: bytes.readUInt32BE(at + 12) });
  }
  return result;
}
function repair(bytes) {
  const entries = tables(bytes);
  const head = entries.get('head');
  if (head) bytes.writeUInt32BE(0, head.offset + 8);
  for (const [tag, entry] of entries) bytes.writeUInt32BE(checksum(bytes.subarray(entry.offset, entry.offset + entry.length), tag === 'head' ? 8 : -1), entry.at + 4);
  if (head) bytes.writeUInt32BE((0xb1b0afba - checksum(bytes)) >>> 0, head.offset + 8);
  return bytes;
}
function makeFont(label = '纸舟 Test', extension = 'ttf', paddedSize = 0) {
  const head = Buffer.alloc(54); head.writeUInt32BE(0x10000); head.writeUInt32BE(0x10000, 4);
  head.writeUInt32BE(0x5f0f3cf5, 12); head.writeUInt16BE(1000, 18); head.writeInt16BE(500, 40); head.writeInt16BE(500, 42);
  const maxp = Buffer.alloc(extension === 'ttf' ? 32 : 6); maxp.writeUInt32BE(extension === 'ttf' ? 0x10000 : 0x5000); maxp.writeUInt16BE(2, 4);
  if (extension === 'ttf') { maxp.writeUInt16BE(3, 6); maxp.writeUInt16BE(1, 8); maxp.writeUInt16BE(2, 14); }
  const hhea = Buffer.alloc(36); hhea.writeUInt32BE(0x10000); hhea.writeInt16BE(800, 4); hhea.writeInt16BE(-200, 6); hhea.writeUInt16BE(1000, 10); hhea.writeUInt16BE(2, 34);
  const hmtx = Buffer.alloc(8); hmtx.writeUInt16BE(1000); hmtx.writeUInt16BE(1000, 4);
  const post = Buffer.alloc(32); post.writeUInt32BE(0x30000);
  const os2 = Buffer.alloc(96); os2.writeUInt16BE(4); os2.writeInt16BE(1000, 2); os2.writeUInt16BE(400, 4); os2.writeUInt16BE(5, 6);
  os2.writeUInt16BE(0x40, 62); os2.writeUInt16BE(65, 64); os2.writeUInt16BE(65, 66); os2.writeInt16BE(800, 68); os2.writeInt16BE(-200, 70); os2.writeUInt16BE(800, 74); os2.writeUInt16BE(200, 76);
  const labels = [label, 'Regular', label + ' Regular', label, 'Version 1.0', 'PaperBoatTest'];
  const names = labels.map(value => Buffer.from(value, 'utf16le').swap16());
  const name = Buffer.alloc(6 + names.length * 12 + names.reduce((sum, value) => sum + value.length, 0));
  name.writeUInt16BE(names.length, 2); name.writeUInt16BE(6 + names.length * 12, 4);
  let stringOffset = 0;
  names.forEach((value, index) => {
    const at = 6 + index * 12; name.writeUInt16BE(3, at); name.writeUInt16BE(1, at + 2); name.writeUInt16BE(0x409, at + 4);
    name.writeUInt16BE(index + 1, at + 6); name.writeUInt16BE(value.length, at + 8); name.writeUInt16BE(stringOffset, at + 10);
    value.copy(name, 6 + names.length * 12 + stringOffset); stringOffset += value.length;
  });
  const cmap4 = Buffer.alloc(32); cmap4.writeUInt16BE(4); cmap4.writeUInt16BE(32, 2); cmap4.writeUInt16BE(4, 6); cmap4.writeUInt16BE(4, 8); cmap4.writeUInt16BE(1, 10);
  cmap4.writeUInt16BE(65, 14); cmap4.writeUInt16BE(0xffff, 16); cmap4.writeUInt16BE(65, 20); cmap4.writeUInt16BE(0xffff, 22); cmap4.writeInt16BE(-64, 24); cmap4.writeUInt16BE(1, 26);
  const cmap = Buffer.alloc(12 + cmap4.length); cmap.writeUInt16BE(1, 2); cmap.writeUInt16BE(3, 4); cmap.writeUInt16BE(1, 6); cmap.writeUInt32BE(12, 8); cmap4.copy(cmap, 12);
  const parts = new Map([['OS/2', os2], ['cmap', cmap], ['head', head], ['hhea', hhea], ['hmtx', hmtx], ['maxp', maxp], ['name', name], ['post', post]]);
  if (extension === 'ttf') {
    const glyf = Buffer.alloc(30); glyf.writeInt16BE(1); glyf.writeInt16BE(500, 6); glyf.writeInt16BE(500, 8); glyf.writeUInt16BE(2, 10);
    glyf[14] = glyf[15] = glyf[16] = 1; glyf.writeInt16BE(500, 19); glyf.writeInt16BE(-500, 21); glyf.writeInt16BE(500, 27);
    const loca = Buffer.alloc(6); loca.writeUInt16BE(15, 4); parts.set('glyf', glyf); parts.set('loca', loca);
  } else {
    const cffName = Buffer.from('PaperBoatTest');
    const nameIndex = Buffer.concat([Buffer.from([0, 1, 1, 1, cffName.length + 1]), cffName]);
    const charOffset = 4 + nameIndex.length + 11 + 4;
    const dict = Buffer.alloc(6); dict[0] = 29; dict.writeUInt32BE(charOffset, 1); dict[5] = 17;
    parts.set('CFF ', Buffer.concat([Buffer.from([1, 0, 4, 4]), nameIndex, Buffer.from([0, 1, 1, 1, 7]), dict,
      Buffer.from([0, 0, 0, 0]), Buffer.from([0, 2, 1, 1, 2, 3, 14, 14])]));
  }
  const ordered = [...parts].sort((a, b) => a[0].localeCompare(b[0], 'en'));
  let length = 12 + ordered.length * 16;
  for (const [, bytes] of ordered) length += Math.ceil(bytes.length / 4) * 4;
  const bytes = Buffer.alloc(Math.max(length, paddedSize)); bytes.writeUInt32BE(extension === 'ttf' ? 0x10000 : 0x4f54544f); bytes.writeUInt16BE(ordered.length, 4);
  const power = 2 ** Math.floor(Math.log2(ordered.length)); bytes.writeUInt16BE(power * 16, 6); bytes.writeUInt16BE(Math.log2(power), 8); bytes.writeUInt16BE(ordered.length * 16 - power * 16, 10);
  let offset = 12 + ordered.length * 16;
  ordered.forEach(([tag, data], index) => { const at = 12 + index * 16; bytes.write(tag, at); bytes.writeUInt32BE(offset, at + 8); bytes.writeUInt32BE(data.length, at + 12); data.copy(bytes, offset); offset += Math.ceil(data.length / 4) * 4; });
  return repair(bytes);
}
function loader(kits) {
  const modules = new Map();
  function load(filename) {
    if (modules.has(filename)) return modules.get(filename).exports;
    if (!compiled.has(filename)) {
      const output = ts.transpileModule(fs.readFileSync(filename, 'utf8'), { fileName: filename.replace(/\.ets$/, '.ts'), reportDiagnostics: true,
        compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS } });
      const errors = output.diagnostics.filter(item => item.category === ts.DiagnosticCategory.Error);
      assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
      compiled.set(filename, new Function('require', 'module', 'exports', output.outputText));
    }
    const module = { exports: {} }; modules.set(filename, module);
    compiled.get(filename)(name => {
      if (kits[name]) return kits[name];
      if (name.startsWith('.')) return load(path.resolve(path.dirname(filename), name + '.ets'));
      throw new Error('Unexpected module: ' + name);
    }, module, module.exports);
    return module.exports;
  }
  return name => load(path.join(sourceRoot, 'data', name + '.ets'));
}
async function fixture(t, bytes = makeFont()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'paperboat-fonts-'));
  const f = { dir, filesDir: path.join(dir, 'app'), picker: path.join(dir, 'picked.ttf'), fds: new Map(), opens: [], events: [], hooks: {} };
  f.root = path.join(f.filesDir, 'reader-fonts'); f.catalog = path.join(f.root, 'catalog.json');
  f.safe = value => {
    const absolute = path.resolve(typeof value === 'string' && value.startsWith('file://') ? fileURLToPath(value) : value);
    assert.ok(absolute.startsWith(dir + path.sep), 'fixture operation stays in its actual temporary directory'); return absolute;
  };
  const wrap = fn => (...args) => { try { return fn(...args); } catch (error) { if (error.code === 'ENOENT') error.code = 13900002; throw error; } };
  const stat = value => {
    const info = typeof value === 'number' ? fs.fstatSync(value) : fs.lstatSync(f.safe(value));
    if (f.hooks.linkReport === path.resolve(String(value))) info.isSymbolicLink = () => true;
    return { ino: BigInt(info.ino), size: info.size, mtime: info.mtimeMs, isFile: () => info.isFile(), isDirectory: () => info.isDirectory(), isSymbolicLink: () => info.isSymbolicLink() };
  };
  const OpenMode = { READ_ONLY: 0, WRITE_ONLY: 1, READ_WRITE: 2, CREATE: 64, NOFOLLOW: 131072 };
  const api = {
    OpenMode,
    openSync(value, mode = 0) {
      const filename = f.safe(value); f.hooks.beforeOpen?.(filename, mode);
      if ((mode & OpenMode.NOFOLLOW) && fs.existsSync(filename) && stat(filename).isSymbolicLink()) throw new Error('NOFOLLOW');
      let flags = (mode & 2) ? fs.constants.O_RDWR : (mode & 1) ? fs.constants.O_WRONLY : fs.constants.O_RDONLY;
      if (mode & OpenMode.CREATE) flags |= fs.constants.O_CREAT;
      const fd = fs.openSync(filename, flags); f.fds.set(fd, { path: filename, position: 0 }); f.opens.push({ filename, mode }); return { fd };
    },
    async open(value, mode = 0) { return this.openSync(value, mode); },
    async close(value) { const fd = typeof value === 'number' ? value : value.fd; assert.ok(f.fds.has(fd)); fs.closeSync(fd); f.fds.delete(fd); },
    lseek(fd, offset) { f.fds.get(fd).position = offset; return offset; },
    async read(fd, buffer, options = {}) {
      const file = f.fds.get(fd); await f.hooks.beforeRead?.(file.path);
      const length = options.length ?? buffer.byteLength;
      const count = fs.readSync(fd, new Uint8Array(buffer), 0, f.hooks.shortRead ? Math.max(0, length - 1) : length, file.position);
      file.position += count; await f.hooks.afterRead?.(file.path); return count;
    },
    async write(fd, buffer) {
      const file = f.fds.get(fd); await f.hooks.beforeWrite?.(file.path);
      const data = Buffer.from(buffer); const length = f.hooks.zeroWrite ? 0 : Math.min(data.length, f.hooks.partialWrite || data.length);
      const count = fs.writeSync(fd, data, 0, length, file.position); file.position += count; f.events.push(['write', file.path, count]);
      await f.hooks.afterWrite?.(file.path); return count;
    },
    async fsync(fd) { const filename = f.fds.get(fd).path; f.events.push(['fsync', filename]); fs.fsyncSync(fd); await f.hooks.afterSync?.(filename); },
    lstatSync: wrap(stat), statSync: wrap(stat),
    async stat(value) { await f.hooks.beforeStat?.(value); return this.statSync(value); },
    accessSync(value) { return fs.existsSync(f.safe(value)); },
    mkdirSync(value, recursive) { fs.mkdirSync(f.safe(value), { recursive: !!recursive }); f.events.push(['mkdir', value]); },
    unlinkSync(value) { const filename = f.safe(value); f.hooks.beforeUnlink?.(filename); fs.unlinkSync(filename); f.events.push(['unlink', filename]); },
    rmdirSync(value) { fs.rmSync(f.safe(value), { recursive: true }); },
    listFileSync(value) { return fs.readdirSync(f.safe(value)); },
    renameSync(source, target) {
      const src = f.safe(source); const dest = f.safe(target); f.hooks.beforeRename?.(src, dest);
      if (fs.existsSync(dest)) throw new Error('native adapter: rename destination already exists');
      fs.renameSync(src, dest); f.events.push(['rename', src, dest]); if (dest.endsWith('catalog.json')) f.catalog = dest;
    }
  };
  const load = loader({
    '@kit.AbilityKit': {},
    '@kit.CoreFileKit': { fileIo: api, fileUri: { FileUri: class { constructor(uri) { this.name = path.basename(fileURLToPath(uri)); } } } },
    '@kit.ArkTS': { util: { generateRandomUUID: () => f.hooks.uuid ?? crypto.randomUUID(), TextEncoder: class { encodeInto(value) { return new TextEncoder().encode(value); } },
      TextDecoder: { create(encoding, options) { const decoder = new TextDecoder(encoding, options); return { decodeToString(value) { return decoder.decode(value); } }; } },
      Base64Helper: class { async encodeToString(value) { return Buffer.from(value).toString('base64'); } } } },
    '@kit.CryptoArchitectureKit': { cryptoFramework: { createMd(algorithm) {
      assert.equal(algorithm, 'SHA256'); const md = crypto.createHash('sha256');
      return { async update(blob) { md.update(blob.data); }, async digest() { const data = md.digest(); await f.hooks.afterDigest?.(); return { data }; } };
    } } }
  });
  fs.mkdirSync(f.filesDir); fs.writeFileSync(f.picker, bytes); f.uri = pathToFileURL(f.picker).href;
  const { ReaderFontLibrary } = load('ReaderFontLibrary'); f.parse = load('OpenTypeFont').parseOpenTypeFont;
  f.limits = load('../model/ReaderFontModels');
  f.open = async () => { const library = new ReaderFontLibrary(); await library.init({ filesDir: f.filesDir }); return library; };
  f.library = await f.open(); f.fontPath = asset => path.join(f.root, asset.id, asset.id + '.' + asset.extension);
  f.metadata = () => fs.existsSync(f.catalog) ? JSON.parse(fs.readFileSync(f.catalog, 'utf8')) : [];
  // Current library projection; immutable catalog history is checked independently below.
  f.contents = () => fs.readdirSync(f.root).filter(name => !name.startsWith('catalog-')).concat(
    f.catalog !== path.join(f.root, 'catalog.json') && fs.existsSync(f.catalog) ? ['catalog.json'] : []).sort();
  f.generations = () => fs.readdirSync(f.root).filter(name => name.startsWith('catalog-')).sort();
  t.after(() => {
    try { assert.equal(f.fds.size, 0, 'all real file descriptors close'); } finally {
      for (const fd of f.fds.keys()) fs.closeSync(fd);
      assert.equal(path.dirname(path.resolve(dir)), path.resolve(os.tmpdir())); assert.match(path.basename(dir), /^paperboat-fonts-[A-Za-z0-9]+$/);
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  return f;
}

for (const extension of ['ttf', 'otf']) test('imports complete ' + extension.toUpperCase() + ' and reopens the actual atomic catalog', async t => {
  const bytes = makeFont('内部字体族', extension); const f = await fixture(t, bytes);
  const asset = await f.library.importUri(f.uri, 'external.' + extension.toUpperCase());
  assert.deepEqual(Object.keys(asset).sort(), ['extension', 'id', 'name', 'sha256', 'size']); assert.equal(asset.name, '内部字体族'); assert.equal(asset.extension, extension);
  assert.equal(asset.sha256, crypto.createHash('sha256').update(bytes).digest('hex')); assert.equal(asset.size, bytes.length);
  assert.deepEqual(fs.readFileSync(f.fontPath(asset)), bytes); assert.deepEqual(f.metadata(), [asset]);
  assert.deepEqual(await (await f.open()).list(), [asset]);
  const chunk = await f.library.readBase64Chunk(asset.id, 7, 23); assert.deepEqual(Buffer.from(chunk.base64, 'base64'), bytes.subarray(7, 30)); assert.equal(chunk.eof, false);
  assert.deepEqual(await f.library.readBase64Chunk(asset.id, bytes.length, 1), { offset: bytes.length, length: 0, total: bytes.length, base64: '', eof: true });
  const rename = f.events.findIndex(event => event[0] === 'rename'); assert.ok(rename > 0);
  assert.ok(f.events.slice(0, rename).some(event => event[0] === 'fsync' && event[1].endsWith('catalog.tmp')));
  assert.deepEqual(f.contents(), [asset.id, 'catalog.json'].sort());
});

test('rejects invalid input IDs, raw paths, extensions, signatures and extension mismatch before publishing', async t => {
  const f = await fixture(t);
  for (const uri of ['', f.picker, 'https://example.test/font.ttf', 'file://bad\n.ttf']) await assert.rejects(f.library.importUri(uri), /URI/);
  for (const name of ['font.woff', 'font.ttc', '.ttf']) await assert.rejects(f.library.importUri(f.uri, name));
  await assert.rejects(f.library.importUri(f.uri, 'wrong.otf'), /不匹配/);
  for (const bytes of [Buffer.alloc(31), Buffer.alloc(32), Buffer.alloc(32 * MiB + 1)]) {
    fs.writeFileSync(f.picker, bytes); await assert.rejects(f.library.importUri(f.uri));
  }
  for (const id of ['../catalog.json', '/private/font', 'AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA', undefined]) await assert.rejects(f.library.remove(id));
  assert.deepEqual(f.metadata(), []); assert.deepEqual(f.contents(), []);
});

test('checks bounds and semantic table/glyph errors even when every checksum was repaired', async t => {
  const f = await fixture(t);
  const cases = [
    ['head magic', (b, m) => b.writeUInt32BE(0, m.get('head').offset + 12)],
    ['missing outline', (b, m) => b.write('zzzz', m.get('glyf').at)],
    ['bad metrics', (b, m) => b.writeUInt16BE(3, m.get('hhea').offset + 34)],
    ['loca past end', (b, m) => b.writeUInt16BE(0xffff, m.get('loca').offset + 4)],
    ['mapped missing glyph', (b, m) => b.writeInt16BE(50, m.get('cmap').offset + 12 + 24)],
    ['glyph endpoints', (b, m) => b.writeUInt16BE(100, m.get('glyf').offset + 10)],
    ['glyph instructions', (b, m) => b.writeUInt16BE(500, m.get('glyf').offset + 12)],
    ['table overlap', (b, m) => b.writeUInt32BE(m.get('head').offset, m.get('name').at + 8)],
    ['duplicate table tag', (b, m) => b.write('head', m.get('post').at)],
    ['name strings', (b, m) => b.writeUInt16BE(0xffff, m.get('name').offset + 4)]
  ];
  for (const [label, mutate] of cases) {
    const bytes = makeFont(); mutate(bytes, tables(bytes)); repair(bytes); fs.writeFileSync(f.picker, bytes);
    await assert.rejects(f.library.importUri(f.uri), undefined, label); assert.deepEqual(f.metadata(), [], label);
  }
  const bytes = makeFont(); bytes[bytes.length - 1] ^= 1; fs.writeFileSync(f.picker, bytes); await assert.rejects(f.library.importUri(f.uri), /校验和/);
  assert.deepEqual(f.contents(), []);
});

test('checks CFF INDEX and CharStrings bounds independently of the SFNT checksum', async t => {
  const f = await fixture(t, makeFont('CFF test', 'otf')); const original = fs.readFileSync(f.picker);
  const entry = tables(original).get('CFF '); const charStart = entry.offset + entry.length - 8;
  for (const change of [b => { b[charStart + 3] = 0; }, b => { b[charStart + 5] = 255; }, b => b.writeUInt16BE(3, charStart)]) {
    const bytes = Buffer.from(original); change(bytes); repair(bytes); fs.writeFileSync(f.picker, bytes);
    await assert.rejects(f.library.importUri(f.uri, 'test.otf'), /CFF/);
  }
  assert.deepEqual(f.metadata(), []);
});

test('rejects recursive composite glyphs even with valid table checksums', async t => {
  const f = await fixture(t); const bytes = makeFont(); const glyf = tables(bytes).get('glyf').offset;
  bytes.writeInt16BE(-1, glyf); bytes.writeUInt16BE(0, glyf + 10); bytes.writeUInt16BE(1, glyf + 12); repair(bytes);
  fs.writeFileSync(f.picker, bytes); await assert.rejects(f.library.importUri(f.uri), /循环/);
});

test('same SHA-256 bytes reuse the original record and remain reusable at 16 files', async t => {
  const f = await fixture(t); let first;
  for (let i = 0; i < 16; i++) { fs.writeFileSync(f.picker, makeFont('Font ' + i)); const item = await f.library.importUri(f.uri); if (i === 0) first = item; }
  const before = fs.readFileSync(f.catalog); fs.writeFileSync(f.picker, makeFont('Font 0'));
  assert.deepEqual(await f.library.importUri(f.uri, 'different-name.ttf'), first); assert.deepEqual(fs.readFileSync(f.catalog), before); assert.equal(f.contents().length, 17);
  fs.writeFileSync(f.picker, makeFont('Over limit')); await assert.rejects(f.library.importUri(f.uri), /16/); assert.deepEqual(fs.readFileSync(f.catalog), before);
});

test('enforces 256 MiB and 32 MiB limits while allowing a duplicate at exact capacity', async t => {
  const f = await fixture(t); let first;
  assert.equal(f.limits.READER_FONT_MAX_BYTES, 32 * MiB);
  assert.equal(f.limits.READER_FONT_LIBRARY_MAX_BYTES, 256 * MiB);
  assert.equal(f.limits.READER_FONT_MAX_COUNT, 16);
  assert.equal(f.limits.READER_FONT_MAX_CHUNK_BYTES, 256 * 1024);
  for (let i = 0; i < 8; i++) { fs.writeFileSync(f.picker, makeFont('Large ' + i, 'ttf', 32 * MiB)); const item = await f.library.importUri(f.uri); if (i === 0) first = item; }
  assert.equal(f.metadata().reduce((sum, item) => sum + item.size, 0), 256 * MiB);
  assert.deepEqual(await (await f.open()).list(), f.metadata(), 'reopening accepts the new exact catalog capacity');
  fs.writeFileSync(f.picker, makeFont('Large 0', 'ttf', 32 * MiB)); assert.deepEqual(await f.library.importUri(f.uri), first);
  const before = fs.readFileSync(f.catalog);
  fs.writeFileSync(f.picker, makeFont('Too much')); await assert.rejects(f.library.importUri(f.uri), /256 MiB/); assert.equal(f.metadata().length, 8);
  assert.deepEqual(fs.readFileSync(f.catalog), before);
});

test('accepts a font above the old cap and transfers the exact 32 MiB boundary in bounded chunks', async t => {
  const f = await fixture(t, makeFont('Above old cap', 'ttf', 8 * MiB + 1));
  const larger = await f.library.importUri(f.uri);
  assert.equal(larger.size, 8 * MiB + 1);
  const bytes = makeFont('Maximum font', 'ttf', 32 * MiB); fs.writeFileSync(f.picker, bytes);
  const asset = await f.library.importUri(f.uri);
  let hashes = 0; f.hooks.afterDigest = () => { hashes++; };
  const transferred = crypto.createHash('sha256');
  for (let offset = 0; offset < asset.size; offset += 256 * 1024) {
    const chunk = await f.library.readBase64Chunk(asset.id, offset);
    const data = Buffer.from(chunk.base64, 'base64');
    assert.equal(chunk.total, 32 * MiB); assert.equal(chunk.offset, offset);
    assert.equal(data.length, 256 * 1024); assert.equal(chunk.length, data.length);
    assert.equal(chunk.eof, offset + data.length === asset.size);
    assert.deepEqual(data, bytes.subarray(offset, offset + data.length)); transferred.update(data);
  }
  assert.equal(hashes, 1, '128 chunks share one verified snapshot');
  assert.equal(transferred.digest('hex'), asset.sha256);
});

test('parser accepts exact 32 MiB OTF and rejects one extra byte before parsing or native reads', async t => {
  const bytes = makeFont('Maximum OTF', 'otf', 32 * MiB); const f = await fixture(t);
  assert.equal(f.parse(bytes, 'otf').name, 'Maximum OTF');
  const tooLarge = Buffer.alloc(32 * MiB + 1);
  assert.throws(() => f.parse(tooLarge, 'ttf'), /32 字节至 32 MiB/);
  fs.writeFileSync(f.picker, tooLarge); let sourceReads = 0;
  f.hooks.beforeRead = filename => { if (filename === f.picker) sourceReads++; };
  await assert.rejects(f.library.importUri(f.uri), /32 字节至 32 MiB/);
  assert.equal(sourceReads, 0, 'oversize file is rejected before allocating and reading its bytes');
  assert.deepEqual(f.metadata(), []); assert.deepEqual(f.contents(), []);
});

test('catalog rejects a font above 32 MiB and a total one byte above 256 MiB', async t => {
  const f = await fixture(t);
  const entry = (size, index) => ({ id: crypto.randomUUID(), name: 'Catalog ' + index, extension: 'ttf', size,
    sha256: crypto.createHash('sha256').update(String(index)).digest('hex') });
  fs.writeFileSync(f.catalog, JSON.stringify([entry(32 * MiB + 1, 0)]));
  await assert.rejects(f.library.list(), /无效项目/);
  const assets = Array.from({ length: 8 }, (_, index) => entry(32 * MiB, index));
  fs.writeFileSync(f.catalog, JSON.stringify(assets)); assert.deepEqual(await f.library.list(), assets);
  assets[7].size -= 31; assets.push(entry(32, 8));
  assert.equal(assets.reduce((sum, asset) => sum + asset.size, 0), 256 * MiB + 1);
  fs.writeFileSync(f.catalog, JSON.stringify(assets)); const before = fs.readFileSync(f.catalog);
  await assert.rejects(f.library.list(), /容量上限/); await assert.rejects(f.open(), /容量上限/);
  assert.deepEqual(fs.readFileSync(f.catalog), before);
});

test('retains missing and same-size damaged metadata during later imports, and permits removing each', async t => {
  const f = await fixture(t); const first = await f.library.importUri(f.uri);
  fs.writeFileSync(f.picker, makeFont('Second')); const second = await f.library.importUri(f.uri);
  fs.unlinkSync(f.fontPath(first)); const bytes = fs.readFileSync(f.fontPath(second)); bytes[bytes.length - 1] ^= 1; fs.writeFileSync(f.fontPath(second), bytes);
  assert.deepEqual(await f.library.list(), [first, second]);
  await assert.rejects(f.library.readBase64Chunk(first.id, 0, 10)); await assert.rejects(f.library.readBase64Chunk(second.id, 23, 10), /内容已变化/);
  fs.writeFileSync(f.picker, makeFont('Third')); const third = await f.library.importUri(f.uri); assert.deepEqual(f.metadata(), [first, second, third]);
  await f.library.remove(first.id); await f.library.remove(second.id); assert.deepEqual(f.metadata(), [third]);
  assert.deepEqual(Buffer.from((await f.library.readBase64Chunk(third.id, 0)).base64, 'base64'), fs.readFileSync(f.picker));
});

test('a size change and non-first request cannot bypass full file validation; chunk limits are exact', async t => {
  const f = await fixture(t); const asset = await f.library.importUri(f.uri);
  for (const args of [[asset.id, -1, 1], [asset.id, 1.1, 2], [asset.id, 0, 0], [asset.id, 0, 262145], [asset.id, asset.size + 1, 1], ['../secret', 0, 1]]) {
    await assert.rejects(f.library.readBase64Chunk(...args));
  }
  fs.appendFileSync(f.fontPath(asset), 'x'); await assert.rejects(f.library.readBase64Chunk(asset.id, 10, 10), /大小/); await f.library.remove(asset.id); assert.deepEqual(f.metadata(), []);
});

test('copy/sync/rename/read failures leave old catalog bytes and assets intact, then retry', async t => {
  for (const failure of ['partial-copy', 'sync', 'rename', 'short-read']) {
    await t.test(failure, async st => {
      const f = await fixture(st); const old = await f.library.importUri(f.uri); const before = fs.readFileSync(f.catalog); const oldBytes = fs.readFileSync(f.fontPath(old));
      fs.writeFileSync(f.picker, makeFont('Replacement'));
      if (failure === 'partial-copy') f.hooks.zeroWrite = true;
      if (failure === 'sync') f.hooks.afterSync = filename => { if (filename.endsWith('catalog.tmp')) throw new Error('injected sync'); };
      if (failure === 'rename') f.hooks.beforeRename = () => { throw new Error('injected rename'); };
      if (failure === 'short-read') f.hooks.shortRead = true;
      await assert.rejects(f.library.importUri(f.uri)); f.hooks = {};
      assert.deepEqual(fs.readFileSync(f.catalog), before); assert.deepEqual(fs.readFileSync(f.fontPath(old)), oldBytes); assert.deepEqual(await (await f.open()).list(), [old]);
      assert.deepEqual(f.contents(), [old.id, 'catalog.json'].sort()); assert.equal((await f.library.importUri(f.uri)).name, 'Replacement');
    });
  }
});

test('handles partial successful writes and closes all descriptors', async t => {
  const f = await fixture(t); f.hooks.partialWrite = 17; const asset = await f.library.importUri(f.uri);
  assert.deepEqual(fs.readFileSync(f.fontPath(asset)), fs.readFileSync(f.picker)); assert.ok(f.events.filter(event => event[0] === 'write').length > 5);
});

test('same-size source mutation during copying is detected even with a restored mtime', async t => {
  const f = await fixture(t); const original = fs.statSync(f.picker); let mutated = false;
  f.hooks.afterWrite = filename => {
    if (filename.endsWith('.ttf') && !mutated) {
      mutated = true; const bytes = fs.readFileSync(f.picker); bytes[bytes.length - 1] ^= 1; fs.writeFileSync(f.picker, bytes); fs.utimesSync(f.picker, original.atime, original.mtime);
    }
  };
  await assert.rejects(f.library.importUri(f.uri), /变化/); assert.deepEqual(f.metadata(), []); assert.deepEqual(f.contents(), []);
});

test('pre-existing UUID directories are neither overwritten nor cleaned by a failed import', async t => {
  const f = await fixture(t); const id = crypto.randomUUID(); f.hooks.uuid = id;
  const directory = path.join(f.root, id); fs.mkdirSync(directory); const witness = path.join(directory, id + '.ttf'); fs.writeFileSync(witness, 'unrelated old file');
  await assert.rejects(f.library.importUri(f.uri)); assert.equal(fs.readFileSync(witness, 'utf8'), 'unrelated old file'); assert.deepEqual(f.metadata(), []);
});

test('symlink reports on the private font directory fail reads without deleting their target', async t => {
  const f = await fixture(t); const asset = await f.library.importUri(f.uri); const witness = fs.readFileSync(f.fontPath(asset));
  f.hooks.linkReport = path.dirname(f.fontPath(asset)); await assert.rejects(f.library.readBase64Chunk(asset.id, 0, 10), /目录/);
  await f.library.remove(asset.id); assert.deepEqual(f.metadata(), []); assert.deepEqual(fs.readFileSync(f.fontPath(asset)), witness);
});

test('real directory junction replacement rejects the root and never touches the outside witness', async t => {
  const f = await fixture(t); const original = f.root + '-saved'; const outside = path.join(f.dir, 'outside'); fs.mkdirSync(outside); fs.writeFileSync(path.join(outside, 'witness'), 'keep');
  fs.renameSync(f.root, original);
  try { fs.symlinkSync(outside, f.root, process.platform === 'win32' ? 'junction' : 'dir'); } catch (error) {
    fs.renameSync(original, f.root); if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('host cannot create a real directory junction'); return; } throw error;
  }
  try {
    await assert.rejects(f.library.list(), /目录/); await assert.rejects(f.library.importUri(f.uri), /目录/);
    assert.deepEqual(fs.readdirSync(outside), ['witness']); assert.equal(fs.readFileSync(path.join(outside, 'witness'), 'utf8'), 'keep');
  } finally { fs.unlinkSync(f.root); fs.renameSync(original, f.root); }
});

test('malformed catalog is rejected and preserved instead of becoming an empty library', async t => {
  const f = await fixture(t); fs.writeFileSync(f.catalog, '[{"id":"../../other"}]'); const before = fs.readFileSync(f.catalog);
  await assert.rejects(f.library.list(), /记录/); await assert.rejects(f.library.importUri(f.uri), /记录/); await assert.rejects(f.open(), /记录/);
  assert.deepEqual(fs.readFileSync(f.catalog), before); assert.deepEqual(f.contents(), ['catalog.json']);
});

test('concurrent imports serialize duplicate publication and a failed task does not poison the queue', async t => {
  const f = await fixture(t); const one = f.library.importUri(f.uri); const bad = f.library.importUri(f.uri, 'wrong.otf'); const two = f.library.importUri(f.uri);
  const results = await Promise.allSettled([one, bad, two]); assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected'); assert.equal(results[2].status, 'fulfilled');
  assert.deepEqual(results[0].value, results[2].value); assert.equal(f.metadata().length, 1);
});

test('two library instances serialize fresh catalog writes without losing either import', async t => {
  const f = await fixture(t); const second = await f.open();
  const other = path.join(f.dir, 'other.ttf'); fs.writeFileSync(other, makeFont('Other owner'));
  const imported = await Promise.all([f.library.importUri(f.uri), second.importUri(pathToFileURL(other).href)]);
  assert.deepEqual(f.metadata(), imported); assert.deepEqual(await f.library.list(), imported);
});

test('one verified snapshot serves a transfer, and offset zero refreshes and rejects tampering', async t => {
  const f = await fixture(t); const asset = await f.library.importUri(f.uri); const original = fs.readFileSync(f.fontPath(asset));
  let hashes = 0; f.hooks.afterDigest = () => { hashes++; };
  const first = await f.library.readBase64Chunk(asset.id, 0, 16); assert.equal(hashes, 1);
  const corrupt = Buffer.from(original); corrupt[23] ^= 1; fs.writeFileSync(f.fontPath(asset), corrupt);
  const next = await f.library.readBase64Chunk(asset.id, 16, 16); assert.equal(hashes, 1, 'streaming uses its existing verified bytes');
  assert.deepEqual(Buffer.concat([Buffer.from(first.base64, 'base64'), Buffer.from(next.base64, 'base64')]), original.subarray(0, 32));
  await assert.rejects(f.library.readBase64Chunk(asset.id, 0, 16), /内容已变化/); assert.equal(hashes, 2);
  await assert.rejects(f.library.readBase64Chunk(asset.id, 16, 16), /内容已变化/); assert.equal(hashes, 3, 'failed refresh must clear the previous snapshot');
});

test('EOF, remove and choosing another font clear the private verified snapshot', async t => {
  const f = await fixture(t); const a = await f.library.importUri(f.uri);
  fs.writeFileSync(f.picker, makeFont('Another')); const b = await f.library.importUri(f.uri);
  let hashes = 0; f.hooks.afterDigest = () => { hashes++; };
  await f.library.readBase64Chunk(a.id, 0, 16); assert.equal(hashes, 1);
  await f.library.readBase64Chunk(b.id, 16, 16); assert.equal(hashes, 2, 'a different id replaces the only cached buffer');
  await f.library.readBase64Chunk(a.id, 16, 16); assert.equal(hashes, 3);
  await f.library.readBase64Chunk(a.id, a.size - 1, 1); assert.equal(hashes, 3);
  await f.library.readBase64Chunk(a.id, 16, 16); assert.equal(hashes, 4, 'EOF released the old snapshot');
  await f.library.remove(a.id); await assert.rejects(f.library.readBase64Chunk(a.id, 16, 16), /不存在/);
  assert.deepEqual(f.metadata(), [b]);
});

test('failed deletion commit preserves the font and metadata for a later retry', async t => {
  const f = await fixture(t); const asset = await f.library.importUri(f.uri); const before = fs.readFileSync(f.catalog);
  f.hooks.beforeRename = () => { throw new Error('injected delete rename'); };
  await assert.rejects(f.library.remove(asset.id), /injected delete rename/); f.hooks = {};
  assert.deepEqual(fs.readFileSync(f.catalog), before); assert.ok(fs.existsSync(f.fontPath(asset)));
  assert.deepEqual(await (await f.open()).list(), [asset]); await f.library.remove(asset.id); assert.deepEqual(f.metadata(), []);
});

test('catalog commits use absent destinations and preserve immutable previous generations', async t => {
  const f = await fixture(t); const a = await f.library.importUri(f.uri); const firstPath = f.catalog; const firstBytes = fs.readFileSync(firstPath);
  fs.writeFileSync(f.picker, makeFont('New generation')); const b = await f.library.importUri(f.uri); const secondPath = f.catalog;
  assert.notEqual(secondPath, firstPath); assert.deepEqual(fs.readFileSync(firstPath), firstBytes); assert.equal(f.generations().length, 2);
  assert.deepEqual(await (await f.open()).list(), [a, b]); await f.library.remove(a.id);
  assert.deepEqual(fs.readFileSync(firstPath), firstBytes); assert.ok(fs.existsSync(secondPath)); assert.equal(f.generations().length, 3);
  assert.deepEqual(await (await f.open()).list(), [b]);
});

test('a crash-like uncommitted generation cannot hide the highest complete catalog', async t => {
  const f = await fixture(t); const asset = await f.library.importUri(f.uri);
  const incomplete = path.join(f.root, 'catalog-999999999999-' + crypto.randomUUID()); fs.mkdirSync(incomplete); fs.writeFileSync(path.join(incomplete, 'catalog.tmp'), 'unfinished');
  assert.deepEqual(await (await f.open()).list(), [asset]); fs.writeFileSync(f.picker, makeFont('After crash'));
  const next = await f.library.importUri(f.uri); assert.deepEqual(await (await f.open()).list(), [asset, next]);
  assert.equal(fs.readFileSync(path.join(incomplete, 'catalog.tmp'), 'utf8'), 'unfinished', 'recovery never cleans another operation\'s incomplete files');
});

test('a corrupt highest committed generation fails closed rather than resurrecting older metadata', async t => {
  const f = await fixture(t); const asset = await f.library.importUri(f.uri); const old = fs.readFileSync(f.catalog);
  const bad = path.join(f.root, 'catalog-000000000002-' + crypto.randomUUID()); fs.mkdirSync(bad); fs.writeFileSync(path.join(bad, 'catalog.json'), '{broken');
  await assert.rejects(f.library.list(), /记录/); await assert.rejects(f.open(), /记录/);
  assert.deepEqual(fs.readFileSync(f.catalog), old); assert.ok(fs.existsSync(f.fontPath(asset)));
});

test('imports the real installed Arial TTF through the actual library and transfers exact source bytes', async t => {
  const source = process.env.READER_REAL_FONT || 'C:/Windows/Fonts/arial.ttf';
  if (!fs.existsSync(source)) { t.skip('the independently installed real TTF fixture is absent'); return; }
  const bytes = fs.readFileSync(source); const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  const f = await fixture(t, bytes); const asset = await f.library.importUri(f.uri, 'arial.ttf');
  assert.equal(asset.size, bytes.length); assert.equal(asset.sha256, digest); assert.ok(asset.name.length > 0);
  const chunks = [];
  for (let offset = 0; offset < asset.size; offset += 262144) chunks.push(Buffer.from((await f.library.readBase64Chunk(asset.id, offset, 262144)).base64, 'base64'));
  assert.deepEqual(Buffer.concat(chunks), bytes); assert.deepEqual(await (await f.open()).list(), [asset]);
  assert.deepEqual(fs.readFileSync(source), bytes, 'installed fixture is read-only; only a temporary copy is imported');
  console.log('Real TTF fixture: ' + bytes.length + ' bytes; SHA-256 ' + digest);
});

test('recursive native rmdir semantics cannot remove an unrelated file after failed import or deletion', async t => {
  const f = await fixture(t); let witness;
  f.hooks.beforeWrite = filename => {
    if (filename.endsWith('.ttf')) {
      witness = path.join(path.dirname(filename), 'unrelated'); fs.writeFileSync(witness, 'keep'); throw new Error('injected write');
    }
  };
  await assert.rejects(f.library.importUri(f.uri), /injected write/); f.hooks = {};
  assert.equal(fs.readFileSync(witness, 'utf8'), 'keep');
  const asset = await f.library.importUri(f.uri); const second = path.join(path.dirname(f.fontPath(asset)), 'unrelated'); fs.writeFileSync(second, 'keep too');
  await f.library.remove(asset.id); assert.equal(fs.readFileSync(second, 'utf8'), 'keep too'); assert.deepEqual(f.metadata(), []);
});
