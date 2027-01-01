import { common } from '@kit.AbilityKit';
import { relationalStore, preferences } from '@kit.ArkData';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { taskpool, util } from '@kit.ArkTS';
import {
  Book, BookFormat, Chapter, Bookmark, ReaderSettings, ReadingStats, ReadingDay, ReadingActivityBatch,
  ShelfSettings, ShelfGroup, ShelfBookGroup, TxtManifest, TxtImportResult, defaultReaderSettings, defaultReadingStats, readingDateKey
} from '../model/ReaderModels';
import { ReaderAnnotation, ANNOTATION_COLORS, ANNOTATION_KINDS } from '../model/AnnotationModels';
import { NotesImportResult } from '../model/NotesImportModels';
import { BookImportPolicy, BookImportResult } from '../model/BookImportModels';
import { NotesBookSummary, NotesBookData } from '../model/GlobalNotesModels';
import { LibrarySearchNote, LibrarySearchGroup, LibrarySearchResult } from '../model/LibrarySearchModels';
import { AnnotationPreferences } from '../model/AnnotationPreferences';
import { defaultAnnotationPreferences, normalizeAnnotationPreferences } from './AnnotationDefaults';
import { NotesViewPreferences } from '../model/NotesViewModels';
import { NotesExportPreferences, defaultNotesExportPreferences, normalizeNotesExportPreferences } from './NotesExport';
import { defaultNotesViewPreferences, normalizeNotesViewPreferences } from './NotesLibrary';
import { defaultShelfSettings, normalizeShelfSettings } from './ShelfLibrary';
import { boundedProgress, normalizeSettings } from './ReaderValidation';
import { prepareTxtImport } from '../workers/TxtImportWorker';
import { calculateBookMd5 } from './BookFingerprint';
import { HomeNavigationPreferences, defaultHomeNavigationPreferences, normalizeHomeNavigationPreferences } from '../model/HomeNavigationModels';
import { ReadingStatistics, StatisticsDay, StatisticsBook } from '../model/StatisticsModels';
import { emptyReadingStatistics, isStatisticsDate, statisticsRange } from './ReadingStatistics';
import { DashboardSummary, DashboardBook, DashboardHighlight } from '../model/DashboardModels';
import { normalizeDashboardTiles } from './DashboardLayout';
import { BookTag, BookTagLink } from '../model/BookTagModels';
import { BookReadingDay, BookDetails, BookCover } from '../model/BookDetailModels';
import { normalizedTagName, normalizedTagColor, normalizedTagIds } from './BookTags';
import { normalizedBookAuthor, normalizedBookRating, normalizedBookTitle } from './BookDetails';
import { isControlledBookCoverPath, verifyPackedCover } from './BookCover';
import { image } from '@kit.ImageKit';
import { emptyDashboardSummary, dashboardReadingStreak, trailingReadingDays, ReadingStreak } from './DashboardStatistics';

