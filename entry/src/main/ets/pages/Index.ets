import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { picker } from '@kit.CoreFileKit';
import { webview } from '@kit.ArkWeb';
import { promptAction } from '@kit.ArkUI';
import { Book, Bookmark, Chapter, ReaderSettings, TxtChapterManifest, TxtManifest, defaultReaderSettings } from '../model/ReaderModels';
import { BookBinaryChunk, ReaderStore } from '../data/ReaderStore';
import { readerRuntime } from '../data/ReaderRuntime';
import { READER_PAGE_URL, readerPageUrlForSession, allowReaderNavigation, readerAssetPath, readerResourceResponse } from '../data/ReaderWebAssets';

interface ReaderBootState {
  phase: string;
  message?: string;
}

interface ReaderTocItem {
  label: string;
  href: string;
  index: number;
  level: number;
}

interface ReaderMetadata {
  title: string;
  author: string;
  language: string;
}

interface ReaderEvent {
  version?: number;
  type: string;
  bookId?: string;
  sessionId?: string;
  code?: string;
  message?: string;
  recoverable?: boolean;
  index?: number;
  requestId?: string;
  location?: string;
  fraction?: number;
  label?: string;
  excerpt?: string;
  toc?: ReaderTocItem[];
  offset?: number;
  total?: number;
  final?: boolean;
  metadata?: ReaderMetadata;
  sectionCount?: number;
  engine?: string;
}

interface ReaderCommand {
  type: string;
  bookId?: string;
  sessionId?: string;
  format?: string;
  title?: string;
  author?: string;
  size?: number;
  location?: string;
  chapters?: TxtChapterManifest[];
  settings?: ReaderSettings;
  data?: string;
  index?: number;
  requestId?: string;
  text?: string;
  error?: string;
  target?: string | number;
  fraction?: number;
}

class NativeReaderBridge {
  private receiver: (message: string) => void;

  constructor(receiver: (message: string) => void) {
    this.receiver = receiver;
  }

  postMessage(message: string): void {
    if (message.length > 1024 * 1024) {
      return;
    }
    this.receiver(message);
  }
}

@Entry
@Component
struct Index {
  @State private route: string = 'shelf';
  @State private books: Book[] = [];
  @State private settings: ReaderSettings = defaultReaderSettings();
  @State private activeBook: Book | null = null;
  @State private toc: ReaderTocItem[] = [];
  @State private bookmarks: Bookmark[] = [];
  @State private panel: string = '';
  @State private isLoading: boolean = true;
  @State private readerLoading: boolean = false;
  @State private readerError: string = '';
  private engineReady: boolean = false;
  private startedSessionId: string = '';
  private bootProbeTimer: number = -1;
  private readerDeadlineTimer: number = -1;
  @State private statusText: string = '';
  @State private noticeText: string = '';
  @State private context: common.UIAbilityContext | null = null;
  @State private readingPercent: number = 0;
  private store: ReaderStore = readerRuntime.store;
  private webController: webview.WebviewController = new webview.WebviewController();
  private readerInitialUrl: string = READER_PAGE_URL;
  private bridge: NativeReaderBridge = new NativeReaderBridge((message: string): void => {
    this.onReaderMessage(message);
  });
  @State private tocPage: number = 0;
  private pendingToc: ReaderTocItem[] = [];
  private tocTotal: number = -1;
  private closingReader: boolean = false;
  private activeSessionId: string = '';
  private snapshotResolvers: Map<string, () => void> = new Map<string, () => void>();

  aboutToAppear(): void {
    this.context = getContext(this) as common.UIAbilityContext;
    this.loadApplication();
  }

  aboutToDisappear(): void {
    this.clearBootProbe();
    this.clearReaderDeadline();
    this.activeSessionId = '';
    void readerRuntime.flush().catch((): void => {});
  }

  private async loadApplication(): Promise<void> {
    try {
      if (this.context === null) {
        throw new Error('无法取得应用上下文');
      }
      await readerRuntime.init(this.context);
      this.settings = await this.store.loadSettings();
      await this.reloadBooks();
    } catch (error) {
      this.showNotice(this.errorText(error));
    } finally {
      this.isLoading = false;
    }
  }

  private async reloadBooks(): Promise<void> {
    this.books = await this.store.listBooks();
  }

  private showNotice(message: string): void {
    this.noticeText = message.substring(0, 600);
  }

  private errorText(error: Error | string): string {
    return error instanceof Error ? error.message : String(error);
  }

