import { common } from '@kit.AbilityKit';
import { relationalStore, preferences } from '@kit.ArkData';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { taskpool, util } from '@kit.ArkTS';
import {
  Book, BookFormat, Chapter, Bookmark, ReaderSettings, ReadingStats, ReadingDay, ReadingActivityBatch,
  ShelfSettings, TxtManifest, TxtImportResult, defaultReaderSettings, defaultReadingStats, readingDateKey
} from '../model/ReaderModels';
import { defaultShelfSettings, normalizeShelfSettings } from './ShelfLibrary';
import { boundedProgress, normalizeSettings } from './ReaderValidation';
import { prepareTxtImport } from '../workers/TxtImportWorker';

export interface BookBinaryChunk {
  offset: number;
  length: number;
  total: number;
  base64: string;
  eof: boolean;
}

/** One instance per UIAbility. All database operations are serialized. */
export class ReaderStore {
  private db: relationalStore.RdbStore | undefined = undefined;
  private settings: preferences.Preferences | undefined = undefined;
  private root: string = '';
  private pending: Promise<void> = Promise.resolve();
  private initializing: Promise<void> | undefined = undefined;

  async init(context: common.UIAbilityContext): Promise<void> {
    if (this.db !== undefined && this.settings !== undefined) {
      return;
    }
    if (this.initializing !== undefined) {
      return this.initializing;
    }
    const opening: Promise<void> = this.open(context);
    this.initializing = opening;
    try {
      await opening;
    } finally {
      this.initializing = undefined;
    }
  }

  private async open(context: common.UIAbilityContext): Promise<void> {
    this.root = context.filesDir + '/books';
    if (!(await fileIo.access(this.root))) {
      await fileIo.mkdir(this.root, true);
    }
    const config: relationalStore.StoreConfig = {
      name: 'reader.db', securityLevel: relationalStore.SecurityLevel.S1
    };
    const db: relationalStore.RdbStore = await relationalStore.getRdbStore(context, config);
    if (db.version > 2) {
      await db.close();
      throw new Error('阅读数据版本较新，请使用更新版本的应用');
    }
    await db.executeSql('PRAGMA foreign_keys = ON');
    await db.executeSql('CREATE TABLE IF NOT EXISTS books (' +
      'id TEXT PRIMARY KEY, title TEXT NOT NULL, author TEXT NOT NULL, format TEXT NOT NULL, ' +
      'path TEXT NOT NULL, size INTEGER NOT NULL, created_at INTEGER NOT NULL, ' +
      'last_read_at INTEGER NOT NULL DEFAULT 0, progress REAL NOT NULL DEFAULT 0, ' +
      'location TEXT NOT NULL DEFAULT \'\', chapter_label TEXT NOT NULL DEFAULT \'\', ' +
      'encoding TEXT NOT NULL DEFAULT \'\', manifest_path TEXT NOT NULL DEFAULT \'\')');
    await db.executeSql('CREATE TABLE IF NOT EXISTS chapters (' +
      'book_id TEXT NOT NULL, chapter_index INTEGER NOT NULL, id TEXT NOT NULL, title TEXT NOT NULL, ' +
      'href TEXT NOT NULL, path TEXT NOT NULL DEFAULT \'\', char_count INTEGER NOT NULL DEFAULT 0, ' +
      'PRIMARY KEY(book_id, chapter_index), FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE)');
    await db.executeSql('CREATE TABLE IF NOT EXISTS bookmarks (' +
      'id TEXT PRIMARY KEY, book_id TEXT NOT NULL, location TEXT NOT NULL, label TEXT NOT NULL, ' +
      'excerpt TEXT NOT NULL DEFAULT \'\', progress REAL NOT NULL, created_at INTEGER NOT NULL, ' +
      'UNIQUE(book_id, location), FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE)');
    await db.executeSql('CREATE INDEX IF NOT EXISTS bookmarks_book ON bookmarks(book_id, created_at DESC)');
    // 版本 1 的书架、章节和书签原样保留，统计是独立的增量表。
    await db.executeSql('CREATE TABLE IF NOT EXISTS reading_activity (' +
      'batch_id TEXT PRIMARY KEY, session_id TEXT NOT NULL, local_date TEXT NOT NULL, ' +
      'duration_ms INTEGER NOT NULL CHECK(duration_ms >= 0), last_read_at INTEGER NOT NULL)');
    await db.executeSql('CREATE INDEX IF NOT EXISTS reading_activity_date ON reading_activity(local_date)');
    await db.executeSql('CREATE INDEX IF NOT EXISTS reading_activity_session ON reading_activity(session_id)');
    db.version = 2;
    const settings: preferences.Preferences = await preferences.getPreferences(context, { name: 'reader_settings' });
    this.db = db;
    this.settings = settings;
  }

