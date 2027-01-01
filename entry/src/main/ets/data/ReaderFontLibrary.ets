import { common } from '@kit.AbilityKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { BusinessError } from '@kit.BasicServicesKit';
import { ReaderFontAsset, ReaderFontChunk, ReaderFontExtension, READER_FONT_MAX_BYTES,
  READER_FONT_LIBRARY_MAX_BYTES, READER_FONT_MAX_COUNT, READER_FONT_MAX_CHUNK_BYTES } from '../model/ReaderFontModels';
import { ParsedOpenTypeFont, parseOpenTypeFont } from './OpenTypeFont';

const MAX_CATALOG_BYTES: number = 32768;
const FONT_ID: RegExp = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

interface OwnedFontDirectory {
  path: string;
  ino: bigint;
}

interface VerifiedFontSnapshot {
  id: string;
  size: number;
  sha256: string;
  bytes: Uint8Array;
}

interface FontCatalogGeneration {
  sequence: number;
  path: string;
  ino: bigint;
}

class PublishedCatalogError extends Error {
  constructor() { super('字体目录已发布，但提交结果复核失败'); }
}

/** [API 12+] Private font storage; catalog updates never touch the reading database. */
export class ReaderFontLibrary {
  private root: string = '';
  private filesRoot: string = '';
  private rootIno: bigint | undefined = undefined;
  private filesIno: bigint | undefined = undefined;
  private snapshot: VerifiedFontSnapshot | undefined = undefined;
  // Two UI owners in the same process must not overwrite each other's freshly read catalog.
  private static pending: Promise<void> = Promise.resolve();

