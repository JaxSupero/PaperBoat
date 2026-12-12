import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { picker, fileIo } from '@kit.CoreFileKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { webview } from '@kit.ArkWeb';
import { Book, Bookmark, Chapter, ReaderSettings, ReadingDay, ReadingStats, ShelfSettings, ShelfGroup, ShelfBookGroup, TxtChapterManifest, TxtManifest, defaultReaderSettings, defaultReadingStats } from '../model/ReaderModels';
import { ReaderAnnotation, ANNOTATION_COLORS } from '../model/AnnotationModels';
import { NotesViewPreferences, NotesFilters, NotesListItem } from '../model/NotesViewModels';
import { defaultNotesViewPreferences, defaultNotesFilters, notesTypeColorKey, toggleNotesTypeColor, toggleNotesTypeColors, toggleNotesViewSort, deriveNotesList } from '../data/NotesLibrary';
import { NotesExportFormat, NotesExportRecord, NotesExportPreferences, defaultNotesExportPreferences, toggleNotesExportSort, notesExportRecords, sortNotesExportRecords, formatNotesExport, notesExportSuffix, notesExportFileName, notesExportLabel } from '../data/NotesExport';
import { NotesListDataSource } from '../data/NotesListDataSource';
import { encodeNotesExport } from '../data/NotesExportEncoding';
import { toggleNotesSelection, selectAllVisibleNotes, retainExistingNotesSelection } from '../data/NotesSelection';
import { NotesBookSummary, NotesBookData } from '../model/GlobalNotesModels';
import { GlobalNotesDataSource } from '../data/GlobalNotesDataSource';
import { LibrarySearchNote, LibrarySearchGroup, LibrarySearchResult } from '../model/LibrarySearchModels';
import { AnnotationPreferences } from '../model/AnnotationPreferences';
import { defaultAnnotationPreferences, normalizeAnnotationPreferences } from '../data/AnnotationDefaults';
import { AnxNotesBookFingerprint, AnxNotesNote, AnxNotesPayload, matchAnxNotesFingerprint, parseAnxNotesJson, serializeAnxNotesJson } from '../data/NoteTransfer';
import { defaultShelfSettings, filterShelf } from '../data/ShelfLibrary';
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

interface ReaderSearchResult {
  label: string;
  excerpt: string;
  cfi: string;
}

interface ReaderSelectionBounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface ReaderSelection {
  selectionId: string;
  location: string;
  text: string;
  chapter: string;
  progress: number;
  bounds: ReaderSelectionBounds;
}

interface PendingNotesImport {
  payload: AnxNotesPayload;
  book: Book;
  sessionId: string;
  match: 'titleAuthor' | 'exactMd5';
}