  private database(): relationalStore.RdbStore {
    if (this.db === undefined) {
      throw new Error('阅读数据库尚未初始化');
    }
    return this.db;
  }

  private preferenceStore(): preferences.Preferences {
    if (this.settings === undefined) {
      throw new Error('阅读设置尚未初始化');
    }
    return this.settings;
  }

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result: Promise<T> = this.pending.then(operation);
    this.pending = result.then((): void => {}, (): void => {});
    return result;
  }

  /** Wait for already-issued progress/settings writes before an explicit exit. */
  async flush(): Promise<void> {
    await this.pending;
    await this.preferenceStore().flush();
  }

  listBooks(): Promise<Book[]> {
    return this.enqueue(async (): Promise<Book[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT * FROM books ORDER BY last_read_at DESC, created_at DESC');
      const books: Book[] = [];
      try {
        while (result.goToNextRow()) {
          books.push(this.bookFromRow(result));
        }
      } finally {
        result.close();
      }
      return books;
    });
  }

  getBook(bookId: string): Promise<Book> {
    return this.enqueue((): Promise<Book> => this.findBook(bookId));
  }

  private async findBook(bookId: string): Promise<Book> {
    const result: relationalStore.ResultSet = await this.database().querySql('SELECT * FROM books WHERE id = ?', [bookId]);
    try {
      if (!result.goToNextRow()) {
        throw new Error('这本书已从书架移除');
      }
      return this.bookFromRow(result);
    } finally {
      result.close();
    }
  }

  /** Copies a picker URI into app-private storage before parsing it. */
  async importUri(uri: string, displayName: string = ''): Promise<Book> {
    this.database();
    let name: string = displayName;
    if (name.length === 0) {
      name = new fileUri.FileUri(uri).name;
    }
    name = name.replace(/[\\/]/g, '').trim();
    const lower: string = name.toLowerCase();
    let format: BookFormat;
    if (lower.endsWith('.txt')) {
      format = 'txt';
    } else if (lower.endsWith('.epub')) {
      format = 'epub';
    } else {
      throw new Error('暂只支持 TXT 和 EPUB 文件');
    }
    const id: string = util.generateRandomUUID(false);
    const dir: string = this.bookDirectory(id);
    const path: string = dir + '/original.' + format;
    const now: number = Date.now();
    const title: string = name.substring(0, name.lastIndexOf('.')).trim().substring(0, 512) || '未命名书籍';
    const book: Book = {
      id: id, title: title, author: '', format: format, path: path, size: 0,
      createdAt: now, lastReadAt: 0, progress: 0, location: '', chapterLabel: '', encoding: '', manifestPath: ''
    };
    try {
      await fileIo.mkdir(dir, true);
      const source: fileIo.File = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
      try {
        const stat: fileIo.Stat = await fileIo.stat(source.fd);
        if (!stat.isFile() || stat.size <= 0) {
          throw new Error('选择的文件为空或不是普通文件');
        }
        const maxSize: number = format === 'epub' ? 100 * 1024 * 1024 : 512 * 1024 * 1024;
        if (stat.size > maxSize) {
          throw new Error(format === 'epub' ? '首版支持不超过 100 MB 的 EPUB' : '首版支持不超过 512 MB 的 TXT');
        }
        book.size = stat.size;
        const target: fileIo.File = await fileIo.open(path,
          fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
        try {
          await fileIo.copyFile(source.fd, target.fd);
        } finally {
          await fileIo.close(target);
        }
      } finally {
        await fileIo.close(source);
      }
      let chapters: Chapter[] = [];
      if (format === 'txt') {
        const task: taskpool.Task = new taskpool.Task(prepareTxtImport, path, dir + '/text', id, title);
        const serialized: string = await taskpool.execute(task) as string;
        const parsed: TxtImportResult = JSON.parse(serialized) as TxtImportResult;
        book.encoding = parsed.encoding;
        book.manifestPath = parsed.manifestPath;
        chapters = parsed.chapters;
      } else {
        await this.validateEpubHeader(path);
      }
      await this.enqueue(async (): Promise<void> => {
        const db: relationalStore.RdbStore = this.database();
        db.beginTransaction();
        try {
          await db.executeSql('INSERT INTO books ' +
            '(id,title,author,format,path,size,created_at,last_read_at,progress,location,chapter_label,encoding,manifest_path) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [book.id, book.title, book.author, book.format, book.path, book.size, book.createdAt,
              book.lastReadAt, book.progress, book.location, book.chapterLabel, book.encoding, book.manifestPath]);
          await this.insertChapters(id, chapters);
          db.commit();
        } catch (error) {
          db.rollBack();
          throw error instanceof Error ? error : new Error(String(error));
        }
      });
      return book;
    } catch (error) {
      // The generated UUID has already been checked by bookDirectory; never remove a picker path.
      try {
        if (await fileIo.access(dir)) {
          await this.removePrivateDirectory(dir);
        }
      } catch (_) {
        // Preserve the original import error if best-effort private-cache cleanup fails.
      }
      throw error instanceof Error ? error : new Error(String(error));
    }
  }

  private async validateEpubHeader(path: string): Promise<void> {
    const file: fileIo.File = await fileIo.open(path, fileIo.OpenMode.READ_ONLY);
    try {
      const buffer: ArrayBuffer = new ArrayBuffer(4);
      const length: number = await fileIo.read(file.fd, buffer);
      const bytes: Uint8Array = new Uint8Array(buffer);
      if (length !== 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4B || bytes[2] !== 3 || bytes[3] !== 4) {
        throw new Error('EPUB 文件已损坏或不是有效的 EPUB 压缩包');
      }
    } finally {
      await fileIo.close(file);
    }
  }

  getChapters(bookId: string): Promise<Chapter[]> {
    return this.enqueue(async (): Promise<Chapter[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT * FROM chapters WHERE book_id = ? ORDER BY chapter_index ASC', [bookId]);
      const chapters: Chapter[] = [];
      try {
        while (result.goToNextRow()) {
          const chapter: Chapter = {
            id: this.stringValue(result, 'id'), bookId: bookId,
            index: this.numberValue(result, 'chapter_index'), title: this.stringValue(result, 'title'),
            href: this.stringValue(result, 'href'), path: this.stringValue(result, 'path'),
            charCount: this.numberValue(result, 'char_count')
          };
          chapters.push(chapter);
        }
      } finally {
        result.close();
      }
      return chapters;
    });
  }

  /** Persist flattened EPUB TOC items; TXT cache mappings must never be replaced by a Web event. */
  replaceChapters(bookId: string, chapters: Chapter[]): Promise<void> {
    return this.enqueue(async (): Promise<void> => {
      const book: Book = await this.findBook(bookId);
      if (book.format === 'txt') {
        return;
      }
      if (chapters.length > 20000) {
        throw new Error('EPUB 目录过大');
      }
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await db.executeSql('DELETE FROM chapters WHERE book_id = ?', [bookId]);
        await this.insertChapters(bookId, chapters);
        db.commit();
      } catch (error) {
        db.rollBack();
        throw error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  private async insertChapters(bookId: string, chapters: Chapter[]): Promise<void> {
    const db: relationalStore.RdbStore = this.database();
    // Native batchInsert avoids thousands of main-thread SQL round trips for large TXT books.
    for (let start: number = 0; start < chapters.length; start += 200) {
      const rows: relationalStore.ValuesBucket[] = [];
      for (let i: number = start; i < Math.min(start + 200, chapters.length); i++) {
        const chapter: Chapter = chapters[i];
        const values: relationalStore.ValuesBucket = {
          book_id: bookId, chapter_index: i, id: chapter.id.substring(0, 512),
          title: chapter.title.substring(0, 512), href: chapter.href.substring(0, 8192),
          path: chapter.path, char_count: Math.max(0, chapter.charCount)
        };
        rows.push(values);
      }
      await db.batchInsert('chapters', rows);
    }
  }

  async getTxtManifest(bookId: string): Promise<TxtManifest> {
    const book: Book = await this.getBook(bookId);
    if (book.format !== 'txt' || book.manifestPath.length === 0) {
      throw new Error('TXT 章节缓存不存在，请重新导入');
    }
    const expected: string = this.bookDirectory(bookId) + '/text/manifest.json';
    if (book.manifestPath !== expected || !(await fileIo.access(expected))) {
      throw new Error('TXT 章节缓存丢失，请重新导入');
    }
    const text: string = await fileIo.readText(expected);
    return JSON.parse(text) as TxtManifest;
  }

  async readTxtChapter(bookId: string, index: number): Promise<string> {
    if (!Number.isInteger(index) || index < 0 || index >= 100000) {
      throw new Error('无效的 TXT 章节');
    }
    const book: Book = await this.getBook(bookId);
    if (book.format !== 'txt') {
      throw new Error('该书不是 TXT');
    }
    const path: string = this.bookDirectory(bookId) + '/text/chapter-' + index.toString() + '.txt';
    if (!(await fileIo.access(path))) {
      throw new Error('TXT 章节丢失，请重新导入');
    }
    return fileIo.readText(path);
  }

  async hasBookFile(bookId: string): Promise<boolean> {
    const book: Book = await this.getBook(bookId);
    return fileIo.access(book.path);
  }

  /** Reopen for each bounded read, so offset is relative to the start rather than a shared FD cursor. */
  async readBookBase64Chunk(bookId: string, offset: number, length: number = 49152): Promise<BookBinaryChunk> {
    if (!Number.isInteger(offset) || offset < 0 || !Number.isFinite(length) || length <= 0) {
      throw new Error('无效的书籍分块位置或长度');
    }
    const book: Book = await this.getBook(bookId);
    const count: number = Math.max(1, Math.min(65536, Math.floor(length)));
    const file: fileIo.File = await fileIo.open(book.path, fileIo.OpenMode.READ_ONLY);
    try {
      const buffer: ArrayBuffer = new ArrayBuffer(count);
      const actual: number = offset >= book.size ? 0 : await fileIo.read(file.fd, buffer, { offset: offset, length: count });
      if (actual === 0 && offset < book.size) {
        throw new Error('书籍内容已变化或不完整，请重新导入');
      }
      const bytes: Uint8Array = new Uint8Array(buffer, 0, actual);
      const data: string = actual === 0 ? '' : await new util.Base64Helper().encodeToString(bytes);
      return { offset: offset, length: actual, total: book.size, base64: data, eof: offset + actual >= book.size };
    } finally {
      await fileIo.close(file);
    }
  }

  saveProgress(bookId: string, location: string, progress: number, chapterLabel: string): Promise<void> {
    if (location.length === 0) {
      return Promise.resolve();
    }
    if (location.length > 16384) {
      return Promise.reject(new Error('阅读位置数据过长'));
    }
    return this.enqueue(async (): Promise<void> => {
      await this.database().executeSql(
        'UPDATE books SET location = ?, progress = ?, chapter_label = ?, last_read_at = ? WHERE id = ?',
        [location, boundedProgress(progress), chapterLabel.substring(0, 512), Date.now(), bookId]);
    });
  }

  updateMetadata(bookId: string, title: string, author: string): Promise<void> {
    return this.enqueue(async (): Promise<void> => {
      const safeTitle: string = title.trim().substring(0, 512);
      await this.database().executeSql('UPDATE books SET title = CASE WHEN ? = \'\' THEN title ELSE ? END, ' +
        'author = ? WHERE id = ?', [safeTitle, safeTitle, author.substring(0, 512), bookId]);
    });
  }

  getBookmarks(bookId: string): Promise<Bookmark[]> {
    return this.enqueue(async (): Promise<Bookmark[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT * FROM bookmarks WHERE book_id = ? ORDER BY created_at DESC', [bookId]);
      const bookmarks: Bookmark[] = [];
      try {
        while (result.goToNextRow()) {
          bookmarks.push(this.bookmarkFromRow(result));
        }
      } finally {
        result.close();
      }
      return bookmarks;
    });
  }

  addBookmark(bookId: string, location: string, label: string, progress: number, excerpt: string = ''): Promise<Bookmark> {
    if (location.length === 0 || location.length > 16384) {
      return Promise.reject(new Error('尚未取得有效的阅读位置，请稍后添加书签'));
    }
    return this.enqueue(async (): Promise<Bookmark> => {
      const db: relationalStore.RdbStore = this.database();
      const existing: relationalStore.ResultSet = await db.querySql(
        'SELECT * FROM bookmarks WHERE book_id = ? AND location = ?', [bookId, location]);
      try {
        if (existing.goToNextRow()) {
          return this.bookmarkFromRow(existing);
        }
      } finally {
        existing.close();
      }
      const bookmark: Bookmark = {
        id: util.generateRandomUUID(false), bookId: bookId, location: location,
        label: label.substring(0, 512) || '书签', excerpt: excerpt.substring(0, 1000),
        progress: boundedProgress(progress), createdAt: Date.now()
      };
      await db.executeSql('INSERT INTO bookmarks (id,book_id,location,label,excerpt,progress,created_at) VALUES (?,?,?,?,?,?,?)',
        [bookmark.id, bookmark.bookId, bookmark.location, bookmark.label, bookmark.excerpt, bookmark.progress, bookmark.createdAt]);
      return bookmark;
    });
  }

  removeBookmark(bookmarkId: string): Promise<void> {
    return this.enqueue(async (): Promise<void> => {
      await this.database().executeSql('DELETE FROM bookmarks WHERE id = ?', [bookmarkId]);
    });
  }

  removeBook(bookId: string): Promise<void> {
    return this.enqueue(async (): Promise<void> => {
      await this.findBook(bookId);
      const dir: string = this.bookDirectory(bookId);
      if (await fileIo.access(dir)) {
        await this.removePrivateDirectory(dir);
      }
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await db.executeSql('DELETE FROM bookmarks WHERE book_id = ?', [bookId]);
        await db.executeSql('DELETE FROM chapters WHERE book_id = ?', [bookId]);
        await db.executeSql('DELETE FROM books WHERE id = ?', [bookId]);
        db.commit();
      } catch (error) {
        db.rollBack();
        throw error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  private async removePrivateDirectory(directory: string): Promise<void> {
    const names: string[] = await fileIo.listFile(directory);
    for (const name of names) {
      if (name.length === 0 || name === '.' || name === '..' || name.indexOf('/') >= 0 || name.indexOf('\\') >= 0) {
        throw new Error('书籍缓存目录包含无效文件名');
      }
      const child: string = directory + '/' + name;
      const stat: fileIo.Stat = await fileIo.lstat(child);
      if (stat.isDirectory() && !stat.isSymbolicLink()) {
        await this.removePrivateDirectory(child);
      } else {
        await fileIo.unlink(child);
      }
    }
    await fileIo.rmdir(directory);
  }

  loadSettings(): Promise<ReaderSettings> {
    return this.enqueue(async (): Promise<ReaderSettings> => {
      const fallback: ReaderSettings = defaultReaderSettings();
      const stored: preferences.ValueType = await this.preferenceStore().get('reading', JSON.stringify(fallback));
      if (typeof stored !== 'string') {
        return fallback;
      }
      try {
        const parsed: ReaderSettings = JSON.parse(stored) as ReaderSettings;
        if (parsed === null) {
          return fallback;
        }
        return normalizeSettings(parsed);
      } catch (_) {
        return fallback;
      }
    });
  }

  saveSettings(value: ReaderSettings): Promise<void> {
    const safe: ReaderSettings = normalizeSettings(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      await store.put('reading', JSON.stringify(safe));
      await store.flush();
    });
  }

  /** 幂等写入不可变批次；提交成功但回执丢失时可以安全重试。 */
  saveReadingActivity(batch: ReadingActivityBatch): Promise<void> {
    if (batch.batchId.trim().length === 0 || batch.batchId.length > 128 ||
      batch.sessionId.trim().length === 0 || batch.sessionId.length > 128 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(batch.date) ||
      !Number.isSafeInteger(batch.durationMs) || batch.durationMs < 0 ||
      !Number.isSafeInteger(batch.lastReadAt) || batch.lastReadAt < 0) {
      return Promise.reject(new Error('无效的阅读统计批次'));
    }
    // 复制字段，避免调用者在排队期间修改批次内容。
    const saved: ReadingActivityBatch = {
      batchId: batch.batchId, sessionId: batch.sessionId, date: batch.date,
      durationMs: batch.durationMs, lastReadAt: batch.lastReadAt
    };
    return this.enqueue(async (): Promise<void> => {
      await this.database().executeSql('INSERT OR IGNORE INTO reading_activity ' +
        '(batch_id,session_id,local_date,duration_ms,last_read_at) VALUES (?,?,?,?,?)',
        [saved.batchId, saved.sessionId, saved.date, saved.durationMs, saved.lastReadAt]);
    });
  }

  loadReadingStats(): Promise<ReadingStats> {
    return this.enqueue(async (): Promise<ReadingStats> => {
      const stats: ReadingStats = defaultReadingStats();
      const total: relationalStore.ResultSet = await this.database().querySql(
        'SELECT COALESCE(SUM(duration_ms),0) AS total_ms, COUNT(DISTINCT session_id) AS sessions, ' +
        'COALESCE(MAX(last_read_at),0) AS last_read_at FROM reading_activity');
      try {
        if (total.goToNextRow()) {
          stats.totalSeconds = Math.floor(this.numberValue(total, 'total_ms') / 1000);
          stats.sessionCount = this.numberValue(total, 'sessions');
          stats.lastReadAt = this.numberValue(total, 'last_read_at');
        }
      } finally {
        total.close();
      }
      const now: number = Date.now();
      const today: string = readingDateKey(now);
      const first: Date = new Date(now);
      first.setHours(0, 0, 0, 0);
      first.setDate(first.getDate() - 6);
      const days: ReadingDay[] = [];
      for (let index: number = 0; index < 7; index++) {
        days.push({ date: readingDateKey(first.getTime()), seconds: 0 });
        first.setDate(first.getDate() + 1);
      }
      const daily: relationalStore.ResultSet = await this.database().querySql(
        'SELECT local_date, SUM(duration_ms) AS total_ms FROM reading_activity ' +
        'WHERE local_date >= ? AND local_date <= ? GROUP BY local_date', [days[0].date, today]);
      try {
        while (daily.goToNextRow()) {
          const date: string = this.stringValue(daily, 'local_date');
          for (const day of days) {
            if (day.date === date) day.seconds = Math.floor(this.numberValue(daily, 'total_ms') / 1000);
          }
        }
      } finally {
        daily.close();
      }
      stats.days = days;
      stats.todaySeconds = days[6].seconds;
      return stats;
    });
  }

  loadShelfSettings(): Promise<ShelfSettings> {
    return this.enqueue(async (): Promise<ShelfSettings> => {
      const fallback: ShelfSettings = defaultShelfSettings();
      const stored: preferences.ValueType = await this.preferenceStore().get('shelf', JSON.stringify(fallback));
      if (typeof stored !== 'string') return fallback;
      try {
        const parsed: ShelfSettings = JSON.parse(stored) as ShelfSettings;
        return parsed === null ? fallback : normalizeShelfSettings(parsed);
      } catch (_) {
        return fallback;
      }
    });
  }

  saveShelfSettings(value: ShelfSettings): Promise<void> {
    const safe: ShelfSettings = normalizeShelfSettings(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      await store.put('shelf', JSON.stringify(safe));
      await store.flush();
    });
  }

  private bookDirectory(bookId: string): string {
    if (this.root.length === 0 || !/^[A-Za-z0-9_-]{1,80}$/.test(bookId)) {
      throw new Error('无效的书籍标识');
    }
    return this.root + '/' + bookId;
  }

  private bookFromRow(row: relationalStore.ResultSet): Book {
    const format: BookFormat = this.stringValue(row, 'format') === 'epub' ? 'epub' : 'txt';
    return {
      id: this.stringValue(row, 'id'), title: this.stringValue(row, 'title'), author: this.stringValue(row, 'author'),
      format: format, path: this.stringValue(row, 'path'), size: this.numberValue(row, 'size'),
      createdAt: this.numberValue(row, 'created_at'), lastReadAt: this.numberValue(row, 'last_read_at'),
      progress: boundedProgress(this.numberValue(row, 'progress')), location: this.stringValue(row, 'location'),
      chapterLabel: this.stringValue(row, 'chapter_label'), encoding: this.stringValue(row, 'encoding'),
      manifestPath: this.stringValue(row, 'manifest_path')
    };
  }

  private bookmarkFromRow(row: relationalStore.ResultSet): Bookmark {
    return {
      id: this.stringValue(row, 'id'), bookId: this.stringValue(row, 'book_id'),
      location: this.stringValue(row, 'location'), label: this.stringValue(row, 'label'),
      excerpt: this.stringValue(row, 'excerpt'), progress: boundedProgress(this.numberValue(row, 'progress')),
      createdAt: this.numberValue(row, 'created_at')
    };
  }

  private stringValue(row: relationalStore.ResultSet, column: string): string {
    return row.getString(row.getColumnIndex(column));
  }

  private numberValue(row: relationalStore.ResultSet, column: string): number {
    return row.getDouble(row.getColumnIndex(column));
  }
}