  init(context: common.UIAbilityContext): Promise<void> {
    return this.enqueue(async (): Promise<void> => {
      const files: string = context.filesDir.replace(/\\/g, '/').replace(/\/$/, '');
      if (this.root.length > 0) {
        if (files !== this.filesRoot) throw new Error('字体库不能切换应用目录');
        this.assertRoot();
        return;
      }
      if (files.length === 0 || files.indexOf('\u0000') >= 0 || files.split('/').some((part: string): boolean => part === '..')) {
        throw new Error('应用字体根目录无效');
      }
      const parent: fileIo.Stat = fileIo.lstatSync(files);
      if (parent.isSymbolicLink() || !parent.isDirectory()) throw new Error('应用字体根目录无效');
      const root: string = files + '/reader-fonts';
      // mkdir is the ownership boundary. Never infer creation from access() followed by CREATE.
      try { fileIo.mkdirSync(root, false); } catch (error) {
        if (!fileIo.accessSync(root)) throw error instanceof Error ? error : new Error(String(error));
      }
      const stat: fileIo.Stat = fileIo.lstatSync(root);
      if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('字体目录无效');
      this.filesRoot = files;
      this.filesIno = parent.ino;
      this.root = root;
      this.rootIno = stat.ino;
      try { await this.readMetadata(); } catch (error) {
        this.root = '';
        this.filesRoot = '';
        this.rootIno = undefined;
        this.filesIno = undefined;
        throw error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  /** Include missing/damaged records so a later import cannot silently discard them. */
  list(): Promise<ReaderFontAsset[]> {
    return this.enqueue(async (): Promise<ReaderFontAsset[]> => this.readMetadata());
  }

  importUri(uri: string, displayName: string = ''): Promise<ReaderFontAsset> {
    if (typeof uri !== 'string' || !uri.startsWith('file://') || uri.length > 8192 || /[\u0000-\u001f\u007f]/.test(uri) ||
      typeof displayName !== 'string' || displayName.length > 1024) return Promise.reject(new Error('字体文件 URI 无效'));
    return this.enqueue(async (): Promise<ReaderFontAsset> => {
      const assets: ReaderFontAsset[] = await this.readMetadata();
      const extension: ReaderFontExtension = this.extension(displayName.length > 0 ? displayName : new fileUri.FileUri(uri).name);
      const source: fileIo.File = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      let owned: OwnedFontDirectory | undefined = undefined;
      let ownedFileIno: bigint | undefined = undefined;
      let path: string = '';
      let committed: boolean = false;
      try {
        const before: fileIo.Stat = await fileIo.stat(source.fd);
        this.assertFontSize(before);
        const bytes: Uint8Array = await this.readAll(source.fd, before.size);
        const parsed: ParsedOpenTypeFont = parseOpenTypeFont(bytes, extension);
        const digest: string = await this.sha256(bytes);
        this.assertStable(before, await fileIo.stat(source.fd));
        const duplicate: ReaderFontAsset | undefined = assets.find((item: ReaderFontAsset): boolean => item.sha256 === digest);
        if (duplicate !== undefined) {
          await this.readVerifiedAsset(duplicate);
          await this.assertSourceUnchanged(source.fd, before, digest);
          return duplicate;
        }
        if (assets.length >= READER_FONT_MAX_COUNT) throw new Error('最多管理 ' + READER_FONT_MAX_COUNT.toString() + ' 个字体文件');
        const total: number = assets.reduce((sum: number, item: ReaderFontAsset): number => sum + item.size, 0);
        if (total + before.size > READER_FONT_LIBRARY_MAX_BYTES) {
          throw new Error('字体库总容量上限为 ' + (READER_FONT_LIBRARY_MAX_BYTES / (1024 * 1024)).toString() + ' MiB');
        }
        const id: string = this.uuid();
        owned = this.createOwnedDirectory(id);
        path = this.fontPath(id, extension);
        this.assertOwned(owned);
        // The directory is newly and exclusively created; its file cannot be an old library asset.
        const target: fileIo.File = fileIo.openSync(path,
          fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.CREATE | fileIo.OpenMode.NOFOLLOW);
        try {
          const opened: fileIo.Stat = fileIo.statSync(target.fd);
          if (!opened.isFile() || opened.size !== 0) throw new Error('新字体文件路径冲突');
          ownedFileIno = opened.ino;
          await this.writeAll(target.fd, bytes);
          await fileIo.fsync(target.fd);
          const copied: Uint8Array = await this.readAll(target.fd, bytes.byteLength);
          if (await this.sha256(copied) !== digest) throw new Error('字体复制结果不完整');
          this.assertOwned(owned);
          this.assertFile(path, ownedFileIno, bytes.byteLength);
        } finally { await fileIo.close(target); }
        await this.assertSourceUnchanged(source.fd, before, digest);
        this.assertOwned(owned);
        this.assertFile(path, ownedFileIno, bytes.byteLength);
        const asset: ReaderFontAsset = {
          id: id, name: parsed.name, extension: extension, size: bytes.byteLength, sha256: digest
        };
        try {
          await this.writeMetadata(assets.concat([asset]));
          committed = true;
        } catch (error) {
          if (error instanceof PublishedCatalogError) committed = true;
          throw error instanceof Error ? error : new Error(String(error));
        }
        return asset;
      } finally {
        try { await fileIo.close(source); } catch (_) { /* Preserve the import/commit outcome. */ }
        if (!committed && owned !== undefined) this.cleanupOwned(owned, path, ownedFileIno);
      }
    });
  }

  readBase64Chunk(id: string, offset: number, length: number = READER_FONT_MAX_CHUNK_BYTES): Promise<ReaderFontChunk> {
    if (typeof id !== 'string' || !FONT_ID.test(id) || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(length) || length <= 0 || length > READER_FONT_MAX_CHUNK_BYTES) {
      return Promise.reject(new Error('字体分块请求无效；每块最多 262144 字节'));
    }
    return this.enqueue(async (): Promise<ReaderFontChunk> => {
      const assets: ReaderFontAsset[] = await this.readMetadata();
      const asset: ReaderFontAsset | undefined = assets.find((item: ReaderFontAsset): boolean => item.id === id);
      if (asset === undefined) { this.snapshot = undefined; throw new Error('字体不存在'); }
      if (offset > asset.size) throw new Error('字体分块位置无效');
      // Each transfer owns one verified snapshot (at most 32 MiB), never mutable disk slices.
      // Offset zero always starts a fresh transfer; the first nonzero request also verifies all bytes.
      if (offset === 0 || this.snapshot?.id !== asset.id || this.snapshot?.size !== asset.size ||
        this.snapshot?.sha256 !== asset.sha256) this.snapshot = undefined;
      if (this.snapshot === undefined) {
        const verified: Uint8Array = await this.readVerifiedAsset(asset);
        this.snapshot = { id: asset.id, size: asset.size, sha256: asset.sha256, bytes: verified };
      }
      const bytes: Uint8Array = this.snapshot.bytes;
      const count: number = Math.min(length, asset.size - offset);
      const base64: string = count === 0 ? '' : await new util.Base64Helper().encodeToString(bytes.slice(offset, offset + count));
      const eof: boolean = offset + count >= asset.size;
      if (eof) this.snapshot = undefined;
      return { offset: offset, length: count, total: asset.size, base64: base64, eof: eof };
    });
  }

  remove(id: string): Promise<void> {
    if (typeof id !== 'string' || !FONT_ID.test(id)) return Promise.reject(new Error('字体标识无效'));
    return this.enqueue(async (): Promise<void> => {
      const assets: ReaderFontAsset[] = await this.readMetadata();
      const asset: ReaderFontAsset | undefined = assets.find((item: ReaderFontAsset): boolean => item.id === id);
      if (asset === undefined) throw new Error('字体不存在');
      if (this.snapshot?.id === id) this.snapshot = undefined;
      // Commit the removal before reclamation. Missing/corrupt files must not strand their record.
      await this.writeMetadata(assets.filter((item: ReaderFontAsset): boolean => item.id !== id));
      this.assertRoot();
      const directory: string = this.fontDirectory(id);
      try {
        const folder: fileIo.Stat = fileIo.lstatSync(directory);
        if (folder.isSymbolicLink() || !folder.isDirectory()) return;
        const path: string = this.fontPath(id, asset.extension);
        try {
          const file: fileIo.Stat = fileIo.lstatSync(path);
          // unlink affects this controlled link itself, never its target. Do not recurse into directories.
          if (file.isFile() || file.isSymbolicLink()) {
            this.assertRoot();
            const current: fileIo.Stat = fileIo.lstatSync(directory);
            if (current.isSymbolicLink() || current.ino !== folder.ino) return;
            fileIo.unlinkSync(path);
          }
        } catch (_) { /* Metadata removal also works when the font is absent or unreadable. */ }
        this.assertRoot();
        const current: fileIo.Stat = fileIo.lstatSync(directory);
        if (!current.isSymbolicLink() && current.ino === folder.ino) {
          try {
            if (fileIo.listFileSync(directory).length === 0) fileIo.rmdirSync(directory);
          } catch (_) { /* Keep unrelated files; native rmdir itself can recurse. */ }
        }
      } catch (_) { /* A missing/broken controlled directory does not prevent metadata cleanup. */ }
    });
  }

  private enqueue<T>(work: () => Promise<T>): Promise<T> {
    const result: Promise<T> = ReaderFontLibrary.pending.then(work, work);
    ReaderFontLibrary.pending = result.then((): void => {}, (): void => {});
    return result;
  }

  private assertRoot(): void {
    if (this.root.length === 0 || this.rootIno === undefined || this.filesIno === undefined) throw new Error('字体库尚未初始化');
    const parent: fileIo.Stat = fileIo.lstatSync(this.filesRoot);
    const root: fileIo.Stat = fileIo.lstatSync(this.root);
    if (parent.isSymbolicLink() || !parent.isDirectory() || parent.ino !== this.filesIno || root.isSymbolicLink() ||
      !root.isDirectory() || root.ino !== this.rootIno) throw new Error('字体目录已变化或不安全');
  }

  private uuid(): string {
    const id: string = util.generateRandomUUID(false).toLowerCase();
    if (!FONT_ID.test(id)) throw new Error('系统未能生成有效字体标识');
    return id;
  }

  private fontDirectory(id: string): string {
    if (!FONT_ID.test(id)) throw new Error('字体标识无效');
    this.assertRoot();
    return this.root + '/' + id;
  }

  private fontPath(id: string, extension: ReaderFontExtension): string {
    if (extension !== 'ttf' && extension !== 'otf') throw new Error('字体扩展名无效');
    return this.fontDirectory(id) + '/' + id + '.' + extension;
  }

  private createOwnedDirectory(id: string): OwnedFontDirectory {
    const path: string = this.fontDirectory(id);
    fileIo.mkdirSync(path, false);
    const stat: fileIo.Stat = fileIo.lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('新字体目录无效');
    return { path: path, ino: stat.ino };
  }

  private assertOwned(directory: OwnedFontDirectory): void {
    this.assertRoot();
    const stat: fileIo.Stat = fileIo.lstatSync(directory.path);
    if (stat.isSymbolicLink() || !stat.isDirectory() || stat.ino !== directory.ino) throw new Error('本次字体目录已变化');
  }

  private assertFile(path: string, ino: bigint, size: number): void {
    const stat: fileIo.Stat = fileIo.lstatSync(path);
    if (stat.isSymbolicLink() || !stat.isFile() || stat.ino !== ino || stat.size !== size) throw new Error('字体文件已变化或不完整');
  }

  private cleanupOwned(directory: OwnedFontDirectory, path: string, ino: bigint | undefined): void {
    try {
      this.assertOwned(directory);
      if (path.length > 0 && ino !== undefined) {
        const stat: fileIo.Stat = fileIo.lstatSync(path);
        if (!stat.isSymbolicLink() && stat.isFile() && stat.ino === ino) fileIo.unlinkSync(path);
      }
      this.assertOwned(directory);
      if (fileIo.listFileSync(directory.path).length === 0) fileIo.rmdirSync(directory.path);
    } catch (_) { /* Never sweep paths whose ownership/identity is uncertain. */ }
  }

  private extension(value: string): ReaderFontExtension {
    const filename: string = value.replace(/\\/g, '/').split('/').pop() ?? '';
    const match: RegExpMatchArray | null = filename.match(/\.([^.]+)$/);
    const suffix: string = match === null ? '' : match[1].toLowerCase();
    if (suffix !== 'ttf' && suffix !== 'otf') throw new Error('目前只支持 .ttf 和 .otf 字体');
    if (filename.substring(0, filename.length - suffix.length - 1).trim().length === 0) throw new Error('字体文件名无效');
    return suffix;
  }

  private assertFontSize(stat: fileIo.Stat): void {
    if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 32 || stat.size > READER_FONT_MAX_BYTES) {
      throw new Error('字体文件须为 32 字节至 ' + (READER_FONT_MAX_BYTES / (1024 * 1024)).toString() + ' MiB');
    }
  }

  private assertStable(before: fileIo.Stat, after: fileIo.Stat): void {
    if (!after.isFile() || before.ino !== after.ino || before.size !== after.size || before.mtime !== after.mtime) {
      throw new Error('字体文件在读取期间发生变化，请重试');
    }
  }

  private async readAll(fd: number, size: number): Promise<Uint8Array> {
    const buffer: ArrayBuffer = new ArrayBuffer(size);
    fileIo.lseek(fd, 0);
    const actual: number = await fileIo.read(fd, buffer, { length: size });
    if (actual !== size) throw new Error('字体文件读取不完整');
    return new Uint8Array(buffer);
  }

  private async writeAll(fd: number, bytes: Uint8Array): Promise<void> {
    let written: number = 0;
    while (written < bytes.byteLength) {
      const remaining: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset + written, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
      const count: number = await fileIo.write(fd, remaining);
      if (!Number.isSafeInteger(count) || count <= 0 || count > remaining.byteLength) throw new Error('字体文件写入不完整');
      written += count;
    }
  }

  private async sha256(bytes: Uint8Array): Promise<string> {
    const md: cryptoFramework.Md = cryptoFramework.createMd('SHA256');
    await md.update({ data: bytes });
    const result: cryptoFramework.DataBlob = await md.digest();
    if (result.data.byteLength !== 32) throw new Error('字体 SHA-256 校验失败');
    let value: string = '';
    for (const byte of result.data) value += byte.toString(16).padStart(2, '0');
    return value;
  }

  private async assertSourceUnchanged(fd: number, before: fileIo.Stat, digest: string): Promise<void> {
    this.assertStable(before, await fileIo.stat(fd));
    const bytes: Uint8Array = await this.readAll(fd, before.size);
    if (await this.sha256(bytes) !== digest) throw new Error('字体源文件在导入期间内容发生变化');
    this.assertStable(before, await fileIo.stat(fd));
  }

  private async readVerifiedAsset(asset: ReaderFontAsset): Promise<Uint8Array> {
    const directory: string = this.fontDirectory(asset.id);
    const folder: fileIo.Stat = fileIo.lstatSync(directory);
    if (folder.isSymbolicLink() || !folder.isDirectory()) throw new Error('字体私有目录无效');
    const path: string = this.fontPath(asset.id, asset.extension);
    const before: fileIo.Stat = fileIo.lstatSync(path);
    if (before.isSymbolicLink() || !before.isFile() || before.size !== asset.size) throw new Error('字体文件缺失或大小已变化');
    const file: fileIo.File = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
    try {
      this.assertStable(before, fileIo.statSync(file.fd));
      const bytes: Uint8Array = await this.readAll(file.fd, asset.size);
      if (await this.sha256(bytes) !== asset.sha256) throw new Error('字体内容已变化或损坏');
      this.assertStable(before, await fileIo.stat(file.fd));
      this.assertRoot();
      const current: fileIo.Stat = fileIo.lstatSync(directory);
      if (current.isSymbolicLink() || current.ino !== folder.ino) throw new Error('字体目录已变化');
      this.assertFile(path, before.ino, before.size);
      return bytes;
    } finally { await fileIo.close(file); }
  }

  private async readMetadata(): Promise<ReaderFontAsset[]> {
    this.assertRoot();
      const generation: FontCatalogGeneration | undefined = this.latestCatalog();
    // Read an earlier standalone catalog if present, but never replace or delete it.
    const path: string = generation === undefined ? this.root + '/catalog.json' : generation.path + '/catalog.json';
    const stat: fileIo.Stat | undefined = this.optionalStat(path);
    if (stat === undefined) return [];
    if (stat.isSymbolicLink() || !stat.isFile() || stat.size < 2 || stat.size > MAX_CATALOG_BYTES) throw new Error('字体目录记录无效');
    const file: fileIo.File = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
    let value: string = '';
    try {
      this.assertStable(stat, fileIo.statSync(file.fd));
      const bytes: Uint8Array = await this.readAll(file.fd, stat.size);
      value = util.TextDecoder.create('utf-8', { fatal: true }).decodeToString(bytes);
      this.assertStable(stat, await fileIo.stat(file.fd));
      this.assertRoot();
      if (generation !== undefined) this.assertOwned({ path: generation.path, ino: generation.ino });
      this.assertFile(path, stat.ino, stat.size);
    } finally { await fileIo.close(file); }
    let parsed: ReaderFontAsset[];
    try { parsed = JSON.parse(value) as ReaderFontAsset[]; } catch (_) { throw new Error('字体目录记录无法解析'); }
    if (!Array.isArray(parsed) || parsed.length > READER_FONT_MAX_COUNT) throw new Error('字体目录记录超出范围');
    const result: ReaderFontAsset[] = [];
    const ids: Set<string> = new Set<string>();
    const digests: Set<string> = new Set<string>();
    let total: number = 0;
    for (const item of parsed) {
      if (item === null || typeof item !== 'object' || typeof item.id !== 'string' || !FONT_ID.test(item.id) || ids.has(item.id) ||
        (item.extension !== 'ttf' && item.extension !== 'otf') || typeof item.name !== 'string' ||
        item.name.trim().length === 0 || item.name.length > 80 || /[\u0000-\u001f\u007f]/.test(item.name) ||
        !Number.isSafeInteger(item.size) || item.size < 32 || item.size > READER_FONT_MAX_BYTES ||
        typeof item.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(item.sha256) || digests.has(item.sha256)) {
        throw new Error('字体目录记录包含无效项目');
      }
      ids.add(item.id);
      digests.add(item.sha256);
      total += item.size;
      if (total > READER_FONT_LIBRARY_MAX_BYTES) throw new Error('字体目录记录超过容量上限');
      result.push({ id: item.id, name: item.name, extension: item.extension, size: item.size, sha256: item.sha256 });
    }
    return result;
  }

  private async writeMetadata(assets: ReaderFontAsset[]): Promise<void> {
    this.assertRoot();
    const bytes: Uint8Array = new util.TextEncoder().encodeInto(JSON.stringify(assets));
    if (bytes.byteLength > MAX_CATALOG_BYTES) throw new Error('字体目录记录过大');
    const previous: FontCatalogGeneration | undefined = this.latestCatalog();
    const sequence: number = previous === undefined ? 1 : previous.sequence + 1;
    if (sequence > 999999999999) throw new Error('字体目录记录代数已达上限');
    const folder: string = this.root + '/catalog-' + sequence.toString().padStart(12, '0') + '-' + this.uuid();
    fileIo.mkdirSync(folder, false);
    const directoryStat: fileIo.Stat = fileIo.lstatSync(folder);
    const directory: OwnedFontDirectory = { path: folder, ino: directoryStat.ino };
    this.assertOwned(directory);
    const temporary: string = directory.path + '/catalog.tmp';
    const destination: string = directory.path + '/catalog.json';
    let ino: bigint | undefined = undefined;
    let renamed: boolean = false;
    try {
      const file: fileIo.File = fileIo.openSync(temporary,
        fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.NOFOLLOW);
      try {
        ino = fileIo.statSync(file.fd).ino;
        await this.writeAll(file.fd, bytes);
        await fileIo.fsync(file.fd);
        this.assertOwned(directory);
        this.assertFile(temporary, ino, bytes.byteLength);
      } finally { await fileIo.close(file); }
      this.assertOwned(directory);
      this.assertFile(temporary, ino, bytes.byteLength);
      // Commit only to a previously absent name in this exclusively created generation.
      // Native rename need not support replacing an existing file; previous generations stay intact.
      const old: fileIo.Stat | undefined = this.optionalStat(destination);
      if (old !== undefined) throw new Error('字体目录记录提交文件已存在');
      fileIo.renameSync(temporary, destination);
      renamed = true;
      try {
        this.assertOwned(directory);
        const published: fileIo.Stat = fileIo.lstatSync(destination);
        if (published.isSymbolicLink() || !published.isFile() || published.ino !== ino ||
          published.size !== bytes.byteLength || this.optionalStat(temporary) !== undefined) throw new Error('提交文件不匹配');
      } catch (_) { throw new PublishedCatalogError(); }
    } finally {
      // A successful rename is the commit boundary. Cleanup cannot turn it into a failed import.
      if (!renamed) this.cleanupOwned(directory, temporary, ino);
    }
  }

  private latestCatalog(): FontCatalogGeneration | undefined {
    this.assertRoot();
    const names: string[] = fileIo.listFileSync(this.root);
    let latest: FontCatalogGeneration | undefined = undefined;
    const committed: Set<number> = new Set<number>();
    for (const name of names) {
      const match: RegExpMatchArray | null = name.match(/^catalog-([0-9]{12})-([0-9a-f-]{36})$/);
      if (match === null || !FONT_ID.test(match[2])) continue;
      const path: string = this.root + '/' + name;
      const folder: fileIo.Stat = fileIo.lstatSync(path);
      if (folder.isSymbolicLink() || !folder.isDirectory()) throw new Error('字体目录记录路径不安全');
      const commit: fileIo.Stat | undefined = this.optionalStat(path + '/catalog.json');
      if (commit === undefined) continue;
      if (commit.isSymbolicLink() || !commit.isFile()) throw new Error('字体目录记录提交文件不安全');
      const sequence: number = Number(match[1]);
      if (committed.has(sequence)) throw new Error('字体目录记录提交代数冲突');
      committed.add(sequence);
      if (latest === undefined || sequence > latest.sequence) latest = { sequence: sequence, path: path, ino: folder.ino };
    }
    return latest;
  }

  private optionalStat(path: string): fileIo.Stat | undefined {
    try { return fileIo.lstatSync(path); } catch (error) {
      const failure: BusinessError = error as BusinessError;
      if (failure.code === 13900002) return undefined;
      throw error instanceof Error ? error : new Error(String(error));
    }
  }
}