// Base64 expands this to 262144 characters, below the Web bridge's 300000 limit.
export const BOOK_TRANSFER_CHUNK_BYTES: number = 196608;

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
    let openSucceeded: boolean = false;
    try {
      if (db.version > 9) throw new Error('阅读数据版本较新，请使用更新版本的应用');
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
      await db.executeSql('CREATE TABLE IF NOT EXISTS shelf_groups (' +
        'id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE UNIQUE, created_at INTEGER NOT NULL)');
      await db.executeSql('CREATE TABLE IF NOT EXISTS shelf_book_groups (' +
        'book_id TEXT PRIMARY KEY, group_id TEXT NOT NULL, ' +
        'FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE, ' +
        'FOREIGN KEY(group_id) REFERENCES shelf_groups(id) ON DELETE CASCADE)');
      await db.executeSql('CREATE INDEX IF NOT EXISTS shelf_book_groups_group ON shelf_book_groups(group_id)');
      await db.executeSql('CREATE TABLE IF NOT EXISTS reading_annotations (' +
        'id TEXT PRIMARY KEY, book_id TEXT NOT NULL, location TEXT NOT NULL, text TEXT NOT NULL, ' +
        'chapter TEXT NOT NULL DEFAULT \'\', kind TEXT NOT NULL CHECK(kind IN (\'highlight\',\'underline\')), ' +
        'color TEXT NOT NULL CHECK(color IN (\'#66ccff\',\'#ff0000\',\'#00ff00\',\'#eb3bff\',\'#ffd700\')), ' +
        'note TEXT NOT NULL DEFAULT \'\', created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL, ' +
        'progress REAL NOT NULL CHECK(progress >= 0 AND progress <= 1), ' +
        'CHECK(length(id) BETWEEN 1 AND 128), CHECK(length(book_id) BETWEEN 1 AND 80), ' +
        'CHECK(length(location) BETWEEN 10 AND 16384 AND location LIKE \'epubcfi(%\'), ' +
        'CHECK(length(text) BETWEEN 1 AND 20000), CHECK(length(note) <= 10000), ' +
        'FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE)');
      await db.executeSql('CREATE INDEX IF NOT EXISTS reading_annotations_book_updated ON reading_annotations(book_id, updated_at DESC)');
      await db.executeSql('CREATE INDEX IF NOT EXISTS reading_annotations_location ON reading_annotations(book_id, location)');
      // v5原文件身份、v6书签字段、v7统计书籍归属保持同一增量迁移事务。
      db.beginTransaction();
      try {
      const columns: relationalStore.ResultSet = await db.querySql('PRAGMA table_info(books)');
      let hasMd5: boolean = false;
      try {
        while (columns.goToNextRow()) {
          if (this.stringValue(columns, 'name') === 'file_md5') hasMd5 = true;
        }
      } finally {
        columns.close();
      }
      if (!hasMd5) await db.executeSql("ALTER TABLE books ADD COLUMN file_md5 TEXT NOT NULL DEFAULT ''");
      const bookmarkColumns: relationalStore.ResultSet = await db.querySql('PRAGMA table_info(bookmarks)');
      let hasNote: boolean = false;
      let hasUpdatedAt: boolean = false;
      try {
        while (bookmarkColumns.goToNextRow()) {
          const name: string = this.stringValue(bookmarkColumns, 'name');
          if (name === 'note') hasNote = true;
          if (name === 'updated_at') hasUpdatedAt = true;
        }
      } finally {
        bookmarkColumns.close();
      }
      if (!hasNote) await db.executeSql("ALTER TABLE bookmarks ADD COLUMN note TEXT NOT NULL DEFAULT ''");
      if (!hasUpdatedAt) {
        await db.executeSql('ALTER TABLE bookmarks ADD COLUMN updated_at INTEGER NOT NULL DEFAULT 0');
        await db.executeSql('UPDATE bookmarks SET updated_at = created_at');
      }
      const activityColumns: relationalStore.ResultSet = await db.querySql('PRAGMA table_info(reading_activity)');
      let hasBookId: boolean = false;
      try {
        while (activityColumns.goToNextRow()) {
          if (this.stringValue(activityColumns, 'name') === 'book_id') hasBookId = true;
        }
      } finally {
        activityColumns.close();
      }
      // 无外键：移除书籍后保留历史时长；旧数据无法可靠推断归属。
      if (!hasBookId) await db.executeSql("ALTER TABLE reading_activity ADD COLUMN book_id TEXT NOT NULL DEFAULT ''");
      await db.executeSql('CREATE INDEX IF NOT EXISTS reading_activity_book_date ON reading_activity(book_id, local_date)');
      // v8独立多对多标签；不改写现有书籍、分组、笔记或阅读批次。
      await db.executeSql('CREATE TABLE IF NOT EXISTS book_tags (' +
        'id TEXT PRIMARY KEY, name TEXT NOT NULL COLLATE NOCASE, color TEXT NOT NULL, created_at INTEGER NOT NULL)');
      await db.executeSql('CREATE TABLE IF NOT EXISTS book_tag_links (' +
        'book_id TEXT NOT NULL, tag_id TEXT NOT NULL, PRIMARY KEY(book_id,tag_id), ' +
        'FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE, ' +
        'FOREIGN KEY(tag_id) REFERENCES book_tags(id) ON DELETE CASCADE)');
      await db.executeSql('CREATE INDEX IF NOT EXISTS book_tag_links_tag ON book_tag_links(tag_id)');
      // v9详情字段与原书数据分表，评分和封面不会扩展或改写Book契约。
      await db.executeSql('CREATE TABLE IF NOT EXISTS book_details (' +
        'book_id TEXT PRIMARY KEY, rating REAL NOT NULL DEFAULT 0 CHECK(rating >= 0 AND rating <= 5), ' +
        'cover_path TEXT NOT NULL DEFAULT \'\', metadata_edited INTEGER NOT NULL DEFAULT 0, ' +
        'updated_at INTEGER NOT NULL DEFAULT 0, FOREIGN KEY(book_id) REFERENCES books(id) ON DELETE CASCADE)');
      db.version = 9;
      db.commit();
      } catch (error) {
        try { db.rollBack(); } catch (_) { /* The initial SQL error remains authoritative. */ }
        throw error instanceof Error ? error : new Error(String(error));
      }
      const settings: preferences.Preferences = await preferences.getPreferences(context, { name: 'reader_settings' });
      this.db = db;
      this.settings = settings;
      openSucceeded = true;
    } finally {
      if (!openSucceeded) {
        try { await db.close(); } catch (_) { /* Keep the initialization or migration error. */ }
      }
    }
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

  /** Rehash at each JSON exchange; never silently replace a known book identity. */
  getBookWithFingerprint(bookId: string): Promise<Book> {
    return this.enqueue(async (): Promise<Book> => {
      const book: Book = await this.findBook(bookId);
      const original: string = await this.checkedOriginalPath(book);
      const digest: string = await calculateBookMd5(original, book.size);
      if (book.fileMd5.length > 0 && book.fileMd5.toLowerCase() !== digest) {
        throw new Error('书籍原文件与已保存的 MD5 不一致，请重新导入书籍');
      }
      if (book.fileMd5 !== digest) {
        await this.database().executeSql('UPDATE books SET file_md5 = ? WHERE id = ?', [digest, bookId]);
        book.fileMd5 = digest;
      }
      return book;
    });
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

  /** Keep the original API; normal imports skip content-identical books. */
  async importUri(uri: string, displayName: string = ''): Promise<Book> {
    const result: BookImportResult = await this.importBook(uri, displayName);
    return result.book;
  }

  /** Copies the complete picker payload before hashing or decoding it. */
  async importBook(uri: string, displayName: string = '', policy: BookImportPolicy = 'skip'): Promise<BookImportResult> {
    this.database();
    if (policy !== 'skip' && policy !== 'reimport') throw new Error('无效的重复书处理方式');
    let name: string = displayName;
    if (name.length === 0) name = new fileUri.FileUri(uri).name;
    name = name.replace(/[\\/]/g, '').trim();
    const lower: string = name.toLowerCase();
    let format: BookFormat;
    if (lower.endsWith('.txt')) format = 'txt';
    else if (lower.endsWith('.epub')) format = 'epub';
    else throw new Error('暂只支持 TXT 和 EPUB 文件');
    const id: string = util.generateRandomUUID(false);
    const dir: string = this.bookDirectory(id);
    const path: string = dir + '/original.' + format;
    const now: number = Date.now();
    const title: string = name.substring(0, name.lastIndexOf('.')).trim().substring(0, 512) || '未命名书籍';
    const book: Book = {
      id: id, title: title, author: '', format: format, path: path, size: 0,
      createdAt: now, lastReadAt: 0, progress: 0, location: '', chapterLabel: '', encoding: '', manifestPath: '', fileMd5: ''
    };
    let ownsStage: boolean = false;
    let committedStage: boolean = false;
    try {
      await this.checkedDirectory(this.root);
      // A collision must never make cleanup remove an existing book directory.
      if (await fileIo.access(dir)) throw new Error('导入缓存已存在，请重试');
      await fileIo.mkdir(dir, true);
      ownsStage = true;
      const source: fileIo.File = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
      try {
        const stat: fileIo.Stat = await fileIo.stat(source.fd);
        if (!stat.isFile() || stat.size <= 0) throw new Error('选择的文件为空或不是普通文件');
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
      book.fileMd5 = await calculateBookMd5(path, book.size);
      const chapters: Chapter[] = await this.prepareBookPayload(book, dir);
      return await this.enqueue(async (): Promise<BookImportResult> => {
        // Copying and parsing run concurrently; only this last queued check chooses the row.
        const duplicate: Book | null = await this.findDuplicateBook(book.fileMd5);
        if (duplicate !== null) {
          if (policy === 'skip') return { book: duplicate, outcome: 'skipped' };
          return this.reimportBookPayload(duplicate, book);
        }
        const db: relationalStore.RdbStore = this.database();
        db.beginTransaction();
        try {
          await db.executeSql('INSERT INTO books ' +
            '(id,title,author,format,path,size,created_at,last_read_at,progress,location,chapter_label,encoding,manifest_path,file_md5) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [book.id, book.title, book.author, book.format, book.path, book.size, book.createdAt,
              book.lastReadAt, book.progress, book.location, book.chapterLabel, book.encoding, book.manifestPath, book.fileMd5]);
          await this.insertChapters(id, chapters);
          db.commit();
          committedStage = true;
          return { book: book, outcome: 'imported' };
        } catch (error) {
          db.rollBack();
          throw error instanceof Error ? error : new Error(String(error));
        }
      });
    } finally {
      if (ownsStage && !committedStage) await this.tryRemovePayloadDirectory(dir);
    }
  }

  private async prepareBookPayload(book: Book, directory: string): Promise<Chapter[]> {
    if (book.format === 'txt') {
      const task: taskpool.Task = new taskpool.Task(prepareTxtImport,
        book.path, directory + '/text', book.id, book.title);
      const serialized: string = await taskpool.execute(task) as string;
      const parsed: TxtImportResult = JSON.parse(serialized) as TxtImportResult;
      book.encoding = parsed.encoding;
      book.manifestPath = parsed.manifestPath;
      return parsed.chapters;
    }
    await this.validateEpubHeader(book.path);
    return [];
  }

  /** Called only inside enqueue: hashing an old row must not enqueue recursively. */
  private async findDuplicateBook(digest: string): Promise<Book | null> {
    const db: relationalStore.RdbStore = this.database();
    const result: relationalStore.ResultSet = await db.querySql(
      "SELECT * FROM books WHERE file_md5 = '' OR lower(file_md5) = ? ORDER BY created_at ASC, id ASC", [digest]);
    const candidates: Book[] = [];
    try {
      while (result.goToNextRow()) candidates.push(this.bookFromRow(result));
    } finally {
      result.close();
    }
    for (const candidate of candidates) {
      if (candidate.fileMd5.length === 0) {
        let calculated: string;
        try {
          const original: string = await this.checkedOriginalPath(candidate);
          calculated = await calculateBookMd5(original, candidate.size);
        } catch (_) {
          // A missing/damaged legacy payload has no trustworthy identity; do not rewrite it.
          continue;
        }
        await db.executeSql('UPDATE books SET file_md5 = ? WHERE id = ?', [calculated, candidate.id]);
        candidate.fileMd5 = calculated;
      }
      if (candidate.fileMd5.toLowerCase() === digest) return candidate;
    }
    return null;
  }

  /** Called only inside enqueue, including preparation, commit and old-file cleanup. */
  private async reimportBookPayload(previous: Book, staged: Book): Promise<BookImportResult> {
    if (previous.format !== staged.format) throw new Error('相同内容的格式与原书不一致，请保留原扩展名');
    const oldDirectory: string = this.payloadDirectory(previous);
    const revisionId: string = util.generateRandomUUID(false);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(revisionId)) throw new Error('无效的书籍修订标识');
    const bookDirectory: string = this.bookDirectory(previous.id);
    const revisions: string = bookDirectory + '/revisions';
    const directory: string = revisions + '/' + revisionId;
    const updated: Book = {
      id: previous.id, title: previous.title, author: previous.author, format: previous.format,
      path: directory + '/original.' + previous.format, size: staged.size,
      createdAt: previous.createdAt, lastReadAt: previous.lastReadAt, progress: previous.progress,
      location: previous.location, chapterLabel: previous.chapterLabel,
      encoding: '', manifestPath: '', fileMd5: staged.fileMd5
    };
    let ownsRevision: boolean = false;
    let committed: boolean = false;
    try {
      await this.checkedDirectory(this.root);
      await this.checkedDirectory(bookDirectory);
      if (await fileIo.access(revisions)) await this.checkedDirectory(revisions);
      else await fileIo.mkdir(revisions, false);
      if (await fileIo.access(directory)) throw new Error('书籍修订缓存已存在，请重试');
      await fileIo.mkdir(directory, false);
      ownsRevision = true;
      await this.copyPrivateBookFile(staged.path, updated.path);
      const copiedMd5: string = await calculateBookMd5(updated.path, updated.size);
      if (copiedMd5 !== staged.fileMd5) throw new Error('书籍内容在重新导入期间发生变化，请重试');
      const chapters: Chapter[] = await this.prepareBookPayload(updated, directory);
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await db.executeSql('UPDATE books SET path = ?, size = ?, encoding = ?, manifest_path = ?, file_md5 = ? WHERE id = ?',
          [updated.path, updated.size, updated.encoding, updated.manifestPath, updated.fileMd5, previous.id]);
        await db.executeSql('DELETE FROM chapters WHERE book_id = ?', [previous.id]);
        await this.insertChapters(previous.id, chapters);
        db.commit();
        committed = true;
      } catch (error) {
        db.rollBack();
        throw error instanceof Error ? error : new Error(String(error));
      }
      // A cleanup failure keeps harmless old files; it must not report a committed import as failed.
      try {
        if (oldDirectory === bookDirectory) {
          if (await fileIo.access(previous.path)) await fileIo.unlink(previous.path);
          const textDirectory: string = oldDirectory + '/text';
          if (await fileIo.access(textDirectory)) {
            const stat: fileIo.Stat = await fileIo.lstat(textDirectory);
            if (stat.isSymbolicLink()) await fileIo.unlink(textDirectory);
            else await this.removePrivateDirectory(textDirectory);
          }
        } else if (await fileIo.access(oldDirectory)) {
          await this.checkedDirectory(oldDirectory);
          await this.removePrivateDirectory(oldDirectory);
        }
      } catch (_) {
        // Preserve the active revision and let later storage management reclaim leftovers.
      }
      return { book: updated, outcome: 'reimported' };
    } finally {
      if (ownsRevision && !committed) await this.tryRemovePayloadDirectory(directory);
    }
  }

  private async copyPrivateBookFile(sourcePath: string, targetPath: string): Promise<void> {
    const source: fileIo.File = await fileIo.open(sourcePath, fileIo.OpenMode.READ_ONLY);
    try {
      const target: fileIo.File = await fileIo.open(targetPath,
        fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try {
        await fileIo.copyFile(source.fd, target.fd);
      } finally {
        await fileIo.close(target);
      }
    } finally {
      await fileIo.close(source);
    }
  }

  private async tryRemovePayloadDirectory(directory: string): Promise<void> {
    try {
      await this.checkedDirectory(this.root);
      if (await fileIo.access(directory)) {
        await this.checkedDirectory(directory);
        await this.removePrivateDirectory(directory);
      }
    } catch (_) {
      // Best effort cleanup never replaces the original import/transaction error.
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

  getTxtManifest(bookId: string): Promise<TxtManifest> {
    return this.enqueue(async (): Promise<TxtManifest> => {
      const book: Book = await this.findBook(bookId);
      if (book.format !== 'txt' || book.manifestPath.length === 0) {
        throw new Error('TXT 章节缓存不存在，请重新导入');
      }
      const directory: string = await this.checkedTextDirectory(book);
      const expected: string = directory + '/manifest.json';
      await this.checkedFile(expected);
      const text: string = await fileIo.readText(expected);
      return JSON.parse(text) as TxtManifest;
    });
  }

  readTxtChapter(bookId: string, index: number): Promise<string> {
    if (!Number.isInteger(index) || index < 0 || index >= 100000) {
      return Promise.reject(new Error('无效的 TXT 章节'));
    }
    return this.enqueue(async (): Promise<string> => {
      const book: Book = await this.findBook(bookId);
      if (book.format !== 'txt') throw new Error('该书不是 TXT');
      const directory: string = await this.checkedTextDirectory(book);
      const path: string = directory + '/chapter-' + index.toString() + '.txt';
      await this.checkedFile(path);
      return fileIo.readText(path);
    });
  }

  hasBookFile(bookId: string): Promise<boolean> {
    return this.enqueue(async (): Promise<boolean> => {
      const book: Book = await this.findBook(bookId);
      const directory: string = this.payloadDirectory(book);
      if (!(await fileIo.access(directory)) || !(await fileIo.access(book.path))) return false;
      await this.checkedOriginalPath(book);
      return true;
    });
  }

  /** Reopen for each bounded read, and retain the queue until that read closes. */
  readBookBase64Chunk(bookId: string, offset: number, length: number = BOOK_TRANSFER_CHUNK_BYTES): Promise<BookBinaryChunk> {
    if (!Number.isInteger(offset) || offset < 0 || !Number.isFinite(length) || length <= 0) {
      return Promise.reject(new Error('无效的书籍分块位置或长度'));
    }
    return this.enqueue(async (): Promise<BookBinaryChunk> => {
      const book: Book = await this.findBook(bookId);
      const original: string = await this.checkedOriginalPath(book);
      const count: number = Math.max(1, Math.min(BOOK_TRANSFER_CHUNK_BYTES, Math.floor(length)));
      const file: fileIo.File = await fileIo.open(original, fileIo.OpenMode.READ_ONLY);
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
    });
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

  updateMetadata(bookId: string, title: string, author: string): Promise<boolean> {
    return this.enqueue(async (): Promise<boolean> => {
      const book: Book = await this.findBook(bookId);
      const detail: relationalStore.ResultSet = await this.database().querySql(
        'SELECT metadata_edited FROM book_details WHERE book_id = ?', [bookId]);
      let edited: boolean = false;
      try {
        edited = detail.goToNextRow() && this.numberValue(detail, 'metadata_edited') !== 0;
      } finally {
        detail.close();
      }
      if (edited) return false;
      const safeTitle: string = title.replace(/[\r\n]+/g, ' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim().substring(0, 512);
      const safeAuthor: string = author.replace(/[\r\n]+/g, ' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
        .trim().substring(0, 512);
      await this.database().executeSql('UPDATE books SET title = CASE WHEN ? = \'\' THEN title ELSE ? END, ' +
        'author = ? WHERE id = ?', [safeTitle, safeTitle, safeAuthor, book.id]);
      return true;
    });
  }

  saveBookMetadata(bookId: string, title: string, author: string): Promise<void> {
    let safeTitle: string;
    let safeAuthor: string;
    try {
      safeTitle = normalizedBookTitle(title);
      safeAuthor = normalizedBookAuthor(author);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return this.enqueue(async (): Promise<void> => {
      await this.findBook(bookId);
      const db: relationalStore.RdbStore = this.database();
      const now: number = Date.now();
      db.beginTransaction();
      try {
        await db.executeSql('UPDATE books SET title = ?, author = ? WHERE id = ?', [safeTitle, safeAuthor, bookId]);
        await db.executeSql('INSERT INTO book_details (book_id,metadata_edited,updated_at) VALUES (?,1,?) ' +
          'ON CONFLICT(book_id) DO UPDATE SET metadata_edited = 1, updated_at = excluded.updated_at', [bookId, now]);
        db.commit();
      } catch (error) {
        db.rollBack();
        throw error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  setBookRating(bookId: string, rating: number): Promise<void> {
    let safeRating: number;
    try {
      safeRating = normalizedBookRating(rating);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return this.enqueue(async (): Promise<void> => {
      await this.findBook(bookId);
      const now: number = Date.now();
      await this.database().executeSql('INSERT INTO book_details (book_id,rating,updated_at) VALUES (?,?,?) ' +
        'ON CONFLICT(book_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at',
        [bookId, safeRating, now]);
    });
  }

  loadBookDetails(bookId: string, offset: number = 0): Promise<BookDetails> {
    if (!Number.isSafeInteger(offset) || offset < 0) return Promise.reject(new Error('阅读历史分页位置无效'));
    return this.enqueue(async (): Promise<BookDetails> => {
      const db: relationalStore.RdbStore = this.database();
      const detailsResult: relationalStore.ResultSet = await db.querySql(
        'SELECT b.*, COALESCE(d.rating,0) AS detail_rating, COALESCE(d.cover_path,\'\') AS detail_cover_path, ' +
        'COALESCE(d.metadata_edited,0) AS detail_metadata_edited, COALESCE(d.updated_at,0) AS detail_updated_at ' +
        'FROM books b LEFT JOIN book_details d ON d.book_id = b.id WHERE b.id = ?', [bookId]);
      let book: Book;
      let rating: number = 0;
      let coverPath: string = '';
      let metadataEdited: boolean = false;
      let updatedAt: number = 0;
      try {
        if (!detailsResult.goToNextRow()) throw new Error('这本书已从书架移除');
        book = this.bookFromRow(detailsResult);
        rating = this.numberValue(detailsResult, 'detail_rating');
        coverPath = this.stringValue(detailsResult, 'detail_cover_path');
        metadataEdited = this.numberValue(detailsResult, 'detail_metadata_edited') !== 0;
        updatedAt = this.numberValue(detailsResult, 'detail_updated_at');
      } finally {
        detailsResult.close();
      }
      if (coverPath.length > 0) coverPath = await this.checkedBookCoverPath(bookId, coverPath);
      const aggregate: relationalStore.ResultSet = await db.querySql(
        'SELECT COALESCE(SUM(duration_ms),0) AS total_ms, COUNT(DISTINCT session_id) AS sessions, ' +
        'COUNT(DISTINCT local_date) AS days FROM reading_activity WHERE book_id = ?', [bookId]);
      let totalDurationMs: number = 0;
      let sessionCount: number = 0;
      let dayCount: number = 0;
      try {
        if (aggregate.goToNextRow()) {
          totalDurationMs = this.numberValue(aggregate, 'total_ms');
          sessionCount = this.numberValue(aggregate, 'sessions');
          dayCount = this.numberValue(aggregate, 'days');
        }
      } finally {
        aggregate.close();
      }
      const pageSize: number = 50;
      const maxPageOffset: number = Math.floor(Math.max(0, dayCount - 1) / pageSize) * pageSize;
      const dayOffset: number = Math.min(offset, maxPageOffset);
      const dayResult: relationalStore.ResultSet = await db.querySql(
        'SELECT local_date, SUM(duration_ms) AS duration_ms, COUNT(DISTINCT session_id) AS sessions ' +
        'FROM reading_activity WHERE book_id = ? GROUP BY local_date ORDER BY local_date DESC LIMIT ? OFFSET ?',
        [bookId, pageSize, dayOffset]);
      const days: BookReadingDay[] = [];
      try {
        while (dayResult.goToNextRow()) {
          days.push({ date: this.stringValue(dayResult, 'local_date'),
            durationMs: this.numberValue(dayResult, 'duration_ms'), sessionCount: this.numberValue(dayResult, 'sessions') });
        }
      } finally {
        dayResult.close();
      }
      return { book: book, rating: rating, coverPath: coverPath, metadataEdited: metadataEdited, updatedAt: updatedAt,
        totalDurationMs: totalDurationMs, sessionCount: sessionCount, days: days, dayCount: dayCount, dayOffset: dayOffset };
    });
  }

  listBookCovers(): Promise<BookCover[]> {
    return this.enqueue(async (): Promise<BookCover[]> => {
      const rows: relationalStore.ResultSet = await this.database().querySql(
        'SELECT b.id AS book_id, d.cover_path AS cover_path FROM books b ' +
        'JOIN book_details d ON d.book_id = b.id WHERE d.cover_path <> \'\' ORDER BY b.id');
      const covers: BookCover[] = [];
      try {
        while (rows.goToNextRow()) {
          const bookId: string = this.stringValue(rows, 'book_id');
          const coverPath: string = this.stringValue(rows, 'cover_path');
          const safePath: string = await this.checkedBookCoverPath(bookId, coverPath);
          if (safePath.length > 0) covers.push({ bookId: bookId, coverPath: safePath });
        }
      } finally {
        rows.close();
      }
      return covers;
    });
  }

  replaceBookCover(bookId: string, uri: string): Promise<void> {
    return this.enqueue(async (): Promise<void> => this.replaceBookCoverInsideQueue(bookId, uri));
  }

  private async replaceBookCoverInsideQueue(bookId: string, uri: string): Promise<void> {
    await this.findBook(bookId);
    const directory: string = this.bookDirectory(bookId);
    const coversDirectory: string = directory + '/covers';
    await this.checkedDirectory(this.root);
    await this.checkedDirectory(directory);
    if (await fileIo.access(coversDirectory)) await this.checkedDirectory(coversDirectory);
    else await fileIo.mkdir(coversDirectory, false);
    const coverId: string = util.generateRandomUUID(false);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(coverId)) throw new Error('封面缓存标识无效');
    const claimDirectory: string = coversDirectory + '/.claim-' + coverId;
    let sourceFile: fileIo.File | undefined = undefined;
    let source: image.ImageSource | undefined = undefined;
    let pixelMap: image.PixelMap | undefined = undefined;
    let packer: image.ImagePacker | undefined = undefined;
    let targetFile: fileIo.File | undefined = undefined;
    let committed: boolean = false;
    let ownsClaim: boolean = false;
    let ownsTarget: boolean = false;
    let oldCover: string = '';
    const targetPath: string = coversDirectory + '/' + coverId + '.png';
    try {
      // A private claim directory atomically reserves this generated name between Store instances.
      await fileIo.mkdir(claimDirectory, false);
      ownsClaim = true;
      if (await fileIo.access(targetPath)) throw new Error('封面缓存已存在，请重试');
      sourceFile = await fileIo.open(uri, fileIo.OpenMode.READ_ONLY);
      const inputFile: fileIo.File = sourceFile;
      const sourceStat: fileIo.Stat = await fileIo.stat(inputFile.fd);
      if (!sourceStat.isFile() || sourceStat.size <= 0 || sourceStat.size > 20 * 1024 * 1024) {
        throw new Error('封面文件必须是 20 MB 以内的普通图片');
      }
      source = image.createImageSource(inputFile.fd);
      const info: image.ImageInfo = await source.getImageInfo();
      if (!Number.isInteger(info.size.width) || !Number.isInteger(info.size.height) || info.size.width <= 0 ||
        info.size.height <= 0 || info.size.width > 16000 || info.size.height > 16000 ||
        info.size.width * info.size.height > 40000000) throw new Error('封面图片尺寸超出限制');
      const ratio: number = Math.min(1, 1600 / Math.max(info.size.width, info.size.height));
      const desired: image.Size = {
        width: Math.max(1, Math.round(info.size.width * ratio)),
        height: Math.max(1, Math.round(info.size.height * ratio))
      };
      pixelMap = await source.createPixelMap({ desiredSize: desired });
      packer = image.createImagePacker();
      if (await fileIo.access(targetPath)) throw new Error('封面缓存已存在，请重试');
      targetFile = await fileIo.open(targetPath, fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.NOFOLLOW);
      ownsTarget = true;
      await packer.packToFile(pixelMap, targetFile.fd, { format: 'image/png', quality: 100 });
      await fileIo.fsync(targetFile.fd);
      await fileIo.close(targetFile);
      targetFile = undefined;
      await verifyPackedCover(targetPath);
      const db: relationalStore.RdbStore = this.database();
      const previous: relationalStore.ResultSet = await db.querySql(
        'SELECT cover_path FROM book_details WHERE book_id = ?', [bookId]);
      try {
        if (previous.goToNextRow()) oldCover = this.stringValue(previous, 'cover_path');
      } finally {
        previous.close();
      }
      const now: number = Date.now();
      db.beginTransaction();
      try {
        await db.executeSql('INSERT INTO book_details (book_id,cover_path,updated_at) VALUES (?,?,?) ' +
          'ON CONFLICT(book_id) DO UPDATE SET cover_path = excluded.cover_path, updated_at = excluded.updated_at',
          [bookId, targetPath, now]);
        db.commit();
        committed = true;
      } catch (error) {
        db.rollBack();
        throw error instanceof Error ? error : new Error(String(error));
      }
    } catch (error) {
      throw error instanceof Error ? error : new Error(String(error));
    } finally {
      if (targetFile !== undefined) {
        try { await fileIo.close(targetFile); } catch (_) { /* Keep the primary file or SQLite error. */ }
      }
      if (source !== undefined) {
        try { await source.release(); } catch (_) { /* Do not replace the operation result. */ }
      }
      if (pixelMap !== undefined) {
        try { await pixelMap.release(); } catch (_) { /* Do not replace the operation result. */ }
      }
      if (packer !== undefined) {
        try { await packer.release(); } catch (_) { /* Do not replace the operation result. */ }
      }
      if (sourceFile !== undefined) {
        try { await fileIo.close(sourceFile); } catch (_) { /* Do not replace the operation result. */ }
      }
      if (committed) {
        if (oldCover.length > 0 && isControlledBookCoverPath(oldCover, this.root, bookId) && oldCover !== targetPath) {
          try {
            await this.checkedDirectory(this.root);
            await this.checkedDirectory(directory);
            await this.checkedDirectory(coversDirectory);
            await this.checkedFile(oldCover);
            await fileIo.unlink(oldCover);
          } catch (_) {
            // A committed replacement remains successful when old-file cleanup fails.
          }
        }
      } else if (ownsTarget) {
        try {
          await this.checkedDirectory(this.root);
          await this.checkedDirectory(directory);
          await this.checkedDirectory(coversDirectory);
          if (await fileIo.access(targetPath)) {
            const owned: fileIo.Stat = await fileIo.lstat(targetPath);
            if (!owned.isSymbolicLink() && owned.isFile()) await fileIo.unlink(targetPath);
          }
        } catch (_) {
          // Never remove an unowned path or mask the original replacement error.
        }
      }
      if (ownsClaim) {
        try { await fileIo.rmdir(claimDirectory); } catch (_) { /* A stale claim cannot invalidate the cover result. */ }
      }
    }
  }

  private async checkedBookCoverPath(bookId: string, path: string): Promise<string> {
    if (!isControlledBookCoverPath(path, this.root, bookId)) return '';
    try {
      const directory: string = this.bookDirectory(bookId);
      await this.checkedDirectory(this.root);
      await this.checkedDirectory(directory);
      await this.checkedDirectory(directory + '/covers');
      await this.checkedFile(path);
      const stat: fileIo.Stat = await fileIo.lstat(path);
      if (stat.size <= 0 || stat.size > 12 * 1024 * 1024) return '';
      return path;
    } catch (_) {
      // Stale, missing, or symlinked paths are presented as no cover.
      return '';
    }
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
      const now: number = Date.now();
      const bookmark: Bookmark = {
        id: util.generateRandomUUID(false), bookId: bookId, location: location,
        label: label.substring(0, 512) || '书签', excerpt: excerpt.substring(0, 1000),
        note: '', progress: boundedProgress(progress), createdAt: now, updatedAt: now
      };
      await db.executeSql('INSERT INTO bookmarks (id,book_id,location,label,excerpt,progress,created_at,note,updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
        [bookmark.id, bookmark.bookId, bookmark.location, bookmark.label, bookmark.excerpt, bookmark.progress, bookmark.createdAt,
          bookmark.note, bookmark.updatedAt]);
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
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await db.executeSql('DELETE FROM shelf_book_groups WHERE book_id = ?', [bookId]);
        await db.executeSql('DELETE FROM reading_annotations WHERE book_id = ?', [bookId]);
        await db.executeSql('DELETE FROM bookmarks WHERE book_id = ?', [bookId]);
        await db.executeSql('DELETE FROM chapters WHERE book_id = ?', [bookId]);
        await db.executeSql('DELETE FROM books WHERE id = ?', [bookId]);
        db.commit();
      } catch (error) {
        db.rollBack();
        throw error instanceof Error ? error : new Error(String(error));
      }
      // Never reclaim a payload while a failed deletion can restore its database row.
      await this.tryRemovePayloadDirectory(dir);
    });
  }

  /** NOTE-06 fixed Anx search fields and LIKE wildcards, using the current v4 schema.
   * Local differences: trim then cap the query at 256 UTF-16 units; books have no update_time,
   * so their order is last_read_at DESC, created_at DESC. Hard-deleted books cannot reappear.
   * Bookmarks preserve excerpt, chapter, thought and update time in the v6 schema.
   * Equal timestamps have no promised tie order, matching the upstream search contract.
   */
  searchLibrary(query: string): Promise<LibrarySearchResult> {
    const keyword: string = query.trim().substring(0, 256);
    return this.enqueue(async (): Promise<LibrarySearchResult> => {
      const result: LibrarySearchResult = { books: [], noteGroups: [] };
      if (keyword.length === 0) return result;
      const pattern: string = '%' + keyword + '%';
      const db: relationalStore.RdbStore = this.database();
      const books: relationalStore.ResultSet = await db.querySql(
        'SELECT * FROM books WHERE title LIKE ? OR author LIKE ? ORDER BY last_read_at DESC, created_at DESC',
        [pattern, pattern]);
      try {
        while (books.goToNextRow()) result.books.push(this.bookFromRow(books));
      } finally {
        books.close();
      }
      const notes: relationalStore.ResultSet = await db.querySql(
        'SELECT books.*, hits.id AS hit_id, hits.book_id AS hit_book_id, hits.location AS hit_location, ' +
        'hits.text AS hit_text, hits.chapter AS hit_chapter, hits.kind AS hit_kind, hits.color AS hit_color, ' +
        'hits.note AS hit_note, hits.created_at AS hit_created_at, hits.updated_at AS hit_updated_at, ' +
        'hits.progress AS hit_progress FROM (' +
        'SELECT id, book_id, location, text, chapter, kind, color, note, created_at, updated_at, progress ' +
        'FROM reading_annotations WHERE kind IN (\'highlight\',\'underline\') UNION ALL ' +
        'SELECT id, book_id, location, excerpt AS text, label AS chapter, \'bookmark\' AS kind, \'\' AS color, ' +
        'note, created_at, updated_at, progress FROM bookmarks) AS hits ' +
        'INNER JOIN books ON books.id = hits.book_id WHERE hits.kind IN (\'highlight\',\'underline\',\'bookmark\') ' +
        'AND (hits.text LIKE ? OR hits.note LIKE ? OR hits.chapter LIKE ?) ORDER BY hits.updated_at DESC',
        [pattern, pattern, pattern]);
      const groups: Map<string, LibrarySearchGroup> = new Map<string, LibrarySearchGroup>();
      try {
        while (notes.goToNextRow()) {
          const bookId: string = this.stringValue(notes, 'hit_book_id');
          let group: LibrarySearchGroup | undefined = groups.get(bookId);
          if (group === undefined) {
            group = { book: this.bookFromRow(notes), notes: [] };
            groups.set(bookId, group);
            result.noteGroups.push(group);
          }
          const note: LibrarySearchNote = {
            id: this.stringValue(notes, 'hit_id'), bookId: bookId, location: this.stringValue(notes, 'hit_location'),
            text: this.stringValue(notes, 'hit_text'), chapter: this.stringValue(notes, 'hit_chapter'),
            kind: this.stringValue(notes, 'hit_kind'), color: this.stringValue(notes, 'hit_color').toLowerCase(),
            note: this.stringValue(notes, 'hit_note'), createdAt: this.numberValue(notes, 'hit_created_at'),
            updatedAt: this.numberValue(notes, 'hit_updated_at'), progress: boundedProgress(this.numberValue(notes, 'hit_progress'))
          };
          group.notes.push(note);
        }
      } finally {
        notes.close();
      }
      return result;
    });
  }

  /** NOTE-06 counts in SQL without loading selected text into memory.
   * v4 has hard deletion only: join current books, without claiming Anx soft-delete compatibility.
   * Upstream leaves equal-count ordering undefined; book ID makes local ties stable.
   */
  listNotesBooks(): Promise<NotesBookSummary[]> {
    return this.enqueue(async (): Promise<NotesBookSummary[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT books.*, note_counts.number_of_notes FROM books INNER JOIN (' +
        'SELECT book_id, COUNT(*) AS number_of_notes FROM (' +
        'SELECT book_id FROM reading_annotations WHERE kind IN (\'highlight\',\'underline\') ' +
        'UNION ALL SELECT book_id FROM bookmarks) GROUP BY book_id) AS note_counts ' +
        'ON note_counts.book_id = books.id WHERE note_counts.number_of_notes > 0 ' +
        'ORDER BY note_counts.number_of_notes DESC, books.id ASC');
      const summaries: NotesBookSummary[] = [];
      try {
        while (result.goToNextRow()) {
          summaries.push({ book: this.bookFromRow(result), numberOfNotes: this.numberValue(result, 'number_of_notes') });
        }
      } finally {
        result.close();
      }
      return summaries;
    });
  }

  /** Read book metadata, annotations and bookmarks without a nested queue operation. */
  loadNotesBook(bookId: string): Promise<NotesBookData> {
    const safeBookId: string = bookId.trim();
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(safeBookId)) {
      return Promise.reject(new Error('批注所属书籍无效'));
    }
    return this.enqueue(async (): Promise<NotesBookData> => {
      const book: Book = await this.findBook(safeBookId);
      const db: relationalStore.RdbStore = this.database();
      const annotationRows: relationalStore.ResultSet = await db.querySql(
        'SELECT * FROM reading_annotations WHERE book_id = ? ORDER BY updated_at DESC, created_at DESC', [safeBookId]);
      const annotations: ReaderAnnotation[] = [];
      try {
        while (annotationRows.goToNextRow()) annotations.push(this.annotationFromRow(annotationRows));
      } finally {
        annotationRows.close();
      }
      const bookmarkRows: relationalStore.ResultSet = await db.querySql(
        'SELECT * FROM bookmarks WHERE book_id = ? ORDER BY created_at DESC', [safeBookId]);
      const bookmarks: Bookmark[] = [];
      try {
        while (bookmarkRows.goToNextRow()) bookmarks.push(this.bookmarkFromRow(bookmarkRows));
      } finally {
        bookmarkRows.close();
      }
      return { book: book, annotations: annotations, bookmarks: bookmarks };
    });
  }

  getAnnotations(bookId: string = ''): Promise<ReaderAnnotation[]> {
    const safeBookId: string = bookId.trim();
    if (safeBookId.length > 0 && !/^[A-Za-z0-9_-]{1,80}$/.test(safeBookId)) {
      return Promise.reject(new Error('批注所属书籍无效'));
    }
    return this.enqueue(async (): Promise<ReaderAnnotation[]> => {
      if (safeBookId.length > 0) await this.findBook(safeBookId);
      const result: relationalStore.ResultSet = await this.database().querySql(
        safeBookId.length > 0 ?
          'SELECT * FROM reading_annotations WHERE book_id = ? ORDER BY updated_at DESC, created_at DESC' :
          'SELECT * FROM reading_annotations ORDER BY updated_at DESC, created_at DESC',
        safeBookId.length > 0 ? [safeBookId] : []);
      const annotations: ReaderAnnotation[] = [];
      try {
        while (result.goToNextRow()) annotations.push(this.annotationFromRow(result));
      } finally {
        result.close();
      }
      return annotations;
    });
  }

  saveAnnotation(annotation: ReaderAnnotation): Promise<ReaderAnnotation> {
    let input: ReaderAnnotation;
    try {
      input = this.normalizeAnnotation(annotation);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return this.enqueue(async (): Promise<ReaderAnnotation> => {
      try {
        await this.findBook(input.bookId);
        const db: relationalStore.RdbStore = this.database();
        let existing: ReaderAnnotation | undefined = undefined;
        const found: relationalStore.ResultSet = await db.querySql(
          'SELECT * FROM reading_annotations WHERE id = ?', [input.id]);
        try {
          if (found.goToNextRow()) existing = this.annotationFromRow(found);
        } finally {
          found.close();
        }
        if (existing !== undefined && existing.bookId !== input.bookId) {
          throw new Error('批注标识已属于其他书籍');
        }
        if (existing === undefined) {
          const count: relationalStore.ResultSet = await db.querySql(
            'SELECT COUNT(*) AS total FROM reading_annotations WHERE book_id = ?', [input.bookId]);
          try {
            if (count.goToNextRow() && this.numberValue(count, 'total') >= 10000) {
              throw new Error('这本书的批注已达到上限');
            }
          } finally {
            count.close();
          }
        }
        const now: number = Date.now();
        const saved: ReaderAnnotation = {
          id: existing === undefined ? input.id : existing.id,
          bookId: input.bookId,
          location: input.location,
          text: input.text,
          chapter: input.chapter,
          kind: input.kind,
          color: input.color,
          note: input.note,
          createdAt: existing === undefined ? (input.createdAt > 0 ? input.createdAt : now) : existing.createdAt,
          updatedAt: now,
          progress: boundedProgress(input.progress)
        };
        if (existing === undefined) {
          await db.executeSql('INSERT INTO reading_annotations ' +
            '(id,book_id,location,text,chapter,kind,color,note,created_at,updated_at,progress) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [saved.id, saved.bookId, saved.location, saved.text, saved.chapter, saved.kind, saved.color,
              saved.note, saved.createdAt, saved.updatedAt, saved.progress]);
        } else {
          await db.executeSql('UPDATE reading_annotations SET location = ?, text = ?, chapter = ?, ' +
            'kind = ?, color = ?, note = ?, updated_at = ?, progress = ? WHERE id = ?',
            [saved.location, saved.text, saved.chapter, saved.kind, saved.color, saved.note,
              saved.updatedAt, saved.progress, saved.id]);
        }
        return saved;
      } catch (error) {
        throw this.annotationError(error, '批注保存失败，请稍后重试');
      }
    });
  }

  /** Compatibility API; the mixed import owns the single transaction. */
  importAnnotations(bookId: string, annotations: ReaderAnnotation[]): Promise<ReaderAnnotation[]> {
    return this.importNotes(bookId, annotations, []).then((result: NotesImportResult): ReaderAnnotation[] => result.annotations)
      .catch((error: Error): ReaderAnnotation[] => {
        throw this.annotationError(error, '笔记导入失败，未写入任何批注，请重试');
      });
  }

  /** Validate both tables before queueing. A failed suffix rolls back every inserted kind. */
  importNotes(bookId: string, annotations: ReaderAnnotation[], bookmarks: Bookmark[]): Promise<NotesImportResult> {
    let annotationItems: ReaderAnnotation[];
    let bookmarkItems: Bookmark[];
    try {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId)) throw new Error('批注所属书籍无效');
      if (annotations.length > 10000) throw new Error('这本书的批注已达到上限');
      if (annotations.length + bookmarks.length > 10000) throw new Error('一次不能导入超过 10000 条笔记');
      annotationItems = annotations.map((item: ReaderAnnotation): ReaderAnnotation => {
        const safe: ReaderAnnotation = this.normalizeAnnotation(item);
        if (safe.bookId !== bookId) throw new Error('批注所属书籍无效');
        return safe;
      });
      bookmarkItems = bookmarks.map((item: Bookmark): Bookmark => {
        const safe: Bookmark = this.normalizeBookmark(item);
        if (safe.bookId !== bookId) throw new Error('书签所属书籍无效');
        return safe;
      });
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return this.enqueue(async (): Promise<NotesImportResult> => {
      const db: relationalStore.RdbStore = this.database();
      await this.findBook(bookId);
      db.beginTransaction();
      try {
        const result: NotesImportResult = { annotations: [], bookmarks: [], skippedDuplicates: 0, skippedConflicts: 0 };
        const found: relationalStore.ResultSet = await db.querySql(
          'SELECT * FROM reading_annotations WHERE book_id = ?', [bookId]);
        const keys: Set<string> = new Set<string>();
        let existingCount: number = 0;
        try {
          while (found.goToNextRow()) {
            existingCount++;
            keys.add(this.annotationImportKey(this.annotationFromRow(found)));
          }
        } finally {
          found.close();
        }
        for (const item of annotationItems) {
          const key: string = this.annotationImportKey(item);
          if (keys.has(key)) { result.skippedDuplicates++; continue; }
          if (existingCount + result.annotations.length >= 10000) throw new Error('这本书的批注已达到上限');
          await db.executeSql('INSERT INTO reading_annotations ' +
            '(id,book_id,location,text,chapter,kind,color,note,created_at,updated_at,progress) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [item.id, item.bookId, item.location, item.text, item.chapter, item.kind, item.color,
              item.note, item.createdAt, item.updatedAt, item.progress]);
          keys.add(key);
          result.annotations.push(item);
        }
        const existingBookmarks: Map<string, Bookmark> = new Map<string, Bookmark>();
        const foundBookmarks: relationalStore.ResultSet = await db.querySql('SELECT * FROM bookmarks WHERE book_id = ?', [bookId]);
        try {
          while (foundBookmarks.goToNextRow()) {
            const bookmark: Bookmark = this.bookmarkFromRow(foundBookmarks);
            existingBookmarks.set(bookmark.location, bookmark);
          }
        } finally {
          foundBookmarks.close();
        }
        for (const item of bookmarkItems) {
          const existing: Bookmark | undefined = existingBookmarks.get(item.location);
          if (existing !== undefined) {
            if (this.bookmarkImportKey(existing) === this.bookmarkImportKey(item)) result.skippedDuplicates++;
            else result.skippedConflicts++;
            continue;
          }
          if (existingBookmarks.size >= 10000) throw new Error('这本书的书签已达到上限');
          await db.executeSql('INSERT INTO bookmarks (id,book_id,location,label,excerpt,progress,created_at,note,updated_at) ' +
            'VALUES (?,?,?,?,?,?,?,?,?)', [item.id, item.bookId, item.location, item.label, item.excerpt,
              item.progress, item.createdAt, item.note, item.updatedAt]);
          existingBookmarks.set(item.location, item);
          result.bookmarks.push(item);
        }
        db.commit();
        return result;
      } catch (error) {
        db.rollBack();
        throw this.annotationError(error, '笔记导入失败，未写入任何批注或书签，请重试');
      }
    });
  }

  private bookmarkImportKey(bookmark: Bookmark): string {
    return JSON.stringify([bookmark.location, bookmark.label, bookmark.excerpt, bookmark.note, bookmark.progress.toString()]);
  }

  private normalizeBookmark(value: Bookmark): Bookmark {
    const id: string = value.id.trim();
    const bookId: string = value.bookId.trim();
    const location: string = value.location.trim();
    if (id.length > 128 || (id.length > 0 && !/^[A-Za-z0-9_-]+$/.test(id))) throw new Error('书签标识无效');
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId)) throw new Error('书签所属书籍无效');
    if (location.length < 10 || location.length > 16384 || !location.startsWith('epubcfi(') || !location.endsWith(')')) {
      throw new Error('书签阅读位置无效');
    }
    if (value.excerpt.length > 20000) throw new Error('书签摘录过长');
    if (value.note.length > 10000) throw new Error('书签想法过长');
    if (!Number.isFinite(value.progress) || value.progress < 0 || value.progress > 1) throw new Error('书签进度无效');
    if (!Number.isSafeInteger(value.createdAt) || value.createdAt < 0 || value.createdAt > 8640000000000000 ||
      !Number.isSafeInteger(value.updatedAt) || value.updatedAt < 0 || value.updatedAt > 8640000000000000) {
      throw new Error('书签时间无效');
    }
    return { id: id.length === 0 ? util.generateRandomUUID(false) : id, bookId: bookId, location: location,
      label: value.label.substring(0, 512), excerpt: value.excerpt, note: value.note,
      progress: value.progress, createdAt: value.createdAt, updatedAt: value.updatedAt };
  }

  private annotationImportKey(annotation: ReaderAnnotation): string {
    const fields: string[] = [annotation.location, annotation.text, annotation.chapter,
      annotation.kind, annotation.color, annotation.note];
    return JSON.stringify(fields);
  }

  removeAnnotations(ids: string[]): Promise<void> {
    const values: string[] = ids.slice();
    if (values.length > 10000 || values.some((id: string): boolean => !/^[A-Za-z0-9_-]{1,128}$/.test(id))) {
      return Promise.reject(new Error('批注标识无效'));
    }
    if (values.length === 0) return Promise.resolve();
    return this.enqueue(async (): Promise<void> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        for (const id of values) await db.executeSql('DELETE FROM reading_annotations WHERE id = ?', [id]);
        db.commit();
      } catch (error) {
        db.rollBack();
        throw this.annotationError(error, '批注删除失败，请稍后重试');
      }
    });
  }
  listShelfGroups(): Promise<ShelfGroup[]> {
    return this.enqueue(async (): Promise<ShelfGroup[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT id, name, created_at FROM shelf_groups ORDER BY created_at ASC, name COLLATE NOCASE ASC LIMIT 100');
      const groups: ShelfGroup[] = [];
      try {
        while (result.goToNextRow()) {
          groups.push({
            id: this.stringValue(result, 'id'), name: this.stringValue(result, 'name'),
            createdAt: this.numberValue(result, 'created_at')
          });
        }
      } finally {
        result.close();
      }
      return groups;
    });
  }

  listShelfBookGroups(): Promise<ShelfBookGroup[]> {
    return this.enqueue(async (): Promise<ShelfBookGroup[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT book_id, group_id FROM shelf_book_groups ORDER BY book_id ASC');
      const assignments: ShelfBookGroup[] = [];
      try {
        while (result.goToNextRow()) {
          assignments.push({ bookId: this.stringValue(result, 'book_id'), groupId: this.stringValue(result, 'group_id') });
        }
      } finally {
        result.close();
      }
      return assignments;
    });
  }

  private shelfGroupName(name: string): string {
    const safeName: string = name.trim().replace(/\s+/g, ' ');
    if (safeName.length === 0) throw new Error('分组名称不能为空');
    if (safeName.length > 40) throw new Error('分组名称不能超过 40 个字符');
    if (/[\u0000-\u001F\u007F]/.test(safeName)) throw new Error('分组名称包含无效字符');
    return safeName;
  }

  private async shelfGroupExists(groupId: string): Promise<boolean> {
    const result: relationalStore.ResultSet = await this.database().querySql(
      'SELECT id FROM shelf_groups WHERE id = ?', [groupId]);
    try {
      return result.goToNextRow();
    } finally {
      result.close();
    }
  }

  private async shelfGroupNameExists(name: string, excludingId: string = ''): Promise<boolean> {
    const result: relationalStore.ResultSet = await this.database().querySql(
      'SELECT id FROM shelf_groups WHERE name = ? COLLATE NOCASE AND id <> ?', [name, excludingId]);
    try {
      return result.goToNextRow();
    } finally {
      result.close();
    }
  }

  /** Only known validation messages reach the UI; database details stay internal. */
  private shelfGroupError(error: Error | string, fallback: string): Error {
    const message: string = error instanceof Error ? error.message : String(error);
    if (message === '分组名称已存在' || message === '最多可创建 100 个分组' ||
      message === '书籍标识无效' || message === '不能将书籍拖到自身' ||
      message === '所选分组已不存在' || message === '这本书已从书架移除') return new Error(message);
    return new Error(fallback);
  }

  async createShelfGroup(name: string): Promise<ShelfGroup> {
    const safeName: string = this.shelfGroupName(name);
    return this.enqueue(async (): Promise<ShelfGroup> => {
      try {
        if (await this.shelfGroupNameExists(safeName)) throw new Error('分组名称已存在');
        const count: relationalStore.ResultSet = await this.database().querySql('SELECT COUNT(*) AS total FROM shelf_groups');
        try {
          if (count.goToNextRow() && this.numberValue(count, 'total') >= 100) throw new Error('最多可创建 100 个分组');
        } finally {
          count.close();
        }
        const group: ShelfGroup = { id: util.generateRandomUUID(false), name: safeName, createdAt: Date.now() };
        await this.database().executeSql('INSERT INTO shelf_groups (id,name,created_at) VALUES (?,?,?)',
          [group.id, group.name, group.createdAt]);
        return group;
      } catch (error) {
        throw this.shelfGroupError(error, '无法创建分组，请稍后重试');
      }
    });
  }

  async renameShelfGroup(groupId: string, name: string): Promise<void> {
    const safeName: string = this.shelfGroupName(name);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(groupId)) throw new Error('分组标识无效');
    return this.enqueue(async (): Promise<void> => {
      try {
        if (!(await this.shelfGroupExists(groupId))) throw new Error('所选分组已不存在');
        if (await this.shelfGroupNameExists(safeName, groupId)) throw new Error('分组名称已存在');
        await this.database().executeSql('UPDATE shelf_groups SET name = ? WHERE id = ?', [safeName, groupId]);
      } catch (error) {
        throw this.shelfGroupError(error, '无法修改分组名称，请稍后重试');
      }
    });
  }

  deleteShelfGroup(groupId: string): Promise<void> {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(groupId)) return Promise.reject(new Error('分组标识无效'));
    return this.enqueue(async (): Promise<void> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        if (!(await this.shelfGroupExists(groupId))) throw new Error('所选分组已不存在');
        await db.executeSql('DELETE FROM shelf_book_groups WHERE group_id = ?', [groupId]);
        await db.executeSql('DELETE FROM shelf_groups WHERE id = ?', [groupId]);
        db.commit();
      } catch (error) {
        db.rollBack();
        throw this.shelfGroupError(error, '无法删除分组，请稍后重试');
      }
    });
  }

  setBookShelfGroup(bookId: string, groupId: string): Promise<void> {
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId) ||
      (groupId.length > 0 && !/^[A-Za-z0-9_-]{1,80}$/.test(groupId))) {
      return Promise.reject(new Error('书籍或分组标识无效'));
    }
    return this.enqueue(async (): Promise<void> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await this.findBook(bookId);
        await db.executeSql('DELETE FROM shelf_book_groups WHERE book_id = ?', [bookId]);
        if (groupId.length > 0) {
          if (!(await this.shelfGroupExists(groupId))) throw new Error('所选分组已不存在');
          await db.executeSql('INSERT INTO shelf_book_groups (book_id,group_id) VALUES (?,?)', [bookId, groupId]);
        }
        db.commit();
      } catch (error) {
        db.rollBack();
        throw this.shelfGroupError(error, '无法保存书籍分组，请稍后重试');
      }
    });
  }

  /** 拖到书卡时仅移动源书；新组和两书成员关系在同一事务中提交。 */
  dropBookOntoBook(bookId: string, targetBookId: string): Promise<ShelfGroup> {
    return this.enqueue(async (): Promise<ShelfGroup> => {
      let transactionStarted: boolean = false;
      const db: relationalStore.RdbStore = this.database();
      try {
        if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId) || !/^[A-Za-z0-9_-]{1,80}$/.test(targetBookId)) {
          throw new Error('书籍标识无效');
        }
        if (bookId === targetBookId) throw new Error('不能将书籍拖到自身');
        db.beginTransaction();
        transactionStarted = true;
        await this.findBook(bookId);
        await this.findBook(targetBookId);
        const target: relationalStore.ResultSet = await db.querySql(
          'SELECT g.id, g.name, g.created_at FROM shelf_book_groups b ' +
          'JOIN shelf_groups g ON g.id = b.group_id WHERE b.book_id = ?', [targetBookId]);
        let group: ShelfGroup | null = null;
        try {
          if (target.goToNextRow()) {
            group = { id: this.stringValue(target, 'id'), name: this.stringValue(target, 'name'),
              createdAt: this.numberValue(target, 'created_at') };
          }
        } finally { target.close(); }
        if (group === null) {
          const count: relationalStore.ResultSet = await db.querySql('SELECT COUNT(*) AS total FROM shelf_groups');
          try {
            if (count.goToNextRow() && this.numberValue(count, 'total') >= 100) throw new Error('最多可创建 100 个分组');
          } finally { count.close(); }
          let name: string = '未命名分组';
          let suffix: number = 2;
          while (await this.shelfGroupNameExists(name)) {
            name = '未命名分组 ' + suffix.toString();
            suffix++;
          }
          group = { id: util.generateRandomUUID(false), name: name, createdAt: Date.now() };
          await db.executeSql('INSERT INTO shelf_groups (id,name,created_at) VALUES (?,?,?)',
            [group.id, group.name, group.createdAt]);
          await db.executeSql('INSERT INTO shelf_book_groups (book_id,group_id) VALUES (?,?)', [targetBookId, group.id]);
        }
        const source: relationalStore.ResultSet = await db.querySql(
          'SELECT group_id FROM shelf_book_groups WHERE book_id = ?', [bookId]);
        let sourceGroupId: string = '';
        try {
          if (source.goToNextRow()) sourceGroupId = this.stringValue(source, 'group_id');
        } finally { source.close(); }
        // 同组不触发成员写入；源书所在旧组的其他成员与空组均保留。
        if (sourceGroupId !== group.id) {
          await db.executeSql('INSERT INTO shelf_book_groups (book_id,group_id) VALUES (?,?) ' +
            'ON CONFLICT(book_id) DO UPDATE SET group_id = excluded.group_id', [bookId, group.id]);
        }
        db.commit();
        transactionStarted = false;
        return group;
      } catch (error) {
        if (transactionStarted) {
          try { db.rollBack(); } catch (_) { /* 保留原始失败并由分组错误过滤器处理。 */ }
        }
        throw this.shelfGroupError(error, '无法保存书籍分组，请稍后重试');
      }
    });
  }

  listBookTags(): Promise<BookTag[]> {
    return this.enqueue(async (): Promise<BookTag[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT t.*, (SELECT COUNT(*) FROM book_tag_links WHERE tag_id = t.id) AS book_count FROM book_tags t ORDER BY t.rowid');
      const tags: BookTag[] = [];
      try { while (result.goToNextRow()) tags.push(this.tagFromRow(result)); }
      finally { result.close(); }
      return tags;
    });
  }

  listBookTagLinks(): Promise<BookTagLink[]> {
    return this.enqueue(async (): Promise<BookTagLink[]> => {
      const result: relationalStore.ResultSet = await this.database().querySql('SELECT book_id,tag_id FROM book_tag_links ORDER BY book_id,tag_id');
      const links: BookTagLink[] = [];
      try { while (result.goToNextRow()) links.push({ bookId: this.stringValue(result, 'book_id'), tagId: this.stringValue(result, 'tag_id') }); }
      finally { result.close(); }
      return links;
    });
  }

  private tagFromRow(row: relationalStore.ResultSet): BookTag {
    return { id: this.stringValue(row, 'id'), name: this.stringValue(row, 'name'), color: this.stringValue(row, 'color'),
      bookCount: this.numberValue(row, 'book_count') };
  }

  private async findTag(tagId: string): Promise<BookTag> {
    const result: relationalStore.ResultSet = await this.database().querySql(
      'SELECT t.*, (SELECT COUNT(*) FROM book_tag_links WHERE tag_id = t.id) AS book_count FROM book_tags t WHERE t.id = ?', [tagId]);
    try {
      if (!result.goToNextRow()) throw new Error('所选标签已不存在');
      return this.tagFromRow(result);
    } finally { result.close(); }
  }

  private tagError(error: Error | string, fallback: string): Error {
    const message: string = error instanceof Error ? error.message : String(error);
    return new Error(message === '所选标签已不存在' || message === '这本书已从书架移除' || message === '最多可创建200个标签' ? message : fallback);
  }

  async createBookTag(name: string, color: string): Promise<BookTag> {
    const safeName: string = normalizedTagName(name);
    const safeColor: string = normalizedTagColor(color);
    return this.enqueue(async (): Promise<BookTag> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        const duplicate: relationalStore.ResultSet = await db.querySql(
          'SELECT t.*, (SELECT COUNT(*) FROM book_tag_links WHERE tag_id = t.id) AS book_count FROM book_tags t ' +
          'WHERE LOWER(name) = LOWER(?) ORDER BY t.rowid LIMIT 1', [safeName]);
        let existing: BookTag | null = null;
        try { if (duplicate.goToNextRow()) existing = this.tagFromRow(duplicate); }
        finally { duplicate.close(); }
        if (existing !== null) { db.commit(); return existing; }
        const count: relationalStore.ResultSet = await db.querySql('SELECT COUNT(*) AS total FROM book_tags');
        try { if (count.goToNextRow() && this.numberValue(count, 'total') >= 200) throw new Error('最多可创建200个标签'); }
        finally { count.close(); }
        const tag: BookTag = { id: util.generateRandomUUID(false), name: safeName, color: safeColor, bookCount: 0 };
        await db.executeSql('INSERT INTO book_tags (id,name,color,created_at) VALUES (?,?,?,?)', [tag.id, tag.name, tag.color, Date.now()]);
        db.commit();
        return tag;
      } catch (error) { db.rollBack(); throw this.tagError(error, '无法创建标签，请稍后重试'); }
    });
  }

  async updateBookTag(tagId: string, name: string, color: string): Promise<void> {
    normalizedTagIds([tagId]);
    const safeName: string = normalizedTagName(name);
    const safeColor: string = normalizedTagColor(color);
    return this.enqueue(async (): Promise<void> => {
      try {
        await this.findTag(tagId);
        // 固定原版允许重命名后同名；不合并关系，也不改书籍更新时间。
        await this.database().executeSql('UPDATE book_tags SET name = ?, color = ? WHERE id = ?', [safeName, safeColor, tagId]);
      } catch (error) { throw this.tagError(error, '无法修改标签，请稍后重试'); }
    });
  }

  async renameBookTag(tagId: string, name: string): Promise<void> {
    normalizedTagIds([tagId]);
    const safeName: string = normalizedTagName(name);
    return this.enqueue(async (): Promise<void> => {
      try {
        await this.findTag(tagId);
        await this.database().executeSql('UPDATE book_tags SET name = ? WHERE id = ?', [safeName, tagId]);
      } catch (error) { throw this.tagError(error, '无法修改标签名称，请稍后重试'); }
    });
  }

  async recolorBookTag(tagId: string, color: string): Promise<void> {
    normalizedTagIds([tagId]);
    const safeColor: string = normalizedTagColor(color);
    return this.enqueue(async (): Promise<void> => {
      try {
        await this.findTag(tagId);
        await this.database().executeSql('UPDATE book_tags SET color = ? WHERE id = ?', [safeColor, tagId]);
      } catch (error) { throw this.tagError(error, '无法修改标签颜色，请稍后重试'); }
    });
  }

  async deleteBookTag(tagId: string): Promise<void> {
    normalizedTagIds([tagId]);
    return this.enqueue(async (): Promise<void> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await this.findTag(tagId);
        await db.executeSql('DELETE FROM book_tag_links WHERE tag_id = ?', [tagId]);
        await db.executeSql('DELETE FROM book_tags WHERE id = ?', [tagId]);
        db.commit();
      } catch (error) { db.rollBack(); throw this.tagError(error, '无法删除标签，请稍后重试'); }
    });
  }

  async addBookTag(bookId: string, tagId: string): Promise<void> {
    normalizedTagIds([bookId, tagId]);
    return this.enqueue(async (): Promise<void> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await this.findBook(bookId); await this.findTag(tagId);
        await db.executeSql('INSERT OR IGNORE INTO book_tag_links (book_id,tag_id) VALUES (?,?)', [bookId, tagId]);
        db.commit();
      } catch (error) { db.rollBack(); throw this.tagError(error, '无法添加书籍标签，请稍后重试'); }
    });
  }

  async removeBookTag(bookId: string, tagId: string): Promise<void> {
    normalizedTagIds([bookId, tagId]);
    return this.enqueue(async (): Promise<void> => {
      await this.database().executeSql('DELETE FROM book_tag_links WHERE book_id = ? AND tag_id = ?', [bookId, tagId]);
    });
  }

  async setBookTags(bookId: string, tagIds: string[]): Promise<void> {
    normalizedTagIds([bookId]);
    const saved: string[] = normalizedTagIds(tagIds);
    return this.enqueue(async (): Promise<void> => {
      const db: relationalStore.RdbStore = this.database();
      db.beginTransaction();
      try {
        await this.findBook(bookId);
        for (const id of saved) await this.findTag(id);
        await db.executeSql('DELETE FROM book_tag_links WHERE book_id = ?', [bookId]);
        for (const id of saved) await db.executeSql('INSERT INTO book_tag_links (book_id,tag_id) VALUES (?,?)', [bookId, id]);
        db.commit();
      } catch (error) { db.rollBack(); throw this.tagError(error, '无法保存书籍标签，请稍后重试'); }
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
    const bookId: string = batch.bookId === undefined ? '' : batch.bookId;
    if (typeof bookId !== 'string' || (bookId.length > 0 && !/^[A-Za-z0-9_-]{1,80}$/.test(bookId)) ||
      batch.batchId.trim().length === 0 || batch.batchId.length > 128 ||
      batch.sessionId.trim().length === 0 || batch.sessionId.length > 128 ||
      !isStatisticsDate(batch.date) ||
      !Number.isSafeInteger(batch.durationMs) || batch.durationMs < 0 ||
      !Number.isSafeInteger(batch.lastReadAt) || batch.lastReadAt < 0) {
      return Promise.reject(new Error('无效的阅读统计批次'));
    }
    // 复制字段，避免调用者在排队期间修改批次内容。
    const saved: ReadingActivityBatch = {
      batchId: batch.batchId, sessionId: batch.sessionId, date: batch.date,
      durationMs: batch.durationMs, lastReadAt: batch.lastReadAt, bookId: bookId
    };
    return this.enqueue(async (): Promise<void> => {
      await this.database().executeSql('INSERT OR IGNORE INTO reading_activity ' +
        '(batch_id,session_id,local_date,duration_ms,last_read_at,book_id) VALUES (?,?,?,?,?,?)',
        [saved.batchId, saved.sessionId, saved.date, saved.durationMs, saved.lastReadAt, saved.bookId ?? '']);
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

  /** 同一次队列读取日期汇总与逐书排行，保留毫秒，不逐批取整。 */
  loadReadingStatistics(period: string, anchor: number, selectedDate: string = ''): Promise<ReadingStatistics> {
    const value: ReadingStatistics = emptyReadingStatistics(period, anchor);
    if (selectedDate.length > 0 && (!isStatisticsDate(selectedDate) ||
      selectedDate < value.range.startDate || selectedDate > value.range.endDate)) {
      return Promise.reject(new Error('统计所选日期无效'));
    }
    value.rankingDate = selectedDate;
    return this.enqueue(async (): Promise<ReadingStatistics> => {
      const db: relationalStore.RdbStore = this.database();
      const args: relationalStore.ValueType[] = [value.range.startDate, value.range.endDate];
      const all: boolean = period === 'all';
      const summaryArgs: relationalStore.ValueType[] = all ? [] : args;
      const summaryScope: string = all ? '' : ' WHERE local_date >= ? AND local_date <= ?';
      const summary: relationalStore.ResultSet = await db.querySql(
        'SELECT COALESCE(SUM(duration_ms),0) AS total_ms, COUNT(DISTINCT session_id) AS sessions, ' +
        "COUNT(DISTINCT CASE WHEN book_id <> '' THEN book_id END) AS book_count, " +
        "COALESCE(SUM(CASE WHEN book_id = '' THEN duration_ms ELSE 0 END),0) AS unassigned_ms " +
        'FROM reading_activity' + summaryScope, summaryArgs);
      try {
        if (summary.goToNextRow()) {
          value.totalDurationMs = this.numberValue(summary, 'total_ms');
          value.sessionCount = this.numberValue(summary, 'sessions');
          value.bookCount = this.numberValue(summary, 'book_count');
          value.unassignedDurationMs = this.numberValue(summary, 'unassigned_ms');
        }
      } finally {
        summary.close();
      }
      const daily: relationalStore.ResultSet = await db.querySql(
        'SELECT local_date, SUM(duration_ms) AS total_ms, COUNT(DISTINCT session_id) AS sessions ' +
        'FROM reading_activity WHERE local_date >= ? AND local_date <= ? GROUP BY local_date', args);
      try {
        while (daily.goToNextRow()) {
          const date: string = this.stringValue(daily, 'local_date');
          const day: StatisticsDay | undefined = value.days.find((item: StatisticsDay): boolean => item.date === date);
          if (day !== undefined) {
            day.durationMs = this.numberValue(daily, 'total_ms');
            day.sessionCount = this.numberValue(daily, 'sessions');
          }
        }
      } finally {
        daily.close();
      }
      value.activeDays = value.days.filter((day: StatisticsDay): boolean => day.durationMs > 0).length;
      const history: relationalStore.ResultSet = await db.querySql(
        'SELECT local_date, SUM(duration_ms) AS total_ms FROM reading_activity GROUP BY local_date ORDER BY local_date');
      let allActiveDays: number = 0;
      try {
        while (history.goToNextRow()) {
          const date: string = this.stringValue(history, 'local_date');
          if (!isStatisticsDate(date)) continue;
          const year: number = Number(date.substring(0, 4));
          if (!value.years.includes(year)) value.years.push(year);
          if (this.numberValue(history, 'total_ms') > 0) allActiveDays++;
        }
      } finally {
        history.close();
      }
      if (all) value.activeDays = allActiveDays;
      const rankingStart: string = selectedDate.length > 0 ? selectedDate : value.range.startDate;
      const rankingEnd: string = selectedDate.length > 0 ? selectedDate : value.range.endDate;
      const rankingArgs: relationalStore.ValueType[] = all && selectedDate.length === 0 ? [] : [rankingStart, rankingEnd];
      const rankingScope: string = all && selectedDate.length === 0 ? '' : 'WHERE a.local_date >= ? AND a.local_date <= ? ';
      const ranking: relationalStore.ResultSet = await db.querySql(
        'SELECT a.book_id, b.title, b.author, CASE WHEN b.id IS NULL THEN 1 ELSE 0 END AS removed, ' +
        'SUM(a.duration_ms) AS total_ms, COUNT(DISTINCT a.session_id) AS sessions, MAX(a.last_read_at) AS last_read_at ' +
        'FROM reading_activity a LEFT JOIN books b ON b.id = a.book_id ' +
        rankingScope + 'GROUP BY a.book_id, b.id, b.title, b.author ' +
        'ORDER BY total_ms DESC, a.book_id ASC', rankingArgs);
      try {
        while (ranking.goToNextRow()) {
          const bookId: string = this.stringValue(ranking, 'book_id');
          const removed: boolean = bookId.length > 0 && this.numberValue(ranking, 'removed') === 1;
          const book: StatisticsBook = {
            bookId: bookId, title: bookId.length === 0 ? '历史未关联书籍' : removed ? '已移除的书籍' : this.stringValue(ranking, 'title'),
            author: this.stringValue(ranking, 'author'), removed: removed,
            durationMs: this.numberValue(ranking, 'total_ms'), sessionCount: this.numberValue(ranking, 'sessions'),
            lastReadAt: this.numberValue(ranking, 'last_read_at')
          };
          value.books.push(book);
          value.rankingDurationMs += book.durationMs;
        }
      } finally {
        ranking.close();
      }
      return value;
    });
  }

  loadDashboardTiles(): Promise<string[]> {
    return this.enqueue(async (): Promise<string[]> => {
      const stored: preferences.ValueType = await this.preferenceStore().get('statisticsDashboardTiles', '');
      if (typeof stored !== 'string') return normalizeDashboardTiles([]);
      try {
        const parsed: string[] = JSON.parse(stored) as string[];
        return Array.isArray(parsed) ? normalizeDashboardTiles(parsed) : normalizeDashboardTiles([]);
      } catch (_) {
        return normalizeDashboardTiles([]);
      }
    });
  }

  saveDashboardTiles(value: string[]): Promise<void> {
    const saved: string[] = normalizeDashboardTiles(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      const previous: preferences.ValueType = await store.get('statisticsDashboardTiles', '');
      try {
        await store.put('statisticsDashboardTiles', JSON.stringify(saved));
        await store.flush();
      } catch (error) {
        try {
          await store.put('statisticsDashboardTiles', previous);
          await store.flush();
        } catch (_) {
          throw new Error('仪表板保存和恢复均失败，请重启后核对布局');
        }
        throw error instanceof Error ? error : new Error(String(error));
      }
    });
  }

  /** 仪表板从真实批次/书籍/笔记读取；不依据进度推算过去阅读时长。 */
  loadDashboardSummary(anchor: number = Date.now()): Promise<DashboardSummary> {
    const dayRange: string = statisticsRange('day', anchor).startDate;
    const weekStart: string = statisticsRange('week', anchor).startDate;
    const monthStart: string = statisticsRange('month', anchor).startDate;
    return this.enqueue(async (): Promise<DashboardSummary> => {
      const summary: DashboardSummary = emptyDashboardSummary(anchor);
      const db: relationalStore.RdbStore = this.database();
      const totals: relationalStore.ResultSet = await db.querySql(
        'SELECT COALESCE(SUM(duration_ms),0) AS total_ms, COUNT(DISTINCT local_date) AS days, ' +
        "COUNT(DISTINCT CASE WHEN book_id <> '' THEN book_id END) AS books FROM reading_activity");
      try {
        if (totals.goToNextRow()) {
          summary.totalDurationMs = this.numberValue(totals, 'total_ms');
          summary.readingDays = this.numberValue(totals, 'days');
          summary.booksRead = this.numberValue(totals, 'books');
        }
      } finally { totals.close(); }
      const library: relationalStore.ResultSet = await db.querySql(
        'SELECT COUNT(*) AS books, COALESCE(SUM(CASE WHEN progress >= 0.999 THEN 1 ELSE 0 END),0) AS finished, ' +
        'COALESCE(SUM(CASE WHEN progress > 0 AND progress < 0.999 THEN 1 ELSE 0 END),0) AS started, ' +
        '(SELECT COUNT(*) FROM reading_annotations) + (SELECT COUNT(*) FROM bookmarks) AS notes FROM books');
      try {
        if (library.goToNextRow()) {
          summary.libraryBooks = this.numberValue(library, 'books');
          summary.finishedBooks = this.numberValue(library, 'finished');
          summary.inProgressBooks = this.numberValue(library, 'started');
          summary.notesCount = this.numberValue(library, 'notes');
        }
      } finally { library.close(); }
      const dates: string[] = [];
      const daily: relationalStore.ResultSet = await db.querySql(
        'SELECT local_date, SUM(duration_ms) AS ms, COUNT(DISTINCT session_id) AS sessions ' +
        'FROM reading_activity GROUP BY local_date ORDER BY local_date');
      try {
        while (daily.goToNextRow()) {
          const date: string = this.stringValue(daily, 'local_date');
          if (!isStatisticsDate(date)) continue;
          dates.push(date);
          const duration: number = this.numberValue(daily, 'ms');
          const sessions: number = this.numberValue(daily, 'sessions');
          if (date >= weekStart && date <= dayRange) summary.weekDurationMs += duration;
          if (date >= monthStart && date <= dayRange) summary.monthDurationMs += duration;
          for (const day of summary.last7) if (day.date === date) { day.durationMs = duration; day.sessionCount = sessions; }
          for (const day of summary.last30) if (day.date === date) { day.durationMs = duration; day.sessionCount = sessions; }
        }
      } finally { daily.close(); }
      const streak: ReadingStreak = dashboardReadingStreak(dates, dayRange);
      summary.currentStreak = streak.current;
      summary.longestStreak = streak.longest;
      const top: relationalStore.ResultSet = await db.querySql(
        'SELECT b.*, SUM(a.duration_ms) AS duration_ms FROM reading_activity a JOIN books b ON b.id = a.book_id ' +
        'GROUP BY b.id ORDER BY duration_ms DESC, b.id ASC LIMIT 1');
      try { if (top.goToNextRow()) summary.topBook = this.dashboardBookFromRow(top); }
      finally { top.close(); }
      const latest: relationalStore.ResultSet = await db.querySql(
        'SELECT b.*, COALESCE((SELECT SUM(duration_ms) FROM reading_activity WHERE book_id = b.id),0) AS duration_ms ' +
        'FROM books b ORDER BY COALESCE((SELECT MAX(last_read_at) FROM reading_activity WHERE book_id = b.id),0) DESC, ' +
        'b.last_read_at DESC, b.created_at DESC, b.id ASC LIMIT 1');
      try { if (latest.goToNextRow()) summary.continueBook = this.dashboardBookFromRow(latest); }
      finally { latest.close(); }
      const completion: relationalStore.ResultSet = await db.querySql(
        'SELECT b.*, 0 AS duration_ms FROM books b WHERE progress >= 0.6 AND progress < 0.93 ORDER BY progress DESC, id ASC LIMIT 5');
      try { while (completion.goToNextRow()) summary.completionBooks.push(this.dashboardBookFromRow(completion)); }
      finally { completion.close(); }
      const random: relationalStore.ResultSet = await db.querySql(
        'SELECT n.id, n.book_id, n.text, n.note, n.location, b.title FROM (' +
        'SELECT id,book_id,text,note,location FROM reading_annotations UNION ALL ' +
        'SELECT id,book_id,excerpt AS text,note,location FROM bookmarks) n JOIN books b ON b.id = n.book_id ORDER BY RANDOM() LIMIT 1');
      try {
        if (random.goToNextRow()) {
          const highlight: DashboardHighlight = { id: this.stringValue(random, 'id'), bookId: this.stringValue(random, 'book_id'),
            title: this.stringValue(random, 'title'), text: this.stringValue(random, 'text'), note: this.stringValue(random, 'note'),
            location: this.stringValue(random, 'location') };
          summary.highlight = highlight;
        }
      } finally { random.close(); }
      return summary;
    });
  }

  loadDashboardBookDays(bookId: string, anchor: number = Date.now()): Promise<StatisticsDay[]> {
    statisticsRange('day', anchor);
    return this.enqueue(async (): Promise<StatisticsDay[]> => {
      const days: StatisticsDay[] = trailingReadingDays(anchor, 30);
      const result: relationalStore.ResultSet = await this.database().querySql(
        'SELECT local_date, SUM(duration_ms) AS ms, COUNT(DISTINCT session_id) AS sessions FROM reading_activity ' +
        'WHERE book_id = ? AND local_date >= ? AND local_date <= ? GROUP BY local_date', [bookId, days[0].date, days[29].date]);
      try {
        while (result.goToNextRow()) {
          const day: StatisticsDay | undefined = days.find((item: StatisticsDay): boolean => item.date === this.stringValue(result, 'local_date'));
          if (day !== undefined) { day.durationMs = this.numberValue(result, 'ms'); day.sessionCount = this.numberValue(result, 'sessions'); }
        }
      } finally { result.close(); }
      return days;
    });
  }

  private dashboardBookFromRow(row: relationalStore.ResultSet): DashboardBook {
    return { bookId: this.stringValue(row, 'id'), title: this.stringValue(row, 'title'), author: this.stringValue(row, 'author'),
      progress: this.numberValue(row, 'progress'), removed: false, durationMs: this.numberValue(row, 'duration_ms') };
  }

  loadHomeNavigationPreferences(): Promise<HomeNavigationPreferences> {
    return this.enqueue(async (): Promise<HomeNavigationPreferences> => {
      const store: preferences.Preferences = this.preferenceStore();
      const fallback: HomeNavigationPreferences = defaultHomeNavigationPreferences();
      const statistics: preferences.ValueType = await store.get('bottomNavigatorShowStatistics', fallback.showStatistics);
      const notes: preferences.ValueType = await store.get('bottomNavigatorShowNote', fallback.showNotes);
      return { showStatistics: statistics !== false, showNotes: notes !== false };
    });
  }

  saveHomeNavigationPreferences(value: HomeNavigationPreferences): Promise<void> {
    const safe: HomeNavigationPreferences = normalizeHomeNavigationPreferences(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      const previousStatistics: preferences.ValueType = await store.get('bottomNavigatorShowStatistics', true);
      const previousNotes: preferences.ValueType = await store.get('bottomNavigatorShowNote', true);
      try {
        await store.put('bottomNavigatorShowStatistics', safe.showStatistics);
        await store.put('bottomNavigatorShowNote', safe.showNotes);
        await store.flush();
      } catch (error) {
        try {
          await store.put('bottomNavigatorShowStatistics', previousStatistics);
          await store.put('bottomNavigatorShowNote', previousNotes);
          await store.flush();
        } catch (_) {
          throw new Error('导航偏好保存和恢复均失败，请重启后核对设置');
        }
        throw error instanceof Error ? error : new Error(String(error));
      }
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

  /** Canonical global Anx list sort keys; transient type/color filters are never persisted. */
  loadNotesViewPreferences(): Promise<NotesViewPreferences> {
    return this.enqueue(async (): Promise<NotesViewPreferences> => {
      const fallback: NotesViewPreferences = defaultNotesViewPreferences();
      const store: preferences.Preferences = this.preferenceStore();
      const field: preferences.ValueType = await store.get('notesViewSortField', fallback.sortField);
      const direction: preferences.ValueType = await store.get('notesViewSortDirection', fallback.sortDirection);
      const value: NotesViewPreferences = {
        sortField: typeof field === 'string' ? field : fallback.sortField,
        sortDirection: typeof direction === 'string' ? direction : fallback.sortDirection
      };
      return normalizeNotesViewPreferences(value);
    });
  }

  saveNotesViewPreferences(value: NotesViewPreferences): Promise<void> {
    // Normalize before queueing so later caller mutations cannot change the saved choice.
    const safe: NotesViewPreferences = normalizeNotesViewPreferences(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      await store.put('notesViewSortField', safe.sortField);
      await store.put('notesViewSortDirection', safe.sortDirection);
      await store.flush();
    });
  }

  loadNotesExportPreferences(): Promise<NotesExportPreferences> {
    return this.enqueue(async (): Promise<NotesExportPreferences> => {
      const fallback: NotesExportPreferences = defaultNotesExportPreferences();
      const store: preferences.Preferences = this.preferenceStore();
      const field: preferences.ValueType = await store.get('notesExportSortField', fallback.sortField);
      const direction: preferences.ValueType = await store.get('notesExportSortDirection', fallback.sortDirection);
      const merge: preferences.ValueType = await store.get('notesExportMergeChapters', fallback.mergeChapters);
      return normalizeNotesExportPreferences({
        sortField: typeof field === 'string' ? field : fallback.sortField,
        sortDirection: typeof direction === 'string' ? direction : fallback.sortDirection,
        mergeChapters: typeof merge === 'boolean' ? merge : fallback.mergeChapters
      });
    });
  }

  saveNotesExportPreferences(value: NotesExportPreferences): Promise<void> {
    const safe: NotesExportPreferences = normalizeNotesExportPreferences(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      await store.put('notesExportSortField', safe.sortField);
      await store.put('notesExportSortDirection', safe.sortDirection);
      await store.put('notesExportMergeChapters', safe.mergeChapters);
      await store.flush();
    });
  }

  /** Global NOTE-04 defaults keep the original Anx raw preference keys and value encodings. */
  loadAnnotationPreferences(): Promise<AnnotationPreferences> {
    return this.enqueue(async (): Promise<AnnotationPreferences> => {
      const fallback: AnnotationPreferences = defaultAnnotationPreferences();
      const store: preferences.Preferences = this.preferenceStore();
      const kind: preferences.ValueType = await store.get('annotationType', fallback.annotationType);
      const color: preferences.ValueType = await store.get('annotationColor', fallback.annotationColor.substring(1).toUpperCase());
      const automatic: preferences.ValueType = await store.get('autoMarkSelection', fallback.autoMarkSelection);
      const value: AnnotationPreferences = {
        annotationType: typeof kind === 'string' ? kind : fallback.annotationType,
        annotationColor: typeof color === 'string' ? color : fallback.annotationColor,
        autoMarkSelection: automatic === true
      };
      return normalizeAnnotationPreferences(value);
    });
  }

  saveAnnotationPreferences(value: AnnotationPreferences): Promise<void> {
    // Snapshot before queueing; three canonical writes and flush stay in one serialized operation.
    const safe: AnnotationPreferences = normalizeAnnotationPreferences(value);
    return this.enqueue(async (): Promise<void> => {
      const store: preferences.Preferences = this.preferenceStore();
      await store.put('annotationType', safe.annotationType);
      await store.put('annotationColor', safe.annotationColor.substring(1).toUpperCase());
      await store.put('autoMarkSelection', safe.autoMarkSelection);
      await store.flush();
    });
  }

  private normalizeAnnotation(value: ReaderAnnotation): ReaderAnnotation {
    const id: string = value.id.trim();
    const bookId: string = value.bookId.trim();
    const location: string = value.location.trim();
    const kind: string = value.kind.trim().toLowerCase();
    const color: string = value.color.trim().toLowerCase();
    const chapter: string = value.chapter.substring(0, 512);
    const note: string = value.note;
    if (id.length > 128 || (id.length > 0 && !/^[A-Za-z0-9_-]+$/.test(id))) {
      throw new Error('批注标识无效');
    }
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId)) throw new Error('批注所属书籍无效');
    if (location.length < 10 || location.length > 16384 ||
      !location.startsWith('epubcfi(') || !location.endsWith(')')) {
      throw new Error('批注阅读位置无效');
    }
    if (value.text.length === 0 || value.text.length > 20000) throw new Error('批注选中文本过长');
    if (note.length > 10000) throw new Error('批注想法过长');
    if (!ANNOTATION_KINDS.includes(kind)) throw new Error('批注样式无效');
    if (!ANNOTATION_COLORS.includes(color)) throw new Error('批注颜色无效');
    if (!Number.isFinite(value.createdAt) || value.createdAt < 0 || !Number.isSafeInteger(value.createdAt) ||
      !Number.isFinite(value.updatedAt) || value.updatedAt < 0 || !Number.isSafeInteger(value.updatedAt)) {
      throw new Error('批注时间无效');
    }
    return {
      id: id.length === 0 ? util.generateRandomUUID(false) : id,
      bookId: bookId,
      location: location,
      text: value.text,
      chapter: chapter,
      kind: kind,
      color: color,
      note: note,
      createdAt: value.createdAt,
      updatedAt: value.updatedAt,
      progress: boundedProgress(value.progress)
    };
  }

  private annotationError(error: Error | string, fallback: string): Error {
    const message: string = error instanceof Error ? error.message : String(error);
    const known: string[] = ['批注标识无效', '批注所属书籍无效', '批注标识已属于其他书籍',
      '这本书的批注已达到上限', '这本书已从书架移除', '批注阅读位置无效', '批注选中文本过长',
      '批注想法过长', '批注样式无效', '批注颜色无效', '批注时间无效',
      '书签标识无效', '书签所属书籍无效', '书签阅读位置无效', '书签摘录过长', '书签想法过长',
      '书签进度无效', '书签时间无效', '这本书的书签已达到上限', '一次不能导入超过 10000 条笔记'];
    return known.includes(message) ? new Error(message) : new Error(fallback);
  }
  /** Only the historic flat layout and a single controlled revision are legal. */
  private payloadDirectory(book: Book): string {
    const root: string = this.bookDirectory(book.id);
    const suffix: string = '/original.' + book.format;
    if (book.path === root + suffix) return root;
    const prefix: string = root + '/revisions/';
    if (!book.path.startsWith(prefix) || !book.path.endsWith(suffix)) {
      throw new Error('书籍原文件路径无效，无法核验 MD5');
    }
    const revision: string = book.path.substring(prefix.length, book.path.length - suffix.length);
    if (!/^[A-Za-z0-9_-]{1,80}$/.test(revision)) throw new Error('书籍原文件路径无效，无法核验 MD5');
    return prefix + revision;
  }

  private async checkedDirectory(path: string): Promise<void> {
    const stat: fileIo.Stat = await fileIo.lstat(path);
    if (stat.isSymbolicLink() || !stat.isDirectory()) throw new Error('书籍缓存目录无效，请重新导入');
  }

  private async checkedFile(path: string): Promise<void> {
    const stat: fileIo.Stat = await fileIo.lstat(path);
    if (stat.isSymbolicLink() || !stat.isFile()) throw new Error('书籍缓存文件无效，请重新导入');
  }

  private async checkedPayloadDirectory(book: Book): Promise<string> {
    const directory: string = this.payloadDirectory(book);
    const root: string = this.bookDirectory(book.id);
    await this.checkedDirectory(this.root);
    await this.checkedDirectory(root);
    if (directory !== root) {
      await this.checkedDirectory(root + '/revisions');
      await this.checkedDirectory(directory);
    }
    return directory;
  }

  private async checkedOriginalPath(book: Book): Promise<string> {
    await this.checkedPayloadDirectory(book);
    await this.checkedFile(book.path);
    return book.path;
  }

  private async checkedTextDirectory(book: Book): Promise<string> {
    const directory: string = this.payloadDirectory(book) + '/text';
    if (book.manifestPath !== directory + '/manifest.json') throw new Error('TXT 章节缓存路径无效，请重新导入');
    await this.checkedPayloadDirectory(book);
    await this.checkedDirectory(directory);
    return directory;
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
      manifestPath: this.stringValue(row, 'manifest_path'), fileMd5: this.stringValue(row, 'file_md5')
    };
  }

  private annotationFromRow(row: relationalStore.ResultSet): ReaderAnnotation {
    return {
      id: this.stringValue(row, 'id'),
      bookId: this.stringValue(row, 'book_id'),
      location: this.stringValue(row, 'location'),
      text: this.stringValue(row, 'text'),
      chapter: this.stringValue(row, 'chapter'),
      kind: this.stringValue(row, 'kind'),
      color: this.stringValue(row, 'color').toLowerCase(),
      note: this.stringValue(row, 'note'),
      createdAt: this.numberValue(row, 'created_at'),
      updatedAt: this.numberValue(row, 'updated_at'),
      progress: boundedProgress(this.numberValue(row, 'progress'))
    };
  }
  private bookmarkFromRow(row: relationalStore.ResultSet): Bookmark {
    return {
      id: this.stringValue(row, 'id'), bookId: this.stringValue(row, 'book_id'),
      location: this.stringValue(row, 'location'), label: this.stringValue(row, 'label'),
      excerpt: this.stringValue(row, 'excerpt'), progress: boundedProgress(this.numberValue(row, 'progress')),
      note: this.stringValue(row, 'note'), createdAt: this.numberValue(row, 'created_at'),
      updatedAt: this.numberValue(row, 'updated_at')
    };
  }

  private stringValue(row: relationalStore.ResultSet, column: string): string {
    return row.getString(row.getColumnIndex(column));
  }

  private numberValue(row: relationalStore.ResultSet, column: string): number {
    return row.getDouble(row.getColumnIndex(column));
  }
}
