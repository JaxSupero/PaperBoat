import { common } from '@kit.AbilityKit';
import { relationalStore, preferences } from '@kit.ArkData';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { taskpool, util } from '@kit.ArkTS';
import {
  Book, BookFormat, Chapter, Bookmark, ReaderSettings, ReadingStats, ReadingDay, ReadingActivityBatch,
  ShelfSettings, ShelfGroup, ShelfBookGroup, TxtManifest, TxtImportResult, defaultReaderSettings, defaultReadingStats, readingDateKey
} from '../model/ReaderModels';
import { ReaderAnnotation, ANNOTATION_COLORS, ANNOTATION_KINDS } from '../model/AnnotationModels';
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
    if (db.version > 5) {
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
    // v5 只新增原文件身份列；旧书保持空值，在首次笔记交换时按需核验。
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
      db.version = 5;
      db.commit();
    } catch (error) {
      db.rollBack();
      await db.close();
      throw error instanceof Error ? error : new Error(String(error));
    }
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

  /** Rehash at each JSON exchange; never silently replace a known book identity. */
  getBookWithFingerprint(bookId: string): Promise<Book> {
    return this.enqueue(async (): Promise<Book> => {
      const book: Book = await this.findBook(bookId);
      const expected: string = this.bookDirectory(bookId) + '/original.' + book.format;
      if (book.path !== expected) throw new Error('书籍原文件路径无效，无法核验 MD5');
      const digest: string = await calculateBookMd5(book.path, book.size);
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
      createdAt: now, lastReadAt: 0, progress: 0, location: '', chapterLabel: '', encoding: '', manifestPath: '', fileMd5: ''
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
      book.fileMd5 = await calculateBookMd5(path, book.size);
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
            '(id,title,author,format,path,size,created_at,last_read_at,progress,location,chapter_label,encoding,manifest_path,file_md5) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [book.id, book.title, book.author, book.format, book.path, book.size, book.createdAt,
              book.lastReadAt, book.progress, book.location, book.chapterLabel, book.encoding, book.manifestPath, book.fileMd5]);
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
    });
  }

  /** NOTE-06 fixed Anx search fields and LIKE wildcards, using the current v4 schema.
   * Local differences: trim then cap the query at 256 UTF-16 units; books have no update_time,
   * so their order is last_read_at DESC, created_at DESC. Hard-deleted books cannot reappear.
   * Bookmarks project excerpt/label/empty thought and use created_at as their update time.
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
        '\'\' AS note, created_at, created_at AS updated_at, progress FROM bookmarks) AS hits ' +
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

  /** Validate the full file before writing, preserve source times, and skip exact repeat imports. */
  importAnnotations(bookId: string, annotations: ReaderAnnotation[]): Promise<ReaderAnnotation[]> {
    let items: ReaderAnnotation[];
    try {
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId)) throw new Error('批注所属书籍无效');
      if (annotations.length > 10000) throw new Error('这本书的批注已达到上限');
      items = annotations.map((annotation: ReaderAnnotation): ReaderAnnotation => {
        const input: ReaderAnnotation = this.normalizeAnnotation(annotation);
        if (input.bookId !== bookId) throw new Error('批注所属书籍无效');
        return input;
      });
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
    return this.enqueue(async (): Promise<ReaderAnnotation[]> => {
      const db: relationalStore.RdbStore = this.database();
      await this.findBook(bookId);
      db.beginTransaction();
      try {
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
        const inserted: ReaderAnnotation[] = [];
        for (const item of items) {
          const key: string = this.annotationImportKey(item);
          if (keys.has(key)) continue;
          if (existingCount + inserted.length >= 10000) throw new Error('这本书的批注已达到上限');
          await db.executeSql('INSERT INTO reading_annotations ' +
            '(id,book_id,location,text,chapter,kind,color,note,created_at,updated_at,progress) ' +
            'VALUES (?,?,?,?,?,?,?,?,?,?,?)',
            [item.id, item.bookId, item.location, item.text, item.chapter, item.kind, item.color,
              item.note, item.createdAt, item.updatedAt, item.progress]);
          keys.add(key);
          inserted.push(item);
        }
        db.commit();
        return inserted;
      } catch (error) {
        db.rollBack();
        throw this.annotationError(error, '笔记导入失败，未写入任何批注，请重试');
      }
    });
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
      '批注想法过长', '批注样式无效', '批注颜色无效', '批注时间无效'];
    return known.includes(message) ? new Error(message) : new Error(fallback);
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