  private async pickAndImport(): Promise<void> {
    if (this.context === null || this.isLoading) {
      return;
    }
    try {
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context);
      const uris: string[] = await documentPicker.select({
        fileSuffixFilters: ['电子书|.txt,.epub'],
        maxSelectNumber: 1
      });
      if (uris.length === 0) {
        return;
      }
      this.isLoading = true;
      this.statusText = '正在导入并识别文本…';
      const book: Book = await this.store.importUri(uris[0]);
      await this.reloadBooks();
      this.statusText = '';
      this.showNotice('已导入《' + book.title + '》');
    } catch (error) {
      this.statusText = '';
      this.showNotice(this.errorText(error));
    } finally {
      this.isLoading = false;
    }
  }

  private async openBook(book: Book): Promise<void> {
    try {
      if (!(await this.store.hasBookFile(book.id))) {
        throw new Error('书籍文件已丢失，请从系统文件中重新导入。书架记录已保留。');
      }
      this.resetReaderStartup();
      this.activeSessionId = util.generateRandomUUID(false);
      this.readerInitialUrl = readerPageUrlForSession(this.activeSessionId);
      this.activeBook = book;
      this.readingPercent = book.progress * 100;
      this.toc = [];
      this.pendingToc = [];
      this.tocTotal = -1;
      this.tocPage = 0;
      this.bookmarks = [];
      this.panel = '';
      this.readerLoading = true;
      this.statusText = '正在启动阅读页面…';
      this.route = 'reader';
      this.armReaderDeadline(this.activeSessionId, 15000, '阅读页面未能启动，请重试。');
      this.scheduleBootProbe(this.activeSessionId);
    } catch (error) {
      this.showNotice(this.errorText(error));
    }
  }

  private clearBootProbe(): void {
    if (this.bootProbeTimer >= 0) clearTimeout(this.bootProbeTimer);
    this.bootProbeTimer = -1;
  }

  private clearReaderDeadline(): void {
    if (this.readerDeadlineTimer >= 0) clearTimeout(this.readerDeadlineTimer);
    this.readerDeadlineTimer = -1;
  }

  private resetReaderStartup(): void {
    this.clearBootProbe();
    this.clearReaderDeadline();
    this.engineReady = false;
    this.startedSessionId = '';
    this.readerError = '';
  }

  private failReader(message: string): void {
    if (this.route !== 'reader') return;
    this.clearBootProbe();
    this.clearReaderDeadline();
    this.readerLoading = false;
    this.readerError = message;
    this.statusText = '';
    console.error('[HarmonyReader] ' + message);
  }

  private armReaderDeadline(sessionId: string, delay: number, message: string): void {
    if (sessionId !== this.activeSessionId || this.readerError.length > 0 || this.closingReader) return;
    this.clearReaderDeadline();
    this.readerDeadlineTimer = setTimeout((): void => {
      this.readerDeadlineTimer = -1;
      if (this.activeSessionId === sessionId && this.readerLoading) this.failReader(message);
    }, delay);
  }

  private scheduleBootProbe(sessionId: string): void {
    this.clearBootProbe();
    this.bootProbeTimer = setTimeout((): void => {
      this.bootProbeTimer = -1;
      void this.probeReaderStartup(sessionId);
    }, 250);
  }

  private async probeReaderStartup(sessionId: string): Promise<void> {
    if (this.route !== 'reader' || this.closingReader || this.activeSessionId !== sessionId || this.engineReady || this.readerError.length > 0) return;
    try {
      const script: string = 'JSON.stringify(window.ReaderBoot ? window.ReaderBoot.probe(' +
        JSON.stringify(sessionId) + ') : {phase:"loading"})';
      const raw: string = await this.webController.runJavaScript(script);
      if (this.activeSessionId !== sessionId || this.readerError.length > 0) return;
      const decoded: string = raw.startsWith('"') ? JSON.parse(raw) as string : raw;
      const state: ReaderBootState = JSON.parse(decoded) as ReaderBootState;
      if (state.phase === 'error') {
        console.error('[HarmonyReader] boot: ' + (state.message ?? 'unknown'));
        this.failReader('阅读资源加载失败，请重试。');
        return;
      }
      if (state.phase === 'ready') {
        this.engineReady = true;
        this.clearBootProbe();
        const book: Book | null = this.activeBook;
        if (book !== null) await this.beginReading(book);
        return;
      }
    } catch (_) {
      // The controller or initial document may not be attached yet. The outer
      // deadline also covers a runJavaScript call that never resolves.
    }
    if (this.activeSessionId === sessionId && !this.engineReady && this.readerError.length === 0) this.scheduleBootProbe(sessionId);
  }

  private onReaderResourceError(url: string, mainFrame: boolean): void {
    if (this.route !== 'reader' || this.readerError.length > 0) return;
    if (url === readerPageUrlForSession(this.activeSessionId)) {
      this.failReader('阅读页面加载失败，请重试。');
    } else if (!mainFrame && readerAssetPath(url).length > 0 && !this.engineReady) {
      // Module URLs are shared across documents, so a late old request cannot
      // identify the current navigation. Its bootstrap probe/deadline decides.
      this.scheduleBootProbe(this.activeSessionId);
    }
  }

  private async retryReader(): Promise<void> {
    const book: Book | null = this.activeBook;
    if (book === null || this.closingReader) return;
    for (const resolve of this.snapshotResolvers.values()) resolve();
    this.snapshotResolvers.clear();
    this.resetReaderStartup();
    this.activeSessionId = util.generateRandomUUID(false);
    this.toc = [];
    this.pendingToc = [];
    this.tocTotal = -1;
    this.tocPage = 0;
    this.readerLoading = true;
    this.statusText = '正在重新打开书籍…';
    this.panel = '';
    this.armReaderDeadline(this.activeSessionId, 15000, '阅读页面未能启动，请返回书架后重试。');
    try {
      this.webController.loadUrl(readerPageUrlForSession(this.activeSessionId));
      this.scheduleBootProbe(this.activeSessionId);
    } catch (_) {
      this.failReader('阅读页面无法重新加载，请返回书架后再打开。');
    }
  }

  private onReaderMessage(message: string): void {
    try {
      const event: ReaderEvent = JSON.parse(message) as ReaderEvent;
      if (event.version !== 1 || typeof event.type !== 'string') {
        return;
      }
      void this.handleReaderEvent(event);
    } catch (_) {
      this.showNotice('阅读页面返回了无法识别的数据。');
    }
  }

  private rememberPosition(book: Book, event: ReaderEvent): void {
    if (typeof event.location !== 'string' || event.location.length === 0) {
      return;
    }
    const fraction: number = Math.max(0, Math.min(1, event.fraction ?? 0));
    const label: string = event.label ?? book.title;
    this.readingPercent = fraction * 100;
    this.activeBook = {
      id: book.id, title: book.title, author: book.author, format: book.format, path: book.path,
      size: book.size, createdAt: book.createdAt, lastReadAt: book.lastReadAt,
      progress: fraction, location: event.location, chapterLabel: label,
      encoding: book.encoding, manifestPath: book.manifestPath
    };
    readerRuntime.remember(book.id, event.location, fraction, label);
  }

  private async handleReaderEvent(event: ReaderEvent): Promise<void> {
    const book: Book | null = this.activeBook;
    if (event.type === 'ready') {
      if (event.requestId !== this.activeSessionId || this.readerError.length > 0 || this.route !== 'reader') return;
      this.engineReady = true;
      this.clearBootProbe();
      if (book !== null && this.activeSessionId.length > 0) await this.beginReading(book);
      return;
    }
    if (this.readerError.length > 0) return;
    if (book === null || event.bookId !== book.id || event.sessionId !== this.activeSessionId) {
      return;
    }
    if (event.type === 'chapterRequest') {
      await this.replyWithChapter(event, book);
    } else if (event.type === 'relocate') {
      this.rememberPosition(book, event);
    } else if (event.type === 'snapshot') {
      this.rememberPosition(book, event);
      try {
        await readerRuntime.flush();
      } catch (error) {
        this.showNotice('阅读位置保存失败：' + this.errorText(error));
      } finally {
        if (event.requestId !== undefined) {
          const resolve: (() => void) | undefined = this.snapshotResolvers.get(event.requestId);
          if (resolve !== undefined) {
            resolve();
          }
        }
      }
    } else if (event.type === 'toc') {
      await this.acceptTocBatch(book, event);
    } else if (event.type === 'opened') {
      this.clearReaderDeadline();
      this.readerLoading = false;
      this.statusText = '';
      if (event.toc !== undefined) {
        this.toc = event.toc;
        await this.persistToc(book, event.toc);
      }
      if (event.metadata !== undefined) {
        const title: string = event.metadata.title.trim().substring(0, 512);
        const author: string = event.metadata.author.trim().substring(0, 512);
        if (title.length > 0 || author.length > 0) {
          await this.store.updateMetadata(book.id, title, author);
          await this.reloadBooks();
        }
      }
    } else if (event.type === 'error') {
      const message: string = event.message ?? '阅读引擎发生错误';
      if (event.recoverable) {
        this.showNotice(message);
      } else {
        this.failReader(message);
      }
    }
  }

  private async acceptTocBatch(book: Book, event: ReaderEvent): Promise<void> {
    const items: ReaderTocItem[] = event.toc ?? [];
    const total: number = event.total ?? -1;
    const offset: number = event.offset ?? -1;
    if (!Number.isInteger(total) || total < 0 || total > 20000 || items.length > 32 ||
      offset !== this.pendingToc.length || (this.tocTotal >= 0 && total !== this.tocTotal) ||
      offset + items.length > total) {
      this.showNotice('目录传输不完整，请重新打开书籍。');
      return;
    }
    this.tocTotal = total;
    for (const item of items) {
      this.pendingToc.push(item);
    }
    if (event.final) {
      if (this.pendingToc.length !== total) {
        this.showNotice('目录传输不完整，请重新打开书籍。');
        return;
      }
      this.toc = this.pendingToc;
      this.pendingToc = [];
      this.tocPage = 0;
      await this.persistToc(book, this.toc);
    }
  }

  private visibleToc(): ReaderTocItem[] {
    return this.toc.slice(this.tocPage * 100, (this.tocPage + 1) * 100);
  }

  private async persistToc(book: Book, items: ReaderTocItem[]): Promise<void> {
    if (book.format === 'txt' || items.length === 0) {
      return;
    }
    const chapters: Chapter[] = [];
    for (let position: number = 0; position < items.length; position++) {
      const item: ReaderTocItem = items[position];
      chapters.push({
        id: book.id + '-toc-' + position.toString(), bookId: book.id,
        index: item.index >= 0 ? item.index : position,
        title: item.label.substring(0, 512), href: item.href.substring(0, 8192), path: '', charCount: 0
      });
    }
    try {
      await this.store.replaceChapters(book.id, chapters);
    } catch (error) {
      this.showNotice('目录暂未保存：' + this.errorText(error));
    }
  }

  private async replyWithChapter(event: ReaderEvent, book: Book): Promise<void> {
    if (event.index === undefined || event.requestId === undefined) {
      return;
    }
    const sessionId: string = this.activeSessionId;
    try {
      const text: string = await this.store.readTxtChapter(book.id, event.index);
      if (this.activeSessionId !== sessionId || this.readerError.length > 0 || this.closingReader) return;
      await this.sendCommand({
        type: 'chapter', bookId: book.id, sessionId: sessionId, index: event.index, requestId: event.requestId, text: text
      });
    } catch (error) {
      if (this.activeSessionId !== sessionId || this.readerError.length > 0 || this.closingReader) return;
      await this.sendCommand({
        type: 'chapter', bookId: book.id, sessionId: sessionId, index: event.index, requestId: event.requestId,
        text: '', error: this.errorText(error)
      });
      this.showNotice(this.errorText(error));
    }
  }

  private async beginReading(book: Book): Promise<void> {
    const sessionId: string = this.activeSessionId;
    const isCurrent: () => boolean = (): boolean => this.activeSessionId === sessionId &&
      this.activeBook !== null && this.activeBook.id === book.id && this.readerError.length === 0;
    if (this.startedSessionId === sessionId || !isCurrent()) return;
    this.startedSessionId = sessionId;
    this.armReaderDeadline(sessionId, 30000, '书籍打开超时，请重试或选择其他书籍。');
    try {
      if (!isCurrent()) {
        return;
      }
      this.readerLoading = true;
      this.statusText = '正在准备书籍…';
      if (book.format === 'txt') {
        const manifest: TxtManifest = await this.store.getTxtManifest(book.id);
        if (!isCurrent()) {
          return;
        }
        await this.sendAccepted({
          type: 'begin', bookId: book.id, sessionId: sessionId, format: 'txt', title: manifest.title,
          location: book.location, chapters: manifest.chapters, settings: this.settings
        });
        return;
      }
      await this.sendAccepted({
        type: 'begin', bookId: book.id, sessionId: sessionId, format: 'epub', title: book.title,
        author: book.author, size: book.size, location: book.location, settings: this.settings
      });
      let offset: number = 0;
      while (offset < book.size) {
        if (!isCurrent()) {
          return;
        }
        const chunk: BookBinaryChunk = await this.store.readBookBase64Chunk(book.id, offset, 49152);
        if (!isCurrent()) {
          return;
        }
        if (chunk.length <= 0) {
          throw new Error('EPUB 读取到空数据，文件可能已损坏或被截断。');
        }
        await this.sendAccepted({ type: 'chunk', bookId: book.id, sessionId: sessionId, data: chunk.base64 });
        if (!isCurrent()) return;
        offset += chunk.length;
        this.statusText = '正在读取 EPUB… ' + Math.round(offset * 100 / book.size).toString() + '%';
        this.armReaderDeadline(sessionId, 30000, '书籍读取超时，请重试。');
      }
      if (!isCurrent()) {
        return;
      }
      await this.sendAccepted({ type: 'end', bookId: book.id, sessionId: sessionId });
      if (isCurrent()) {
        this.statusText = '正在解析 EPUB…';
      }
    } catch (error) {
      if (isCurrent()) {
        this.failReader('打开失败：' + this.errorText(error));
      }
    }
  }

  private async sendAccepted(command: ReaderCommand): Promise<void> {
    const result: string = await this.sendCommand(command);
    if (result !== 'accepted') {
      throw new Error('阅读引擎未接受命令（' + result + '）');
    }
  }

  private async sendCommand(command: ReaderCommand): Promise<string> {
    const message: ReaderCommand = {
      type: command.type,
      bookId: command.bookId,
      sessionId: command.sessionId,
      format: command.format,
      title: command.title,
      author: command.author,
      size: command.size,
      location: command.location,
      chapters: command.chapters,
      settings: command.settings,
      data: command.data,
      index: command.index,
      requestId: command.requestId,
      text: command.text,
      error: command.error,
      target: command.target,
      fraction: command.fraction
    };
    if (message.sessionId === undefined && this.activeSessionId.length > 0) {
      message.sessionId = this.activeSessionId;
    }
    if (message.bookId === undefined && this.activeBook !== null) {
      message.bookId = this.activeBook.id;
    }
    const script: string = 'window.Reader ? window.Reader.command(' + JSON.stringify(message) + ') : "not-ready"';
    const result: string = await this.webController.runJavaScript(script);
    if (result.length > 0 && result.charAt(0) === '"') {
      try {
        return JSON.parse(result) as string;
      } catch (_) {
        return result;
      }
    }
    return result;
  }

  private async requestSnapshot(book: Book, sessionId: string): Promise<boolean> {
    const requestId: string = util.generateRandomUUID(false);
    let timerId: number = -1;
    let acknowledged: boolean = false;
    let finish: () => void = (): void => {};
    const confirmation: Promise<void> = new Promise<void>((resolve): void => {
      finish = (): void => {
        if (timerId >= 0) {
          clearTimeout(timerId);
          timerId = -1;
        }
        this.snapshotResolvers.delete(requestId);
        resolve();
      };
      this.snapshotResolvers.set(requestId, (): void => {
        acknowledged = true;
        finish();
      });
      timerId = setTimeout(finish, 8000);
    });
    void this.sendCommand({ type: 'snapshot', bookId: book.id, sessionId: sessionId, requestId: requestId })
      .catch((): void => { finish(); });
    await confirmation;
    return acknowledged;
  }

  private async closeReader(): Promise<void> {
    if (this.closingReader) return;
    this.closingReader = true;
    this.clearBootProbe();
    this.clearReaderDeadline();
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    const canSnapshot: boolean = this.engineReady && !this.readerLoading && this.readerError.length === 0;
    try {
      if (book !== null && sessionId.length > 0 && canSnapshot) {
        if (!(await this.requestSnapshot(book, sessionId))) {
          this.showNotice('未能确认最新位置，已保留最近保存的阅读进度。');
        }
      }
      try {
        const latest: Book | null = this.activeBook;
        if (latest !== null && book !== null && latest.id === book.id && latest.location.length > 0) {
          readerRuntime.remember(latest.id, latest.location, latest.progress, latest.chapterLabel);
        }
        await readerRuntime.flush();
      } catch (error) {
        this.showNotice('阅读位置保存失败：' + this.errorText(error));
      }
      if (book !== null && sessionId.length > 0 && this.engineReady) {
        // The Web process can already be gone. Native navigation must not wait
        // for this best-effort cleanup after persistence has completed.
        void this.sendCommand({ type: 'close', bookId: book.id, sessionId: sessionId }).catch((): void => {});
      }
      for (const resolve of this.snapshotResolvers.values()) resolve();
      this.snapshotResolvers.clear();
      this.activeSessionId = '';
      this.activeBook = null;
      this.readerLoading = false;
      this.resetReaderStartup();
      this.panel = '';
      this.statusText = '';
      this.route = 'shelf';
      await this.reloadBooks();
    } finally {
      this.closingReader = false;
    }
  }

  private async setReaderPanel(panel: string): Promise<void> {
    this.panel = this.panel === panel ? '' : panel;
    if (this.panel === 'bookmarks' && this.activeBook !== null) {
      this.bookmarks = await this.store.getBookmarks(this.activeBook.id);
    }
  }

  private async toggleBookmark(): Promise<void> {
    const original: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (original === null || sessionId.length === 0 || this.closingReader) {
      return;
    }
    try {
      if (!(await this.requestSnapshot(original, sessionId))) {
        this.showNotice('尚未确认当前阅读位置，请稍后再添加书签。');
        return;
      }
      const book: Book | null = this.activeBook;
      if (book === null || book.id !== original.id || this.activeSessionId !== sessionId || book.location.length === 0) {
        return;
      }
      await this.store.addBookmark(book.id, book.location, book.chapterLabel, book.progress, '');
      this.bookmarks = await this.store.getBookmarks(book.id);
      this.panel = 'bookmarks';
      promptAction.showToast({ message: '书签已保存', duration: 1800 });
    } catch (error) {
      this.showNotice(this.errorText(error));
    }
  }

  private async jumpTo(target: string): Promise<void> {
    await this.sendCommand({ type: 'go', target: target });
    this.panel = '';
  }

  private async updateSettings(next: ReaderSettings): Promise<void> {
    this.settings = next;
    await this.store.saveSettings(next);
    if (this.route === 'reader') {
      await this.sendCommand({ type: 'settings', settings: next });
    }
  }

  private async changeFont(delta: number): Promise<void> {
    const fontSize: number = Math.max(14, Math.min(36, this.settings.fontSize + delta));
    await this.updateSettings({ fontSize: fontSize, lineHeight: this.settings.lineHeight, theme: this.settings.theme, flow: this.settings.flow });
  }

  private async cycleTheme(): Promise<void> {
    const theme: 'paper' | 'sepia' | 'dark' = this.settings.theme === 'paper'
      ? 'sepia' : this.settings.theme === 'sepia' ? 'dark' : 'paper';
    await this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: theme, flow: this.settings.flow });
  }

  private async toggleFlow(): Promise<void> {
    const flow: 'paginated' | 'scrolled' = this.settings.flow === 'paginated' ? 'scrolled' : 'paginated';
    await this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: this.settings.theme, flow: flow });
  }

  private async jumpToBookmark(bookmark: Bookmark): Promise<void> {
    await this.jumpTo(bookmark.location);
  }

  private async removeBookmark(bookmark: Bookmark): Promise<void> {
    await this.store.removeBookmark(bookmark.id);
    if (this.activeBook !== null) {
      this.bookmarks = await this.store.getBookmarks(this.activeBook.id);
    }
  }

  private async removeBook(book: Book): Promise<void> {
    try {
      await this.store.removeBook(book.id);
      await this.reloadBooks();
      this.showNotice('已从书架移除《' + book.title + '》');
    } catch (error) {
      this.showNotice(this.errorText(error));
    }
  }

  onBackPress(): boolean {
    if (this.route === 'reader') {
      void this.closeReader();
      return true;
    }
    if (this.route !== 'shelf') {
      this.route = 'shelf';
      return true;
    }
    return false;
  }

  private clearNotice(): void {
    this.noticeText = '';
  }

  private themeBackground(): string {
    if (this.settings.theme === 'dark') return '#18211D';
    if (this.settings.theme === 'sepia') return '#EFE4CF';
    return '#F6F4ED';
  }

  private themeForeground(): string {
    return this.settings.theme === 'dark' ? '#E4E9E2' : '#273A32';
  }

  private formatSize(size: number): string {
    if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(1) + ' MB';
    if (size >= 1024) return Math.round(size / 1024).toString() + ' KB';
    return size.toString() + ' B';
  }

  build() {
    Stack() {
      if (this.route === 'reader') {
        this.readerPage();
      } else if (this.route === 'settings') {
        this.settingsPage();
      } else {
        this.shelfPage();
      }
      if (this.noticeText.length > 0) {
        Column({ space: 12 }) {
          Text(this.noticeText).fontSize(15).fontColor('#273A32').width('100%');
          Button('知道了').fontColor('#FFFFFF').backgroundColor('#315D53').onClick((): void => this.clearNotice());
        }
        .padding(20).width('86%').backgroundColor('#FFFDF7').borderRadius(22)
        .shadow({ radius: 28, color: '#25000000', offsetY: 8 })
        .position({ x: '7%', y: '38%' });
      }
    }
    .width('100%').height('100%').backgroundColor(this.themeBackground())
  }

  @Builder
  private shelfPage() {
    Column() {
      Row() {
        Column({ space: 4 }) {
          Text($r('app.string.app_name')).fontSize(13).fontColor('#769086').fontWeight(FontWeight.Medium);
          Text('我的书架').fontSize(29).fontWeight(FontWeight.Bold).fontColor('#273A32');
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        Button('＋ 导入书籍').fontSize(14).fontWeight(FontWeight.Medium)
          .fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(18)
          .onClick((): void => { this.pickAndImport(); });
      }.width('100%').padding({ left: 22, right: 22, top: 24, bottom: 16 });
      Row({ space: 8 }) {
        Text(this.books.length.toString() + ' 本书').fontSize(13).fontColor('#708077');
        Text('·').fontSize(14).fontColor('#A0AAA2');
        Text('仅保存在本机').fontSize(13).fontColor('#708077');
        Blank();
        Button('设置').fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(14)
          .onClick((): void => { this.route = 'settings'; });
      }.width('100%').padding({ left: 24, right: 22, bottom: 16 });
      if (this.isLoading) {
        Column({ space: 12 }) {
          LoadingProgress().color('#315D53').width(38).height(38);
          Text(this.statusText.length > 0 ? this.statusText : '正在整理书架…').fontSize(14).fontColor('#718078');
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else if (this.books.length === 0) {
        Column({ space: 14 }) {
          Text('读').fontSize(46).fontWeight(FontWeight.Bold).fontColor('#315D53')
            .width(88).height(104).textAlign(TextAlign.Center).padding({ top: 20 })
            .backgroundColor('#E3E9DE').borderRadius(10).shadow({ radius: 16, color: '#18000000', offsetY: 5 });
          Text('你的下一本书，在这里开始').fontSize(19).fontWeight(FontWeight.Medium).fontColor('#35473E');
          Text('导入 TXT 或 EPUB，离线阅读并自动保存进度。').fontSize(14).fontColor('#819087');
          Button('选择本地书籍').fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(18)
            .onClick((): void => { this.pickAndImport(); });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(28);
      } else {
        List({ space: 12 }) {
          ForEach(this.books, (book: Book) => {
            ListItem() {
              Row({ space: 15 }) {
                Column() {
                  Text('读').fontSize(27).fontWeight(FontWeight.Bold).fontColor('#EFF3E8').textAlign(TextAlign.Center)
                    .width(62).height(82).padding({ top: 17 }).backgroundColor(book.format === 'epub' ? '#54786A' : '#B67B51')
                    .borderRadius(8);
                  Text(book.format.toUpperCase()).fontSize(9).fontColor('#698074').margin({ top: 5 });
                }.width(68);
                Column({ space: 6 }) {
                  Text(book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor('#2C4037')
                    .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                  Text(book.author.length > 0 ? book.author : book.chapterLabel || '本地书籍')
                    .fontSize(12).fontColor('#839087').maxLines(1).width('100%');
                  Row({ space: 8 }) {
                    Progress({ value: book.progress * 100, total: 100, type: ProgressType.Linear })
                      .color('#6C9380').backgroundColor('#E2E8DF').layoutWeight(1).height(4);
                    Text(Math.round(book.progress * 100).toString() + '%').fontSize(11).fontColor('#789083');
                  }.width('100%');
                  Row({ space: 8 }) {
                    Text(this.formatSize(book.size)).fontSize(11).fontColor('#A0A9A0');
                    Blank();
                    Button('移除').fontSize(11).fontColor('#8A766A').backgroundColor('#F1ECE4')
                      .borderRadius(12).onClick((): void => { this.removeBook(book); });
                    Button(book.progress > 0 ? '继续阅读' : '开始阅读').fontSize(12).fontColor('#FFFFFF')
                      .backgroundColor('#315D53').borderRadius(13).onClick((): void => { this.openBook(book); });
                  }.width('100%');
                }.alignItems(HorizontalAlign.Start).layoutWeight(1);
              }
              .padding(14).width('100%').backgroundColor('#FFFEFA').borderRadius(18)
              .shadow({ radius: 12, color: '#0D000000', offsetY: 3 });
            }.width('100%');
          }, (book: Book): string => book.id);
        }
        .width('100%').layoutWeight(1).padding({ left: 18, right: 18, bottom: 18 })
        .backgroundColor(this.themeBackground()).divider({ strokeWidth: 0, color: '#00000000', startMargin: 0, endMargin: 0 });
      }
      if (this.statusText.length > 0 && this.route === 'shelf') {
        Text(this.statusText).fontSize(13).fontColor('#728078').padding({ left: 22, right: 22, bottom: 12 });
      }
    }
    .width('100%').height('100%').backgroundColor(this.themeBackground());
  }

  @Builder
  private readerPage() {
    Column() {
      Row({ space: 10 }) {
        Button('‹').fontSize(27).fontColor(this.themeForeground()).backgroundColor('#00000000')
          .width(44).height(44).onClick((): void => { this.closeReader(); });
        Column({ space: 3 }) {
          Text(this.activeBook?.title ?? '阅读').fontSize(16).fontWeight(FontWeight.Medium)
            .fontColor(this.themeForeground()).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
          Text(this.activeBook?.chapterLabel ?? '离线阅读').fontSize(11).fontColor('#839087')
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        Button('目录').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .borderRadius(15).onClick((): void => { this.setReaderPanel('toc'); });
        Button('书签').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .borderRadius(15).onClick((): void => { this.setReaderPanel('bookmarks'); });
      }.width('100%').padding({ left: 8, right: 12, top: 12, bottom: 8 });
      Stack() {
        Web({ src: this.readerInitialUrl, controller: this.webController })
          .javaScriptAccess(true)
          .javaScriptProxy({ object: this.bridge, name: 'NativeReader', methodList: ['postMessage'], controller: this.webController })
          .fileAccess(false).onlineImageAccess(false).imageAccess(true).domStorageAccess(false)
          .mixedMode(MixedMode.None)
          .onInterceptRequest((event) => {
            return readerResourceResponse(event.request.getRequestUrl(), event.request.getRequestMethod(), this.context);
          })
          .onLoadIntercept((event) => {
            return !allowReaderNavigation(event.data.getRequestUrl());
          })
          .onControllerAttached((): void => {
            if (this.route === 'reader' && this.readerError.length === 0) this.scheduleBootProbe(this.activeSessionId);
          })
          .onPageEnd((): void => {
            if (this.route === 'reader' && !this.engineReady && this.readerError.length === 0) this.scheduleBootProbe(this.activeSessionId);
          })
          .onErrorReceive((event) => {
            const url: string = event.request.getRequestUrl();
            if (event.request.isMainFrame() || readerAssetPath(url).length > 0) {
              console.error('[HarmonyReader] resource: ' + url + ' ' + event.error.getErrorInfo());
              this.onReaderResourceError(url, event.request.isMainFrame());
            }
          })
          .onHttpErrorReceive((event) => {
            this.onReaderResourceError(event.request.getRequestUrl(), event.request.isMainFrame());
          })
          .onRenderExited((): void => {
            this.failReader('阅读页面意外关闭，请重试。');
          })
          .width('100%').height('100%');
        if (this.readerError.length > 0) {
          Column({ space: 16 }) {
            Text('暂时无法打开书籍').fontSize(19).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
            Text(this.readerError).fontSize(14).fontColor('#7D8177').textAlign(TextAlign.Center).padding({ left: 24, right: 24 });
            Button('重试').fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(16)
              .onClick((): void => { this.retryReader(); });
            Button('返回书架').fontColor(this.themeForeground()).backgroundColor('#E8ECE5').borderRadius(16)
              .onClick((): void => { this.closeReader(); });
          }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor(this.themeBackground());
        } else if (this.readerLoading) {
          Column({ space: 12 }) {
            LoadingProgress().color('#648877').width(34).height(34);
            Text(this.statusText.length > 0 ? this.statusText : '正在打开书籍…').fontSize(14).fontColor('#697A70');
          }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor(this.themeBackground());
        }
        if (this.panel === 'toc') {
          this.tocPanel();
        } else if (this.panel === 'bookmarks') {
          this.bookmarkPanel();
        } else if (this.panel === 'settings') {
          this.readerSettingsPanel();
        }
      }.width('100%').layoutWeight(1).backgroundColor(this.themeBackground());
      Row({ space: 9 }) {
        Button('Aa−').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .borderRadius(14).onClick((): void => { this.changeFont(-1); });
        Text(this.readingPercent.toFixed(0) + '%').fontSize(12).fontColor('#738278').width(38).textAlign(TextAlign.Center);
        Button('‹').fontSize(20).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .width(34).height(34).borderRadius(12).onClick((): void => { this.sendCommand({ type: 'prev' }); });
        Slider({ value: this.readingPercent, min: 0, max: 100, step: 1, style: SliderStyle.OutSet })
          .layoutWeight(1).blockColor('#315D53').trackColor('#D9E1D8').selectedColor('#73957F')
          .onChange((value: number): void => {
            this.readingPercent = value;
            this.sendCommand({ type: 'fraction', fraction: value / 100 });
          });
        Button('›').fontSize(20).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .width(34).height(34).borderRadius(12).onClick((): void => { this.sendCommand({ type: 'next' }); });
        Button('Aa＋').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .borderRadius(14).onClick((): void => { this.changeFont(1); });
        Button('⋯').fontSize(20).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .borderRadius(14).onClick((): void => { this.setReaderPanel('settings'); });
      }.width('100%').padding({ left: 14, right: 14, top: 8, bottom: 16 });
    }
    .width('100%').height('100%').backgroundColor(this.themeBackground());
  }

  @Builder
  private tocPanel() {
    Column() {
      Row() {
        Text('目录').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
          .onClick((): void => { this.panel = ''; });
      }.width('100%').padding({ left: 18, right: 14, top: 12, bottom: 8 });
      if (this.toc.length === 0) {
        Column({ space: 8 }) {
          Text('正在整理目录').fontSize(15).fontColor('#65776D');
          Text('部分 EPUB 未提供目录时，请使用阅读页面翻页。').fontSize(12).fontColor('#8A978F');
        }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
      } else {
        List({ space: 2 }) {
          ForEach(this.visibleToc(), (item: ReaderTocItem, position: number) => {
            ListItem() {
              Text(item.label).fontSize(14).fontColor('#34483E').maxLines(2)
                .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
                .padding({ left: 16 + Math.min(item.level, 4) * 12, right: 14, top: 12, bottom: 12 })
                .onClick((): void => { this.jumpTo(item.href); });
            }
          }, (item: ReaderTocItem, position: number): string => (this.tocPage * 100 + position).toString() + ':' + item.href);
        }.width('100%').layoutWeight(1).divider({ strokeWidth: 1, color: '#E8E9E0', startMargin: 16, endMargin: 16 });
        if (this.toc.length > 100) {
          Row({ space: 12 }) {
            Button('上一页').fontSize(12).enabled(this.tocPage > 0)
              .onClick((): void => { this.tocPage--; });
            Text((this.tocPage + 1).toString() + ' / ' + Math.ceil(this.toc.length / 100).toString())
              .fontSize(12).fontColor('#65776D').layoutWeight(1).textAlign(TextAlign.Center);
            Button('下一页').fontSize(12).enabled((this.tocPage + 1) * 100 < this.toc.length)
              .onClick((): void => { this.tocPage++; });
          }.width('100%').padding(12);
        }
      }
    }.width('88%').height('78%').position({ x: '6%', y: '10%' }).backgroundColor('#FFFEFA')
      .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private bookmarkPanel() {
    Column() {
      Row() {
        Text('书签').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        Button('＋ 添加当前页').fontSize(12).fontColor('#FFFFFF').backgroundColor('#315D53')
          .borderRadius(14).onClick((): void => { this.toggleBookmark(); });
        Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
          .onClick((): void => { this.panel = ''; });
      }.width('100%').padding({ left: 18, right: 12, top: 12, bottom: 8 });
      if (this.bookmarks.length === 0) {
        Column() {
          Text('还没有书签').fontSize(15).fontColor('#65776D');
          Text('阅读到喜欢的段落时，添加书签。').fontSize(12).fontColor('#8A978F').margin({ top: 7 });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else {
        List({ space: 5 }) {
          ForEach(this.bookmarks, (bookmark: Bookmark) => {
            ListItem() {
              Row({ space: 8 }) {
                Column({ space: 5 }) {
                  Text(bookmark.label || '阅读位置').fontSize(14).fontWeight(FontWeight.Medium).fontColor('#34483E')
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                  Text(bookmark.excerpt || Math.round(bookmark.progress * 100).toString() + '%')
                    .fontSize(12).fontColor('#859187').maxLines(2).width('100%');
                }.alignItems(HorizontalAlign.Start).layoutWeight(1)
                  .onClick((): void => { this.jumpToBookmark(bookmark); });
                Button('删除').fontSize(11).fontColor('#856C5C').backgroundColor('#F3EEE6')
                  .borderRadius(12).onClick((): void => { this.removeBookmark(bookmark); });
              }.padding(12).backgroundColor('#F6F5EF').borderRadius(14).width('100%');
            }
          }, (bookmark: Bookmark): string => bookmark.id);
        }.width('100%').layoutWeight(1).padding({ left: 12, right: 12, bottom: 12 });
      }
    }.width('90%').height('72%').position({ x: '5%', y: '12%' }).backgroundColor('#FFFEFA')
      .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private readerSettingsPanel() {
    Column({ space: 14 }) {
      Row() {
        Text('阅读设置').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
          .onClick((): void => { this.panel = ''; });
      }.width('100%');
      Text('字号 · ' + this.settings.fontSize.toString()).fontSize(13).fontColor('#78867D');
      Row({ space: 16 }) {
        Button('−').fontSize(20).fontColor('#315D53').backgroundColor('#E7ECE3').borderRadius(14)
          .layoutWeight(1).onClick((): void => { this.changeFont(-1); });
        Text('Aa').fontSize(this.settings.fontSize).fontColor('#34483E').width(90).textAlign(TextAlign.Center);
        Button('＋').fontSize(20).fontColor('#315D53').backgroundColor('#E7ECE3').borderRadius(14)
          .layoutWeight(1).onClick((): void => { this.changeFont(1); });
      }.width('100%');
      Row({ space: 10 }) {
        Button(this.settings.theme === 'paper' ? '纸白 ✓' : '纸白').fontSize(12).fontColor('#3F5549').backgroundColor('#F2F1E8')
          .borderRadius(14).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'paper', flow: this.settings.flow }); });
        Button(this.settings.theme === 'sepia' ? '暖黄 ✓' : '暖黄').fontSize(12).fontColor('#584838').backgroundColor('#EFE4CF')
          .borderRadius(14).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'sepia', flow: this.settings.flow }); });
        Button(this.settings.theme === 'dark' ? '夜间 ✓' : '夜间').fontSize(12).fontColor('#E4E9E2').backgroundColor('#26332D')
          .borderRadius(14).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'dark', flow: this.settings.flow }); });
      }.width('100%');
      Text('行距 · ' + this.settings.lineHeight.toFixed(1) + ' 倍').fontSize(13).fontColor('#78867D');
      Slider({ value: this.settings.lineHeight, min: 1.2, max: 2.4, step: 0.1, style: SliderStyle.OutSet })
        .blockColor('#315D53').trackColor('#D9E1D8').selectedColor('#73957F')
        .onChange((value: number): void => {
          this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: Math.round(value * 10) / 10, theme: this.settings.theme, flow: this.settings.flow });
        });
      Button(this.settings.flow === 'paginated' ? '当前：分页翻页' : '当前：连续滚动')
        .fontSize(13).fontColor('#315D53').backgroundColor('#E8ECE5').borderRadius(14)
        .width('100%').onClick((): void => { this.toggleFlow(); });
      Button('添加当前页书签').fontSize(13).fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(16)
        .width('100%').onClick((): void => { this.toggleBookmark(); });
    }
    .width('88%').position({ x: '6%', y: '18%' }).padding(20).backgroundColor('#FFFEFA')
    .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private settingsPage() {
    Column() {
      Row() {
        Button('‹').fontSize(27).fontColor('#273A32').backgroundColor('#00000000')
          .onClick((): void => { this.route = 'shelf'; });
        Text('阅读设置').fontSize(24).fontWeight(FontWeight.Bold).fontColor('#273A32').margin({ left: 10 });
      }.width('100%').padding({ left: 12, top: 22, bottom: 18 });
      Column({ space: 20 }) {
        Column({ space: 12 }) {
          Text('字号').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#2D4238');
          Row({ space: 14 }) {
            Button('－').fontSize(18).fontColor('#315D53').backgroundColor('#E7ECE3').borderRadius(14)
              .onClick((): void => { this.changeFont(-1); });
            Text(this.settings.fontSize.toString() + ' pt').fontSize(17).fontColor('#40534A').width(76).textAlign(TextAlign.Center);
            Button('＋').fontSize(18).fontColor('#315D53').backgroundColor('#E7ECE3').borderRadius(14)
              .onClick((): void => { this.changeFont(1); });
            Blank();
            Text('Aa').fontSize(this.settings.fontSize).fontColor('#34483E');
          }.width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 12 }) {
          Text('行距').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#2D4238');
          Slider({ value: this.settings.lineHeight, min: 1.2, max: 2.4, step: 0.1, style: SliderStyle.OutSet })
            .blockColor('#315D53').trackColor('#D9E1D8').selectedColor('#73957F')
            .onChange((value: number): void => {
              this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: Math.round(value * 10) / 10, theme: this.settings.theme, flow: this.settings.flow });
            });
          Text(this.settings.lineHeight.toFixed(1) + ' 倍').fontSize(12).fontColor('#718077');
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 12 }) {
          Text('主题').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#2D4238');
          Row({ space: 10 }) {
            Button(this.settings.theme === 'paper' ? '纸白 ✓' : '纸白').fontColor('#3F5549').backgroundColor('#F2F1E8')
              .borderRadius(15).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'paper', flow: this.settings.flow }); });
            Button(this.settings.theme === 'sepia' ? '暖黄 ✓' : '暖黄').fontColor('#584838').backgroundColor('#EFE4CF')
              .borderRadius(15).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'sepia', flow: this.settings.flow }); });
            Button(this.settings.theme === 'dark' ? '夜间 ✓' : '夜间').fontColor('#E4E9E2').backgroundColor('#26332D')
              .borderRadius(15).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'dark', flow: this.settings.flow }); });
          }.width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 10 }) {
          Text('翻页方式').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#2D4238');
          Button(this.settings.flow === 'paginated' ? '分页翻页  ·  切换为连续滚动' : '连续滚动  ·  切换为分页翻页')
            .fontColor('#315D53').backgroundColor('#E7ECE3').borderRadius(16)
            .width('100%').onClick((): void => { this.toggleFlow(); });
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 8 }) {
          Text('本机离线存储').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#2D4238');
          Text('导入的原书、阅读进度、目录和书签都保存在应用私有目录及本地数据库中。').fontSize(13)
            .lineHeight(22).fontColor('#76847B').width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
      }
      .padding(22).width('100%').alignItems(HorizontalAlign.Start).backgroundColor('#FFFEFA').borderRadius(20);
      Blank();
    }
    .width('100%').height('100%').padding({ left: 18, right: 18, bottom: 18 }).backgroundColor('#F6F4ED');
  }
}