interface ReaderEvent {
  version?: number;
  type: string;
  bookId?: string;
  sessionId?: string;
  code?: string;
  message?: string;
  recoverable?: boolean;
  open?: boolean;
  index?: number;
  requestId?: string;
  location?: string;
  fraction?: number;
  progress?: number;
  label?: string;
  excerpt?: string;
  text?: string;
  chapter?: string;
  selectionId?: string;
  bounds?: ReaderSelectionBounds;
  annotationId?: string;
  toc?: ReaderTocItem[];
  offset?: number;
  total?: number;
  final?: boolean;
  metadata?: ReaderMetadata;
  sectionCount?: number;
  engine?: string;
  results?: ReaderSearchResult[];
  scanned?: number;
  done?: boolean;
  truncated?: boolean;
  error?: string;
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
  query?: string;
  items?: ReaderAnnotation[];
  reset?: boolean;
  final?: boolean;
  annotation?: ReaderAnnotation;
  annotationId?: string;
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
  @State private shelfBooks: Book[] = [];
  @State private shelfQuery: string = '';
  @State private shelfSettings: ShelfSettings = defaultShelfSettings();
  @State private shelfGroups: ShelfGroup[] = [];
  @State private shelfAssignments: ShelfBookGroup[] = [];
  @State private groupPanel: boolean = false;
  @State private groupBookTarget: Book | null = null;
  @State private groupNameDraft: string = '';
  @State private renamingGroupId: string = '';
  @State private confirmDeleteGroupId: string = '';
  @State private groupBusy: boolean = false;
  @State private shelfPageIndex: number = 0;
  @State private pendingRemoval: Book | null = null;
  @State private removingBook: boolean = false;
  @State private searchQuery: string = '';
  @State private searchedQuery: string = '';
  @State private searchResults: ReaderSearchResult[] = [];
  @State private searchRunning: boolean = false;
  @State private searchTruncated: boolean = false;
  @State private searchStatus: string = '';
  @State private searchPage: number = 0;
  private searchRequestId: string = '';
  private searchDeadlineTimer: number = -1;
  private searchScanned: number = 0;
  private searchTotal: number = -1;
  private searchReceived: number = 0;
  @State private librarySearchDraft: string = '';
  @State private librarySearchQuery: string = '';
  @State private librarySearchResults: LibrarySearchResult = { books: [], noteGroups: [] };
  @State private librarySearchResultId: string = '';
  @State private librarySearchLoading: boolean = false;
  @State private librarySearchError: string = '';
  private librarySearchRequestId: string = '';
  private librarySearchDebounceTimer: number = -1;
  @State private settings: ReaderSettings = defaultReaderSettings();
  @State private readingStats: ReadingStats = defaultReadingStats();
  @State private activeBook: Book | null = null;
  @State private toc: ReaderTocItem[] = [];
  @State private bookmarks: Bookmark[] = [];
  @State private annotations: ReaderAnnotation[] = [];
  @State private notesViewPreferences: NotesViewPreferences = defaultNotesViewPreferences();
  @State private notesFilters: NotesFilters = defaultNotesFilters();
  @State private notesList: NotesListItem[] = [];
  private notesDataSource: NotesListDataSource = new NotesListDataSource();
  @State private globalNotesBooks: NotesBookSummary[] = [];
  private globalNotesDataSource: GlobalNotesDataSource = new GlobalNotesDataSource();
  @State private globalNotesLoading: boolean = false;
  @State private globalNotesError: string = '';
  private globalNotesLoadId: string = '';
  @State private libraryNotesBook: Book | null = null;
  private libraryNotesBookId: string = '';
  private libraryNotesSessionId: string = '';
  private libraryNotesLoadId: string = '';
  @State private libraryAnnotations: ReaderAnnotation[] = [];
  @State private libraryBookmarks: Bookmark[] = [];
  @State private libraryNotesList: NotesListItem[] = [];
  private libraryNotesDataSource: NotesListDataSource = new NotesListDataSource();
  @State private libraryNotesFilters: NotesFilters = defaultNotesFilters();
  @State private libraryNotesFilterOpen: boolean = false;
  @State private libraryNotesLoading: boolean = false;
  @State private libraryNotesError: string = '';
  @State private libraryNotesSaving: boolean = false;
  @State private libraryNotesExporting: boolean = false;
  @State private libraryExportOpen: boolean = false;
  @State private libraryExportSelectedOnly: boolean = false;
  @State private libraryExportCount: number = 0;
  @State private notesExportPreferences: NotesExportPreferences = defaultNotesExportPreferences();
  private libraryExportSnapshot: NotesExportRecord[] = [];
  private notesExportSaveId: string = '';
  private confirmedNotesExportPreferences: NotesExportPreferences = defaultNotesExportPreferences();
  private notesExportSaveSequence: number = 0;
  private confirmedNotesExportSequence: number = 0;
  private libraryNotesOperationId: string = '';
  @State private libraryEditingAnnotation: ReaderAnnotation | null = null;
  @State private libraryAnnotationKind: string = 'highlight';
  @State private libraryAnnotationColor: string = '#66ccff';
  @State private libraryAnnotationNote: string = '';
  @State private libraryPendingRemoval: NotesListItem | null = null;
  @State private librarySelectedNoteIds: string[] = [];
  @State private librarySelectionDeleteConfirm: boolean = false;
  private readerReturnRoute: string = 'shelf';
  private readerStartLocation: string = '';
  private readerOpenId: string = '';
  @State private notesFilterOpen: boolean = false;
  private notesSortSaveId: string = '';
  @State private selectedReaderSelection: ReaderSelection | null = null;
  @State private annotationPreferences: AnnotationPreferences = defaultAnnotationPreferences();
  @State private annotationThoughtOpen: boolean = false;
  @State private annotationListEditing: boolean = false;
  @State private annotationsReady: boolean = false;
  @State private readerOtherOpen: boolean = false;
  @State private settingsSection: string = 'main';
  private annotationPreferencesSaveId: string = '';
  private pendingAutoSelectionId: string = '';
  @State private annotationKind: string = 'highlight';
  @State private annotationColor: string = ANNOTATION_COLORS[0];
  @State private annotationNote: string = '';
  @State private editingAnnotation: ReaderAnnotation | null = null;
  @State private pendingAnnotationRemoval: ReaderAnnotation | null = null;
  @State private annotationsLoading: boolean = false;
  @State private annotationsInitializing: boolean = false;
  @State private pendingNotesImport: PendingNotesImport | null = null;
  @State private notesImporting: boolean = false;
  private annotationOperationId: string = '';
  private annotationLoadId: string = '';
  private notesPickerId: string = '';
  @State private panel: string = '';
  @State private isLoading: boolean = true;
  @State private importingBooks: boolean = false;
  @State private importCancelRequested: boolean = false;
  @State private readerLoading: boolean = false;
  @State private readerError: string = '';
  @State private imagePreviewOpen: boolean = false;
  private closingImagePreview: boolean = false;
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
    this.invalidateNotesNavigation();
    this.resetAnnotationState();
    this.clearBootProbe();
    this.clearReaderDeadline();
    this.cancelSearch();
    readerRuntime.stopReading();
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
      this.shelfSettings = await this.store.loadShelfSettings();
      try {
        this.notesViewPreferences = await this.store.loadNotesViewPreferences();
      } catch (error) {
        this.showNotice('笔记排序偏好暂未载入：' + this.errorText(error));
      }
      try {
        this.notesExportPreferences = await this.store.loadNotesExportPreferences();
        this.confirmedNotesExportPreferences = this.notesExportPreferences;
      } catch (error) {
        this.showNotice('笔记导出偏好暂未载入：' + this.errorText(error));
      }
      try {
        this.annotationPreferences = await this.store.loadAnnotationPreferences();
      } catch (error) {
        this.showNotice('批注默认偏好暂未载入：' + this.errorText(error));
      }
      await this.reloadBooks();
    } catch (error) {
      this.showNotice(this.errorText(error));
    } finally {
      this.isLoading = false;
    }
  }

  private async reloadBooks(): Promise<void> {
    this.books = await this.store.listBooks();
    this.shelfGroups = await this.store.listShelfGroups();
    this.shelfAssignments = await this.store.listShelfBookGroups();
    this.refreshShelf();
  }

  private refreshShelf(): void {
    const selected: string = this.shelfSettings.group;
    if (selected !== 'all' && selected !== 'ungrouped' && !this.shelfGroups.some((group: ShelfGroup): boolean => group.id === selected)) {
      this.shelfSettings = { sort: this.shelfSettings.sort, format: this.shelfSettings.format,
        status: this.shelfSettings.status, group: 'all' };
    }
    this.shelfBooks = filterShelf(this.books, this.shelfQuery, this.shelfSettings, this.shelfAssignments);
    this.shelfPageIndex = 0;
  }

  private visibleShelf(): Book[] {
    return this.shelfBooks.slice(this.shelfPageIndex * 50, (this.shelfPageIndex + 1) * 50);
  }

  private changeShelfQuery(value: string): void {
    this.shelfQuery = value.substring(0, 100);
    this.refreshShelf();
  }

  private async updateShelf(sort: string, format: string, status: string, group: string = this.shelfSettings.group): Promise<void> {
    this.shelfSettings = { sort: sort, format: format, status: status, group: group };
    this.refreshShelf();
    try {
      await this.store.saveShelfSettings(this.shelfSettings);
    } catch (error) {
      this.showNotice('书架偏好保存失败：' + this.errorText(error));
    }
  }

  private cycleShelfSort(): void {
    const current: string = this.shelfSettings.sort;
    const next: string = current === 'recent' ? 'imported' : current === 'imported' ? 'title' : current === 'title' ? 'progress' : 'recent';
    void this.updateShelf(next, this.shelfSettings.format, this.shelfSettings.status);
  }

  private cycleShelfStatus(): void {
    const current: string = this.shelfSettings.status;
    const next: string = current === 'all' ? 'unread' : current === 'unread' ? 'reading' : current === 'reading' ? 'finished' : 'all';
    void this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, next);
  }

  private shelfSortLabel(): string {
    if (this.shelfSettings.sort === 'imported') return '最新导入 ↓';
    if (this.shelfSettings.sort === 'title') return '书名顺序 ↓';
    if (this.shelfSettings.sort === 'progress') return '阅读进度 ↓';
    return '最近阅读 ↓';
  }

  private shelfStatusLabel(): string {
    if (this.shelfSettings.status === 'unread') return '未读';
    if (this.shelfSettings.status === 'reading') return '在读';
    if (this.shelfSettings.status === 'finished') return '已读完';
    return '全部进度';
  }

  private shelfGroupLabel(): string {
    if (this.shelfSettings.group === 'ungrouped') return '未分组';
    if (this.shelfSettings.group === 'all') return '全部分组';
    const group: ShelfGroup | undefined = this.shelfGroups.find((item: ShelfGroup): boolean => item.id === this.shelfSettings.group);
    return group === undefined ? '全部分组' : group.name;
  }

  private groupNameForBook(bookId: string): string {
    const assignment: ShelfBookGroup | undefined = this.shelfAssignments.find((item: ShelfBookGroup): boolean => item.bookId === bookId);
    if (assignment === undefined) return '未分组';
    const group: ShelfGroup | undefined = this.shelfGroups.find((item: ShelfGroup): boolean => item.id === assignment.groupId);
    return group === undefined ? '未分组' : group.name;
  }

  private openGroupPanel(): void {
    if (this.route !== 'shelf' || this.isLoading || this.importingBooks || this.pendingRemoval !== null || this.removingBook || this.groupBusy) return;
    this.groupBookTarget = null;
    this.groupNameDraft = '';
    this.renamingGroupId = '';
    this.confirmDeleteGroupId = '';
    this.groupPanel = true;
  }

  private openBookGroup(book: Book): void {
    if (this.route !== 'shelf' || this.isLoading || this.importingBooks || this.pendingRemoval !== null || this.removingBook || this.groupBusy) return;
    this.groupBookTarget = book;
    this.groupNameDraft = '';
    this.renamingGroupId = '';
    this.confirmDeleteGroupId = '';
    this.groupPanel = true;
  }

  private closeGroupPanel(): void {
    if (this.groupBusy) return;
    this.groupPanel = false;
    this.groupBookTarget = null;
    this.groupNameDraft = '';
    this.renamingGroupId = '';
    this.confirmDeleteGroupId = '';
  }

  private async chooseShelfGroup(groupId: string): Promise<void> {
    const target: Book | null = this.groupBookTarget;
    if (this.groupBusy) return;
    this.groupBusy = true;
    try {
      if (target === null) {
        await this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, groupId);
      } else {
        await this.store.setBookShelfGroup(target.id, groupId === 'ungrouped' ? '' : groupId);
        await this.reloadBooks();
        this.showNotice(groupId === 'ungrouped' ? '已将《' + target.title + '》移出分组' :
          '已将《' + target.title + '》移入“' + this.groupNameForBook(target.id) + '”');
      }
      this.groupPanel = false;
      this.groupBookTarget = null;
    } catch (error) {
      this.showNotice('书籍分组保存失败：' + this.errorText(error));
    } finally {
      this.groupBusy = false;
    }
  }

  private async createShelfGroup(): Promise<void> {
    if (this.groupBusy) return;
    const target: Book | null = this.groupBookTarget;
    this.groupBusy = true;
    let created: ShelfGroup | null = null;
    try {
      created = await this.store.createShelfGroup(this.groupNameDraft);
      this.groupNameDraft = '';
      // 创建与归组分别提交；即使归组失败，也展示已成功创建的分组以便重试。
      await this.reloadBooks();
      if (target === null) {
        await this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, created.id);
        this.showNotice('已创建分组“' + created.name + '”');
      } else {
        await this.store.setBookShelfGroup(target.id, created.id);
        await this.reloadBooks();
        this.showNotice('已创建分组并将《' + target.title + '》移入“' + created.name + '”');
        this.groupPanel = false;
        this.groupBookTarget = null;
      }
    } catch (error) {
      this.showNotice(created === null ? '创建分组失败：' + this.errorText(error) :
        '分组“' + created.name + '”已创建，' + (target === null ? '书架刷新失败' : '书籍归组未完成，请在列表中重试') + '：' + this.errorText(error));
    } finally {
      this.groupBusy = false;
    }
  }

  private async renameShelfGroup(group: ShelfGroup): Promise<void> {
    if (this.groupBusy) return;
    this.groupBusy = true;
    try {
      await this.store.renameShelfGroup(group.id, this.groupNameDraft);
      await this.reloadBooks();
      this.groupNameDraft = '';
      this.renamingGroupId = '';
      this.showNotice('分组名称已更新');
    } catch (error) {
      this.showNotice('修改分组失败：' + this.errorText(error));
    } finally {
      this.groupBusy = false;
    }
  }

  private async deleteShelfGroup(group: ShelfGroup): Promise<void> {
    if (this.groupBusy) return;
    if (this.confirmDeleteGroupId !== group.id) {
      this.confirmDeleteGroupId = group.id;
      return;
    }
    const wasSelected: boolean = this.shelfSettings.group === group.id;
    this.groupBusy = true;
    try {
      await this.store.deleteShelfGroup(group.id);
      await this.reloadBooks();
      if (wasSelected) {
        await this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, 'all');
      }
      this.confirmDeleteGroupId = '';
      this.showNotice('分组已删除，书籍仍保留在书架');
    } catch (error) {
      this.showNotice('删除分组失败：' + this.errorText(error));
    } finally {
      this.groupBusy = false;
    }
  }

  private openShelf(): void {
    if (!this.canChangeHomePage()) return;
    this.invalidateNotesNavigation();
    this.route = 'shelf';
  }

  private showNotice(message: string): void {
    this.noticeText = message.substring(0, 600);
  }

  private canChangeHomePage(): boolean {
    return this.route !== 'reader' && !this.closingReader && this.pendingRemoval === null && !this.removingBook && !this.isLoading &&
      !this.importingBooks && !this.groupBusy && !this.groupPanel && !this.libraryNotesSaving && !this.libraryNotesExporting;
  }

  private invalidateNotesNavigation(): void {
    this.cancelLibrarySearch();
    this.readerOpenId = '';
    this.globalNotesLoadId = '';
    this.libraryNotesLoadId = '';
    this.libraryNotesSessionId = '';
    this.notesExportSaveId = '';
    this.notesExportPreferences = this.confirmedNotesExportPreferences;
    this.libraryNotesOperationId = '';
    this.libraryNotesFilterOpen = false;
    this.libraryEditingAnnotation = null;
    this.libraryPendingRemoval = null;
    this.librarySelectedNoteIds = [];
    this.librarySelectionDeleteConfirm = false;
    this.libraryNotesSaving = false;
    this.libraryNotesExporting = false;
    this.libraryExportOpen = false;
    this.libraryExportSnapshot = [];
    this.libraryExportCount = 0;
  }

  private async openGlobalNotes(): Promise<void> {
    if (!this.canChangeHomePage()) return;
    this.invalidateNotesNavigation();
    this.route = 'notes';
    await this.reloadGlobalNotes();
  }

  private async reloadGlobalNotes(): Promise<void> {
    if (this.route !== 'notes') return;
    const loadId: string = util.generateRandomUUID(false);
    this.globalNotesLoadId = loadId;
    this.globalNotesLoading = true;
    this.globalNotesError = '';
    try {
      const items: NotesBookSummary[] = await this.store.listNotesBooks();
      if (this.route !== 'notes' || this.globalNotesLoadId !== loadId) return;
      this.globalNotesBooks = items;
      this.globalNotesDataSource.replace(items);
    } catch (error) {
      if (this.route === 'notes' && this.globalNotesLoadId === loadId) this.globalNotesError = '笔记暂未载入：' + this.errorText(error);
    } finally {
      if (this.globalNotesLoadId === loadId) this.globalNotesLoading = false;
    }
  }

  private totalLibraryNotes(): number {
    let count: number = 0;
    for (const item of this.globalNotesBooks) count += item.numberOfNotes;
    return count;
  }

  private isLibraryNotesSession(bookId: string, sessionId: string): boolean {
    return this.route === 'bookNotes' && this.libraryNotesBookId === bookId &&
      sessionId.length > 0 && this.libraryNotesSessionId === sessionId;
  }

  private async openLibraryNotes(bookId: string): Promise<void> {
    if (!this.canChangeHomePage() || !this.globalNotesBooks.some((item: NotesBookSummary): boolean => item.book.id === bookId)) return;
    this.invalidateNotesNavigation();
    this.libraryNotesBookId = bookId;
    this.libraryNotesSessionId = util.generateRandomUUID(false);
    this.libraryNotesBook = null;
    this.libraryAnnotations = [];
    this.libraryBookmarks = [];
    this.libraryNotesList = [];
    this.libraryNotesDataSource.replace([]);
    this.libraryNotesFilters = defaultNotesFilters();
    this.route = 'bookNotes';
    await this.reloadLibraryNotes();
  }

  private async reloadLibraryNotes(): Promise<void> {
    const bookId: string = this.libraryNotesBookId;
    const sessionId: string = this.libraryNotesSessionId;
    if (!this.isLibraryNotesSession(bookId, sessionId) || this.libraryNotesSaving || this.libraryNotesExporting || this.libraryExportOpen) return;
    this.librarySelectionDeleteConfirm = false;
    const loadId: string = util.generateRandomUUID(false);
    this.libraryNotesLoadId = loadId;
    this.libraryNotesLoading = true;
    this.libraryNotesError = '';
    try {
      const data: NotesBookData = await this.store.loadNotesBook(bookId);
      if (!this.isLibraryNotesSession(bookId, sessionId) || this.libraryNotesLoadId !== loadId) return;
      this.libraryNotesBook = data.book;
      this.libraryAnnotations = data.annotations;
      this.libraryBookmarks = data.bookmarks;
      this.refreshLibraryNotesView();
    } catch (error) {
      if (this.isLibraryNotesSession(bookId, sessionId) && this.libraryNotesLoadId === loadId) this.libraryNotesError = '本书笔记暂未载入：' + this.errorText(error);
    } finally {
      if (this.isLibraryNotesSession(bookId, sessionId) && this.libraryNotesLoadId === loadId) this.libraryNotesLoading = false;
    }
  }

  private refreshLibraryNotesView(): void {
    const book: Book | null = this.libraryNotesBook;
    this.libraryNotesList = book === null ? [] : deriveNotesList(this.libraryAnnotations, this.libraryBookmarks,
      book.id, this.libraryNotesFilters, this.notesViewPreferences);
    const existingIds: string[] = [];
    for (const item of this.libraryAnnotations) {
      if (item.bookId === this.libraryNotesBookId) existingIds.push('annotation:' + item.id);
    }
    for (const item of this.libraryBookmarks) {
      if (item.bookId === this.libraryNotesBookId) existingIds.push('bookmark:' + item.id);
    }
    const retained: string[] = retainExistingNotesSelection(this.librarySelectedNoteIds, existingIds);
    if (retained.length !== this.librarySelectedNoteIds.length) this.librarySelectionDeleteConfirm = false;
    this.librarySelectedNoteIds = retained;
    this.libraryNotesDataSource.replace(this.libraryNotesList);
  }

  private isSelectingLibraryNotes(): boolean {
    return this.librarySelectedNoteIds.length > 0;
  }

  private libraryNotesActionReady(allowSelection: boolean = false): boolean {
    return !this.closingReader && this.isLibraryNotesSession(this.libraryNotesBookId, this.libraryNotesSessionId) && this.libraryNotesBook !== null &&
      !this.libraryNotesLoading && !this.libraryNotesSaving && !this.libraryNotesExporting && !this.libraryExportOpen && this.libraryNotesError.length === 0 &&
      (allowSelection || !this.isSelectingLibraryNotes());
  }

  private isLibraryNoteSelected(item: NotesListItem): boolean {
    return this.librarySelectedNoteIds.includes(item.key);
  }

  private toggleLibraryNoteSelection(item: NotesListItem): void {
    if (!this.libraryNotesActionReady(true) || this.libraryEditingAnnotation !== null || this.libraryPendingRemoval !== null ||
      item.bookId !== this.libraryNotesBookId) return;
    const current: NotesListItem | undefined = this.libraryNotesList.find((value: NotesListItem): boolean => value.key === item.key);
    if (current === undefined) return;
    this.librarySelectedNoteIds = toggleNotesSelection(this.librarySelectedNoteIds, current);
    this.librarySelectionDeleteConfirm = false;
    this.libraryNotesDataSource.replace(this.libraryNotesList);
  }

  private selectAllVisibleLibraryNotes(): void {
    if (!this.libraryNotesActionReady(true) || !this.isSelectingLibraryNotes()) return;
    this.librarySelectedNoteIds = selectAllVisibleNotes(this.librarySelectedNoteIds, this.libraryNotesList);
    this.librarySelectionDeleteConfirm = false;
    this.libraryNotesDataSource.replace(this.libraryNotesList);
  }

  private clearLibraryNoteSelection(): void {
    if (this.libraryNotesSaving || this.libraryNotesExporting) return;
    this.librarySelectedNoteIds = [];
    this.librarySelectionDeleteConfirm = false;
    this.libraryNotesDataSource.replace(this.libraryNotesList);
  }

  private selectedLibraryNotes(): NotesListItem[] {
    const book: Book | null = this.libraryNotesBook;
    if (book === null) return [];
    const all: NotesListItem[] = deriveNotesList(this.libraryAnnotations, this.libraryBookmarks, book.id,
      defaultNotesFilters(), this.notesViewPreferences);
    return all.filter((item: NotesListItem): boolean => this.librarySelectedNoteIds.includes(item.key));
  }

  private openLibraryNotesExport(selectedOnly: boolean = false): void {
    const book: Book | null = this.libraryNotesBook;
    if (book === null || !this.libraryNotesActionReady(true) || this.libraryEditingAnnotation !== null ||
      this.libraryPendingRemoval !== null || (selectedOnly && !this.isSelectingLibraryNotes())) return;
    const items: NotesListItem[] = selectedOnly ? this.selectedLibraryNotes() :
      deriveNotesList(this.libraryAnnotations, this.libraryBookmarks, book.id, defaultNotesFilters(), defaultNotesViewPreferences());
    const records: NotesExportRecord[] = notesExportRecords(items);
    // The list has a display fallback for empty bookmark excerpts. Export the stored content, not that label fallback.
    for (let index: number = 0; index < items.length; index++) {
      if (items[index].kind === 'bookmark') {
        const source: Bookmark | undefined = this.libraryBookmarks.find((item: Bookmark): boolean => item.id === items[index].id);
        if (source !== undefined) records[index].content = source.excerpt;
      }
    }
    if (records.length === 0) return;
    this.notesExportPreferences = this.confirmedNotesExportPreferences;
    this.libraryExportSnapshot = records;
    this.libraryExportCount = records.length;
    this.libraryExportSelectedOnly = selectedOnly;
    this.librarySelectionDeleteConfirm = false;
    this.libraryNotesFilterOpen = false;
    this.libraryExportOpen = true;
  }

  private closeLibraryNotesExport(): void {
    if (this.libraryNotesExporting) return;
    this.notesExportSaveId = '';
    this.notesExportPreferences = this.confirmedNotesExportPreferences;
    this.libraryExportOpen = false;
    this.libraryExportSnapshot = [];
    this.libraryExportCount = 0;
  }

  private async changeNotesExportPreferences(field: string = '', mergeChapters: boolean = this.notesExportPreferences.mergeChapters): Promise<void> {
    if (!this.libraryExportOpen || this.libraryNotesExporting) return;
    const previous: NotesExportPreferences = this.notesExportPreferences;
    const next: NotesExportPreferences = field.length > 0 ? toggleNotesExportSort(previous, field) :
      { sortField: previous.sortField, sortDirection: previous.sortDirection, mergeChapters: mergeChapters };
    const saveId: string = util.generateRandomUUID(false);
    const bookId: string = this.libraryNotesBookId;
    const sessionId: string = this.libraryNotesSessionId;
    const sequence: number = ++this.notesExportSaveSequence;
    this.notesExportSaveId = saveId;
    this.notesExportPreferences = next;
    try {
      await this.store.saveNotesExportPreferences(next);
      if (sequence > this.confirmedNotesExportSequence) {
        this.confirmedNotesExportSequence = sequence;
        this.confirmedNotesExportPreferences = next;
        if (sequence === this.notesExportSaveSequence && this.notesExportSaveId.length === 0 && this.libraryExportOpen) {
          this.notesExportPreferences = next;
        }
      }
    } catch (error) {
      if (this.notesExportSaveId === saveId && this.libraryExportOpen && this.isLibraryNotesSession(bookId, sessionId)) {
        this.notesExportPreferences = this.confirmedNotesExportPreferences;
        this.showNotice('导出偏好保存失败：' + this.errorText(error));
      }
    }
  }

  private async exportLibraryNotes(format: NotesExportFormat): Promise<void> {
    const book: Book | null = this.libraryNotesBook;
    const bookId: string = this.libraryNotesBookId;
    const sessionId: string = this.libraryNotesSessionId;
    if (book === null || !this.libraryExportOpen || this.libraryNotesExporting || this.libraryNotesSaving ||
      !this.isLibraryNotesSession(bookId, sessionId) || this.libraryExportSnapshot.length === 0 ||
      (format !== 'copy' && this.context === null)) return;
    const operationId: string = util.generateRandomUUID(false);
    const records: NotesExportRecord[] = sortNotesExportRecords(this.libraryExportSnapshot,
      this.notesExportPreferences.sortField, this.notesExportPreferences.sortDirection);
    const merge: boolean = this.notesExportPreferences.sortField === 'cfi' && this.notesExportPreferences.mergeChapters;
    this.libraryNotesOperationId = operationId;
    this.libraryNotesExporting = true;
    let opened: boolean = false;
    try {
      const exportBook: Book = format === 'json' ? await this.store.getBookWithFingerprint(bookId) : book;
      if (this.libraryNotesOperationId !== operationId || !this.isLibraryNotesSession(bookId, sessionId)) return;
      const raw: string = formatNotesExport(format, exportBook, records, merge);
      if (format === 'copy') {
        const data: pasteboard.PasteData = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, raw);
        const property: pasteboard.PasteDataProperty = data.getProperty();
        property.shareOption = pasteboard.ShareOption.LOCALDEVICE;
        data.setProperty(property);
        await pasteboard.getSystemPasteboard().setData(data);
      } else {
        // Preflight encoding before the picker can create or truncate any user file.
        const bytes: Uint8Array = encodeNotesExport(raw, format === 'csv');
        const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context!);
        const output: string[] = await documentPicker.save({
          newFileNames: [notesExportFileName(book, format)],
          fileSuffixChoices: [notesExportLabel(format) + '|' + notesExportSuffix(format)], autoCreateEmptyFile: false
        });
        if (output.length === 0 || this.libraryNotesOperationId !== operationId || !this.isLibraryNotesSession(bookId, sessionId)) return;
        const target: fileIo.File = await fileIo.open(output[0], fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
        opened = true;
        try {
          let written: number = 0;
          while (written < bytes.length) {
            const remaining: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset + written, bytes.byteOffset + bytes.length);
            const count: number = await fileIo.write(target.fd, remaining);
            if (!Number.isInteger(count) || count <= 0 || count > remaining.byteLength) throw new Error('笔记文件未写完整');
            written += count;
          }
        } finally {
          await fileIo.close(target);
        }
      }
      if (this.libraryNotesOperationId === operationId && this.isLibraryNotesSession(bookId, sessionId)) {
        this.getUIContext().getPromptAction().showToast({ message: (format === 'copy' ? '已复制 ' : '已导出 ') + records.length.toString() + ' 条笔记', duration: 2000 });
        this.libraryExportOpen = false;
        this.libraryExportSnapshot = [];
        this.libraryExportCount = 0;
      }
    } catch (error) {
      if (this.libraryNotesOperationId === operationId && this.isLibraryNotesSession(bookId, sessionId)) {
        this.showNotice('导出笔记失败' + (opened ? '，目标文件可能不完整，请重试' : '') + '：' + this.errorText(error));
      }
    } finally {
      if (this.libraryNotesOperationId === operationId) {
        this.libraryNotesOperationId = '';
        this.libraryNotesExporting = false;
      }
    }
  }

  private async removeSelectedLibraryNotes(): Promise<void> {
    if (!this.libraryNotesActionReady(true) || !this.isSelectingLibraryNotes()) return;
    if (!this.librarySelectionDeleteConfirm) {
      this.librarySelectionDeleteConfirm = true;
      return;
    }
    const items: NotesListItem[] = this.selectedLibraryNotes();
    if (items.length === 0) {
      this.clearLibraryNoteSelection();
      return;
    }
    const bookId: string = this.libraryNotesBookId;
    const sessionId: string = this.libraryNotesSessionId;
    const operationId: string = util.generateRandomUUID(false);
    this.librarySelectionDeleteConfirm = false;
    this.libraryNotesOperationId = operationId;
    this.libraryNotesSaving = true;
    let removed: number = 0;
    try {
      // The two v4 stores have separate IDs. Keep each successful hard deletion
      // visible immediately; later failures retain the unprocessed selection.
      for (const item of items) {
        if (this.libraryNotesOperationId !== operationId || !this.isLibraryNotesSession(bookId, sessionId)) return;
        if (item.kind === 'bookmark') await this.store.removeBookmark(item.id);
        else await this.store.removeAnnotations([item.id]);
        removed++;
        if (this.libraryNotesOperationId !== operationId || !this.isLibraryNotesSession(bookId, sessionId)) return;
        if (item.kind === 'bookmark') {
          this.libraryBookmarks = this.libraryBookmarks.filter((value: Bookmark): boolean => value.id !== item.id);
        } else {
          this.libraryAnnotations = this.libraryAnnotations.filter((value: ReaderAnnotation): boolean => value.id !== item.id);
        }
        this.librarySelectedNoteIds = this.librarySelectedNoteIds.filter((id: string): boolean => id !== item.key);
        this.refreshLibraryNotesView();
      }
    } catch (error) {
      if (this.libraryNotesOperationId === operationId && this.isLibraryNotesSession(bookId, sessionId)) {
        this.showNotice(removed > 0 ? '部分笔记已删除，其余选择已保留，请重试：' + this.errorText(error) :
          '删除笔记失败，选择已保留：' + this.errorText(error));
      }
    } finally {
      if (this.libraryNotesOperationId === operationId) {
        this.libraryNotesOperationId = '';
        this.libraryNotesSaving = false;
      }
    }
  }

  private async jumpFromLibraryNotes(item: NotesListItem): Promise<void> {
    const book: Book | null = this.libraryNotesBook;
    if (!this.libraryNotesActionReady(true) || book === null) return;
    if (this.isSelectingLibraryNotes()) {
      this.toggleLibraryNoteSelection(item);
      return;
    }
    const current: NotesListItem | undefined = this.libraryNotesList.find((value: NotesListItem): boolean =>
      value.key === item.key && value.bookId === book.id);
    if (current === undefined) return;
    await this.openBook(book, current.location, 'bookNotes');
  }

  private editLibraryAnnotation(item: NotesListItem): void {
    if (!this.libraryNotesActionReady() || item.kind === 'bookmark' || item.bookId !== this.libraryNotesBookId) return;
    const current: ReaderAnnotation | undefined = this.libraryAnnotations.find((value: ReaderAnnotation): boolean => value.id === item.id);
    if (current === undefined) return;
    this.libraryEditingAnnotation = current;
    this.libraryAnnotationKind = current.kind;
    this.libraryAnnotationColor = current.color;
    this.libraryAnnotationNote = current.note;
  }

  private closeLibraryAnnotationEditor(): void {
    this.libraryEditingAnnotation = null;
    this.libraryAnnotationNote = '';
  }

  private async saveLibraryAnnotation(): Promise<void> {
    const editing: ReaderAnnotation | null = this.libraryEditingAnnotation;
    if (!this.libraryNotesActionReady() || editing === null || editing.bookId !== this.libraryNotesBookId) return;
    const bookId: string = editing.bookId;
    const sessionId: string = this.libraryNotesSessionId;
    const operationId: string = util.generateRandomUUID(false);
    const input: ReaderAnnotation = {
      id: editing.id, bookId: editing.bookId, location: editing.location, text: editing.text, chapter: editing.chapter,
      kind: this.libraryAnnotationKind, color: this.libraryAnnotationColor, note: this.libraryAnnotationNote.substring(0, 10000),
      createdAt: editing.createdAt, updatedAt: Date.now(), progress: editing.progress
    };
    this.libraryNotesOperationId = operationId;
    this.libraryNotesSaving = true;
    try {
      const saved: ReaderAnnotation = await this.store.saveAnnotation(input);
      if (!this.isLibraryNotesSession(bookId, sessionId)) return;
      this.libraryAnnotations = this.libraryAnnotations.map((item: ReaderAnnotation): ReaderAnnotation => item.id === saved.id ? saved : item);
      this.refreshLibraryNotesView();
      if (this.libraryEditingAnnotation?.id === editing.id) {
        if (this.libraryAnnotationKind === input.kind && this.libraryAnnotationColor === input.color && this.libraryAnnotationNote === input.note) {
          this.closeLibraryAnnotationEditor();
        } else {
          this.libraryEditingAnnotation = saved;
        }
      }
    } catch (error) {
      if (this.libraryNotesOperationId === operationId && this.isLibraryNotesSession(bookId, sessionId)) {
        this.showNotice('批注保存失败：' + this.errorText(error));
      }
    } finally {
      if (this.libraryNotesOperationId === operationId) {
        this.libraryNotesOperationId = '';
        this.libraryNotesSaving = false;
      }
    }
  }

  private requestLibraryNoteRemoval(item: NotesListItem): void {
    if (!this.libraryNotesActionReady() || item.bookId !== this.libraryNotesBookId) return;
    const current: NotesListItem | undefined = this.libraryNotesList.find((value: NotesListItem): boolean => value.key === item.key);
    if (current !== undefined) this.libraryPendingRemoval = current;
  }

  private async confirmLibraryNoteRemoval(): Promise<void> {
    const item: NotesListItem | null = this.libraryPendingRemoval;
    if (!this.libraryNotesActionReady() || item === null || item.bookId !== this.libraryNotesBookId) return;
    const bookId: string = item.bookId;
    const sessionId: string = this.libraryNotesSessionId;
    const operationId: string = util.generateRandomUUID(false);
    this.libraryNotesOperationId = operationId;
    this.libraryNotesSaving = true;
    try {
      if (item.kind === 'bookmark') await this.store.removeBookmark(item.id);
      else await this.store.removeAnnotations([item.id]);
      if (!this.isLibraryNotesSession(bookId, sessionId)) return;
      if (item.kind === 'bookmark') this.libraryBookmarks = this.libraryBookmarks.filter((value: Bookmark): boolean => value.id !== item.id);
      else this.libraryAnnotations = this.libraryAnnotations.filter((value: ReaderAnnotation): boolean => value.id !== item.id);
      if (this.libraryEditingAnnotation?.id === item.id) this.closeLibraryAnnotationEditor();
      this.libraryPendingRemoval = null;
      this.refreshLibraryNotesView();
    } catch (error) {
      if (this.isLibraryNotesSession(bookId, sessionId) && this.libraryPendingRemoval?.key === item.key) this.showNotice('删除笔记失败：' + this.errorText(error));
    } finally {
      if (this.libraryNotesOperationId === operationId) {
        this.libraryNotesOperationId = '';
        this.libraryNotesSaving = false;
      }
    }
  }

  private cancelLibrarySearch(): void {
    if (this.librarySearchDebounceTimer >= 0) clearTimeout(this.librarySearchDebounceTimer);
    this.librarySearchDebounceTimer = -1;
    this.librarySearchRequestId = '';
    this.librarySearchLoading = false;
  }

  private openLibrarySearch(): void {
    if (this.route !== 'shelf' || !this.canChangeHomePage()) return;
    this.invalidateNotesNavigation();
    this.librarySearchDraft = '';
    this.librarySearchQuery = '';
    this.librarySearchResults = { books: [], noteGroups: [] };
    this.librarySearchError = '';
    this.route = 'librarySearch';
  }

  private changeLibrarySearchDraft(value: string): void {
    if (this.route !== 'librarySearch' || this.closingReader) return;
    this.cancelLibrarySearch();
    this.readerOpenId = '';
    // Local resource protection: the fixed upstream search input has no length limit.
    this.librarySearchDraft = value.substring(0, 256);
    this.librarySearchQuery = '';
    this.librarySearchResults = { books: [], noteGroups: [] };
    this.librarySearchError = '';
    if (this.librarySearchDraft.trim().length === 0) return;
    this.librarySearchLoading = true;
    this.librarySearchDebounceTimer = setTimeout((): void => {
      this.librarySearchDebounceTimer = -1;
      void this.startLibrarySearch();
    }, 300);
  }

  private async startLibrarySearch(): Promise<void> {
    if (this.route !== 'librarySearch' || !this.canChangeHomePage()) return;
    this.cancelLibrarySearch();
    this.readerOpenId = '';
    const query: string = this.librarySearchDraft.substring(0, 256).trim();
    this.librarySearchQuery = query;
    this.librarySearchResults = { books: [], noteGroups: [] };
    this.librarySearchError = '';
    if (query.length === 0) return;
    const requestId: string = util.generateRandomUUID(false);
    this.librarySearchRequestId = requestId;
    this.librarySearchLoading = true;
    try {
      const result: LibrarySearchResult = await this.store.searchLibrary(query);
      if (this.route !== 'librarySearch' || this.librarySearchRequestId !== requestId) return;
      this.librarySearchResultId = requestId;
      this.librarySearchResults = result;
    } catch (error) {
      if (this.route === 'librarySearch' && this.librarySearchRequestId === requestId) {
        this.librarySearchError = '搜索失败：' + this.errorText(error);
      }
    } finally {
      if (this.librarySearchRequestId === requestId) {
        this.librarySearchLoading = false;
        this.librarySearchRequestId = '';
      }
    }
  }

  private librarySearchActionReady(): boolean {
    return this.route === 'librarySearch' && this.canChangeHomePage() && !this.librarySearchLoading &&
      this.librarySearchError.length === 0 && this.librarySearchQuery.length > 0;
  }

  private async openLibrarySearchBook(book: Book): Promise<void> {
    if (!this.librarySearchActionReady()) return;
    const current: Book | undefined = this.librarySearchResults.books.find((item: Book): boolean => item.id === book.id);
    if (current !== undefined) await this.openBook(current, '', 'librarySearch');
  }

  private async jumpToLibrarySearchNote(group: LibrarySearchGroup, note: LibrarySearchNote): Promise<void> {
    if (!this.librarySearchActionReady()) return;
    const currentGroup: LibrarySearchGroup | undefined = this.librarySearchResults.noteGroups.find(
      (item: LibrarySearchGroup): boolean => item.book.id === group.book.id);
    if (currentGroup === undefined || note.bookId !== currentGroup.book.id) return;
    const currentNote: LibrarySearchNote | undefined = currentGroup.notes.find(
      (item: LibrarySearchNote): boolean => item.id === note.id && item.kind === note.kind);
    if (currentNote !== undefined) await this.openBook(currentGroup.book, currentNote.location, 'librarySearch');
  }

  private async openSettings(): Promise<void> {
    if (!this.canChangeHomePage()) return;
    this.invalidateNotesNavigation();
    this.route = 'settings';
    try {
      await readerRuntime.flush();
      this.readingStats = await this.store.loadReadingStats();
    } catch (error) {
      this.showNotice('阅读统计暂不可用：' + this.errorText(error));
    }
  }

  private formatReadingTime(totalSeconds: number): string {
    const safe: number = Number.isFinite(totalSeconds) ? Math.max(0, Math.floor(totalSeconds)) : 0;
    const hours: number = Math.floor(safe / 3600);
    const minutes: number = Math.floor((safe % 3600) / 60);
    if (hours > 0) return hours.toString() + ' 小时 ' + minutes.toString() + ' 分钟';
    if (minutes > 0) return minutes.toString() + ' 分钟';
    return safe.toString() + ' 秒';
  }

  private errorText(error: Error | string): string {
    return error instanceof Error ? error.message : String(error);
  }

  private async pickAndImport(): Promise<void> {
    if (this.context === null || this.isLoading || this.pendingRemoval !== null || this.removingBook || this.groupBusy || this.groupPanel) return;
    this.isLoading = true;
    try {
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context);
      const uris: string[] = await documentPicker.select({
        fileSuffixFilters: ['电子书|.txt,.epub'],
        maxSelectNumber: 50
      });
      if (uris.length > 0) await this.importSelected(uris.slice(0, 50));
    } catch (error) {
      this.showNotice(this.errorText(error));
    } finally {
      this.statusText = '';
      this.isLoading = false;
    }
  }

  private async importSelected(uris: string[]): Promise<void> {
    this.importingBooks = true;
    this.importCancelRequested = false;
    const failures: string[] = [];
    let imported: number = 0;
    let attempted: number = 0;
    try {
      for (let index: number = 0; index < uris.length; index++) {
        if (this.importCancelRequested) break;
        attempted++;
        this.statusText = '正在导入 ' + attempted.toString() + ' / ' + uris.length.toString() + '…';
        try {
          await this.store.importUri(uris[index]);
          imported++;
        } catch (error) {
          if (failures.length < 4) failures.push('第 ' + attempted.toString() + ' 本：' + this.errorText(error));
        }
      }
      await this.reloadBooks();
      const failed: number = attempted - imported;
      const skipped: number = uris.length - attempted;
      this.showNotice('已导入 ' + imported.toString() + ' 本，失败 ' + failed.toString() + ' 本' +
        (skipped > 0 ? '，未导入 ' + skipped.toString() + ' 本' : '') +
        (failures.length > 0 ? '\n' + failures.join('\n') : ''));
    } finally {
      this.importingBooks = false;
      this.statusText = '';
    }
  }

  private async openBook(book: Book, location: string = '', returnRoute: string = 'shelf'): Promise<void> {
    if (this.closingReader || this.pendingRemoval !== null || this.removingBook || this.groupBusy || this.groupPanel || this.importingBooks) return;
    this.cancelLibrarySearch();
    const openId: string = util.generateRandomUUID(false);
    const origin: string = this.route;
    this.readerOpenId = openId;
    try {
      this.cancelSearch();
      this.searchQuery = '';
      this.searchedQuery = '';
      this.searchResults = [];
      this.searchTruncated = false;
      this.searchStatus = '';
      const exists: boolean = await this.store.hasBookFile(book.id);
      if (this.readerOpenId !== openId || this.route !== origin) return;
      if (!exists) throw new Error('书籍文件已丢失，请从系统文件中重新导入。书架记录已保留。');
      this.readerReturnRoute = returnRoute === 'bookNotes' ? 'bookNotes' :
        returnRoute === 'librarySearch' && origin === 'librarySearch' ? 'librarySearch' : 'shelf';
      this.readerStartLocation = location;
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
      this.resetAnnotationState();
      this.panel = '';
      this.readerLoading = true;
      this.statusText = '正在启动阅读页面…';
      this.route = 'reader';
      this.armReaderDeadline(this.activeSessionId, 15000, '阅读页面未能启动，请重试。');
      this.scheduleBootProbe(this.activeSessionId);
    } catch (error) {
      if (this.readerOpenId === openId && this.route === origin) this.showNotice(this.errorText(error));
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
    readerRuntime.stopReading();
    this.clearBootProbe();
    this.clearReaderDeadline();
    this.engineReady = false;
    this.startedSessionId = '';
    this.readerError = '';
    this.resetAnnotationState();
    this.imagePreviewOpen = false;
    this.closingImagePreview = false;
  }

  private failReader(message: string): void {
    if (this.route !== 'reader') return;
    this.resetAnnotationState();
    this.imagePreviewOpen = false;
    this.closingImagePreview = false;
    readerRuntime.stopReading();
    this.cancelSearch();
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
    this.cancelSearch();
    this.searchQuery = '';
    this.searchedQuery = '';
    this.searchResults = [];
    this.searchTruncated = false;
    this.searchStatus = '';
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
      encoding: book.encoding, manifestPath: book.manifestPath, fileMd5: book.fileMd5
    };
    readerRuntime.remember(book.id, event.location, fraction, label);
  }

  private selectionFromEvent(event: ReaderEvent): ReaderSelection | null {
    if (typeof event.selectionId !== 'string' || event.selectionId.length === 0 || event.selectionId.length > 256 ||
      typeof event.location !== 'string' || !/^epubcfi\(.+\)$/.test(event.location) || event.location.length > 16384 ||
      typeof event.text !== 'string' || event.text.trim().length === 0 || event.text.length > 20000 ||
      typeof event.chapter !== 'string' || event.chapter.length > 512 || event.bounds === undefined || event.bounds === null) {
      return null;
    }
    const bounds: ReaderSelectionBounds = event.bounds;
    const boundValues: number[] = [bounds.left, bounds.top, bounds.right, bounds.bottom];
    if (boundValues.some((value: number): boolean => !Number.isFinite(value) || value < 0 || value > 1) ||
      bounds.left > bounds.right || bounds.top > bounds.bottom) return null;
    const progress: number = Number.isFinite(event.progress) ? Math.max(0, Math.min(1, event.progress as number)) : 0;
    return {
      selectionId: event.selectionId,
      location: event.location,
      text: event.text,
      chapter: event.chapter,
      progress: progress,
      bounds: {
        left: bounds.left, top: bounds.top, right: bounds.right, bottom: bounds.bottom
      }
    };
  }

  private isReaderSession(bookId: string, sessionId: string): boolean {
    return this.route === 'reader' && this.activeBook !== null && this.activeBook.id === bookId &&
      this.activeSessionId === sessionId && sessionId.length > 0 && !this.closingReader && this.readerError.length === 0;
  }

  private resetAnnotationState(): void {
    this.annotationOperationId = '';
    this.annotationLoadId = '';
    this.notesPickerId = '';
    this.pendingAutoSelectionId = '';
    this.annotationsReady = false;
    this.annotationThoughtOpen = false;
    this.annotationListEditing = false;
    this.readerOtherOpen = false;
    this.notesImporting = false;
    this.annotationsLoading = false;
    this.annotationsInitializing = false;
    this.annotations = [];
    this.notesList = [];
    this.notesDataSource.replace([]);
    this.notesFilters = defaultNotesFilters();
    this.notesFilterOpen = false;
    this.selectedReaderSelection = null;
    this.editingAnnotation = null;
    this.pendingAnnotationRemoval = null;
    this.pendingNotesImport = null;
    this.annotationNote = '';
  }

  private async loadReaderAnnotations(book: Book, sessionId: string): Promise<void> {
    if (!this.isReaderSession(book.id, sessionId)) return;
    const loadId: string = util.generateRandomUUID(false);
    this.annotationLoadId = loadId;
    this.annotationsLoading = true;
    try {
      const items: ReaderAnnotation[] = await this.store.getAnnotations(book.id);
      if (this.annotationLoadId !== loadId || !this.isReaderSession(book.id, sessionId)) return;
      const bookmarks: Bookmark[] = await this.store.getBookmarks(book.id);
      if (this.annotationLoadId !== loadId || !this.isReaderSession(book.id, sessionId)) return;
      this.annotations = items;
      this.annotationsReady = true;
      this.bookmarks = bookmarks;
      this.refreshNotesView();
      for (let offset: number = 0; offset < items.length || offset === 0; offset += 100) {
        if (this.annotationLoadId !== loadId || !this.isReaderSession(book.id, sessionId)) return;
        const batch: ReaderAnnotation[] = items.slice(offset, offset + 100);
        await this.sendAccepted({ type: 'annotations', bookId: book.id, sessionId: sessionId,
          items: batch, reset: offset === 0, final: offset + batch.length >= items.length });
      }
    } finally {
      if (this.annotationLoadId === loadId && this.isReaderSession(book.id, sessionId)) {
        this.annotationsLoading = false;
        await this.flushPendingAutoMark();
      }
    }
  }

  private async persistAnnotationPreferences(value: AnnotationPreferences): Promise<void> {
    const preferences: AnnotationPreferences = normalizeAnnotationPreferences(value);
    const saveId: string = util.generateRandomUUID(false);
    const route: string = this.route;
    const bookId: string = this.activeBook?.id ?? '';
    const sessionId: string = this.activeSessionId;
    this.annotationPreferencesSaveId = saveId;
    this.annotationPreferences = preferences;
    try {
      await this.store.saveAnnotationPreferences(preferences);
    } catch (error) {
      if (this.annotationPreferencesSaveId === saveId && this.route === route &&
        (route !== 'reader' || this.isReaderSession(bookId, sessionId))) {
        this.showNotice('本次选择已生效，批注默认偏好保存失败：' + this.errorText(error));
      }
    }
  }

  private async setAutoMarkSelection(enabled: boolean): Promise<void> {
    const current: AnnotationPreferences = this.annotationPreferences;
    await this.persistAnnotationPreferences({ annotationType: current.annotationType,
      annotationColor: current.annotationColor, autoMarkSelection: enabled });
  }

  private openAnnotationSettings(section: string): void {
    if (this.route !== 'settings') return;
    if ((this.settingsSection === 'main' && section === 'more') ||
      (this.settingsSection === 'more' && section === 'reading') ||
      (this.settingsSection === 'reading' && section === 'other')) this.settingsSection = section;
  }

  private backAnnotationSettings(): void {
    if (this.settingsSection === 'other') this.settingsSection = 'reading';
    else if (this.settingsSection === 'reading') this.settingsSection = 'more';
    else this.settingsSection = 'main';
  }

  private openReaderOtherSettings(): void {
    if (this.route === 'reader' && this.panel === 'settings') this.readerOtherOpen = true;
  }

  private annotationActionReady(): boolean {
    return this.activeBook !== null && this.selectedReaderSelection !== null && this.panel === 'selection' &&
      this.annotationsReady && !this.annotationsLoading && !this.annotationsInitializing && !this.notesImporting &&
      this.isReaderSession(this.activeBook.id, this.activeSessionId);
  }

  private async chooseAnnotationKind(kind: string): Promise<void> {
    if (!this.annotationActionReady() || (kind !== 'highlight' && kind !== 'underline')) return;
    this.annotationKind = kind;
    if (this.annotationListEditing) return;
    const current: AnnotationPreferences = this.annotationPreferences;
    // The original starts its preference write without awaiting it. Catch that
    // failure independently; an unsuccessful preference write must not discard the annotation.
    const preferenceWrite: Promise<void> = this.persistAnnotationPreferences({ annotationType: kind,
      annotationColor: current.annotationColor, autoMarkSelection: current.autoMarkSelection });
    await this.saveCurrentSelection(true, false);
    await preferenceWrite;
  }

  private async chooseAnnotationColor(color: string): Promise<void> {
    const normalized: string = color.toLowerCase();
    if (!this.annotationActionReady() || !ANNOTATION_COLORS.includes(normalized)) return;
    this.annotationColor = normalized;
    if (this.annotationListEditing) return;
    const current: AnnotationPreferences = this.annotationPreferences;
    const preferenceWrite: Promise<void> = this.persistAnnotationPreferences({ annotationType: current.annotationType,
      annotationColor: normalized, autoMarkSelection: current.autoMarkSelection });
    await this.saveCurrentSelection(false, false);
    await preferenceWrite;
  }

  private async beginAnnotationThought(): Promise<void> {
    if (!this.annotationActionReady()) return;
    if (this.annotationListEditing) {
      this.annotationThoughtOpen = true;
      return;
    }
    const selectionId: string = this.selectedReaderSelection?.selectionId ?? '';
    const bookId: string = this.activeBook?.id ?? '';
    const sessionId: string = this.activeSessionId;
    const current: AnnotationPreferences = this.annotationPreferences;
    const preferenceWrite: Promise<void> = this.persistAnnotationPreferences({ annotationType: current.annotationType,
      annotationColor: this.annotationColor, autoMarkSelection: current.autoMarkSelection });
    const saved: ReaderAnnotation | null = await this.saveCurrentSelection(true, false);
    await preferenceWrite;
    if (saved !== null && this.isReaderSession(bookId, sessionId) && this.panel === 'selection' &&
      this.selectedReaderSelection?.selectionId === selectionId) this.annotationThoughtOpen = true;
  }

  private async flushPendingAutoMark(): Promise<void> {
    const selectionId: string = this.pendingAutoSelectionId;
    if (selectionId.length === 0) return;
    if (!this.annotationPreferences.autoMarkSelection || this.panel !== 'selection' ||
      this.selectedReaderSelection?.selectionId !== selectionId || this.annotationListEditing || this.editingAnnotation !== null) {
      this.pendingAutoSelectionId = '';
      return;
    }
    if (!this.annotationActionReady()) return;
    this.pendingAutoSelectionId = '';
    await this.saveCurrentSelection(true, false);
  }

  private annotationAtSelection(bookId: string, location: string): ReaderAnnotation | null {
    let latest: ReaderAnnotation | null = null;
    for (const item of this.annotations) {
      if (item.bookId === bookId && item.location === location && (latest === null || item.updatedAt > latest.updatedAt)) latest = item;
    }
    return latest;
  }

  private async saveCurrentSelection(keepMenu: boolean = false, announce: boolean = true): Promise<ReaderAnnotation | null> {
    const book: Book | null = this.activeBook;
    const selection: ReaderSelection | null = this.selectedReaderSelection;
    const sessionId: string = this.activeSessionId;
    const editing: ReaderAnnotation | null = this.editingAnnotation ??
      this.annotationAtSelection(book?.id ?? '', selection?.location ?? '');
    if (book === null || selection === null || !this.annotationsReady || this.notesImporting || this.annotationsLoading || this.annotationsInitializing ||
      !this.isReaderSession(book.id, sessionId)) return null;
    const operationId: string = util.generateRandomUUID(false);
    this.annotationOperationId = operationId;
    this.notesImporting = true;
    let persisted: boolean = false;
    let savedAnnotation: ReaderAnnotation | null = null;
    try {
      const now: number = Date.now();
      const annotation: ReaderAnnotation = {
        id: editing === null ? util.generateRandomUUID(false) : editing.id, bookId: book.id,
        location: editing === null ? selection.location : editing.location,
        text: editing === null ? selection.text : editing.text, chapter: editing === null ? selection.chapter : editing.chapter,
        kind: this.annotationKind === 'underline' ? 'underline' : 'highlight',
        color: this.annotationColor.toLowerCase(),
        note: !this.annotationThoughtOpen && !this.annotationListEditing && this.annotationNote.length === 0 && editing !== null ?
          editing.note : this.annotationNote.substring(0, 10000),
        createdAt: editing === null ? now : editing.createdAt, updatedAt: now,
        progress: editing === null ? selection.progress : editing.progress
      };
      const saved: ReaderAnnotation = await this.store.saveAnnotation(annotation);
      savedAnnotation = saved;
      persisted = true;
      if (!this.isReaderSession(book.id, sessionId)) return saved;
      this.annotationLoadId = '';
      this.annotationsLoading = false;
      this.annotations = [saved, ...this.annotations.filter((item: ReaderAnnotation): boolean => item.id !== saved.id)];
      this.refreshNotesView();
      await this.sendAccepted({ type: 'annotationSet', bookId: book.id, sessionId: sessionId, annotation: saved });
      if (!this.isReaderSession(book.id, sessionId)) return saved;
      const ownsSelection: boolean = this.panel === 'selection' && this.selectedReaderSelection?.selectionId === selection.selectionId;
      this.finishSavedSelection(selection, saved, keepMenu);
      if (announce && ownsSelection) this.getUIContext().getPromptAction().showToast({ message: saved.note.length > 0 ? '批注和想法已保存' : '批注已保存', duration: 1800 });
      return saved;
    } catch (error) {
      if (this.isReaderSession(book.id, sessionId)) {
        const ownsSelection: boolean = this.panel === 'selection' && this.selectedReaderSelection?.selectionId === selection.selectionId;
        if (savedAnnotation !== null) this.finishSavedSelection(selection, savedAnnotation, keepMenu);
        if (ownsSelection) this.showNotice((persisted ? '批注已保存，正文标记暂未同步，请重开本书恢复：' : '批注保存失败：') + this.errorText(error));
      }
      return savedAnnotation;
    } finally {
      if (this.annotationOperationId === operationId) {
        this.annotationOperationId = '';
        this.notesImporting = false;
        void this.flushPendingAutoMark();
      }
    }
  }

  private finishSavedSelection(selection: ReaderSelection, saved: ReaderAnnotation, keepMenu: boolean): void {
    if (this.selectedReaderSelection?.selectionId !== selection.selectionId) return;
    if (!this.annotationThoughtOpen && this.annotationNote.length === 0 && saved.note.length > 0) {
      this.annotationNote = saved.note;
      if (keepMenu) this.annotationThoughtOpen = true;
    }
    if (!keepMenu && this.annotationNote === saved.note && this.annotationKind === saved.kind &&
      this.annotationColor.toLowerCase() === saved.color) {
      this.clearSelectionPanel();
    } else {
      this.editingAnnotation = saved;
    }
  }

  private clearSelectionPanel(): void {
    this.selectedReaderSelection = null;
    this.editingAnnotation = null;
    this.annotationThoughtOpen = false;
    this.annotationListEditing = false;
    this.pendingAutoSelectionId = '';
    this.annotationNote = '';
    if (this.panel === 'selection') this.panel = '';
    void this.sendCommand({ type: 'clearSelection' }).catch((): void => {});
    try { this.webController.requestFocus(); } catch (_) {}
  }

  private editAnnotation(annotation: ReaderAnnotation, fromList: boolean = false): void {
    if (!this.isReaderSession(annotation.bookId, this.activeSessionId) || this.notesImporting ||
      this.annotationsLoading || this.annotationsInitializing) return;
    this.annotationPreferencesSaveId = '';
    this.editingAnnotation = annotation;
    this.pendingAutoSelectionId = '';
    this.annotationListEditing = fromList;
    this.annotationThoughtOpen = fromList || annotation.note.length > 0;
    this.selectedReaderSelection = {
      selectionId: 'annotation-' + annotation.id, location: annotation.location, text: annotation.text,
      chapter: annotation.chapter, progress: annotation.progress,
      bounds: { left: 0, top: 0, right: 0, bottom: 0 }
    };
    this.annotationKind = annotation.kind;
    this.annotationColor = annotation.color;
    this.annotationNote = annotation.note;
    this.panel = 'selection';
  }

  private requestRemoveAnnotation(annotation: ReaderAnnotation): void {
    if (this.isReaderSession(annotation.bookId, this.activeSessionId) && !this.notesImporting &&
      !this.annotationsLoading && !this.annotationsInitializing) {
      this.pendingAnnotationRemoval = annotation;
    }
  }

  private async removeAnnotation(annotation: ReaderAnnotation): Promise<void> {
    const sessionId: string = this.activeSessionId;
    if (this.pendingAnnotationRemoval?.id !== annotation.id || this.notesImporting || this.annotationsLoading || this.annotationsInitializing ||
      !this.isReaderSession(annotation.bookId, sessionId)) return;
    const operationId: string = util.generateRandomUUID(false);
    this.annotationOperationId = operationId;
    this.notesImporting = true;
    let persisted: boolean = false;
    try {
      await this.store.removeAnnotations([annotation.id]);
      persisted = true;
      if (!this.isReaderSession(annotation.bookId, sessionId)) return;
      this.annotationLoadId = '';
      this.annotationsLoading = false;
      this.annotations = this.annotations.filter((item: ReaderAnnotation): boolean => item.id !== annotation.id);
      if (this.editingAnnotation?.id === annotation.id) this.clearSelectionPanel();
      this.refreshNotesView();
      this.pendingAnnotationRemoval = null;
      await this.sendAccepted({ type: 'annotationRemove', bookId: annotation.bookId, sessionId: sessionId,
        annotationId: annotation.id });
      if (this.isReaderSession(annotation.bookId, sessionId)) {
        this.getUIContext().getPromptAction().showToast({ message: '批注已删除', duration: 1600 });
      }
    } catch (error) {
      if (this.isReaderSession(annotation.bookId, sessionId)) {
        this.showNotice((persisted ? '批注已删除，正文标记暂未同步，请重开本书恢复：' : '删除批注失败：') + this.errorText(error));
      }
    } finally {
      if (this.annotationOperationId === operationId) {
        this.annotationOperationId = '';
        this.notesImporting = false;
      }
    }
  }

  private bookFileName(book: Book): string {
    const parts: string[] = book.path.split(/[\\/]/);
    return parts.length > 0 && parts[parts.length - 1].length > 0 ? parts[parts.length - 1] : book.id;
  }

  private async exportAnxNotes(): Promise<void> {
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || this.context === null || this.notesImporting || this.annotationsInitializing || this.notesPickerId.length > 0 ||
      !this.isReaderSession(book.id, sessionId)) return;
    const pickerId: string = util.generateRandomUUID(false);
    this.notesPickerId = pickerId;
    try {
      const verifiedBook: Book = await this.store.getBookWithFingerprint(book.id);
      if (!this.isReaderSession(book.id, sessionId)) return;
      const annotations: ReaderAnnotation[] = await this.store.getAnnotations(book.id);
      if (!this.isReaderSession(book.id, sessionId)) return;
      const notes: AnxNotesNote[] = annotations.map((annotation: ReaderAnnotation): AnxNotesNote => ({
        cfi: annotation.location, chapter: annotation.chapter, type: annotation.kind, color: annotation.color,
        content: annotation.text, readerNote: annotation.note,
        createTime: new Date(annotation.createdAt).toISOString(), updateTime: new Date(annotation.updatedAt).toISOString()
      }));
      const fingerprint: AnxNotesBookFingerprint = {
        fileMd5: verifiedBook.fileMd5, title: book.title, author: book.author, fileSize: verifiedBook.size, fileName: this.bookFileName(verifiedBook)
      };
      const payload: AnxNotesPayload = { version: 1, book: fingerprint, notes: notes };
      const raw: string = serializeAnxNotesJson(payload);
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context);
      const output: string[] = await documentPicker.save({
        newFileNames: [book.title.substring(0, 80) + '.anx-notes.json'],
        fileSuffixChoices: ['Anx 笔记 JSON|.json'], autoCreateEmptyFile: false
      });
      if (output.length === 0 || !this.isReaderSession(book.id, sessionId)) return;
      const target: fileIo.File = await fileIo.open(output[0], fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
      try {
        const bytes: Uint8Array = new util.TextEncoder().encodeInto(raw);
        let written: number = 0;
        while (written < bytes.length) {
          const remaining: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset + written, bytes.byteOffset + bytes.length);
          const count: number = await fileIo.write(target.fd, remaining);
          if (!Number.isInteger(count) || count <= 0 || count > remaining.byteLength) throw new Error('笔记文件未写完整，请重新导出');
          written += count;
        }
      } finally {
        await fileIo.close(target);
      }
      if (this.isReaderSession(book.id, sessionId)) {
        this.getUIContext().getPromptAction().showToast({ message: '已导出 ' + notes.length.toString() + ' 条 Anx 笔记', duration: 2000 });
      }
    } catch (error) {
      if (this.isReaderSession(book.id, sessionId)) this.showNotice('导出 Anx 笔记失败：' + this.errorText(error));
    } finally {
      if (this.notesPickerId === pickerId) this.notesPickerId = '';
    }
  }

  private async importAnxNotes(): Promise<void> {
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || this.context === null || this.notesImporting || this.annotationsInitializing || this.notesPickerId.length > 0 ||
      !this.isReaderSession(book.id, sessionId)) return;
    const pickerId: string = util.generateRandomUUID(false);
    this.notesPickerId = pickerId;
    try {
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context);
      const input: string[] = await documentPicker.select({ fileSuffixFilters: ['Anx 笔记 JSON|.json'], maxSelectNumber: 1 });
      if (input.length === 0 || !this.isReaderSession(book.id, sessionId)) return;
      const stat: fileIo.Stat = await fileIo.stat(input[0]);
      if (stat.size > 10 * 1024 * 1024) throw new Error('Anx 笔记文件不能超过 10 MB');
      const payload: AnxNotesPayload = parseAnxNotesJson(await fileIo.readText(input[0]));
      if (!this.isReaderSession(book.id, sessionId)) return;
      const verifiedBook: Book = await this.store.getBookWithFingerprint(book.id);
      if (this.notesPickerId !== pickerId || !this.isReaderSession(book.id, sessionId)) return;
      const match = matchAnxNotesFingerprint(payload.book, book.title, book.author, verifiedBook.fileMd5);
      if (match === 'none') throw new Error('笔记与当前书籍的 MD5 或书名、作者不匹配');
      this.pendingNotesImport = { payload: payload, book: verifiedBook, sessionId: sessionId, match: match };
    } catch (error) {
      if (this.isReaderSession(book.id, sessionId)) this.showNotice('导入 Anx 笔记失败：' + this.errorText(error));
    } finally {
      if (this.notesPickerId === pickerId) this.notesPickerId = '';
    }
  }

  private async confirmNotesImport(): Promise<void> {
    const pending: PendingNotesImport | null = this.pendingNotesImport;
    if (pending === null || this.notesImporting || this.annotationsInitializing ||
      !this.isReaderSession(pending.book.id, pending.sessionId)) return;
    const operationId: string = util.generateRandomUUID(false);
    this.annotationOperationId = operationId;
    this.notesImporting = true;
    let persisted: boolean = false;
    try {
      const verifiedBook: Book = await this.store.getBookWithFingerprint(pending.book.id);
      if (this.annotationOperationId !== operationId || !this.isReaderSession(pending.book.id, pending.sessionId)) return;
      if (matchAnxNotesFingerprint(pending.payload.book, verifiedBook.title, verifiedBook.author, verifiedBook.fileMd5) === 'none') {
        throw new Error('书籍身份已变化，无法导入这份笔记');
      }
      const now: number = Date.now();
      const annotations: ReaderAnnotation[] = pending.payload.notes.map((note: AnxNotesNote): ReaderAnnotation => {
        const createdAt: number = Date.parse(note.createTime);
        const updatedAt: number = Date.parse(note.updateTime);
        return {
          id: util.generateRandomUUID(false), bookId: pending.book.id, location: note.cfi, text: note.content,
          chapter: note.chapter, kind: note.type === 'underline' ? 'underline' : 'highlight', color: '#' + note.color.toLowerCase(),
          note: note.readerNote, createdAt: Number.isFinite(createdAt) && createdAt >= 0 ? createdAt : now,
          updatedAt: Number.isFinite(updatedAt) && updatedAt >= 0 ? updatedAt : now, progress: 0
        };
      });
      const inserted: ReaderAnnotation[] = await this.store.importAnnotations(pending.book.id, annotations);
      persisted = true;
      if (!this.isReaderSession(pending.book.id, pending.sessionId)) return;
      this.pendingNotesImport = null;
      await this.loadReaderAnnotations(pending.book, pending.sessionId);
      if (this.isReaderSession(pending.book.id, pending.sessionId)) {
        this.getUIContext().getPromptAction().showToast({ message: '已导入 ' + inserted.length.toString() + ' 条笔记，跳过 ' +
          (annotations.length - inserted.length).toString() + ' 条重复笔记', duration: 2000 });
      }
    } catch (error) {
      if (this.isReaderSession(pending.book.id, pending.sessionId)) {
        this.showNotice((persisted ? '笔记已导入，正文标记暂未同步，请重开本书恢复：' : '导入 Anx 笔记失败：') + this.errorText(error));
      }
    } finally {
      if (this.annotationOperationId === operationId) {
        this.annotationOperationId = '';
        this.notesImporting = false;
      }
    }
  }

  private cancelNotesImport(): void {
    if (!this.notesImporting) this.pendingNotesImport = null;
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
    if (event.type === 'imagePreview') {
      if (typeof event.open === 'boolean' && this.route === 'reader' && !this.closingReader) {
        this.imagePreviewOpen = event.open;
      }
      return;
    }
    if (event.type === 'selection') {
      if (!this.isReaderSession(book.id, this.activeSessionId) || this.readerLoading ||
        this.pendingNotesImport !== null || this.pendingAnnotationRemoval !== null) return;
      if (event.selectionId === '') {
        // Focusing a native editor can clear the Web Range. Keep the captured range until the editor closes.
        if (this.editingAnnotation !== null || this.panel === 'selection') return;
        this.selectedReaderSelection = null;
        return;
      }
      const selection: ReaderSelection | null = this.selectionFromEvent(event);
      if (selection !== null && selection.selectionId !== this.selectedReaderSelection?.selectionId) {
        this.annotationPreferencesSaveId = '';
        this.editingAnnotation = null;
        this.annotationListEditing = false;
        this.annotationThoughtOpen = false;
        this.selectedReaderSelection = selection;
        this.annotationKind = this.annotationPreferences.annotationType;
        this.annotationColor = this.annotationPreferences.annotationColor;
        this.annotationNote = '';
        this.pendingAutoSelectionId = this.annotationPreferences.autoMarkSelection ? selection.selectionId : '';
        this.panel = 'selection';
        await this.flushPendingAutoMark();
      }
      return;
    }
    if (event.type === 'annotationTapped') {
      const annotation: ReaderAnnotation | undefined = this.annotations.find(
        (item: ReaderAnnotation): boolean => item.id === event.annotationId && item.bookId === book.id);
      if (annotation !== undefined) this.editAnnotation(annotation);
      return;
    }
    if (event.type === 'searchResults') {
      await this.handleSearchEvent(event);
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
      const sessionId: string = this.activeSessionId;
      if (!this.isReaderSession(book.id, sessionId)) return;
      this.readerStartLocation = '';
      this.annotationsInitializing = true;
      this.clearReaderDeadline();
      readerRuntime.startReading(sessionId);
      this.readerLoading = false;
      this.statusText = '';
      try {
        if (event.toc !== undefined) {
          this.toc = event.toc;
          await this.persistToc(book, event.toc);
        }
        if (!this.isReaderSession(book.id, sessionId)) return;
        if (event.metadata !== undefined && typeof event.metadata.title === 'string' && typeof event.metadata.author === 'string') {
          const title: string = event.metadata.title.trim().substring(0, 512);
          const author: string = event.metadata.author.trim().substring(0, 512);
          try {
            if (title.length > 0 || author.length > 0) {
              await this.store.updateMetadata(book.id, title, author);
              if (!this.isReaderSession(book.id, sessionId)) return;
              const latest: Book | null = this.activeBook;
              if (latest !== null) {
                this.activeBook = {
                  id: latest.id, title: title.length > 0 ? title : latest.title, author: author,
                  format: latest.format, path: latest.path, size: latest.size, createdAt: latest.createdAt,
                  lastReadAt: latest.lastReadAt, progress: latest.progress, location: latest.location,
                  chapterLabel: latest.chapterLabel, encoding: latest.encoding, manifestPath: latest.manifestPath, fileMd5: latest.fileMd5
                };
              }
              await this.reloadBooks();
            }
          } catch (error) {
            if (this.isReaderSession(book.id, sessionId)) this.showNotice('书籍信息暂未更新：' + this.errorText(error));
          }
        }
        if (!this.isReaderSession(book.id, sessionId)) return;
        try {
          await this.loadReaderAnnotations(book, sessionId);
        } catch (error) {
          if (this.isReaderSession(book.id, sessionId)) this.showNotice('批注暂未恢复：' + this.errorText(error));
        }
      } finally {
        if (this.isReaderSession(book.id, sessionId)) {
          this.annotationsInitializing = false;
          await this.flushPendingAutoMark();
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
      const response: string = await this.sendCommand({
        type: 'chapter', bookId: book.id, sessionId: sessionId, index: event.index, requestId: event.requestId,
        text: '', error: this.errorText(error)
      });
      if (response === 'accepted') this.showNotice(this.errorText(error));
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
          location: this.readerStartLocation.length > 0 ? this.readerStartLocation : book.location, chapters: manifest.chapters, settings: this.settings
        });
        return;
      }
      await this.sendAccepted({
        type: 'begin', bookId: book.id, sessionId: sessionId, format: 'epub', title: book.title,
        author: book.author, size: book.size,
        location: this.readerStartLocation.length > 0 ? this.readerStartLocation : book.location, settings: this.settings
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
      fraction: command.fraction,
      query: command.query,
      items: command.items,
      reset: command.reset,
      final: command.final,
      annotation: command.annotation,
      annotationId: command.annotationId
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
    readerRuntime.stopReading();
    this.cancelSearch();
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
      this.resetAnnotationState();
      this.readerLoading = false;
      this.resetReaderStartup();
      this.panel = '';
      this.statusText = '';
      this.readerOpenId = '';
      this.readerStartLocation = '';
      const returnRoute: string = this.readerReturnRoute === 'bookNotes' && this.libraryNotesSessionId.length > 0 ? 'bookNotes' :
        this.readerReturnRoute === 'librarySearch' ? 'librarySearch' : 'shelf';
      this.readerReturnRoute = 'shelf';
      try {
        await this.reloadBooks();
      } catch (error) {
        this.showNotice('书架刷新失败：' + this.errorText(error));
      }
      this.route = returnRoute;
      if (returnRoute === 'bookNotes') await this.reloadLibraryNotes();
    } finally {
      this.closingReader = false;
    }
  }

  private clearSearchDeadline(): void {
    if (this.searchDeadlineTimer >= 0) clearTimeout(this.searchDeadlineTimer);
    this.searchDeadlineTimer = -1;
  }

  private armSearchDeadline(requestId: string): void {
    this.clearSearchDeadline();
    this.searchDeadlineTimer = setTimeout((): void => {
      if (this.searchRequestId === requestId && this.searchRunning) {
        this.cancelSearch();
        this.searchStatus = '搜索超时，请缩短关键词后重试。';
      }
    }, 30000);
  }

  private cancelSearch(): void {
    const requestId: string = this.searchRequestId;
    this.clearSearchDeadline();
    if (requestId.length > 0 && this.route === 'reader' && this.engineReady) {
      void this.sendCommand({ type: 'searchCancel', requestId: requestId }).catch((): void => {});
    }
    this.searchRequestId = '';
    if (this.searchRunning) this.searchTruncated = true;
    this.searchRunning = false;
    this.searchStatus = this.searchedQuery.length > 0 ? '搜索已停止，仅保留已找到的结果。' : '';
  }

  private async startSearch(): Promise<void> {
    const book: Book | null = this.activeBook;
    const query: string = this.searchQuery.trim().substring(0, 100);
    if (book === null || this.activeSessionId.length === 0 || !this.engineReady || this.readerLoading || this.readerError.length > 0 || this.closingReader) return;
    if (query.length === 0) {
      this.showNotice('请输入要搜索的正文内容。');
      return;
    }
    this.cancelSearch();
    const requestId: string = util.generateRandomUUID(false);
    this.searchRequestId = requestId;
    this.searchedQuery = query;
    this.searchResults = [];
    this.searchPage = 0;
    this.searchScanned = 0;
    this.searchTotal = -1;
    this.searchReceived = 0;
    this.searchTruncated = false;
    this.searchRunning = true;
    this.searchStatus = '正在搜索…';
    this.armSearchDeadline(requestId);
    try {
      const response: string = await this.sendCommand({ type: 'search', requestId: requestId, query: query });
      if (response !== 'accepted' && this.searchRequestId === requestId) {
        this.cancelSearch();
        this.searchStatus = '搜索请求未被阅读引擎接受。';
      }
    } catch (error) {
      if (this.searchRequestId === requestId) {
        this.cancelSearch();
        this.searchStatus = '搜索失败：' + this.errorText(error);
      }
    }
  }

  private searchPageItems(): ReaderSearchResult[] {
    return this.searchResults.slice(this.searchPage * 20, (this.searchPage + 1) * 20);
  }

  private async jumpToSearch(result: ReaderSearchResult): Promise<void> {
    this.cancelSearch();
    await this.jumpTo(result.cfi);
  }

  private searchProgressLabel(): string {
    if (this.searchRunning) {
      return this.searchScanned.toString() + (this.searchTotal >= 0 ? ' / ' + this.searchTotal.toString() : '') + ' 个章节已扫描，找到 ' + this.searchResults.length.toString() + ' 条';
    }
    if (this.searchTruncated) {
      return '找到 ' + this.searchResults.length.toString() + ' 条结果（仅搜索部分内容，请缩小范围或更换关键词）';
    }
    if (this.searchResults.length === 0) return this.searchedQuery.length > 0 ? '没有找到匹配内容' : '输入关键词搜索正文';
    return '找到 ' + this.searchResults.length.toString() + ' 条结果';
  }

  private async handleSearchEvent(event: ReaderEvent): Promise<void> {
    if (!this.searchRunning || event.requestId === undefined || event.requestId !== this.searchRequestId) return;
    const items: ReaderSearchResult[] = event.results ?? [];
    const offset: number = event.offset ?? -1;
    const total: number = event.total ?? -1;
    const scanned: number = event.scanned ?? -1;
    if (!Array.isArray(items) || !Number.isInteger(offset) || offset !== this.searchReceived || items.length > 20 ||
      this.searchReceived + items.length > 200 || !Number.isInteger(total) || total < 0 || total > 20000 ||
      (this.searchTotal >= 0 && total !== this.searchTotal) || !Number.isInteger(scanned) ||
      scanned < this.searchScanned || scanned > total || typeof event.done !== 'boolean' ||
      typeof event.truncated !== 'boolean' ||
      items.some((item: ReaderSearchResult): boolean => item === null ||
        typeof item.label !== 'string' || typeof item.excerpt !== 'string' || typeof item.cfi !== 'string' ||
        item.label.length > 512 || item.excerpt.length === 0 || item.excerpt.length > 240 ||
        !item.cfi.startsWith('epubcfi(') || item.cfi.length > 16384)) {
      this.cancelSearch();
      this.searchResults = [];
      this.searchStatus = '搜索结果批次无效，请重新搜索。';
      return;
    }
    this.searchReceived += items.length;
    for (const item of items) this.searchResults.push(item);
    this.searchScanned = scanned;
    this.searchTotal = total;
    if (typeof event.error === 'string' && event.error.length > 0) {
      this.cancelSearch();
      this.searchTruncated = true;
      this.searchStatus = '搜索未完成：' + event.error.substring(0, 512) + '；仅保留已找到的结果。';
      return;
    }
    if (event.done) {
      this.clearSearchDeadline();
      this.searchRunning = false;
      this.searchRequestId = '';
      this.searchTruncated = event.truncated;
    } else {
      this.armSearchDeadline(event.requestId);
    }
    this.searchStatus = this.searchProgressLabel();
  }

  private refreshNotesView(): void {
    const book: Book | null = this.activeBook;
    this.notesList = book === null || this.route !== 'reader' || this.readerError.length > 0 ? [] :
      deriveNotesList(this.annotations, this.bookmarks, book.id, this.notesFilters, this.notesViewPreferences);
    this.notesDataSource.replace(this.notesList);
  }

  private async chooseNotesSort(field: string, outsideReader: boolean = false): Promise<void> {
    const book: Book | null = outsideReader ? this.libraryNotesBook : this.activeBook;
    const sessionId: string = outsideReader ? this.libraryNotesSessionId : this.activeSessionId;
    if (book === null || (outsideReader ? !this.libraryNotesActionReady(true) : !this.isReaderSession(book.id, sessionId)) ||
      (field !== 'cfi' && field !== 'createdTime')) return;
    const preferences: NotesViewPreferences = toggleNotesViewSort(this.notesViewPreferences, field);
    const saveId: string = util.generateRandomUUID(false);
    this.notesSortSaveId = saveId;
    this.notesViewPreferences = preferences;
    if (outsideReader) this.refreshLibraryNotesView();
    else this.refreshNotesView();
    try {
      await this.store.saveNotesViewPreferences(preferences);
    } catch (error) {
      if (this.notesSortSaveId === saveId && (outsideReader ? this.isLibraryNotesSession(book.id, sessionId) : this.isReaderSession(book.id, sessionId))) {
        this.showNotice('排序已调整，偏好保存失败：' + this.errorText(error));
      }
    }
  }

  private changeNotesColor(kind: string, color: string, outsideReader: boolean = false): void {
    if (outsideReader) {
      this.libraryNotesFilters = toggleNotesTypeColor(this.libraryNotesFilters, kind, color);
      this.refreshLibraryNotesView();
    } else {
      this.notesFilters = toggleNotesTypeColor(this.notesFilters, kind, color);
      this.refreshNotesView();
    }
  }

  private invertNotesType(kind: string, outsideReader: boolean = false): void {
    if (outsideReader) {
      this.libraryNotesFilters = toggleNotesTypeColors(this.libraryNotesFilters, kind);
      this.refreshLibraryNotesView();
    } else {
      this.notesFilters = toggleNotesTypeColors(this.notesFilters, kind);
      this.refreshNotesView();
    }
  }

  private showNotesBookmarks(show: boolean, outsideReader: boolean = false): void {
    if (outsideReader) {
      this.libraryNotesFilters = { enabledTypeColors: this.libraryNotesFilters.enabledTypeColors.slice(), showBookmarks: show };
      this.refreshLibraryNotesView();
    } else {
      this.notesFilters = { enabledTypeColors: this.notesFilters.enabledTypeColors.slice(), showBookmarks: show };
      this.refreshNotesView();
    }
  }

  private resetNotesFilters(outsideReader: boolean = false): void {
    if (outsideReader) {
      this.libraryNotesFilters = defaultNotesFilters();
      this.refreshLibraryNotesView();
    } else {
      this.notesFilters = defaultNotesFilters();
      this.refreshNotesView();
    }
  }

  private annotationColorLabel(color: string): string {
    switch (color.toLowerCase()) {
      case '#66ccff': return '蓝色';
      case '#ff0000': return '红色';
      case '#00ff00': return '绿色';
      case '#eb3bff': return '紫色';
      case '#ffd700': return '黄色';
      default: return '标记颜色';
    }
  }

  private notesColorEnabled(kind: string, color: string, outsideReader: boolean = false): boolean {
    const filters: NotesFilters = outsideReader ? this.libraryNotesFilters : this.notesFilters;
    return filters.enabledTypeColors.includes(notesTypeColorKey(kind, color));
  }

  private editNotesItem(item: NotesListItem): void {
    const annotation: ReaderAnnotation | undefined = this.annotations.find((value: ReaderAnnotation): boolean =>
      item.kind !== 'bookmark' && value.id === item.id && value.bookId === item.bookId);
    if (annotation !== undefined) this.editAnnotation(annotation, true);
  }

  private removeNotesItem(item: NotesListItem): void {
    const annotation: ReaderAnnotation | undefined = this.annotations.find((value: ReaderAnnotation): boolean =>
      item.kind !== 'bookmark' && value.id === item.id && value.bookId === item.bookId);
    if (annotation !== undefined) this.requestRemoveAnnotation(annotation);
  }

  private async setReaderPanel(panel: string): Promise<void> {
    const nextPanel: string = this.panel === panel ? '' : panel;
    if (nextPanel !== 'notes') this.notesFilterOpen = false;
    if (nextPanel !== 'settings') this.readerOtherOpen = false;
    if (nextPanel !== 'selection') this.pendingAutoSelectionId = '';
    if (nextPanel !== 'search' && this.searchRunning) this.cancelSearch();
    this.panel = nextPanel;
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || this.notesImporting) return;
    if (this.panel === 'bookmarks') {
      const items: Bookmark[] = await this.store.getBookmarks(book.id);
      if (this.isReaderSession(book.id, sessionId)) {
        this.bookmarks = items;
        this.refreshNotesView();
      }
    }
    if (this.panel === 'notes') {
      try {
        await this.loadReaderAnnotations(book, sessionId);
      } catch (error) {
        if (this.isReaderSession(book.id, sessionId)) this.showNotice('笔记暂不可用：' + this.errorText(error));
      }
    }
  }

  private async toggleBookmark(): Promise<void> {
    const original: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (original === null || this.annotationsLoading || this.annotationsInitializing ||
      !this.isReaderSession(original.id, sessionId)) return;
    try {
      if (!(await this.requestSnapshot(original, sessionId))) {
        if (this.isReaderSession(original.id, sessionId)) {
          this.showNotice('尚未确认当前阅读位置，请稍后再添加书签。');
        }
        return;
      }
      const book: Book | null = this.activeBook;
      if (book === null || !this.isReaderSession(original.id, sessionId) || book.location.length === 0) return;
      await this.store.addBookmark(book.id, book.location, book.chapterLabel, book.progress, '');
      if (!this.isReaderSession(book.id, sessionId)) return;
      const items: Bookmark[] = await this.store.getBookmarks(book.id);
      if (!this.isReaderSession(book.id, sessionId)) return;
      this.bookmarks = items;
      this.refreshNotesView();
      this.panel = 'bookmarks';
      this.getUIContext().getPromptAction().showToast({ message: '书签已保存', duration: 1800 });
    } catch (error) {
      if (this.isReaderSession(original.id, sessionId)) this.showNotice(this.errorText(error));
    }
  }

  private async jumpTo(target: string): Promise<void> {
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || !this.isReaderSession(book.id, sessionId)) return;
    await this.sendCommand({ type: 'go', bookId: book.id, sessionId: sessionId, target: target });
    if (this.isReaderSession(book.id, sessionId)) this.panel = '';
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
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || bookmark.bookId !== book.id || this.annotationsLoading || this.annotationsInitializing ||
      !this.isReaderSession(book.id, sessionId)) return;
    try {
      await this.store.removeBookmark(bookmark.id);
      if (!this.isReaderSession(book.id, sessionId)) return;
      const items: Bookmark[] = await this.store.getBookmarks(book.id);
      if (this.isReaderSession(book.id, sessionId)) {
        this.bookmarks = items;
        this.refreshNotesView();
      }
    } catch (error) {
      if (this.isReaderSession(book.id, sessionId)) this.showNotice('删除书签失败：' + this.errorText(error));
    }
  }

  private requestRemoveBook(book: Book): void {
    if (this.route !== 'shelf' || this.isLoading || this.removingBook || this.importingBooks || this.groupBusy || this.groupPanel) return;
    this.pendingRemoval = book;
  }

  private async confirmRemoveBook(): Promise<void> {
    const book: Book | null = this.pendingRemoval;
    if (book === null || this.removingBook || this.route !== 'shelf') return;
    this.removingBook = true;
    try {
      await this.removeBook(book);
    } finally {
      this.removingBook = false;
      this.pendingRemoval = null;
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

  private async closeImagePreview(): Promise<void> {
    if (!this.imagePreviewOpen || this.closingImagePreview) return;
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || this.route !== 'reader') return;
    this.closingImagePreview = true;
    try {
      const response: string = await this.sendCommand({ type: 'closeImagePreview', bookId: book.id, sessionId: sessionId });
      if (this.activeSessionId !== sessionId) return;
      if (response === 'accepted') this.imagePreviewOpen = false;
      else this.showNotice('图片预览暂时无法关闭，请使用图片上方的关闭按钮。');
    } catch (_) {
      if (this.activeSessionId === sessionId) this.showNotice('图片预览暂时无法关闭，请使用图片上方的关闭按钮。');
    } finally {
      if (this.activeSessionId === sessionId) this.closingImagePreview = false;
    }
  }

  onBackPress(): boolean {
    if (this.noticeText.length > 0) {
      this.clearNotice();
      return true;
    }
    if (this.route === 'librarySearch') {
      this.openShelf();
      return true;
    }
    if (this.libraryPendingRemoval !== null) {
      if (!this.libraryNotesSaving) this.libraryPendingRemoval = null;
      return true;
    }
    if (this.libraryEditingAnnotation !== null) {
      this.closeLibraryAnnotationEditor();
      return true;
    }
    if (this.route === 'bookNotes' && this.libraryExportOpen) {
      this.closeLibraryNotesExport();
      return true;
    }
    if (this.route === 'bookNotes' && this.libraryNotesFilterOpen) {
      this.libraryNotesFilterOpen = false;
      return true;
    }
    // PaperBoat usability difference: Back dismisses selection before leaving
    // this page; the pinned upstream has no equivalent explicit Back handler.
    if (this.route === 'bookNotes' && this.librarySelectionDeleteConfirm) {
      if (!this.libraryNotesSaving) this.librarySelectionDeleteConfirm = false;
      return true;
    }
    if (this.route === 'bookNotes' && this.isSelectingLibraryNotes()) {
      this.clearLibraryNoteSelection();
      return true;
    }
    if (this.pendingRemoval !== null) {
      if (!this.removingBook) this.pendingRemoval = null;
      return true;
    }
    if (this.groupPanel) {
      this.closeGroupPanel();
      return true;
    }
    if (this.pendingAnnotationRemoval !== null) {
      if (!this.notesImporting) this.pendingAnnotationRemoval = null;
      return true;
    }
    if (this.pendingNotesImport !== null) {
      this.cancelNotesImport();
      return true;
    }
    if (this.route === 'reader' && this.readerOtherOpen) {
      this.readerOtherOpen = false;
      return true;
    }
    if (this.route === 'reader' && this.panel === 'notes' && this.notesFilterOpen) {
      this.notesFilterOpen = false;
      return true;
    }
    if (this.panel.length > 0 && this.route === 'reader') {
      this.cancelSearch();
      if (this.panel === 'selection') this.clearSelectionPanel();
      else this.panel = '';
      return true;
    }
    if (this.route === 'reader' && (this.imagePreviewOpen || this.closingImagePreview)) {
      void this.closeImagePreview();
      return true;
    }
    if (this.route === 'reader') {
      void this.closeReader();
      return true;
    }
    if (this.route === 'bookNotes') {
      void this.openGlobalNotes();
      return true;
    }
    if (this.route === 'settings' && this.settingsSection !== 'main') {
      this.backAnnotationSettings();
      return true;
    }
    if (this.route !== 'shelf') {
      this.invalidateNotesNavigation();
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
      } else if (this.route === 'bookNotes') {
        this.libraryBookNotesPage();
      } else if (this.route === 'librarySearch') {
        this.librarySearchPage();
      } else {
        Column() {
          if (this.route === 'notes') {
            this.globalNotesPage();
          } else if (this.route === 'settings') {
            this.settingsPage();
          } else {
            this.shelfPage();
          }
          this.bottomDock();
        }.width('100%').height('100%');
      }
      if (this.libraryExportOpen) this.libraryNotesExportPanel();
      if (this.libraryEditingAnnotation !== null) this.libraryAnnotationEditor();
      if (this.libraryPendingRemoval !== null) this.libraryNoteRemovalPanel();
      if (this.groupPanel) this.shelfGroupPanel();
      if (this.pendingRemoval !== null) {
        Column() {
          Column({ space: 14 }) {
            Text('移除《' + (this.pendingRemoval?.title ?? '') + '》？').fontSize(18).fontWeight(FontWeight.Medium)
              .fontColor('#273A32').width('100%');
            Text('将删除本机副本、阅读进度及书签，原始文件不受影响。').fontSize(14).fontColor('#728078').width('100%');
            Row({ space: 12 }) {
              Button('取消').fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.removingBook)
                .onClick((): void => { this.pendingRemoval = null; });
              Button(this.removingBook ? '正在移除…' : '确认移除').fontColor('#FFFFFF')
                .backgroundColor('#946750').layoutWeight(1).enabled(!this.removingBook)
                .onClick((): void => { void this.confirmRemoveBook(); });
            }.width('100%');
          }.padding(22).width('86%').backgroundColor('#FFFDF7').borderRadius(22)
            .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
        }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000')
          .onClick((): void => {});
      }
      if (this.pendingAnnotationRemoval !== null) {
        this.annotationRemovalPanel();
      }
      if (this.pendingNotesImport !== null) {
        this.notesImportConfirmPanel();
      }
      if (this.noticeText.length > 0) {
        Column() {
          Column({ space: 12 }) {
            Text(this.noticeText).fontSize(15).fontColor('#273A32').width('100%');
            Button('知道了').fontColor('#FFFFFF').backgroundColor('#315D53').onClick((): void => this.clearNotice());
          }.padding(20).width('86%').backgroundColor('#FFFDF7').borderRadius(22)
            .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
        }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000')
          .onClick((): void => {});
      }
    }
    .width('100%').height('100%').backgroundColor(this.themeBackground())
  }

  @Builder
  private annotationRemovalPanel() {
    Column() {
      Column({ space: 12 }) {
        Text('删除这条批注？').fontSize(18).fontWeight(FontWeight.Medium).fontColor('#273A32');
        Text(this.pendingAnnotationRemoval?.text ?? '').fontSize(13).fontColor('#728078').maxLines(4).width('100%');
        Text('同时删除附加想法，删除后无法撤销。').fontSize(12).fontColor('#8A6255').width('100%');
        Row({ space: 12 }) {
          Button('取消').fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1)
            .enabled(!this.notesImporting).onClick((): void => { this.pendingAnnotationRemoval = null; });
          Button(this.notesImporting ? '删除中…' : '确认删除').fontColor('#FFFFFF').backgroundColor('#946750')
            .layoutWeight(1).enabled(!this.notesImporting).onClick((): void => {
              if (this.pendingAnnotationRemoval !== null) void this.removeAnnotation(this.pendingAnnotationRemoval);
            });
        }.width('100%');
      }.padding(20).width('86%').backgroundColor('#FFFDF7').borderRadius(22)
        .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private notesImportConfirmPanel() {
    Column() {
      Column({ space: 12 }) {
        Text('确认导入 Anx 笔记？').fontSize(18).fontWeight(FontWeight.Medium).fontColor('#273A32');
        Text((this.pendingNotesImport?.match === 'exactMd5' ? '原文件 MD5 匹配。确认后最多导入 ' :
          '笔记未提供 MD5，仅匹配到书名和作者。确认后最多导入 ') +
          (this.pendingNotesImport?.payload.notes.length ?? 0).toString() + ' 条批注，内容相同的笔记会跳过，不覆盖现有想法。')
          .fontSize(13).fontColor('#728078').width('100%');
        Row({ space: 12 }) {
          Button('取消').fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1)
            .enabled(!this.notesImporting).onClick((): void => { this.cancelNotesImport(); });
          Button(this.notesImporting ? '导入中…' : '确认导入').fontColor('#FFFFFF').backgroundColor('#315D53')
            .layoutWeight(1).enabled(!this.notesImporting).onClick((): void => { void this.confirmNotesImport(); });
        }.width('100%');
      }.padding(20).width('86%').backgroundColor('#FFFDF7').borderRadius(22)
        .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private bottomDock() {
    Row({ space: 10 }) {
      Button(this.route === 'shelf' ? '▤  书架' : '书架')
        .fontSize(14).fontWeight(this.route === 'shelf' ? FontWeight.Medium : FontWeight.Regular)
        .fontColor(this.route === 'shelf' ? '#315D53' : '#7B887F')
        .backgroundColor(this.route === 'shelf' ? '#E5ECE4' : '#00000000')
        .borderRadius(18).layoutWeight(1).height(46)
        .onClick((): void => { this.openShelf(); });
      Button(this.route === 'notes' ? '▧  笔记' : '笔记')
        .fontSize(14).fontWeight(this.route === 'notes' ? FontWeight.Medium : FontWeight.Regular)
        .fontColor(this.route === 'notes' ? '#315D53' : '#7B887F')
        .backgroundColor(this.route === 'notes' ? '#E5ECE4' : '#00000000')
        .borderRadius(18).layoutWeight(1).height(46)
        .onClick((): void => { void this.openGlobalNotes(); });
      Button(this.route === 'settings' ? '⚙  设置' : '设置')
        .fontSize(14).fontWeight(this.route === 'settings' ? FontWeight.Medium : FontWeight.Regular)
        .fontColor(this.route === 'settings' ? '#315D53' : '#7B887F')
        .backgroundColor(this.route === 'settings' ? '#E5ECE4' : '#00000000')
        .borderRadius(18).layoutWeight(1).height(46)
        .onClick((): void => { void this.openSettings(); });
    }
    .width('100%').height(68).padding({ left: 26, right: 26, top: 8, bottom: 10 })
    .backgroundColor('#FFFEFA');
  }

  @Builder
  private librarySearchPage() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Button('‹').fontSize(27).fontColor('#273A32').backgroundColor('#00000000').accessibilityText('返回书架')
          .onClick((): void => { this.openShelf(); });
        TextInput({ placeholder: '搜索书籍或笔记', text: this.librarySearchDraft })
          .fontSize(15).backgroundColor('#E8ECE5').borderRadius(14).layoutWeight(1).maxLength(256).defaultFocus(true)
          .onChange((value: string): void => { this.changeLibrarySearchDraft(value); })
          .onSubmit((): void => { void this.startLibrarySearch(); });
        if (this.librarySearchDraft.length > 0) {
          Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000').accessibilityText('清除搜索')
            .onClick((): void => { this.changeLibrarySearchDraft(''); });
        }
        Button('搜索').fontSize(13).fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(14)
          .onClick((): void => { void this.startLibrarySearch(); });
      }.width('100%');
      if (this.librarySearchLoading) {
        Column({ space: 12 }) {
          LoadingProgress().color('#315D53').width(36).height(36);
          Text('正在搜索…').fontSize(14).fontColor('#728078');
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else if (this.librarySearchError.length > 0) {
        Column({ space: 12 }) {
          Text(this.librarySearchError).fontSize(14).fontColor('#946750').width('100%');
          Button('重试').fontColor('#315D53').backgroundColor('#E5ECE4')
            .onClick((): void => { void this.startLibrarySearch(); });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else if (this.librarySearchQuery.length === 0) {
        Text('开始输入以搜索').fontSize(16).fontColor('#87928A')
          .width('100%').layoutWeight(1).textAlign(TextAlign.Center);
      } else {
        List({ space: 10 }) {
          ListItem() {
            Text('书籍').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#273A32').width('100%').padding({ top: 8, bottom: 4 });
          }
          if (this.librarySearchResults.books.length === 0) {
            ListItem() {
              Text('这里什么都没有').fontSize(14).fontColor('#87928A').width('100%').padding(16);
            }
          } else {
            ForEach(this.librarySearchResults.books, (book: Book) => {
              ListItem() {
                Column({ space: 8 }) {
                  Text(book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor('#273A32').width('100%');
                  Text(book.author.length > 0 ? book.author : '未知作者').fontSize(14).fontColor('#728078').width('100%');
                  Text('阅读进度 ' + (book.progress * 100).toFixed(1) + '%').fontSize(12).fontColor('#87928A').width('100%');
                }.width('100%').padding(16).backgroundColor('#FFFEFA').borderRadius(16)
                  .onClick((): void => { void this.openLibrarySearchBook(book); });
              }
            }, (book: Book): string => JSON.stringify([book.id, book.title, book.author, book.progress.toString()]));
          }
          ListItem() {
            Text('笔记').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#273A32').width('100%').padding({ top: 14, bottom: 4 });
          }
          if (this.librarySearchResults.noteGroups.length === 0) {
            ListItem() {
              Text('这里什么都没有').fontSize(14).fontColor('#87928A').width('100%').padding(16);
            }
          } else {
            ForEach(this.librarySearchResults.noteGroups, (group: LibrarySearchGroup) => {
              ListItemGroup({ space: 10 }) {
                ListItem() {
                  Text(group.book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor('#52645A')
                    .width('100%').padding({ top: 10, bottom: 4 });
                }
                ForEach(group.notes, (note: LibrarySearchNote) => {
                  ListItem() {
                    Column({ space: 8 }) {
                      Text(note.kind === 'bookmark' ? '书签' : note.kind === 'underline' ? '下划线' : '高亮')
                        .fontSize(12).fontColor(note.kind === 'bookmark' ? '#65776D' : note.color).width('100%');
                      Text(note.text || note.chapter || '阅读位置').fontSize(15).fontColor('#34483E').width('100%');
                      if (note.note.length > 0) {
                        Text('想法：' + note.note).fontSize(14).fontColor('#718078').width('100%');
                      }
                      Text(note.chapter).fontSize(12).fontColor('#87928A').width('100%');
                      Text(new Date(note.createdAt).toLocaleString()).fontSize(11).fontColor('#87928A').width('100%');
                    }.width('100%').padding(16).backgroundColor('#FFFEFA').borderRadius(16)
                      .onClick((): void => { void this.jumpToLibrarySearchNote(group, note); });
                  }
                }, (note: LibrarySearchNote): string => JSON.stringify([note.kind, note.id, note.location, note.text,
                  note.note, note.chapter, note.createdAt.toString(), note.updatedAt.toString()]));
              }
            }, (group: LibrarySearchGroup): string => this.librarySearchResultId + ':' + group.book.id);
          }
        }.width('100%').layoutWeight(1);
      }
    }.width('100%').height('100%').padding(16).backgroundColor('#F6F4ED');
  }

  @Builder
  private globalNotesPage() {
    Column({ space: 14 }) {
      Row() {
        Text('笔记').fontSize(28).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        Button('刷新').fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4')
          .onClick((): void => { void this.reloadGlobalNotes(); });
      }.width('100%');
      if (this.globalNotesLoading) {
        Text('正在载入笔记…').fontSize(13).fontColor('#728078').width('100%');
      }
      if (this.globalNotesError.length > 0) {
        Text(this.globalNotesError).fontSize(14).fontColor('#946750').width('100%');
        Button('重试').fontColor('#315D53').backgroundColor('#E5ECE4').onClick((): void => { void this.reloadGlobalNotes(); });
      } else {
        Text(this.totalLibraryNotes().toString() + ' 条笔记 · ' + this.globalNotesBooks.length.toString() + ' 本书')
          .fontSize(14).fontColor('#728078').width('100%');
        if (!this.globalNotesLoading && this.globalNotesBooks.length === 0) {
          Column({ space: 12 }) {
            Text('还没有笔记').fontSize(20).fontColor('#52645A');
            Text('在阅读时添加高亮、下划线或书签，它们会出现在这里。').fontSize(14).fontColor('#859187').textAlign(TextAlign.Center);
            Button('去阅读').fontColor('#FFFFFF').backgroundColor('#315D53').onClick((): void => { this.openShelf(); });
          }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(24);
        } else {
          List({ space: 12 }) {
            LazyForEach(this.globalNotesDataSource, (item: NotesBookSummary) => {
              ListItem() {
                Row({ space: 16 }) {
                  Text(item.book.title.substring(0, 1) || '书').fontSize(30).fontColor('#315D53').width(62).height(86)
                    .textAlign(TextAlign.Center).backgroundColor('#E5ECE4').borderRadius(10);
                  Column({ space: 9 }) {
                    Text(item.book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor('#273A32').maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                    Text(item.numberOfNotes.toString() + ' 条笔记').fontSize(14).fontColor('#52645A').width('100%');
                    Text('阅读进度 ' + (item.book.progress * 100).toFixed(1) + '%').fontSize(12).fontColor('#859187').width('100%');
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start);
                  Text('›').fontSize(25).fontColor('#859187');
                }.padding(16).width('100%').backgroundColor('#FFFEFA').borderRadius(18)
                  .accessibilityText(item.book.title + '，' + item.numberOfNotes.toString() + '条笔记')
                  .onClick((): void => { void this.openLibraryNotes(item.book.id); });
              }
            }, (item: NotesBookSummary): string => this.globalNotesDataSource.dataKey(item));
          }.width('100%').layoutWeight(1);
        }
      }
    }.width('100%').layoutWeight(1).padding(20).backgroundColor('#F6F4ED');
  }

  @Builder
  private libraryNotesExportPanel() {
    Column() {
      Column({ space: 14 }) {
        Row() {
          Text((this.libraryExportSelectedOnly ? '所选导出 · ' : '整书导出 · ') + this.libraryExportCount.toString() + ' 条')
            .fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
          Button('×').fontSize(24).fontColor('#52645A').backgroundColor('#00000000')
            .enabled(!this.libraryNotesExporting).onClick((): void => { this.closeLibraryNotesExport(); });
        }.width('100%');
        Row({ space: 10 }) {
          Button('时间' + (this.notesExportPreferences.sortField === 'createdTime' ? (this.notesExportPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
            .fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.changeNotesExportPreferences('createdTime'); });
          Button('章节' + (this.notesExportPreferences.sortField === 'cfi' ? (this.notesExportPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
            .fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.changeNotesExportPreferences('cfi'); });
        }.width('100%');
        if (this.notesExportPreferences.sortField === 'cfi') {
          Row() {
            Text('合并相邻同名章节').fontSize(14).fontColor('#34483E').layoutWeight(1);
            Toggle({ type: ToggleType.Switch, isOn: this.notesExportPreferences.mergeChapters }).selectedColor('#315D53')
              .enabled(!this.libraryNotesExporting).onChange((value: boolean): void => { void this.changeNotesExportPreferences('', value); });
          }.width('100%');
        }
        Row({ space: 8 }) {
          Button('Copy').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('copy'); });
          Button('Markdown').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('markdown'); });
          Button('Text').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('text'); });
        }.width('100%');
        Row({ space: 8 }) {
          Button('GBK CSV').fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('csv'); });
          Button('JSON v1').fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('json'); });
        }.width('100%');
        Text(this.libraryNotesExporting ? '正在处理，请勿重复操作…' : '导出包含书签和被筛选隐藏的所选项；CSV/JSON 不合并章节。')
          .fontSize(12).fontColor('#728078').width('100%');
        Text('JSON 包含原文件 MD5；包含书签的本机导入往返仍待接入。CSV 无法无损编码的字符会在保存前报错。')
          .fontSize(11).fontColor('#946750').width('100%');
      }.padding(18).width('94%').backgroundColor('#FFFEFA').borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.End).padding({ bottom: 10 })
      .backgroundColor('#55000000').onClick((): void => {});
  }

  @Builder
  private libraryBookNotesPage() {
    Stack() {
      Column({ space: 12 }) {
        Row() {
          Button('‹').fontSize(27).fontColor('#273A32').backgroundColor('#00000000').accessibilityText('返回全局笔记')
            .onClick((): void => { void this.openGlobalNotes(); });
          Text(this.libraryNotesBook?.title ?? '笔记').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#273A32')
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1);
          Button('刷新').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').enabled(!this.libraryNotesSaving && !this.libraryNotesExporting && !this.libraryExportOpen)
            .onClick((): void => { void this.reloadLibraryNotes(); });
        }.width('100%');
        if (this.libraryNotesLoading) {
          Text('正在载入本书笔记…').fontSize(14).fontColor('#728078').width('100%');
        }
        if (this.libraryNotesError.length > 0) {
          Text(this.libraryNotesError).fontSize(14).fontColor('#946750').width('100%');
          Button('重试').fontColor('#315D53').backgroundColor('#E5ECE4').onClick((): void => { void this.reloadLibraryNotes(); });
        } else if (this.libraryNotesBook !== null) {
          Row() {
            if (this.isSelectingLibraryNotes()) {
              Button((this.libraryNotesList.length > 0 && this.librarySelectedNoteIds.length === this.libraryNotesList.length ? '清除全选' : '全选') +
                ' · 已选 ' + this.librarySelectedNoteIds.length.toString())
                .fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').enabled(this.libraryNotesActionReady(true))
                .onClick((): void => { this.selectAllVisibleLibraryNotes(); });
              Button(this.libraryNotesSaving ? '删除中…' : this.librarySelectionDeleteConfirm ? '确认删除' : '删除')
                .fontSize(12).fontColor('#946750').backgroundColor('#F1ECE4').enabled(this.libraryNotesActionReady(true))
                .onClick((): void => { void this.removeSelectedLibraryNotes(); });
              Button('所选导出').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4')
                .enabled(this.libraryNotesActionReady(true)).onClick((): void => { this.openLibraryNotesExport(true); });
              Blank();
            } else {
              Text(this.libraryNotesList.length.toString() + ' 条笔记').fontSize(13).fontColor('#728078').layoutWeight(1);
              Button('导出全部').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4')
                .enabled(this.libraryNotesActionReady()).onClick((): void => { this.openLibraryNotesExport(); });
            }
            Button('筛选').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4')
              .enabled(this.libraryNotesActionReady(true)).onClick((): void => {
                this.librarySelectionDeleteConfirm = false;
                this.libraryNotesFilterOpen = true;
              });
          }.width('100%');
          if (this.libraryNotesList.length === 0 && !this.libraryNotesLoading) {
            Column({ space: 12 }) {
              Text(this.libraryAnnotations.length + this.libraryBookmarks.length === 0 ? '还没有笔记' : '没有符合筛选条件的笔记')
                .fontSize(16).fontColor('#65776D');
              if (this.libraryAnnotations.length + this.libraryBookmarks.length > 0) {
                Button('重置筛选').fontColor('#315D53').backgroundColor('#E5ECE4').onClick((): void => { this.resetNotesFilters(true); });
              }
            }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
          } else {
            List({ space: 10 }) {
              LazyForEach(this.libraryNotesDataSource, (item: NotesListItem) => {
                ListItem() {
                  Column({ space: 8 }) {
                    Column({ space: 8 }) {
                      Row() {
                        if (this.isSelectingLibraryNotes()) {
                          Text(this.isLibraryNoteSelected(item) ? '●' : '○').fontSize(19).fontColor('#315D53')
                            .accessibilityText(this.isLibraryNoteSelected(item) ? '已选择' : '未选择');
                        }
                        Text(item.kind === 'bookmark' ? '书签' : item.kind === 'underline' ? '下划线' : '高亮')
                          .fontSize(12).fontColor(item.kind === 'bookmark' ? '#65776D' : item.color).layoutWeight(1);
                        Text((item.progress * 100).toFixed(1) + '%').fontSize(12).fontColor('#87928A');
                      }.width('100%');
                      Text(item.text || item.chapter || '阅读位置').fontSize(15).fontColor('#34483E').width('100%');
                      if (item.note.length > 0) Text('想法：' + item.note).fontSize(14).fontColor('#718078').width('100%');
                      Text(item.chapter).fontSize(12).fontColor('#87928A').width('100%');
                      Text(new Date(item.createdAt).toLocaleString()).fontSize(11).fontColor('#87928A').width('100%');
                    }.width('100%').onClick((): void => { void this.jumpFromLibraryNotes(item); })
                      .gesture(LongPressGesture({ repeat: false }).onAction((): void => { this.toggleLibraryNoteSelection(item); }));
                    if (!this.isSelectingLibraryNotes()) {
                      Row({ space: 10 }) {
                        Button('跳转').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').enabled(this.libraryNotesActionReady())
                          .onClick((): void => { void this.jumpFromLibraryNotes(item); });
                        if (item.kind !== 'bookmark') {
                          Button('编辑').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').enabled(this.libraryNotesActionReady())
                            .onClick((): void => { this.editLibraryAnnotation(item); });
                        }
                        Button('删除').fontSize(12).fontColor('#946750').backgroundColor('#F1ECE4').enabled(this.libraryNotesActionReady())
                          .onClick((): void => { this.requestLibraryNoteRemoval(item); });
                      }.width('100%');
                    }
                  }.width('100%').padding(16).backgroundColor(this.isLibraryNoteSelected(item) ? '#E5ECE4' : '#FFFEFA').borderRadius(16)
                    .border({ width: this.isLibraryNoteSelected(item) ? 2 : 0, color: '#315D53' });
                }
              }, (item: NotesListItem): string => this.libraryNotesDataSource.dataKey(item) +
                (this.isSelectingLibraryNotes() ? ':selecting' : ':browse') + (this.isLibraryNoteSelected(item) ? ':selected' : ':unselected'));
            }.width('100%').layoutWeight(1);
          }
        }
      }.width('100%').height('100%').padding(16).backgroundColor('#F6F4ED');
      if (this.libraryNotesFilterOpen) this.notesFiltersPanel(true);
    }.width('100%').height('100%');
  }

  @Builder
  private libraryAnnotationEditor() {
    Column() {
      Column({ space: 12 }) {
        Row() {
          Text('编辑笔记').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
          Button('×').fontSize(23).fontColor('#52645A').backgroundColor('#00000000')
            .accessibilityText('关闭笔记编辑').onClick((): void => { this.closeLibraryAnnotationEditor(); });
        }.width('100%');
        Scroll() {
          Column({ space: 12 }) {
            Text(this.libraryEditingAnnotation?.text ?? '').fontSize(14).fontColor('#65776D').width('100%');
            Row({ space: 10 }) {
              Button(this.libraryAnnotationKind === 'highlight' ? '高亮 ✓' : '高亮').fontColor('#315D53').backgroundColor('#E5ECE4')
                .layoutWeight(1).enabled(!this.libraryNotesSaving).onClick((): void => { this.libraryAnnotationKind = 'highlight'; });
              Button(this.libraryAnnotationKind === 'underline' ? '下划线 ✓' : '下划线').fontColor('#315D53').backgroundColor('#E5ECE4')
                .layoutWeight(1).enabled(!this.libraryNotesSaving).onClick((): void => { this.libraryAnnotationKind = 'underline'; });
            }.width('100%');
            Row({ space: 16 }) {
              ForEach(ANNOTATION_COLORS, (color: string) => {
                Button(this.libraryAnnotationColor === color ? '✓' : '').fontColor('#273A32').width(30).height(30).borderRadius(15)
                  .backgroundColor(color).accessibilityText(this.annotationColorLabel(color))
                  .enabled(!this.libraryNotesSaving).onClick((): void => { this.libraryAnnotationColor = color; });
              }, (color: string): string => color);
            }.width('100%').justifyContent(FlexAlign.Center);
            TextArea({ placeholder: '写下你的想法', text: this.libraryAnnotationNote }).fontSize(15).height(140)
              .backgroundColor('#F2F3ED').borderRadius(12).onChange((value: string): void => { this.libraryAnnotationNote = value.substring(0, 10000); });
          }.width('100%');
        }.width('100%').layoutWeight(1);
        Button(this.libraryNotesSaving ? '保存中…' : '保存').fontColor('#FFFFFF').backgroundColor('#315D53').width('100%')
          .enabled(this.libraryNotesActionReady()).onClick((): void => { void this.saveLibraryAnnotation(); });
      }.padding(18).width('94%').height('76%').backgroundColor('#FFFEFA').borderRadius(20);
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private libraryNoteRemovalPanel() {
    Column() {
      Column({ space: 14 }) {
        Text('删除这条笔记？').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#273A32').width('100%');
        Text(this.libraryPendingRemoval?.text || this.libraryPendingRemoval?.chapter || '阅读位置')
          .fontSize(14).fontColor('#728078').maxLines(5).width('100%');
        Text('删除后无法撤销。').fontSize(13).fontColor('#946750').width('100%');
        Row({ space: 12 }) {
          Button('取消').fontColor('#315D53').backgroundColor('#E5ECE4').layoutWeight(1).enabled(!this.libraryNotesSaving)
            .onClick((): void => { this.libraryPendingRemoval = null; });
          Button(this.libraryNotesSaving ? '删除中…' : '确认删除').fontColor('#FFFFFF').backgroundColor('#946750')
            .layoutWeight(1).enabled(!this.libraryNotesSaving).onClick((): void => { void this.confirmLibraryNoteRemoval(); });
        }.width('100%');
      }.padding(22).width('88%').backgroundColor('#FFFEFA').borderRadius(20);
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private shelfGroupPanel() {
    Column() {
      Column({ space: 12 }) {
        Row() {
          Column({ space: 3 }) {
            Text(this.groupBookTarget === null ? '书架分组' : '选择分组')
              .fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32');
            if (this.groupBookTarget !== null) {
              Text(this.groupBookTarget.title).fontSize(12).fontColor('#78867D')
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
            }
          }.alignItems(HorizontalAlign.Start).layoutWeight(1);
          Button('×').fontSize(23).fontColor('#52645A').backgroundColor('#00000000')
            .enabled(!this.groupBusy).onClick((): void => { this.closeGroupPanel(); });
        }.width('100%');
        if (this.groupBookTarget !== null) {
          Button('未分组').fontSize(14).fontColor('#315D53').backgroundColor('#E5ECE4')
            .borderRadius(14).width('100%').enabled(!this.groupBusy)
            .onClick((): void => { void this.chooseShelfGroup('ungrouped'); });
          if (this.shelfGroups.length === 0) {
            Column({ space: 8 }) {
              Text('还没有自定义分组').fontSize(14).fontColor('#65776D');
              Text('可以在下方新建分组并直接归入这本书。').fontSize(12).fontColor('#8A978F');
            }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
          } else {
            List({ space: 7 }) {
              ForEach(this.shelfGroups, (group: ShelfGroup) => {
                ListItem() {
                  Button(group.name).fontSize(14).fontColor('#315D53').backgroundColor('#F1F3ED')
                    .borderRadius(14).width('100%').enabled(!this.groupBusy)
                    .onClick((): void => { void this.chooseShelfGroup(group.id); });
                }
              }, (group: ShelfGroup): string => group.id);
            }.width('100%').layoutWeight(1);
          }
        } else {
          Row({ space: 8 }) {
            Button(this.shelfSettings.group === 'all' ? '全部书籍 ✓' : '全部书籍').fontSize(12)
              .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12).layoutWeight(1)
              .onClick((): void => { void this.chooseShelfGroup('all'); });
            Button(this.shelfSettings.group === 'ungrouped' ? '未分组 ✓' : '未分组').fontSize(12)
              .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12).layoutWeight(1)
              .onClick((): void => { void this.chooseShelfGroup('ungrouped'); });
          }.width('100%');
          if (this.shelfGroups.length === 0) {
            Column({ space: 8 }) {
              Text('还没有自定义分组').fontSize(14).fontColor('#65776D');
              Text('创建分组后，可从书籍卡片中将书移入。').fontSize(12).fontColor('#8A978F');
            }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
          } else {
            List({ space: 7 }) {
              ForEach(this.shelfGroups, (group: ShelfGroup) => {
                ListItem() {
                  if (this.renamingGroupId === group.id) {
                    Row({ space: 6 }) {
                      TextInput({ placeholder: '分组名称', text: this.groupNameDraft })
                        .fontSize(13).layoutWeight(1).backgroundColor('#F1F3ED').borderRadius(12)
                        .enabled(!this.groupBusy)
                        .onChange((value: string): void => { this.groupNameDraft = value.substring(0, 40); });
                      Button('保存').fontSize(11).fontColor('#FFFFFF').backgroundColor('#315D53')
                        .enabled(!this.groupBusy).onClick((): void => { void this.renameShelfGroup(group); });
                      Button('取消').fontSize(11).fontColor('#65776D').backgroundColor('#E5ECE4')
                        .enabled(!this.groupBusy).onClick((): void => { this.renamingGroupId = ''; this.groupNameDraft = ''; });
                    }.width('100%');
                  } else {
                    Row({ space: 6 }) {
                      Button(group.name + (this.shelfSettings.group === group.id ? ' ✓' : ''))
                        .fontSize(12).fontColor('#315D53').backgroundColor('#F1F3ED').borderRadius(12)
                        .layoutWeight(1).onClick((): void => { void this.chooseShelfGroup(group.id); });
                      Button('改名').fontSize(10).fontColor('#60746A').backgroundColor('#E5ECE4')
                        .borderRadius(10).onClick((): void => {
                          this.renamingGroupId = group.id;
                          this.groupNameDraft = group.name;
                          this.confirmDeleteGroupId = '';
                        });
                      Button(this.confirmDeleteGroupId === group.id ? '确认删除' : '删除').fontSize(10)
                        .fontColor('#8A6255').backgroundColor('#F1ECE4').borderRadius(10)
                        .enabled(!this.groupBusy).onClick((): void => { void this.deleteShelfGroup(group); });
                    }.width('100%');
                  }
                }
              }, (group: ShelfGroup): string => group.id);
            }.width('100%').layoutWeight(1);
          }
        }
        Row({ space: 7 }) {
          TextInput({ placeholder: this.renamingGroupId.length > 0 ? '输入新名称' : '新建分组名称', text: this.groupNameDraft })
            .fontSize(13).backgroundColor('#F1F3ED').borderRadius(12).layoutWeight(1)
            .enabled(!this.groupBusy && this.renamingGroupId.length === 0)
            .onChange((value: string): void => { this.groupNameDraft = value.substring(0, 40); });
          Button(this.groupBusy ? '处理中…' : '新建').fontSize(12).fontColor('#FFFFFF')
            .backgroundColor('#315D53').borderRadius(13).enabled(!this.groupBusy && this.renamingGroupId.length === 0)
            .onClick((): void => { void this.createShelfGroup(); });
        }.width('100%');
        Text(this.groupBookTarget === null ? '删除分组不会删除书籍，成员会回到未分组。' : '每本书只属于一个分组；移入新组会替换当前分组。')
          .fontSize(11).fontColor('#87928A').width('100%');
      }.padding(18).width('90%').height('78%').backgroundColor('#FFFEFA').borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000')
      .onClick((): void => {});
  }

  @Builder
  private shelfPage() {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 4 }) {
          Text($r('app.string.app_name')).fontSize(13).fontColor('#769086').fontWeight(FontWeight.Medium);
          Text('我的书架').fontSize(29).fontWeight(FontWeight.Bold).fontColor('#273A32');
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        Button('分组').fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(16)
          .onClick((): void => { this.openGroupPanel(); });
        Button('＋ 导入书籍').fontSize(13).fontWeight(FontWeight.Medium)
          .fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(18)
          .onClick((): void => { this.pickAndImport(); });
      }.width('100%').padding({ left: 22, right: 22, top: 24, bottom: 16 });
      Button('搜索书籍或笔记').fontSize(15).fontColor('#65776D').backgroundColor('#E8ECE5').borderRadius(16)
        .width('88%').height(44).margin({ bottom: 16 }).accessibilityText('搜索书籍或笔记')
        .onClick((): void => { this.openLibrarySearch(); });
      Row({ space: 8 }) {
        Text(this.books.length.toString() + ' 本书').fontSize(13).fontColor('#708077');
        Text('·').fontSize(14).fontColor('#A0AAA2');
        Text('仅保存在本机').fontSize(13).fontColor('#708077');
        Blank();
      }.width('100%').padding({ left: 24, right: 22, bottom: 16 });
      Row({ space: 8 }) {
        TextInput({ placeholder: '搜索书名或作者', text: this.shelfQuery })
          .fontSize(14).backgroundColor('#F2F3ED').borderRadius(13).layoutWeight(1)
          .onChange((value: string): void => { this.changeShelfQuery(value); });
        Button(this.shelfSortLabel()).fontSize(11).fontColor('#315D53').backgroundColor('#E5ECE4')
          .borderRadius(13).onClick((): void => { this.cycleShelfSort(); });
        Button(this.shelfStatusLabel()).fontSize(11).fontColor('#315D53').backgroundColor('#E5ECE4')
          .borderRadius(13).onClick((): void => { this.cycleShelfStatus(); });
      }.width('100%').padding({ left: 20, right: 20, bottom: 10 });
      Row({ space: 8 }) {
        Button(this.shelfSettings.format === 'all' ? '全部格式 ✓' : '全部格式').fontSize(11)
          .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
          .onClick((): void => { this.updateShelf(this.shelfSettings.sort, 'all', this.shelfSettings.status); });
        Button(this.shelfSettings.format === 'txt' ? 'TXT ✓' : 'TXT').fontSize(11)
          .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
          .onClick((): void => { this.updateShelf(this.shelfSettings.sort, 'txt', this.shelfSettings.status); });
        Button(this.shelfSettings.format === 'epub' ? 'EPUB ✓' : 'EPUB').fontSize(11)
          .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
          .onClick((): void => { this.updateShelf(this.shelfSettings.sort, 'epub', this.shelfSettings.status); });
        Text(this.shelfBooks.length.toString() + ' 本').fontSize(12).fontColor('#7A887F').layoutWeight(1).textAlign(TextAlign.End);
      }.width('100%').padding({ left: 22, right: 22, bottom: 8 });
      Scroll() {
        Row({ space: 7 }) {
          Button(this.shelfSettings.group === 'all' ? '全部 ✓' : '全部').fontSize(11)
            .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
            .onClick((): void => { this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, 'all'); });
          Button(this.shelfSettings.group === 'ungrouped' ? '未分组 ✓' : '未分组').fontSize(11)
            .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
            .onClick((): void => { this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, 'ungrouped'); });
          ForEach(this.shelfGroups, (group: ShelfGroup) => {
            Button(this.shelfSettings.group === group.id ? group.name + ' ✓' : group.name).fontSize(11)
              .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
              .onClick((): void => { this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, group.id); });
          }, (group: ShelfGroup): string => group.id);
        }.padding({ left: 22, right: 22, bottom: 8 });
      }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').height(40);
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
      } else if (this.shelfBooks.length === 0) {
        Column({ space: 12 }) {
          Text('没有匹配的书籍').fontSize(17).fontWeight(FontWeight.Medium).fontColor('#35473E');
          Text('试试清空搜索词或切换格式、进度筛选。').fontSize(13).fontColor('#819087');
          Button('清除筛选').fontSize(13).fontColor('#FFFFFF').backgroundColor('#315D53').borderRadius(16)
            .onClick((): void => { this.shelfQuery = ''; void this.updateShelf(this.shelfSettings.sort, 'all', 'all', 'all'); });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else {
        List({ space: 12 }) {
          ForEach(this.visibleShelf(), (book: Book) => {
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
                  Row({ space: 6 }) {
                    Text('分组 · ' + this.groupNameForBook(book.id)).fontSize(11).fontColor('#748579')
                      .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1);
                    Button('调整分组').fontSize(10).fontColor('#315D53').backgroundColor('#E5ECE4')
                      .borderRadius(11).height(28).onClick((): void => { this.openBookGroup(book); });
                  }.width('100%');
                  Row({ space: 8 }) {
                    Progress({ value: book.progress * 100, total: 100, type: ProgressType.Linear })
                      .color('#6C9380').backgroundColor('#E2E8DF').layoutWeight(1).height(4);
                    Text(Math.round(book.progress * 100).toString() + '%').fontSize(11).fontColor('#789083');
                  }.width('100%');
                  Row({ space: 8 }) {
                    Text(this.formatSize(book.size)).fontSize(11).fontColor('#A0A9A0');
                    Blank();
                    Button('移除').fontSize(11).fontColor('#8A766A').backgroundColor('#F1ECE4')
                      .borderRadius(12).onClick((): void => { this.requestRemoveBook(book); });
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
        if (this.shelfBooks.length > 50) {
          Row({ space: 12 }) {
            Button('上一页').fontSize(12).enabled(this.shelfPageIndex > 0)
              .onClick((): void => { this.shelfPageIndex--; });
            Text((this.shelfPageIndex + 1).toString() + ' / ' + Math.ceil(this.shelfBooks.length / 50).toString())
              .fontSize(12).fontColor('#65776D').layoutWeight(1).textAlign(TextAlign.Center);
            Button('下一页').fontSize(12).enabled((this.shelfPageIndex + 1) * 50 < this.shelfBooks.length)
              .onClick((): void => { this.shelfPageIndex++; });
          }.width('100%').padding({ left: 22, right: 22, bottom: 10 });
        }
      }
      if (this.importingBooks) {
        Button(this.importCancelRequested ? '当前书籍完成后停止' : '停止后续导入').fontSize(13)
          .fontColor('#315D53').backgroundColor('#E5ECE4').enabled(!this.importCancelRequested)
          .onClick((): void => { this.importCancelRequested = true; });
      }
      if (this.statusText.length > 0 && this.route === 'shelf') {
        Text(this.statusText).fontSize(13).fontColor('#728078').padding({ left: 22, right: 22, bottom: 12 });
      }
    }
    .width('100%').layoutWeight(1).backgroundColor(this.themeBackground());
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
        Button('搜索').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
          .borderRadius(15).onClick((): void => { this.setReaderPanel('search'); });
        Button('书签').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
           .borderRadius(15).onClick((): void => { this.setReaderPanel('bookmarks'); });
         Button('笔记').fontSize(13).fontColor(this.themeForeground()).backgroundColor('#E8ECE5')
           .borderRadius(15).onClick((): void => { void this.setReaderPanel('notes'); });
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
          if (this.readerOtherOpen) this.readerOtherSettingsPanel();
        } else if (this.panel === 'search') {
          this.searchPanel();
        } else if (this.panel === 'selection') {
          this.selectionPanel();
        } else if (this.panel === 'notes') {
          this.notesPanel();
          if (this.notesFilterOpen) this.notesFiltersPanel();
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
  private searchPanel() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text('搜索正文').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
          .onClick((): void => { this.cancelSearch(); this.panel = ''; });
      }.width('100%');
      Row({ space: 8 }) {
        TextInput({ placeholder: '输入关键词', text: this.searchQuery })
          .fontSize(15).backgroundColor('#F2F3ED').borderRadius(12).layoutWeight(1)
          .onChange((value: string): void => { this.searchQuery = value.substring(0, 100); })
          .onSubmit((): void => { void this.startSearch(); });
        Button(this.searchRunning ? '停止' : '搜索').fontSize(13).fontColor('#FFFFFF')
          .backgroundColor('#315D53').borderRadius(14)
          .onClick((): void => { if (this.searchRunning) this.cancelSearch(); else void this.startSearch(); });
      }.width('100%');
      if (this.searchStatus.length > 0) {
        Text(this.searchStatus).fontSize(12).fontColor('#728078').width('100%');
      }
      if (this.searchResults.length === 0 && !this.searchRunning) {
        Column({ space: 8 }) {
          Text(this.searchProgressLabel()).fontSize(15).fontColor('#65776D');
          Text('搜索结果只保存在当前阅读会话，不会上传书籍内容。').fontSize(12).fontColor('#8A978F');
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else {
        List({ space: 5 }) {
          ForEach(this.searchPageItems(), (item: ReaderSearchResult) => {
            ListItem() {
              Column({ space: 5 }) {
                Text(item.label || '正文命中').fontSize(13).fontWeight(FontWeight.Medium).fontColor('#34483E')
                  .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                Text(item.excerpt).fontSize(13).fontColor('#65776D').maxLines(3)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
              }.alignItems(HorizontalAlign.Start).width('100%').padding(12)
                .backgroundColor('#F6F5EF').borderRadius(14)
                .onClick((): void => { void this.jumpToSearch(item); });
            }
          }, (item: ReaderSearchResult, position: number): string => item.cfi + ':' + position.toString());
        }.width('100%').layoutWeight(1).padding({ left: 2, right: 2, bottom: 4 });
        if (this.searchResults.length > 20) {
          Row({ space: 12 }) {
            Button('上一页').fontSize(12).enabled(this.searchPage > 0)
              .onClick((): void => { this.searchPage--; });
            Text((this.searchPage + 1).toString() + ' / ' + Math.ceil(this.searchResults.length / 20).toString())
              .fontSize(12).fontColor('#65776D').layoutWeight(1).textAlign(TextAlign.Center);
            Button('下一页').fontSize(12).enabled((this.searchPage + 1) * 20 < this.searchResults.length)
              .onClick((): void => { this.searchPage++; });
          }.width('100%');
        }
      }
    }.width('90%').height('78%').position({ x: '5%', y: '10%' }).padding(16).backgroundColor('#FFFEFA')
      .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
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
  private selectionPanel() {
    if (this.selectedReaderSelection !== null) {
      Column({ space: 10 }) {
        Row() {
          Text(this.annotationListEditing ? '编辑笔记' : this.editingAnnotation === null ? '选中文本' : '批注和想法')
            .fontSize(16).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
          Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
            .accessibilityText('关闭选文菜单').onClick((): void => { this.clearSelectionPanel(); });
        }.width('100%');
        Scroll() {
          Column({ space: 10 }) {
            Text(this.selectedReaderSelection.text).fontSize(13).fontColor('#4F6258').maxLines(4)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
            Row({ space: 10 }) {
              Button(this.annotationKind === 'highlight' ? '高亮 ✓' : '高亮').fontSize(13)
                .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12).layoutWeight(1)
                .enabled(this.annotationActionReady()).onClick((): void => { void this.chooseAnnotationKind('highlight'); });
              Button(this.annotationKind === 'underline' ? '下划线 ✓' : '下划线').fontSize(13)
                .fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12).layoutWeight(1)
                .enabled(this.annotationActionReady()).onClick((): void => { void this.chooseAnnotationKind('underline'); });
            }.width('100%');
            Row({ space: 18 }) {
              ForEach(ANNOTATION_COLORS, (color: string) => {
                Button(this.annotationColor === color ? '✓' : '').fontColor('#273A32').width(32).height(32)
                  .borderRadius(16).backgroundColor(color).border({ width: this.annotationColor === color ? 3 : 1, color: '#315D53' })
                  .accessibilityText(this.annotationColorLabel(color) + (this.annotationColor === color ? ' 已选择' : ''))
                  .enabled(this.annotationActionReady()).onClick((): void => { void this.chooseAnnotationColor(color); });
              }, (color: string): string => color);
            }.width('100%').justifyContent(FlexAlign.Center);
            if (this.annotationThoughtOpen) {
              TextArea({ placeholder: '写下你的想法', text: this.annotationNote }).fontSize(14).height(100)
                .backgroundColor('#F2F3ED').borderRadius(12)
                .onChange((value: string): void => { this.annotationNote = value.substring(0, 10000); });
            }
            if (!this.annotationsReady) Text('批注尚未恢复，请打开笔记页重试后再保存。').fontSize(12).fontColor('#946750');
          }.width('100%');
        }.width('100%').layoutWeight(1);
        Row({ space: 8 }) {
          if (!this.annotationThoughtOpen) {
            Button('写想法').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(13)
              .layoutWeight(1).enabled(this.annotationActionReady()).onClick((): void => { void this.beginAnnotationThought(); });
          }
          if (this.editingAnnotation !== null) {
            Button('删除').fontSize(12).fontColor('#946750').backgroundColor('#F1ECE4').borderRadius(13)
              .layoutWeight(1).enabled(this.annotationActionReady()).onClick((): void => {
                if (this.editingAnnotation !== null) this.requestRemoveAnnotation(this.editingAnnotation);
              });
          }
          if (this.annotationThoughtOpen || this.annotationListEditing) {
            Button(this.notesImporting ? '保存中…' : '保存想法').fontSize(12).fontColor('#FFFFFF').backgroundColor('#315D53')
              .borderRadius(13).layoutWeight(1).enabled(this.annotationActionReady())
              .onClick((): void => { void this.saveCurrentSelection(); });
          }
          Button('关闭').fontSize(12).fontColor('#52645A').backgroundColor('#E8ECE5').borderRadius(13)
            .layoutWeight(1).onClick((): void => { this.clearSelectionPanel(); });
        }.width('100%');
      }.width('92%').height(this.annotationThoughtOpen ? '66%' : '49%').padding(16).backgroundColor('#FFFEFA').borderRadius(20)
        .shadow({ radius: 24, color: '#30000000', offsetY: 8 }).position({ x: '4%', y: '22%' });
    }
  }

  @Builder
  private notesPanel() {
    Column({ space: 9 }) {
      Row() {
        Text('笔记').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        Button('导入').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(13)
          .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
          .onClick((): void => { void this.importAnxNotes(); });
        Button('导出').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(13)
          .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
          .onClick((): void => { void this.exportAnxNotes(); });
        Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
          .onClick((): void => { this.notesFilterOpen = false; this.panel = ''; });
      }.width('100%');
      Row({ space: 8 }) {
        Text('按' + (this.notesViewPreferences.sortField === 'cfi' ? '章节' : '创建时间') +
          (this.notesViewPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓'))
          .fontSize(12).fontColor('#65776D').layoutWeight(1);
        Button('筛选 · ' + this.notesList.length.toString()).fontSize(12).fontColor('#315D53')
          .backgroundColor('#E5ECE4').borderRadius(12).onClick((): void => { this.notesFilterOpen = true; });
      }.width('100%');
      Text(this.annotationsLoading || this.annotationsInitializing ? '正在载入笔记…' :
        '显示 ' + this.notesList.length.toString() + ' 条 · 导出包含整书批注，不受当前筛选影响')
        .fontSize(11).fontColor('#87928A').width('100%');
      if (this.notesList.length === 0) {
        Column({ space: 8 }) {
          Text(this.annotations.length + this.bookmarks.length === 0 ? '还没有笔记' : '没有符合筛选条件的笔记')
            .fontSize(15).fontColor('#65776D');
          if (this.annotations.length + this.bookmarks.length === 0) {
            Text('在正文中选择文字即可创建高亮或下划线。').fontSize(12).fontColor('#8A978F');
          } else {
            Button('重置筛选').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4')
              .onClick((): void => { this.resetNotesFilters(); });
          }
        }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
      } else {
        List({ space: 6 }) {
          LazyForEach(this.notesDataSource, (item: NotesListItem) => {
            ListItem() {
              Column({ space: 5 }) {
                Row() {
                  Text(item.kind === 'bookmark' ? '书签' : item.kind === 'underline' ? '下划线' : '高亮')
                    .fontSize(11).fontColor(item.kind === 'bookmark' ? '#65776D' : item.color).layoutWeight(1);
                  Text((item.progress * 100).toFixed(0) + '%').fontSize(11).fontColor('#8A978F');
                }.width('100%');
                Text(item.text || item.chapter || '阅读位置').fontSize(13).fontColor('#34483E').maxLines(3)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                if (item.note.length > 0) {
                  Text('想法：' + item.note).fontSize(12).fontColor('#718078').maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                }
                Text(item.chapter).fontSize(11).fontColor('#87928A').maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                Text(new Date(item.createdAt).toLocaleString()).fontSize(10).fontColor('#87928A').width('100%');
                Row({ space: 8 }) {
                  Button('跳转').fontSize(11).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(10)
                    .onClick((): void => { void this.jumpTo(item.location); });
                  if (item.kind !== 'bookmark') {
                    Button('编辑').fontSize(11).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(10)
                      .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
                      .onClick((): void => { this.editNotesItem(item); });
                    Button('删除').fontSize(11).fontColor('#8A6255').backgroundColor('#F1ECE4').borderRadius(10)
                      .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
                      .onClick((): void => { this.removeNotesItem(item); });
                  }
                }.width('100%');
              }.width('100%').padding(11).backgroundColor('#F6F5EF').borderRadius(14);
            }
          }, (item: NotesListItem): string => this.notesDataSource.dataKey(item));
        }.width('100%').layoutWeight(1);
      }
    }.width('92%').height('78%').position({ x: '4%', y: '10%' }).padding(16)
      .backgroundColor('#FFFEFA').borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private notesFilterColorRow(kind: string, label: string, outsideReader: boolean = false) {
    Row({ space: 10 }) {
      Button(label).fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
        .layoutWeight(1).onClick((): void => { this.invertNotesType(kind, outsideReader); });
      ForEach(ANNOTATION_COLORS, (color: string) => {
        Button(this.notesColorEnabled(kind, color, outsideReader) ? '✓' : '').fontSize(13).fontColor('#273A32')
          .width(27).height(27).borderRadius(14).backgroundColor(color)
          .opacity(this.notesColorEnabled(kind, color, outsideReader) ? 1 : 0.25)
          .border({ width: this.notesColorEnabled(kind, color, outsideReader) ? 2 : 1, color: '#315D53' })
          .accessibilityText(label + ' ' + this.annotationColorLabel(color) + (this.notesColorEnabled(kind, color, outsideReader) ? ' 已显示' : ' 已隐藏'))
          .onClick((): void => { this.changeNotesColor(kind, color, outsideReader); });
      }, (color: string): string => kind + color);
    }.width('100%');
  }

  @Builder
  private notesFiltersPanel(outsideReader: boolean = false) {
    Column() {
      Column({ space: 12 }) {
        Row() {
          Text('笔记筛选').fontSize(19).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
          Button('重置').fontSize(12).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12)
            .onClick((): void => { this.resetNotesFilters(outsideReader); });
        }.width('100%');
        Scroll() {
          Column({ space: 16 }) {
            Row({ space: 10 }) {
              Text('排序').fontSize(13).fontColor('#65776D');
              Button('时间' + (this.notesViewPreferences.sortField === 'createdTime' ?
                (this.notesViewPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
                .fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12).layoutWeight(1)
                .onClick((): void => { void this.chooseNotesSort('createdTime', outsideReader); });
              Button('章节' + (this.notesViewPreferences.sortField === 'cfi' ?
                (this.notesViewPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
                .fontSize(13).fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(12).layoutWeight(1)
                .onClick((): void => { void this.chooseNotesSort('cfi', outsideReader); });
            }.width('100%');
            this.notesFilterColorRow('highlight', '高亮', outsideReader);
            this.notesFilterColorRow('underline', '下划线', outsideReader);
            Row() {
              Text('显示书签').fontSize(14).fontColor('#34483E').layoutWeight(1);
              Toggle({ type: ToggleType.Switch, isOn: (outsideReader ? this.libraryNotesFilters.showBookmarks : this.notesFilters.showBookmarks) }).selectedColor('#315D53')
                .onChange((value: boolean): void => { this.showNotesBookmarks(value, outsideReader); });
            }.width('100%');
            Text('点击类型可反选整行颜色，筛选立即生效。').fontSize(12).fontColor('#87928A').width('100%');
          }.width('100%').padding({ top: 8, bottom: 12 });
        }.width('100%').layoutWeight(1);
        Button('查看 ' + (outsideReader ? this.libraryNotesList.length : this.notesList.length).toString() + ' 条笔记').fontSize(14).fontColor('#FFFFFF')
          .backgroundColor('#315D53').borderRadius(16).width('100%')
          .onClick((): void => { if (outsideReader) this.libraryNotesFilterOpen = false;
            else this.notesFilterOpen = false; });
      }.padding(18).width('94%').height('76%').backgroundColor('#FFFEFA').borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.End).padding({ bottom: 10 })
      .backgroundColor('#55000000').onClick((): void => {});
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
        Button('⚙').fontSize(20).fontColor('#315D53').backgroundColor('#00000000').accessibilityText('其他')
          .onClick((): void => { this.openReaderOtherSettings(); });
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
  private annotationOtherSettingsContent() {
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        Text('选中即标注').fontSize(16).fontColor('#2D4238').layoutWeight(1);
        Toggle({ type: ToggleType.Switch, isOn: this.annotationPreferences.autoMarkSelection }).selectedColor('#315D53')
          .onChange((enabled: boolean): void => { void this.setAutoMarkSelection(enabled); });
      }.width('100%');
      Text('开启后选择一段文本直接按上次的样式划线').fontSize(13).lineHeight(22).fontColor('#76847B').width('100%');
    }.width('100%').alignItems(HorizontalAlign.Start);
  }

  @Builder
  private readerOtherSettingsPanel() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width('100%').height('100%').backgroundColor('#55000000')
        .onClick((): void => { this.readerOtherOpen = false; });
      Column({ space: 16 }) {
        Row() {
          Text('其他').fontSize(20).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
          Button('×').fontSize(22).fontColor('#52645A').backgroundColor('#00000000')
            .accessibilityText('关闭其他设置').onClick((): void => { this.readerOtherOpen = false; });
        }.width('100%');
        Scroll() { this.annotationOtherSettingsContent(); }.width('100%').layoutWeight(1);
      }.width('92%').height('54%').padding(20).backgroundColor('#FFFEFA').borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%');
  }

  @Builder
  private settingsPage() {
    if (this.settingsSection === 'main') {
      this.baseSettingsPage();
    } else {
      Column({ space: 18 }) {
        Row() {
          Button('‹').fontSize(27).fontColor('#273A32').backgroundColor('#00000000')
            .onClick((): void => { this.backAnnotationSettings(); });
          Text(this.settingsSection === 'more' ? '更多设置' : this.settingsSection === 'reading' ? '阅读' : '其他')
            .fontSize(24).fontWeight(FontWeight.Bold).fontColor('#273A32').layoutWeight(1);
        }.width('100%');
        Scroll() {
          Column({ space: 18 }) {
            if (this.settingsSection === 'more') {
              Button('阅读').fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(14).width('100%')
                .onClick((): void => { this.openAnnotationSettings('reading'); });
            } else if (this.settingsSection === 'reading') {
              Button('其他').fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(14).width('100%')
                .onClick((): void => { this.openAnnotationSettings('other'); });
            } else {
              this.annotationOtherSettingsContent();
            }
          }.width('100%').padding(20).backgroundColor('#FFFEFA').borderRadius(20);
        }.width('100%').layoutWeight(1);
      }.width('100%').layoutWeight(1).padding(18).backgroundColor('#F6F4ED');
    }
  }

  @Builder
  private baseSettingsPage() {
    Column() {
      Row() {
        Button('‹').fontSize(27).fontColor('#273A32').backgroundColor('#00000000')
          .onClick((): void => { this.route = 'shelf'; });
        Text('阅读设置与统计').fontSize(24).fontWeight(FontWeight.Bold).fontColor('#273A32').margin({ left: 10 });
      }.width('100%').padding({ left: 12, top: 22, bottom: 18 });
      Scroll() {
      Column({ space: 20 }) {
        Column({ space: 12 }) {
          Text('阅读统计').fontSize(18).fontWeight(FontWeight.Bold).fontColor('#2D4238');
          Row({ space: 16 }) {
            Column({ space: 5 }) {
              Text('今日阅读').fontSize(12).fontColor('#718077');
              Text(this.formatReadingTime(this.readingStats.todaySeconds)).fontSize(17).fontWeight(FontWeight.Medium)
                .fontColor('#315D53');
            }.layoutWeight(1).alignItems(HorizontalAlign.Start);
            Column({ space: 5 }) {
              Text('累计阅读').fontSize(12).fontColor('#718077');
              Text(this.formatReadingTime(this.readingStats.totalSeconds)).fontSize(17).fontWeight(FontWeight.Medium)
                .fontColor('#315D53');
            }.layoutWeight(1).alignItems(HorizontalAlign.Start);
          }.width('100%');
          Text('已记录 ' + this.readingStats.sessionCount.toString() + ' 次阅读').fontSize(12).fontColor('#718077');
          Text('最近七天').fontSize(14).fontWeight(FontWeight.Medium).fontColor('#40534A');
          ForEach(this.readingStats.days, (day: ReadingDay) => {
            Row() {
              Text(day.date.substring(5).replace('-', '/')).fontSize(12).fontColor('#718077');
              Blank();
              Text(this.formatReadingTime(day.seconds)).fontSize(12).fontColor('#40534A');
            }.width('100%');
          }, (day: ReadingDay): string => day.date);
          Text('仅记录本机前台已打开正文的时间；切到后台或加载失败时暂停。').fontSize(12)
            .lineHeight(20).fontColor('#76847B').width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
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
          Button('更多设置').fontColor('#315D53').backgroundColor('#E5ECE4').borderRadius(14).width('100%')
            .onClick((): void => { this.openAnnotationSettings('more'); });
          Text('本机离线存储').fontSize(16).fontWeight(FontWeight.Medium).fontColor('#2D4238');
          Text('导入的原书、阅读进度、目录和书签都保存在应用私有目录及本地数据库中。').fontSize(13)
            .lineHeight(22).fontColor('#76847B').width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
      }
      .padding(22).width('100%').alignItems(HorizontalAlign.Start).backgroundColor('#FFFEFA').borderRadius(20);
      }.width('100%').layoutWeight(1).align(Alignment.Top);
    }
    .width('100%').layoutWeight(1).padding({ left: 18, right: 18, bottom: 18 }).backgroundColor('#F6F4ED');
  }
}
