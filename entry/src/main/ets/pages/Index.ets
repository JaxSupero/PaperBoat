import { common } from '@kit.AbilityKit';
import { util } from '@kit.ArkTS';
import { picker, fileIo } from '@kit.CoreFileKit';
import { image } from '@kit.ImageKit';
import { pasteboard } from '@kit.BasicServicesKit';
import { webview } from '@kit.ArkWeb';
import { window } from '@kit.ArkUI';
import { Book, Bookmark, Chapter, ReaderSettings, ReaderTypography, ReaderTextAlign, ReaderWritingMode, ReaderFontFamily,
  ReadingDay, ReadingStats, ShelfSettings, ShelfGroup, ShelfBookGroup, ShelfEntry, TxtChapterManifest, TxtManifest,
  defaultReaderSettings, defaultReaderTypography, defaultReadingStats, ReaderControls, ReaderTapAction, defaultReaderControls,
  ReaderEffects, ReaderPageAnimation, defaultReaderEffects } from '../model/ReaderModels';
import { normalizeSettings, normalizeTypography, normalizeCustomCss, normalizeControls, normalizeEffects, MAX_CUSTOM_CSS_LENGTH } from '../data/ReaderValidation';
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
import { prepareAnxNotesImport } from '../data/NotesImport';
import { NotesImportResult, PreparedNotesImport } from '../model/NotesImportModels';
import { defaultShelfSettings, deriveShelfEntries, filterShelf, shelfAscending } from '../data/ShelfLibrary';
import { BookTag, BookTagLink } from '../model/BookTagModels';
import { BookDetails, BookReadingDay, BookCover } from '../model/BookDetailModels';
import { ShelfCover } from '../components/ShelfCover';
import { loadBookCoverPixelMap } from '../data/BookCover';
import { TAG_COLORS, NO_TAG_FILTER, toggleBookTagFilter, filterTaggedBooks } from '../data/BookTags';
import { BookImportPolicy, BookImportResult } from '../model/BookImportModels';
import { ReaderFontAsset, ReaderFontChunk, READER_FONT_MAX_BYTES, READER_FONT_LIBRARY_MAX_BYTES,
  READER_FONT_MAX_COUNT, READER_FONT_MAX_CHUNK_BYTES } from '../model/ReaderFontModels';
import { BookBinaryChunk, ReaderStore, BOOK_TRANSFER_CHUNK_BYTES } from '../data/ReaderStore';
import { ReaderFontLibrary } from '../data/ReaderFontLibrary';
import { readerRuntime } from '../data/ReaderRuntime';
import { HomeNavigationPreferences, defaultHomeNavigationPreferences, visibleHomeRoute } from '../model/HomeNavigationModels';
import { ReadingStatistics, StatisticsDay, StatisticsBook, StatisticsWeek, StatisticsMonth } from '../model/StatisticsModels';
import { emptyReadingStatistics, statisticsRange, shiftStatisticsAnchor, statisticsHeatLevel, statisticsWeeks, statisticsMonths } from '../data/ReadingStatistics';
import { DashboardSummary, DashboardBook } from '../model/DashboardModels';
import { emptyDashboardSummary } from '../data/DashboardStatistics';
import { DASHBOARD_TILE_IDS, DEFAULT_DASHBOARD_TILES, normalizeDashboardTiles, addDashboardTile, removeDashboardTile, moveDashboardTile, dashboardTileColumns, dashboardTileRows, dashboardTileLabel } from '../data/DashboardLayout';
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
  fontAssetId?: string;
  fontExtension?: string;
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
  zone?: string;
  action?: string;
}

interface ReaderCommand {
  type: string;
  bookId?: string;
  sessionId?: string;
  format?: string;
  fontAssetId?: string;
  fontExtension?: string;
  title?: string;
  author?: string;
  size?: number;
  location?: string;
  chapters?: TxtChapterManifest[];
  settings?: ReaderSettings;
  data?: string;
  offset?: number;
  total?: number;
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
  @State private homeNavigation: HomeNavigationPreferences = defaultHomeNavigationPreferences();
  @State private navigationSaving: boolean = false;
  @State private homeWide: boolean = false;
  @State private statistics: ReadingStatistics = emptyReadingStatistics();
  @State private statisticsPeriod: string = 'week';
  @State private statisticsAnchor: number = Date.now();
  @State private statisticsSelectedDate: string = '';
  @State private statisticsLoading: boolean = false;
  @State private statisticsError: string = '';
  @State private statisticsWeeks: StatisticsWeek[] = [];
  @State private statisticsMonths: StatisticsMonth[] = [];
  @State private statisticsBookPage: number = 0;
  @State private dashboard: DashboardSummary = emptyDashboardSummary();
  @State private dashboardTopDays: StatisticsDay[] = [];
  @State private dashboardColumns: number = 4;
  @State private dashboardTiles: string[] = DEFAULT_DASHBOARD_TILES.slice();
  @State private dashboardEditing: boolean = false;
  @State private dashboardSaving: boolean = false;
  @State private dashboardAddOpen: boolean = false;
  private savedDashboardTiles: string[] = DEFAULT_DASHBOARD_TILES.slice();
  private dashboardDraggedId: string = '';
  private statisticsLoadId: string = '';
  private applicationVisible: boolean = false;
  @State private books: Book[] = [];
  @State private shelfBooks: Book[] = [];
  @State private shelfQuery: string = '';
  @State private shelfSettings: ShelfSettings = defaultShelfSettings();
  @State private shelfGroups: ShelfGroup[] = [];
  @State private shelfAssignments: ShelfBookGroup[] = [];
  @State private shelfEntries: ShelfEntry[] = [];
  @State private openedShelfGroupId: string = '';
  private shelfFolderReturnPage: number = 0;
  private shelfDraggedBookId: string = '';
  private shelfOrganizationId: string = '';
  private shelfFilterRevision: number = 0;
  @State private bookTags: BookTag[] = [];
  @State private bookTagLinks: BookTagLink[] = [];
  @State private shelfTagFilter: string[] = [];
  @State private tagPanel: boolean = false;
  @State private tagBookTarget: Book | null = null;
  @State private tagNameDraft: string = '';
  @State private tagColorDraft: string = TAG_COLORS[0];
  @State private editingTagId: string = '';
  @State private confirmDeleteTagId: string = '';
  @State private tagBusy: boolean = false;
  private tagPanelId: string = '';
  private tagOwnerRoute: string = 'shelf';
  private tagOwnerDetailSessionId: string = '';
  @State private bookCovers: BookCover[] = [];
  private readerDetailSessionId: string = '';
  private detailShelfPage: number = 0;
  private readerShelfPage: number = 0;
  @State private bookDetails: BookDetails | null = null;
  @State private detailCoverPixelMap: image.PixelMap | null = null;
  private detailCoverPath: string = '';
  @State private detailBookId: string = '';
  @State private detailLoading: boolean = false;
  @State private detailBusy: boolean = false;
  @State private detailEditing: boolean = false;
  @State private detailTitleDraft: string = '';
  @State private detailAuthorDraft: string = '';
  @State private detailRatingValue: number = 0;
  @State private detailError: string = '';
  @State private detailCoverUnavailable: boolean = false;
  private detailSessionId: string = '';
  private detailLoadId: string = '';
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
  private readerSettingsChangeSequence: number = 0;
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
  @State private readerTypographyOpen: boolean = false;
  @State private readerCustomCssOpen: boolean = false;
  @State private readerCustomCssText: string = '';
  @State private readerCustomCssEnabled: boolean = false;
  @State private readerCustomCssSaving: boolean = false;
  @State private readerCustomCssMessage: string = '';
  private readerCustomCssEditorId: string = '';
  @State private readerControlsOpen: boolean = false;
  @State private readerControlsDraft: ReaderControls = defaultReaderControls();
  @State private readerControlsSaving: boolean = false;
  @State private readerControlsMessage: string = '';
  private readerControlsEditorId: string = '';
  @State private selectionCopying: boolean = false;
  private selectionCopyOperationId: string = '';
  @State private readerFonts: ReaderFontAsset[] = [];
  @State private readerFontLibraryReady: boolean = false;
  @State private readerFontImporting: boolean = false;
  @State private readerFontPendingDeleteId: string = '';
  @State private readerFontErrorId: string = '';
  @State private readerFontErrorText: string = '';
  private readerFontPickerId: string = '';
  private readerFontOperationId: string = '';
  private readerFontRefreshSequence: number = 0;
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
  @State private duplicateImportPolicy: BookImportPolicy = 'skip';
  @State private importCancelRequested: boolean = false;
  @State private readerLoading: boolean = false;
  @State private readerError: string = '';
  @State private imagePreviewOpen: boolean = false;
  @State private readerToolbarVisible: boolean = false;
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
  private fontLibrary: ReaderFontLibrary = new ReaderFontLibrary();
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
    this.applicationVisible = true;
    this.context = this.getUIContext().getHostContext() as common.UIAbilityContext;
    this.syncSystemBarStyle();
    this.loadApplication();
  }

  aboutToDisappear(): void {
    this.applicationVisible = false;
    this.closeReaderTypography();
    this.shelfDraggedBookId = '';
    this.shelfOrganizationId = '';
    this.groupBusy = false;
    this.statisticsLoadId = '';
    this.importCancelRequested = true;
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
      this.syncSystemBarStyle();
      try {
        await this.fontLibrary.init(this.context);
        this.readerFonts = await this.fontLibrary.list();
        this.readerFontLibraryReady = true;
        const selectedFontId: string = this.readerTypography().customFontId;
        if (selectedFontId.length > 0 && !this.readerFonts.some((item: ReaderFontAsset): boolean => item.id === selectedFontId)) {
          await this.patchReaderTypography({ customFontId: '' });
        }
      } catch (error) {
        this.readerFontLibraryReady = false;
        this.showNotice('自定义字体库暂不可用：' + this.errorText(error));
      }
      this.shelfSettings = await this.store.loadShelfSettings();
      try {
        this.savedDashboardTiles = await this.store.loadDashboardTiles();
        this.dashboardTiles = this.savedDashboardTiles.slice();
      } catch (error) {
        this.showNotice('仪表板布局暂未载入：' + this.errorText(error));
      }
      try {
        this.homeNavigation = await this.store.loadHomeNavigationPreferences();
        this.route = visibleHomeRoute(this.route, this.homeNavigation);
      } catch (error) {
        this.showNotice('导航偏好暂未载入：' + this.errorText(error));
      }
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
    this.bookTags = await this.store.listBookTags();
    this.bookTagLinks = await this.store.listBookTagLinks();
    try {
      this.bookCovers = await this.store.listBookCovers();
    } catch (_) {
      this.bookCovers = [];
    }
    this.refreshShelf();
  }

  private refreshShelf(): void {
    const selected: string = this.shelfSettings.group;
    if (selected !== 'all' && selected !== 'ungrouped' && !this.shelfGroups.some((group: ShelfGroup): boolean => group.id === selected)) {
      this.shelfSettings = { sort: this.shelfSettings.sort, format: this.shelfSettings.format,
        status: this.shelfSettings.status, group: 'all', direction: this.shelfSettings.direction };
    }
    this.shelfTagFilter = this.bookTags.length === 0 ? [] : this.shelfTagFilter.filter((id: string): boolean =>
      id === NO_TAG_FILTER || this.bookTags.some((tag: BookTag): boolean => tag.id === id));
    this.shelfBooks = filterTaggedBooks(filterShelf(this.books, this.shelfQuery, this.shelfSettings, this.shelfAssignments), this.shelfTagFilter, this.bookTagLinks);
    if (this.openedShelfGroupId.length > 0 && !this.shelfGroups.some((group: ShelfGroup): boolean => group.id === this.openedShelfGroupId)) {
      this.openedShelfGroupId = '';
      this.confirmDeleteGroupId = '';
    }
    this.shelfEntries = deriveShelfEntries(this.shelfBooks, this.shelfAssignments, this.shelfGroups, this.openedShelfGroupId);
    this.shelfDraggedBookId = '';
    this.shelfPageIndex = 0;
  }

  private visibleShelf(): Book[] {
    return this.shelfBooks.slice(this.shelfPageIndex * 50, (this.shelfPageIndex + 1) * 50);
  }

  private visibleShelfEntries(): ShelfEntry[] {
    return this.shelfEntries.slice(this.shelfPageIndex * 50, (this.shelfPageIndex + 1) * 50);
  }

  private shelfEntryKey(entry: ShelfEntry): string {
    return JSON.stringify([entry.id, entry.name, entry.books.map((book: Book): string => this.shelfBookKey(book))]);
  }

  private openedShelfGroupName(): string {
    return this.shelfGroups.find((group: ShelfGroup): boolean => group.id === this.openedShelfGroupId)?.name ?? '文件夹';
  }

  private shelfFolderMemberCount(): number {
    return this.shelfAssignments.filter((item: ShelfBookGroup): boolean => item.groupId === this.openedShelfGroupId).length;
  }

  private openShelfFolder(groupId: string): void {
    if (!this.canChangeHomePage() || this.route !== 'shelf' || !this.shelfGroups.some((group: ShelfGroup): boolean => group.id === groupId)) return;
    if (this.openedShelfGroupId.length === 0) this.shelfFolderReturnPage = this.shelfPageIndex;
    this.openedShelfGroupId = groupId;
    this.confirmDeleteGroupId = '';
    this.refreshShelf();
  }

  private closeShelfFolder(): void {
    if (!this.canChangeHomePage() || this.route !== 'shelf') return;
    this.openedShelfGroupId = '';
    this.confirmDeleteGroupId = '';
    this.refreshShelf();
    this.shelfPageIndex = Math.min(this.shelfFolderReturnPage, Math.max(0, Math.ceil(this.shelfEntries.length / 50) - 1));
  }

  private editShelfFolder(): void {
    const group: ShelfGroup | undefined = this.shelfGroups.find((item: ShelfGroup): boolean => item.id === this.openedShelfGroupId);
    if (group === undefined || !this.canChangeHomePage()) return;
    this.openGroupPanel();
    this.renamingGroupId = group.id;
    this.groupNameDraft = group.name;
  }

  private async dissolveShelfFolder(): Promise<void> {
    if (!this.canChangeHomePage() || this.route !== 'shelf') return;
    const group: ShelfGroup | undefined = this.shelfGroups.find((item: ShelfGroup): boolean => item.id === this.openedShelfGroupId);
    if (group !== undefined) await this.deleteShelfGroup(group);
  }

  private canOrganizeShelf(): boolean {
    return this.applicationVisible && this.route === 'shelf' && this.canChangeHomePage();
  }

  private startShelfBookDrag(book: Book): DragItemInfo {
    this.shelfDraggedBookId = '';
    if (!this.canOrganizeShelf() || !this.shelfEntries.some((entry: ShelfEntry): boolean => entry.books.length === 1 && entry.books[0].id === book.id)) return {};
    this.shelfDraggedBookId = book.id;
    return { extraInfo: book.id };
  }

  private shelfOrganizationCurrent(id: string): boolean {
    return this.applicationVisible && this.route === 'shelf' && this.shelfOrganizationId === id;
  }

  private async refreshShelfOrganization(id: string): Promise<void> {
    const page: number = this.shelfPageIndex;
    const filterRevision: number = this.shelfFilterRevision;
    const groups: ShelfGroup[] = await this.store.listShelfGroups();
    const assignments: ShelfBookGroup[] = await this.store.listShelfBookGroups();
    if (!this.shelfOrganizationCurrent(id)) return;
    // Publish the complete membership snapshot together; a failed read keeps the old view.
    this.shelfGroups = groups;
    this.shelfAssignments = assignments;
    this.refreshShelf();
    if (filterRevision === this.shelfFilterRevision) this.shelfPageIndex = Math.min(page, Math.max(0, Math.ceil(this.shelfEntries.length / 50) - 1));
  }

  private async reloadShelfOrganization(): Promise<void> {
    if (!this.canOrganizeShelf()) return;
    const id: string = util.generateRandomUUID(false);
    this.shelfOrganizationId = id;
    this.groupBusy = true;
    try { await this.refreshShelfOrganization(id); }
    catch (error) { if (this.shelfOrganizationCurrent(id)) this.showNotice('分组刷新失败：' + this.errorText(error)); }
    finally { if (this.shelfOrganizationId === id) { this.shelfOrganizationId = ''; this.groupBusy = false; } }
  }

  private async dropShelfBook(target: Book): Promise<void> {
    const sourceId: string = this.shelfDraggedBookId;
    this.shelfDraggedBookId = '';
    if (!this.canOrganizeShelf() || sourceId === target.id || sourceId.length === 0 ||
      !this.shelfBooks.some((book: Book): boolean => book.id === sourceId) ||
      !this.shelfBooks.some((book: Book): boolean => book.id === target.id)) return;
    const id: string = util.generateRandomUUID(false);
    this.shelfOrganizationId = id;
    this.groupBusy = true;
    let committed: boolean = false;
    try {
      const group: ShelfGroup = await this.store.dropBookOntoBook(sourceId, target.id);
      committed = true;
      if (!this.shelfOrganizationCurrent(id)) return;
      await this.refreshShelfOrganization(id);
      if (this.shelfOrganizationCurrent(id)) this.showNotice('已移入“' + group.name + '”');
    } catch (error) {
      if (this.shelfOrganizationCurrent(id)) this.showNotice((committed ? '分组已保存，书架刷新失败，请刷新核对：' : '拖放分组失败：') + this.errorText(error));
    } finally {
      if (this.shelfOrganizationId === id) { this.shelfOrganizationId = ''; this.groupBusy = false; }
    }
  }

  private async moveBookOutOfFolder(book: Book): Promise<void> {
    if (!this.canOrganizeShelf() || this.openedShelfGroupId.length === 0 ||
      !this.shelfAssignments.some((item: ShelfBookGroup): boolean => item.bookId === book.id && item.groupId === this.openedShelfGroupId)) return;
    const id: string = util.generateRandomUUID(false);
    this.shelfOrganizationId = id;
    this.groupBusy = true;
    let committed: boolean = false;
    try {
      await this.store.setBookShelfGroup(book.id, '');
      committed = true;
      if (!this.shelfOrganizationCurrent(id)) return;
      await this.refreshShelfOrganization(id);
      if (this.shelfOrganizationCurrent(id)) this.showNotice('已将《' + book.title + '》移出文件夹');
    } catch (error) {
      if (this.shelfOrganizationCurrent(id)) this.showNotice((committed ? '已移出，书架刷新失败，请刷新核对：' : '移出文件夹失败：') + this.errorText(error));
    } finally {
      if (this.shelfOrganizationId === id) { this.shelfOrganizationId = ''; this.groupBusy = false; }
    }
  }

  private chooseTagFilter(id: string): void {
    if (this.route !== 'shelf' || this.tagBusy || this.tagPanel || this.importingBooks || this.isLoading) return;
    if (id.length > 0 && id !== NO_TAG_FILTER && !this.bookTags.some((tag: BookTag): boolean => tag.id === id)) return;
    this.shelfTagFilter = id.length === 0 ? [] : toggleBookTagFilter(this.shelfTagFilter, id);
    this.shelfFilterRevision++;
    this.refreshShelf();
  }

  private tagsForBook(bookId: string): BookTag[] {
    return this.bookTags.filter((tag: BookTag): boolean => this.bookTagLinks.some((link: BookTagLink): boolean => link.bookId === bookId && link.tagId === tag.id));
  }

  private tagAttached(tagId: string): boolean {
    return this.tagBookTarget !== null && this.bookTagLinks.some((link: BookTagLink): boolean => link.bookId === this.tagBookTarget?.id && link.tagId === tagId);
  }

  private tagTextColor(color: string): string {
    const red: number = parseInt(color.substring(1, 3), 16);
    const green: number = parseInt(color.substring(3, 5), 16);
    const blue: number = parseInt(color.substring(5, 7), 16);
    return red * 0.299 + green * 0.587 + blue * 0.114 > 156 ? '#22382D' : '#FFFFFF';
  }

  private openTagPanel(book: Book | null = null): void {
    const fromDetail: boolean = this.route === 'bookDetail' && book !== null && book.id === this.detailBookId &&
      this.detailEditing && this.detailActionReady();
    if (!fromDetail && (!this.canChangeHomePage() || this.route !== 'shelf')) return;
    if (book !== null && !this.books.some((item: Book): boolean => item.id === book.id)) return;
    this.tagOwnerRoute = this.route;
    this.tagOwnerDetailSessionId = fromDetail ? this.detailSessionId : '';
    this.tagPanelId = util.generateRandomUUID(false);
    this.tagBookTarget = book;
    this.tagNameDraft = '';
    this.tagColorDraft = TAG_COLORS[0];
    this.editingTagId = '';
    this.confirmDeleteTagId = '';
    this.tagPanel = true;
  }

  private closeTagPanel(): void {
    if (this.tagBusy) return;
    this.tagPanel = false;
    this.tagPanelId = '';
    this.tagBookTarget = null;
    this.tagNameDraft = '';
    this.editingTagId = '';
    this.confirmDeleteTagId = '';
  }

  private tagPanelCurrent(id: string): boolean {
    return this.applicationVisible && this.route === this.tagOwnerRoute && this.tagPanel && this.tagPanelId === id &&
      (this.route === 'shelf' || (this.route === 'bookDetail' && this.detailSessionId === this.tagOwnerDetailSessionId &&
        this.tagBookTarget !== null && this.tagBookTarget.id === this.detailBookId));
  }

  private async refreshTagLibrary(id: string): Promise<boolean> {
    const tags: BookTag[] = await this.store.listBookTags();
    const links: BookTagLink[] = await this.store.listBookTagLinks();
    if (!this.tagPanelCurrent(id)) return false;
    this.bookTags = tags; this.bookTagLinks = links;
    this.refreshShelf();
    return true;
  }

  private editPanelTag(tag: BookTag): void {
    if (!this.tagPanel || this.tagBusy) return;
    const current: BookTag | undefined = this.bookTags.find((item: BookTag): boolean => item.id === tag.id);
    if (current === undefined) return;
    this.editingTagId = current.id; this.tagNameDraft = current.name; this.tagColorDraft = current.color;
    this.confirmDeleteTagId = '';
  }

  private async togglePanelBookTag(tag: BookTag): Promise<void> {
    const book: Book | null = this.tagBookTarget;
    if (!this.tagPanel || this.tagBusy || book === null) return;
    const id: string = this.tagPanelId; const attached: boolean = this.tagAttached(tag.id);
    let committed: boolean = false;
    this.tagBusy = true;
    try {
      if (attached) await this.store.removeBookTag(book.id, tag.id);
      else await this.store.addBookTag(book.id, tag.id);
      committed = true;
      await this.refreshTagLibrary(id);
    } catch (error) {
      if (this.tagPanelCurrent(id)) this.showNotice((committed ? '书籍标签已保存，列表刷新失败，请刷新核对：' : '书籍标签未保存：') + this.errorText(error));
    } finally { this.tagBusy = false; }
  }

  private async savePanelTag(): Promise<void> {
    if (!this.tagPanel || this.tagBusy) return;
    const id: string = this.tagPanelId; const editing: string = this.editingTagId;
    const target: Book | null = this.tagBookTarget; const name: string = this.tagNameDraft; const color: string = this.tagColorDraft;
    let created: BookTag | null = null;
    let committed: boolean = false;
    this.tagBusy = true;
    try {
      if (editing.length === 0) {
        created = await this.store.createBookTag(name, color);
        if (target !== null) await this.store.addBookTag(target.id, created.id);
      } else {
        const previous: BookTag | undefined = this.bookTags.find((tag: BookTag): boolean => tag.id === editing);
        if (previous === undefined) throw new Error('所选标签已不存在');
        await this.store.renameBookTag(editing, name);
      }
      committed = true;
      if (await this.refreshTagLibrary(id)) { this.tagNameDraft = ''; this.editingTagId = ''; this.tagColorDraft = TAG_COLORS[0]; this.clearNotice(); }
    } catch (error) {
      if (this.tagPanelCurrent(id)) {
        if (created !== null) { try { await this.refreshTagLibrary(id); } catch (_) {} }
        if (this.tagPanelCurrent(id)) this.showNotice((committed ? '标签已保存，列表刷新失败，请刷新核对：' : created === null ? '标签未保存：' : '标签已准备好，添加到书籍失败：') + this.errorText(error));
      }
    } finally { this.tagBusy = false; }
  }

  private async choosePanelTagColor(color: string): Promise<void> {
    if (!this.tagPanel || this.tagBusy) return;
    if (this.editingTagId.length === 0) { this.tagColorDraft = color; return; }
    const tag: BookTag | undefined = this.bookTags.find((item: BookTag): boolean => item.id === this.editingTagId);
    if (tag === undefined) return;
    const id: string = this.tagPanelId;
    let committed: boolean = false;
    this.tagBusy = true;
    try {
      await this.store.recolorBookTag(tag.id, color);
      committed = true;
      if (await this.refreshTagLibrary(id)) { this.tagColorDraft = color; this.clearNotice(); }
    } catch (error) {
      if (this.tagPanelCurrent(id)) { this.tagColorDraft = committed ? color : tag.color; this.showNotice((committed ? '标签颜色已保存，列表刷新失败，请刷新核对：' : '标签颜色未保存：') + this.errorText(error)); }
    } finally { this.tagBusy = false; }
  }

  private async deletePanelTag(tag: BookTag): Promise<void> {
    if (!this.tagPanel || this.tagBusy) return;
    if (this.confirmDeleteTagId !== tag.id) { this.confirmDeleteTagId = tag.id; return; }
    const id: string = this.tagPanelId;
    let committed: boolean = false;
    this.tagBusy = true;
    try {
      await this.store.deleteBookTag(tag.id);
      committed = true;
      if (await this.refreshTagLibrary(id)) {
        this.confirmDeleteTagId = '';
        if (this.editingTagId === tag.id) { this.editingTagId = ''; this.tagNameDraft = ''; this.tagColorDraft = TAG_COLORS[0]; }
      }
    } catch (error) { if (this.tagPanelCurrent(id)) this.showNotice((committed ? '标签已删除，列表刷新失败，请刷新核对：' : '标签未删除：') + this.errorText(error)); }
    finally { this.tagBusy = false; }
  }

  private async reloadPanelTags(): Promise<void> {
    if (!this.tagPanel || this.tagBusy) return;
    const id: string = this.tagPanelId;
    this.tagBusy = true;
    try { if (await this.refreshTagLibrary(id)) this.clearNotice(); }
    catch (error) { if (this.tagPanelCurrent(id)) this.showNotice('标签列表刷新失败：' + this.errorText(error)); }
    finally { this.tagBusy = false; }
  }

  private detailCurrent(bookId: string, sessionId: string): boolean {
    return this.applicationVisible && this.route === 'bookDetail' && this.detailBookId === bookId &&
      sessionId.length > 0 && this.detailSessionId === sessionId;
  }

  private detailActionReady(): boolean {
    return this.bookDetails !== null && this.bookDetails.book.id === this.detailBookId &&
      this.detailCurrent(this.detailBookId, this.detailSessionId) && !this.detailBusy && !this.detailLoading && !this.tagBusy && !this.tagPanel;
  }

  private async loadBookDetailCover(path: string, bookId: string, sessionId: string, loadId: string): Promise<void> {
    let next: image.PixelMap | null = null;
    if (path.length > 0) {
      try { next = await loadBookCoverPixelMap(path); } catch (_) { next = null; }
    }
    if (!this.detailCurrent(bookId, sessionId) || this.detailLoadId !== loadId) {
      if (next !== null) { try { await next.release(); } catch (_) {} }
      return;
    }
    const previous: image.PixelMap | null = this.detailCoverPixelMap;
    this.detailCoverPixelMap = next;
    this.detailCoverPath = path;
    this.detailCoverUnavailable = path.length > 0 && next === null;
    if (previous !== null) { try { await previous.release(); } catch (_) {} }
  }

  private async releaseDetailCoverPixelMap(): Promise<void> {
    const previous: image.PixelMap | null = this.detailCoverPixelMap;
    this.detailCoverPixelMap = null;
    this.detailCoverPath = '';
    this.detailCoverUnavailable = false;
    if (previous !== null) { try { await previous.release(); } catch (_) {} }
  }

  private async openBookDetail(book: Book): Promise<void> {
    if (!this.applicationVisible || this.route !== 'shelf' || !this.canChangeHomePage() ||
      !this.books.some((item: Book): boolean => item.id === book.id)) return;
    this.invalidateNotesNavigation();
    this.detailShelfPage = this.shelfPageIndex;
    this.detailBookId = book.id;
    this.detailSessionId = util.generateRandomUUID(false);
    this.route = 'bookDetail';
    await this.reloadBookDetail(0);
  }

  private async fetchBookDetail(bookId: string, sessionId: string, offset: number): Promise<boolean> {
    if (!this.detailCurrent(bookId, sessionId)) return false;
    const loadId: string = util.generateRandomUUID(false);
    this.detailLoadId = loadId;
    this.detailLoading = true;
    this.detailError = '';
    try {
      await readerRuntime.flush();
      if (!this.detailCurrent(bookId, sessionId) || this.detailLoadId !== loadId) return false;
      const data: BookDetails = await this.store.loadBookDetails(bookId, offset);
      if (!this.detailCurrent(bookId, sessionId) || this.detailLoadId !== loadId) return false;
      if (data.book.id !== bookId) throw new Error('书籍详情与当前书籍不匹配，请刷新重试');
      if (data.coverPath !== this.detailCoverPath || (data.coverPath.length > 0 && this.detailCoverPixelMap === null)) {
        await this.loadBookDetailCover(data.coverPath, bookId, sessionId, loadId);
      }
      if (!this.detailCurrent(bookId, sessionId) || this.detailLoadId !== loadId) return false;
      this.bookDetails = data;
      this.detailRatingValue = data.rating;
      const covers: BookCover[] = this.bookCovers.filter((cover: BookCover): boolean => cover.bookId !== bookId);
      if (data.coverPath.length > 0) covers.push({ bookId: bookId, coverPath: data.coverPath });
      this.bookCovers = covers;
      this.books = this.books.map((book: Book): Book => book.id === bookId ? data.book : book);
      this.refreshShelf();
      return true;
    } catch (error) {
      if (!this.detailCurrent(bookId, sessionId) || this.detailLoadId !== loadId) return false;
      throw error instanceof Error ? error : new Error(String(error));
    } finally {
      if (this.detailLoadId === loadId) this.detailLoading = false;
    }
  }

  private async reloadBookDetail(offset: number = -1): Promise<void> {
    if (this.detailBusy || this.tagPanel) return;
    const bookId: string = this.detailBookId;
    const sessionId: string = this.detailSessionId;
    try { await this.fetchBookDetail(bookId, sessionId, offset < 0 ? this.bookDetails?.dayOffset ?? 0 : offset); }
    catch (error) { if (this.detailCurrent(bookId, sessionId)) this.detailError = '书籍详情暂未载入：' + this.errorText(error); }
  }

  private editBookDetail(): void {
    if (!this.detailActionReady() || this.detailEditing || this.bookDetails === null) return;
    this.detailTitleDraft = this.bookDetails.book.title;
    this.detailAuthorDraft = this.bookDetails.book.author;
    this.detailEditing = true;
  }

  private cancelBookDetailEdit(): void {
    if (this.detailBusy || this.tagPanel) return;
    this.clearDetailDraft();
  }

  private closeBookDetail(): void {
    if (this.route !== 'bookDetail' || this.detailBusy || this.tagPanel) return;
    if (this.detailEditing) { this.cancelBookDetailEdit(); return; }
    this.openShelf();
    this.shelfPageIndex = Math.min(this.detailShelfPage, Math.max(0, Math.ceil(this.shelfEntries.length / 50) - 1));
  }

  private async saveBookDetail(): Promise<void> {
    if (!this.detailActionReady() || !this.detailEditing) return;
    const bookId: string = this.detailBookId;
    const sessionId: string = this.detailSessionId;
    const title: string = this.detailTitleDraft;
    const author: string = this.detailAuthorDraft;
    const offset: number = this.bookDetails?.dayOffset ?? 0;
    let committed: boolean = false;
    this.detailBusy = true;
    try {
      await this.store.saveBookMetadata(bookId, title, author);
      committed = true;
      if (await this.fetchBookDetail(bookId, sessionId, offset)) {
        if (this.detailTitleDraft === title && this.detailAuthorDraft === author) this.clearDetailDraft();
        this.clearNotice();
      }
    } catch (error) {
      if (this.detailCurrent(bookId, sessionId)) this.showNotice((committed ? '书籍信息已保存，详情刷新失败，请刷新核对：' : '书籍信息未保存：') + this.errorText(error));
    } finally { if (this.detailSessionId === sessionId) this.detailBusy = false; }
  }

  private clearDetailDraft(): void {
    this.detailEditing = false;
    this.detailTitleDraft = '';
    this.detailAuthorDraft = '';
  }

  private async changeBookRating(value: number): Promise<void> {
    if (!this.detailActionReady()) return;
    const bookId: string = this.detailBookId;
    const sessionId: string = this.detailSessionId;
    const previous: number = this.detailRatingValue;
    this.detailRatingValue = value;
    const offset: number = this.bookDetails?.dayOffset ?? 0;
    let committed: boolean = false;
    this.detailBusy = true;
    try {
      await this.store.setBookRating(bookId, value);
      committed = true;
      if (this.detailCurrent(bookId, sessionId)) this.detailRatingValue = value;
      if (await this.fetchBookDetail(bookId, sessionId, offset)) this.clearNotice();
    } catch (error) {
      if (this.detailCurrent(bookId, sessionId)) {
        this.detailRatingValue = committed ? value : previous;
        this.showNotice((committed ? '评分已保存，详情刷新失败，请刷新核对：' : '评分未保存：') + this.errorText(error));
      }
    } finally { if (this.detailSessionId === sessionId) this.detailBusy = false; }
  }

  private async chooseBookCover(): Promise<void> {
    if (!this.detailActionReady() || !this.detailEditing || this.context === null) return;
    const bookId: string = this.detailBookId;
    const sessionId: string = this.detailSessionId;
    const offset: number = this.bookDetails?.dayOffset ?? 0;
    let committed: boolean = false;
    this.detailBusy = true;
    try {
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context);
      const uris: string[] = await documentPicker.select({
        fileSuffixFilters: ['封面图片|.png,.jpg,.jpeg,.webp,.bmp,.heic,.heif'], maxSelectNumber: 1
      });
      if (!this.detailCurrent(bookId, sessionId) || !this.detailEditing || uris.length !== 1 || !uris[0]) return;
      await this.store.replaceBookCover(bookId, uris[0]);
      committed = true;
      if (await this.fetchBookDetail(bookId, sessionId, offset)) this.clearNotice();
    } catch (error) {
      if (this.detailCurrent(bookId, sessionId)) this.showNotice((committed ? '封面已更换，详情刷新失败，请刷新核对：' : '封面未更换：') + this.errorText(error));
    } finally { if (this.detailSessionId === sessionId) this.detailBusy = false; }
  }

  private async readBookFromDetail(): Promise<void> {
    if (!this.detailActionReady() || this.detailEditing || this.bookDetails === null) return;
    await this.openBook(this.bookDetails.book, '', 'bookDetail');
  }

  private detailDate(timestamp: number, lastRead: boolean = false): string {
    if (lastRead && timestamp <= 0) return '尚未阅读';
    if (!Number.isFinite(timestamp) || timestamp < 0) return '—';
    const date: Date = new Date(timestamp);
    return date.getFullYear().toString().padStart(4, '0') + '-' + (date.getMonth() + 1).toString().padStart(2, '0') + '-' + date.getDate().toString().padStart(2, '0');
  }

  private shelfCoverPath(bookId: string): string {
    return this.bookCovers.find((cover: BookCover): boolean => cover.bookId === bookId)?.coverPath ?? '';
  }

  private shelfBookKey(book: Book): string {
    return JSON.stringify([book.id, book.title, book.author, book.progress.toString(), book.lastReadAt.toString(),
      book.chapterLabel, this.shelfCoverPath(book.id)]);
  }

  private changeShelfQuery(value: string): void {
    this.shelfFilterRevision++;
    this.shelfQuery = value.substring(0, 100);
    this.refreshShelf();
  }

  private async updateShelf(sort: string, format: string, status: string, group: string = this.shelfSettings.group,
    direction: string = this.shelfSettings.direction ?? ''): Promise<void> {
    this.shelfFilterRevision++;
    if (group !== this.shelfSettings.group) this.openedShelfGroupId = '';
    const next: ShelfSettings = { sort: sort, format: format, status: status, group: group };
    if (direction === 'asc' || direction === 'desc') next.direction = direction;
    this.shelfSettings = next;
    this.refreshShelf();
    try {
      await this.store.saveShelfSettings(this.shelfSettings);
    } catch (error) {
      this.showNotice('书架偏好保存失败：' + this.errorText(error));
    }
  }

  private async selectShelfSort(sort: string, direction: string): Promise<void> {
    if (!this.canChangeHomePage() || this.route !== 'shelf') return;
    const current: ShelfSettings = this.shelfSettings;
    await this.updateShelf(sort, current.format, current.status, current.group, direction);
  }

  private cycleShelfStatus(): void {
    const current: string = this.shelfSettings.status;
    const next: string = current === 'all' ? 'unread' : current === 'unread' ? 'reading' : current === 'reading' ? 'finished' : 'all';
    void this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, next);
  }

  private shelfSortField(field: string): string {
    if (field === 'imported') return '导入时间';
    if (field === 'title') return '书名';
    if (field === 'author') return '作者';
    if (field === 'progress') return '阅读进度';
    return '最近阅读';
  }

  private shelfSortLabel(): string {
    return this.shelfSortField(this.shelfSettings.sort) + (shelfAscending(this.shelfSettings) ? ' ↑' : ' ↓');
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
    if (this.route !== 'shelf' || this.isLoading || this.importingBooks || this.pendingRemoval !== null || this.removingBook || this.groupBusy || this.tagBusy || this.tagPanel) return;
    this.groupBookTarget = null;
    this.groupNameDraft = '';
    this.renamingGroupId = '';
    this.confirmDeleteGroupId = '';
    this.groupPanel = true;
  }

  private openBookGroup(book: Book): void {
    if (this.route !== 'shelf' || this.isLoading || this.importingBooks || this.pendingRemoval !== null || this.removingBook || this.groupBusy || this.tagBusy || this.tagPanel) return;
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
    const page: number = this.shelfPageIndex;
    const filterRevision: number = this.shelfFilterRevision;
    this.groupBusy = true;
    try {
      await this.store.renameShelfGroup(group.id, this.groupNameDraft);
      await this.reloadBooks();
      if (filterRevision === this.shelfFilterRevision) this.shelfPageIndex = Math.min(page, Math.max(0, Math.ceil(this.shelfEntries.length / 50) - 1));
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
    return !this.dashboardSaving && !this.navigationSaving && this.route !== 'reader' && !this.closingReader && this.pendingRemoval === null && !this.removingBook && !this.isLoading &&
      !this.importingBooks && !this.groupBusy && !this.groupPanel && !this.detailBusy && !this.detailEditing && !this.tagBusy && !this.tagPanel && !this.libraryNotesSaving && !this.libraryNotesExporting;
  }

  private invalidateNotesNavigation(): void {
    this.readerDetailSessionId = '';
    this.detailSessionId = '';
    this.detailLoadId = '';
    void this.releaseDetailCoverPixelMap();
    this.detailBookId = '';
    this.bookDetails = null;
    this.clearDetailDraft();
    this.detailLoading = false;
    this.detailError = '';
    this.detailRatingValue = 0;
    this.detailBusy = false;
    this.statisticsLoadId = '';
    this.statisticsLoading = false;
    this.dashboardEditing = false;
    this.dashboardAddOpen = false;
    this.dashboardDraggedId = '';
    this.dashboardTiles = this.savedDashboardTiles.slice();
    this.tagPanelId = '';
    this.tagPanel = false;
    this.tagBookTarget = null;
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
    if (!this.canChangeHomePage() || !this.homeNavigation.showNotes) return;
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

  private editDashboard(): void {
    if (this.route !== 'statistics' || this.statisticsLoading || this.dashboardSaving || this.statisticsError.length > 0) return;
    this.dashboardTiles = this.savedDashboardTiles.slice();
    this.dashboardEditing = true;
  }

  private discardDashboard(): void {
    if (this.dashboardSaving) return;
    this.dashboardTiles = this.savedDashboardTiles.slice();
    this.dashboardEditing = false;
    this.dashboardAddOpen = false;
    this.dashboardDraggedId = '';
  }

  private changeDashboardTile(id: string, operation: string): void {
    if (this.route !== 'statistics' || !this.dashboardEditing || this.dashboardSaving) return;
    if (operation === 'add') this.dashboardTiles = addDashboardTile(this.dashboardTiles, id);
    else if (operation === 'remove') this.dashboardTiles = removeDashboardTile(this.dashboardTiles, id);
    else if (operation === 'up' || operation === 'down') this.dashboardTiles = moveDashboardTile(this.dashboardTiles, id, operation === 'up' ? -1 : 1);
  }

  private startDashboardDrag(id: string): DragItemInfo {
    this.dashboardDraggedId = '';
    if (this.route !== 'statistics' || !this.dashboardEditing || this.dashboardSaving || !this.dashboardTiles.includes(id)) return {};
    this.dashboardDraggedId = id;
    return { extraInfo: id, builder: (): void => { this.dashboardDragPreview(id); } };
  }

  private dropDashboardTile(target: string): void {
    const source: string = this.dashboardDraggedId;
    this.dashboardDraggedId = '';
    if (this.route !== 'statistics' || !this.dashboardEditing || this.dashboardSaving || !this.dashboardTiles.includes(source) ||
      !this.dashboardTiles.includes(target) || source === target) return;
    const targetIndex: number = this.dashboardTiles.indexOf(target);
    const tiles: string[] = this.dashboardTiles.filter((id: string): boolean => id !== source);
    tiles.splice(targetIndex, 0, source);
    this.dashboardTiles = tiles;
  }

  private async saveDashboard(): Promise<void> {
    if (this.route !== 'statistics' || !this.dashboardEditing || this.dashboardSaving) return;
    const value: string[] = normalizeDashboardTiles(this.dashboardTiles);
    this.dashboardSaving = true;
    try {
      await this.store.saveDashboardTiles(value);
      this.savedDashboardTiles = value.slice();
      if (this.applicationVisible && this.route === 'statistics') {
        this.clearNotice();
        this.dashboardTiles = value.slice();
        this.dashboardEditing = false;
        this.dashboardAddOpen = false;
      }
    } catch (error) {
      if (this.applicationVisible && this.route === 'statistics') this.showNotice('仪表板布局未保存：' + this.errorText(error));
    } finally {
      this.dashboardSaving = false;
    }
  }

  private availableDashboardTiles(): string[] {
    return DASHBOARD_TILE_IDS.filter((id: string): boolean => !this.dashboardTiles.includes(id));
  }

  private dashboardTileWidth(id: string): string {
    const span: number = dashboardTileColumns(id);
    const gap: number = (this.dashboardColumns - span) * 10 / this.dashboardColumns;
    return 'calc(' + (100 * span / this.dashboardColumns).toString() + '% - ' + gap.toString() + 'vp)';
  }

  private dashboardTileHeight(id: string): number {
    const rows: number = dashboardTileRows(id);
    return rows * 90 + (rows - 1) * 10 + (this.dashboardEditing ? 40 : 0);
  }

  private dashboardWindowDuration(days: StatisticsDay[]): number {
    let total: number = 0;
    for (const day of days) total += day.durationMs;
    return total;
  }

  private dashboardTrendPoints(days: StatisticsDay[], cumulative: boolean): number[][] {
    const values: number[] = [];
    let running: number = 0;
    for (const day of days) {
      running += day.durationMs;
      values.push(cumulative ? running : day.durationMs);
    }
    let maximum: number = 1;
    for (const value of values) maximum = Math.max(maximum, value);
    return values.map((value: number, index: number): number[] => [index * 300 / Math.max(1, values.length - 1), 58 - value / maximum * 54]);
  }

  private async openDashboardCard(id: string): Promise<void> {
    if (id === 'continueReading' && this.dashboard.continueBook !== null) await this.openDashboardBook(this.dashboard.continueBook.bookId);
    if (id === 'topBook') {
      const book: StatisticsBook | undefined = this.dashboardTopBook();
      if (book !== undefined) await this.openDashboardBook(book.bookId);
    }
  }

  private dashboardPercentage(): number {
    if (this.dashboard.totalDurationMs <= 0) return 0;
    return Math.max(0, Math.min(100, this.statistics.totalDurationMs * 100 / this.dashboard.totalDurationMs));
  }

  private completionPercentage(): number {
    if (this.dashboard.completionBooks.length === 0) return 0;
    let total: number = 0;
    for (const book of this.dashboard.completionBooks) total += book.progress;
    return total * 100 / this.dashboard.completionBooks.length;
  }

  private dashboardTopBook(): StatisticsBook | undefined {
    return this.statistics.books.find((book: StatisticsBook): boolean => !book.removed && book.bookId.length > 0);
  }

  private async openDashboardBook(bookId: string, location: string = ''): Promise<void> {
    if (this.route !== 'statistics' || this.statisticsLoading || this.dashboardEditing || this.dashboardSaving) return;
    const book: Book | undefined = this.books.find((item: Book): boolean => item.id === bookId);
    if (book !== undefined) await this.openBook(book, location, 'statistics');
  }

  private async selectStatisticsYear(year: number): Promise<void> {
    if (this.route !== 'statistics' || this.statisticsPeriod !== 'all' || this.dashboardSaving) return;
    if (!this.statistics.years.includes(year)) return;
    this.statisticsAnchor = new Date(year, 0, 1, 12).getTime();
    this.statisticsSelectedDate = '';
    await this.reloadStatistics();
  }

  private async updateHomeNavigation(showStatistics: boolean, showNotes: boolean): Promise<void> {
    if (!this.canChangeHomePage()) return;
    this.navigationSaving = true;
    const next: HomeNavigationPreferences = { showStatistics: showStatistics, showNotes: showNotes };
    try {
      await this.store.saveHomeNavigationPreferences(next);
      if (!this.applicationVisible) return;
      this.homeNavigation = next;
      const route: string = visibleHomeRoute(this.route, next);
      if (route !== this.route) {
        this.invalidateNotesNavigation();
        this.route = route;
      }
    } catch (error) {
      if (this.applicationVisible) this.showNotice('导航偏好未保存：' + this.errorText(error));
    } finally {
      this.navigationSaving = false;
    }
  }

  private async openStatistics(): Promise<void> {
    if (!this.canChangeHomePage() || !this.homeNavigation.showStatistics) return;
    this.invalidateNotesNavigation();
    this.route = 'statistics';
    await this.reloadStatistics();
  }

  private async reloadStatistics(): Promise<void> {
    if (this.route !== 'statistics') return;
    const loadId: string = util.generateRandomUUID(false);
    const period: string = this.statisticsPeriod;
    const anchor: number = this.statisticsAnchor;
    const selected: string = this.statisticsSelectedDate;
    this.statisticsLoadId = loadId;
    this.statisticsLoading = true;
    this.statisticsError = '';
    try {
      await readerRuntime.flush();
      if (this.route !== 'statistics' || this.statisticsLoadId !== loadId) return;
      const data: ReadingStatistics = await this.store.loadReadingStatistics(period, anchor, selected);
      if (this.route !== 'statistics' || this.statisticsLoadId !== loadId) return;
      const dashboard: DashboardSummary = await this.store.loadDashboardSummary(Date.now());
      if (this.route !== 'statistics' || this.statisticsLoadId !== loadId) return;
      const top: StatisticsBook | undefined = data.books.find((book: StatisticsBook): boolean => !book.removed && book.bookId.length > 0);
      const topDays: StatisticsDay[] = top === undefined ? [] : await this.store.loadDashboardBookDays(top.bookId, Date.now());
      if (this.route !== 'statistics' || this.statisticsLoadId !== loadId) return;
      this.dashboardTopDays = topDays;
      this.dashboard = dashboard;
      this.statistics = data;
      this.statisticsWeeks = statisticsWeeks(data.days);
      this.statisticsMonths = statisticsMonths(data.days);
      this.statisticsBookPage = 0;
    } catch (error) {
      if (this.route === 'statistics' && this.statisticsLoadId === loadId) {
        this.statisticsError = '统计暂未载入：' + this.errorText(error);
      }
    } finally {
      if (this.statisticsLoadId === loadId) this.statisticsLoading = false;
    }
  }

  private async changeStatisticsPeriod(period: string): Promise<void> {
    if (this.route !== 'statistics' || !['day', 'week', 'month', 'year', 'all'].includes(period)) return;
    this.statisticsPeriod = period;
    this.statisticsSelectedDate = '';
    await this.reloadStatistics();
  }

  private async moveStatistics(step: number): Promise<void> {
    if (this.route !== 'statistics') return;
    try {
      this.statisticsAnchor = step === 0 ? Date.now() : shiftStatisticsAnchor(this.statisticsPeriod, this.statisticsAnchor, step);
      this.statisticsSelectedDate = '';
      await this.reloadStatistics();
    } catch (error) {
      this.showNotice(this.errorText(error));
    }
  }

  private async chooseStatisticsDay(date: string): Promise<void> {
    if (this.route !== 'statistics' || this.statisticsLoading || this.statisticsError.length > 0 ||
      !this.statistics.days.some((day: StatisticsDay): boolean => day.date === date)) return;
    this.statisticsSelectedDate = date === this.statisticsSelectedDate ? '' : date;
    await this.reloadStatistics();
  }

  private statisticsRangeLabel(): string {
    return statisticsRange(this.statisticsPeriod, this.statisticsAnchor).label;
  }

  private visibleStatisticsBooks(): StatisticsBook[] {
    return this.statistics.books.slice(this.statisticsBookPage * 20, (this.statisticsBookPage + 1) * 20);
  }

  private statisticsColor(durationMs: number): string {
    const colors: string[] = ['#E6EBE4', '#BDD5BC', '#89B797', '#56896E', '#315D53'];
    return colors[statisticsHeatLevel(durationMs)];
  }

  private async chooseStatisticsMonth(month: string): Promise<void> {
    if (this.route !== 'statistics' || (this.statisticsPeriod !== 'year' && this.statisticsPeriod !== 'all') || this.statisticsLoading ||
      this.statisticsError.length > 0 || !this.statisticsMonths.some((value: StatisticsMonth): boolean => value.month === month)) return;
    const date: Date = new Date(month + '-01T12:00:00');
    this.statisticsAnchor = date.getTime();
    await this.changeStatisticsPeriod('month');
  }

  private statisticsMonthBarTotal(): number {
    let largest: number = 1000;
    for (const month of this.statisticsMonths) largest = Math.max(largest, month.durationMs);
    return largest;
  }

  private statisticsBarTotal(): number {
    let largest: number = 1000;
    for (const day of this.statistics.days) largest = Math.max(largest, day.durationMs);
    return largest;
  }

  private async openStatisticsBook(item: StatisticsBook): Promise<void> {
    if (this.route !== 'statistics' || this.statisticsLoading || this.statisticsError.length > 0 || item.removed || item.bookId.length === 0) return;
    const book: Book | undefined = this.books.find((value: Book): boolean => value.id === item.bookId);
    if (book !== undefined) await this.openBook(book, '', 'statistics');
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
    if (this.context === null || this.isLoading || this.pendingRemoval !== null || this.removingBook || this.groupBusy || this.groupPanel || this.tagBusy || this.tagPanel) return;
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

  private toggleDuplicateImportPolicy(): void {
    if (this.importingBooks || this.isLoading) return;
    this.duplicateImportPolicy = this.duplicateImportPolicy === 'skip' ? 'reimport' : 'skip';
  }

  private async importSelected(uris: string[]): Promise<void> {
    if (this.importingBooks) return;
    this.importingBooks = true;
    this.importCancelRequested = false;
    const policy: BookImportPolicy = this.duplicateImportPolicy;
    const failures: string[] = [];
    let imported: number = 0;
    let skippedDuplicates: number = 0;
    let refreshed: number = 0;
    let attempted: number = 0;
    try {
      for (let index: number = 0; index < uris.length; index++) {
        if (this.importCancelRequested) break;
        attempted++;
        this.statusText = '正在导入 ' + attempted.toString() + ' / ' + uris.length.toString() + '…';
        try {
          const result: BookImportResult = await this.store.importBook(uris[index], '', policy);
          if (result.outcome === 'imported') imported++;
          else if (result.outcome === 'skipped') skippedDuplicates++;
          else refreshed++;
        } catch (error) {
          if (failures.length < 4) failures.push('第 ' + attempted.toString() + ' 本：' + this.errorText(error));
        }
      }
      await this.reloadBooks();
      const failed: number = attempted - imported - skippedDuplicates - refreshed;
      const skipped: number = uris.length - attempted;
      let summary: string = '已导入 ' + imported.toString() + ' 本，失败 ' + failed.toString() + ' 本';
      if (skippedDuplicates > 0) summary += '，跳过重复 ' + skippedDuplicates.toString() + ' 本';
      if (refreshed > 0) summary += '，刷新原书缓存 ' + refreshed.toString() + ' 本（阅读数据保留）';
      if (skipped > 0) summary += '，未导入 ' + skipped.toString() + ' 本';
      this.showNotice(summary + (failures.length > 0 ? '\n' + failures.join('\n') : ''));
    } finally {
      this.importingBooks = false;
      this.statusText = '';
    }
  }

  private async openBook(book: Book, location: string = '', returnRoute: string = 'shelf'): Promise<void> {
    if (this.closingReader || this.detailBusy || this.detailEditing || this.pendingRemoval !== null || this.removingBook || this.groupBusy || this.groupPanel || this.tagBusy || this.tagPanel || this.importingBooks) return;
    this.cancelLibrarySearch();
    const openId: string = util.generateRandomUUID(false);
    const origin: string = this.route;
    const detailSession: string = this.detailSessionId;
    if (origin === 'bookDetail' && (returnRoute !== 'bookDetail' || this.detailBookId !== book.id || !this.detailActionReady())) return;
    this.readerOpenId = openId;
    this.readerToolbarVisible = false;
    try {
      this.cancelSearch();
      this.searchQuery = '';
      this.searchedQuery = '';
      this.searchResults = [];
      this.searchTruncated = false;
      this.searchStatus = '';
      const exists: boolean = await this.store.hasBookFile(book.id);
      if (this.readerOpenId !== openId || this.route !== origin) return;
      if (origin === 'bookDetail' && (!this.detailCurrent(book.id, detailSession) || this.detailEditing || !this.detailActionReady())) return;
      if (!exists) throw new Error('书籍文件已丢失，请从系统文件中重新导入。书架记录已保留。');
      this.readerReturnRoute = returnRoute === 'bookNotes' ? 'bookNotes' :
        returnRoute === 'librarySearch' && origin === 'librarySearch' ? 'librarySearch' :
        returnRoute === 'statistics' && origin === 'statistics' ? 'statistics' :
        returnRoute === 'bookDetail' && origin === 'bookDetail' && this.detailBookId === book.id && this.detailSessionId.length > 0 ? 'bookDetail' : 'shelf';
      this.readerDetailSessionId = this.readerReturnRoute === 'bookDetail' ? detailSession : '';
      this.readerShelfPage = this.readerReturnRoute === 'shelf' ? this.shelfPageIndex : 0;
      if (this.readerDetailSessionId.length > 0) void this.releaseDetailCoverPixelMap();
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
    this.readerToolbarVisible = false;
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
    this.readerToolbarVisible = false;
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
      if (this.route !== 'reader' || this.closingReader || this.activeSessionId !== sessionId ||
        this.engineReady || this.readerError.length > 0) return;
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
    this.closeReaderTypography();
    this.readerFontErrorId = '';
    this.readerFontErrorText = '';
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

  private selectionActionReady(): boolean {
    return this.activeBook !== null && this.selectedReaderSelection !== null && this.panel === 'selection' &&
      this.engineReady && !this.readerLoading && !this.closingReader && !this.notesImporting &&
      this.pendingNotesImport === null && this.pendingAnnotationRemoval === null &&
      this.isReaderSession(this.activeBook.id, this.activeSessionId);
  }

  private async copyReaderSelection(): Promise<void> {
    if (!this.selectionActionReady() || this.selectionCopying) return;
    const bookId: string = this.activeBook?.id ?? '';
    const sessionId: string = this.activeSessionId;
    const selection: ReaderSelection | null = this.selectedReaderSelection;
    if (selection === null || selection.text.length === 0) return;
    const operationId: string = util.generateRandomUUID();
    this.selectionCopyOperationId = operationId;
    this.selectionCopying = true;
    try {
      const data: pasteboard.PasteData = pasteboard.createData(pasteboard.MIMETYPE_TEXT_PLAIN, selection.text);
      const property: pasteboard.PasteDataProperty = data.getProperty();
      property.shareOption = pasteboard.ShareOption.LOCALDEVICE;
      data.setProperty(property);
      await pasteboard.getSystemPasteboard().setData(data);
      if (this.selectionCopyOperationId === operationId && this.isReaderSession(bookId, sessionId) &&
        this.panel === 'selection' && this.selectedReaderSelection?.selectionId === selection.selectionId) {
        this.getUIContext().getPromptAction().showToast({ message: '选中文本已复制', duration: 1800 });
      }
    } catch (error) {
      if (this.selectionCopyOperationId === operationId && this.isReaderSession(bookId, sessionId) &&
        this.panel === 'selection' && this.selectedReaderSelection?.selectionId === selection.selectionId) {
        this.showNotice('复制失败，请重试：' + this.errorText(error));
      }
    } finally {
      if (this.selectionCopyOperationId === operationId) {
        this.selectionCopyOperationId = '';
        this.selectionCopying = false;
      }
    }
  }

  private async searchReaderSelection(): Promise<void> {
    if (!this.selectionActionReady()) return;
    const query: string = this.selectedReaderSelection?.text.trim() ?? '';
    if (query.length === 0) return;
    if (query.length > 100) {
      this.showNotice('书内搜索最多 100 个字符，请缩小选区后再搜索。');
      return;
    }
    if (this.annotationThoughtOpen && this.annotationNote !== (this.editingAnnotation?.note ?? '')) {
      this.showNotice('请先保存当前想法，再搜索选中文本。');
      return;
    }
    this.clearSelectionPanel();
    this.searchQuery = query;
    this.panel = 'search';
    this.readerToolbarVisible = false;
    await this.startSearch();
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
      const bookmarks: Bookmark[] = await this.store.getBookmarks(book.id);
      if (!this.isReaderSession(book.id, sessionId)) return;
      for (const bookmark of bookmarks) {
        notes.push({ cfi: bookmark.location, chapter: bookmark.label, type: 'bookmark', color: bookmark.progress.toString(),
          content: bookmark.excerpt, readerNote: bookmark.note ?? '',
          createTime: new Date(bookmark.createdAt).toISOString(),
          updateTime: new Date(bookmark.updatedAt ?? bookmark.createdAt).toISOString() });
      }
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
      const prepared: PreparedNotesImport = prepareAnxNotesImport(pending.payload, pending.book.id);
      const inserted: NotesImportResult = await this.store.importNotes(pending.book.id, prepared.annotations, prepared.bookmarks);
      persisted = true;
      if (!this.isReaderSession(pending.book.id, pending.sessionId)) return;
      this.pendingNotesImport = null;
      await this.loadReaderAnnotations(pending.book, pending.sessionId);
      if (this.isReaderSession(pending.book.id, pending.sessionId)) {
        this.getUIContext().getPromptAction().showToast({ message: '已导入 ' +
          (inserted.annotations.length + inserted.bookmarks.length).toString() + ' 条笔记（书签 ' + inserted.bookmarks.length.toString() +
          ' 条），跳过 ' + inserted.skippedDuplicates.toString() + ' 条重复，保留 ' + inserted.skippedConflicts.toString() +
          ' 条同位置书签冲突', duration: 3000 });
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
        if (event.open) this.readerToolbarVisible = false;
      }
      return;
    }
    if (event.type === 'tap' || event.type === 'readerAction') {
      if (!this.isReaderSession(book.id, this.activeSessionId) || this.readerLoading || this.imagePreviewOpen ||
        this.panel.length > 0 || this.pendingNotesImport !== null || this.pendingAnnotationRemoval !== null) return;
      const action: string = event.type === 'readerAction' ? event.action ?? '' : event.zone ?? '';
      if (action === 'toolbar') {
        this.readerToolbarVisible = !this.readerToolbarVisible;
      } else if (this.engineReady && action === 'prev') {
        void this.sendCommand({ type: 'prev', bookId: book.id, sessionId: this.activeSessionId }).catch((): void => {});
      } else if (this.engineReady && action === 'next') {
        void this.sendCommand({ type: 'next', bookId: book.id, sessionId: this.activeSessionId }).catch((): void => {});
      } else if (this.engineReady && (action === 'toc' || action === 'bookmarks' ||
        action === 'search' || action === 'settings')) {
        try {
          await this.setReaderPanel(action);
        } catch (error) {
          if (this.isReaderSession(book.id, event.sessionId ?? '')) this.showNotice('暂时无法打开阅读面板：' + this.errorText(error));
        }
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
        this.readerToolbarVisible = false;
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
    if (event.type === 'fontRequest') {
      await this.replyWithFont(event, book);
      return;
    }
    if (event.type === 'fontError') {
      if (typeof event.fontAssetId === 'string' && event.fontAssetId === this.readerTypography().customFontId) {
        this.readerFontErrorId = event.fontAssetId;
        this.readerFontErrorText = (event.message ?? '文件无效').substring(0, 300);
        this.showNotice('自定义字体载入失败，已回退到通用字体：' + (event.message ?? '文件无效'));
      }
      return;
    }
    if (event.type === 'fontApplied') {
      if (event.fontAssetId === this.readerTypography().customFontId) {
        this.readerFontErrorId = '';
        this.readerFontErrorText = '';
      }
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
      readerRuntime.startReading(sessionId, book.id);
      this.readerLoading = false;
      this.statusText = '';
      try {
        if (event.toc !== undefined) {
          this.toc = event.toc;
          await this.persistToc(book, event.toc);
        }
        if (!this.isReaderSession(book.id, sessionId)) return;
        try {
          await this.loadReaderAnnotations(book, sessionId);
        } catch (error) {
          if (this.isReaderSession(book.id, sessionId)) this.showNotice('批注暂未恢复：' + this.errorText(error));
        }
        if (!this.isReaderSession(book.id, sessionId)) return;
        if (event.metadata !== undefined && typeof event.metadata.title === 'string' && typeof event.metadata.author === 'string') {
          const title: string = event.metadata.title.trim().substring(0, 512);
          const author: string = event.metadata.author.trim().substring(0, 512);
          try {
            if ((title.length > 0 || author.length > 0) &&
              ((title.length > 0 && title !== book.title) || author !== book.author)) {
              const updated: boolean = await this.store.updateMetadata(book.id, title, author);
              if (!this.isReaderSession(book.id, sessionId)) return;
              if (!updated) return;
              const canonical: Book = await this.store.getBook(book.id);
              if (!this.isReaderSession(book.id, sessionId)) return;
              const latest: Book | null = this.activeBook;
              if (latest !== null) {
                this.activeBook = {
                  id: latest.id, title: canonical.title, author: canonical.author,
                  format: latest.format, path: latest.path, size: latest.size, createdAt: latest.createdAt,
                  lastReadAt: latest.lastReadAt, progress: latest.progress, location: latest.location,
                  chapterLabel: latest.chapterLabel, encoding: latest.encoding, manifestPath: latest.manifestPath, fileMd5: latest.fileMd5
                };
              }
            }
          } catch (error) {
            if (this.isReaderSession(book.id, sessionId)) this.showNotice('书籍信息暂未更新：' + this.errorText(error));
          }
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

  private async replyWithFont(event: ReaderEvent, book: Book): Promise<void> {
    const sessionId: string = this.activeSessionId;
    const fontAssetId: string = event.fontAssetId ?? '';
    const requestId: string = event.requestId ?? '';
    if (!this.isReaderSession(book.id, sessionId) || !/^font-[0-9]{1,16}$/.test(requestId) ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(fontAssetId) ||
      fontAssetId !== this.readerTypography().customFontId) return;
    const asset: ReaderFontAsset | undefined = this.readerFonts.find((item: ReaderFontAsset): boolean => item.id === fontAssetId);
    if (asset === undefined) {
      await this.sendCommand({ type: 'fontChunk', bookId: book.id, sessionId: sessionId,
        requestId: requestId, fontAssetId: fontAssetId,
        error: '字体不存在或已被删除', final: true });
      return;
    }
    let offset: number = 0;
    try {
      for (;;) {
        if (!this.isReaderSession(book.id, sessionId) || this.readerTypography().customFontId !== fontAssetId) return;
        const chunk: ReaderFontChunk = await this.fontLibrary.readBase64Chunk(asset.id, offset, READER_FONT_MAX_CHUNK_BYTES);
        if (!this.isReaderSession(book.id, sessionId) || this.readerTypography().customFontId !== fontAssetId) return;
        const response: string = await this.sendCommand({ type: 'fontChunk', bookId: book.id, sessionId: sessionId,
          requestId: requestId, fontAssetId: asset.id, fontExtension: asset.extension, data: chunk.base64,
          offset: chunk.offset, total: chunk.total, final: chunk.eof });
        if (response !== 'accepted') throw new Error('字体分块未被阅读器接受');
        if (chunk.eof) return;
        if (chunk.length <= 0) throw new Error('字体分块为空');
        offset += chunk.length;
      }
    } catch (error) {
      if (this.isReaderSession(book.id, sessionId)) {
        await this.sendCommand({ type: 'fontChunk', bookId: book.id, sessionId: sessionId,
          requestId: requestId, fontAssetId: asset.id, error: this.errorText(error), final: true }).catch((): string => 'error');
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
    const isCurrent: () => boolean = (): boolean => this.route === 'reader' && !this.closingReader && this.activeSessionId === sessionId &&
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
        const chunk: BookBinaryChunk = await this.store.readBookBase64Chunk(book.id, offset, BOOK_TRANSFER_CHUNK_BYTES);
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
      fontAssetId: command.fontAssetId,
      fontExtension: command.fontExtension,
      title: command.title,
      author: command.author,
      size: command.size,
      location: command.location,
      chapters: command.chapters,
      settings: command.settings,
      data: command.data,
      offset: command.offset,
      total: command.total,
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
    this.readerToolbarVisible = false;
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
        this.readerReturnRoute === 'librarySearch' ? 'librarySearch' :
        this.readerReturnRoute === 'statistics' && this.homeNavigation.showStatistics ? 'statistics' :
        this.readerReturnRoute === 'bookDetail' && this.detailSessionId.length > 0 && this.detailBookId === book?.id &&
          this.readerDetailSessionId === this.detailSessionId ? 'bookDetail' : 'shelf';
      this.readerReturnRoute = 'shelf';
      try {
        await this.reloadBooks();
      } catch (error) {
        this.showNotice('书架刷新失败：' + this.errorText(error));
      }
      if (returnRoute === 'bookDetail' && (!this.applicationVisible || this.readerDetailSessionId !== this.detailSessionId)) return;
      this.readerDetailSessionId = '';
      this.route = returnRoute;
      if (returnRoute === 'shelf') this.shelfPageIndex = Math.min(this.readerShelfPage, Math.max(0, Math.ceil(this.shelfEntries.length / 50) - 1));
      if (returnRoute === 'bookNotes') await this.reloadLibraryNotes();
      if (returnRoute === 'statistics') await this.reloadStatistics();
      if (returnRoute === 'bookDetail') await this.reloadBookDetail();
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
    const query: string = this.searchQuery.trim();
    if (book === null || this.activeSessionId.length === 0 || !this.engineReady || this.readerLoading || this.readerError.length > 0 || this.closingReader) return;
    if (query.length === 0) {
      this.showNotice('请输入要搜索的正文内容。');
      return;
    }
    if (query.length > 100) {
      this.showNotice('书内搜索最多 100 个字符，请缩短关键词后重试。');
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
    if (nextPanel !== 'settings') this.closeReaderTypography();
    if (nextPanel !== 'selection') this.pendingAutoSelectionId = '';
    if (nextPanel.length > 0) this.readerToolbarVisible = false;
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

  private async updateSettings(next: ReaderSettings): Promise<boolean> {
    const previous: ReaderSettings = this.settings;
    const safe: ReaderSettings = normalizeSettings({
      fontSize: next.fontSize, lineHeight: next.lineHeight, theme: next.theme, flow: next.flow,
      typography: next.typography ?? this.settings.typography,
      customCss: next.customCss ?? this.settings.customCss,
      controls: next.controls ?? this.settings.controls,
      effects: next.effects ?? this.settings.effects
    });
    const sequence: number = ++this.readerSettingsChangeSequence;
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    this.settings = safe;
    if (safe.theme !== previous.theme) this.syncSystemBarStyle();
    try {
      await this.store.saveSettings(safe);
      if (sequence === this.readerSettingsChangeSequence && this.route === 'reader' && book !== null &&
        this.isReaderSession(book.id, sessionId)) {
        await this.sendCommand({ type: 'settings', bookId: book.id, sessionId: sessionId, settings: safe });
      }
      return sequence === this.readerSettingsChangeSequence;
    } catch (error) {
      if (sequence === this.readerSettingsChangeSequence) {
        this.settings = previous;
        if (safe.theme !== previous.theme) this.syncSystemBarStyle();
        if (this.applicationVisible && (book === null || this.isReaderSession(book.id, sessionId))) {
          this.showNotice('阅读设置未能确认保存，请重试：' + this.errorText(error));
        }
      }
      return false;
    }
  }

  private readerTypography(): ReaderTypography {
    return this.settings.typography ?? defaultReaderTypography();
  }

  private syncSystemBarStyle(): void {
    if (!this.applicationVisible) return;
    try {
      const name: string = this.getUIContext().getWindowName() ?? '';
      if (name.length === 0) return;
      // Resolve this page's main window synchronously; a picker or dialog must
      // not become the target of a delayed getLastWindow result.
      const mainWindow: window.Window = window.findWindow(name);
      void mainWindow.setWindowSystemBarProperties({
        statusBarColor: '#00000000', navigationBarColor: '#00000000',
        statusBarContentColor: this.themeForeground(), navigationBarContentColor: this.themeForeground()
      }).catch((): void => {
        console.warn('[PaperBoat] System bar appearance is unavailable.');
      });
    } catch (_) {
      // A detached page or a device without this window capability still opens.
    }
  }

  private readerEffects(): ReaderEffects {
    return this.settings.effects ?? defaultReaderEffects();
  }

  private async patchReaderEffects(patch: Partial<ReaderEffects>): Promise<boolean> {
    const current: ReaderEffects = this.readerEffects();
    const effects: ReaderEffects = normalizeEffects({
      immersiveLight: patch.immersiveLight ?? current.immersiveLight,
      lightIntensity: patch.lightIntensity ?? current.lightIntensity,
      lightWarmth: patch.lightWarmth ?? current.lightWarmth,
      pageAnimation: patch.pageAnimation ?? current.pageAnimation
    });
    return await this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight,
      theme: this.settings.theme, flow: this.settings.flow, effects: effects });
  }

  private selectReaderPageAnimation(value: ReaderPageAnimation): void {
    void this.patchReaderEffects({ pageAnimation: value });
  }

  private immersiveLightColor(): string {
    const warmth: number = this.readerEffects().lightWarmth / 100;
    const red: number = Math.round(123 + 126 * warmth);
    const green: number = Math.round(197 - 9 * warmth);
    const blue: number = Math.round(225 - 103 * warmth);
    return '#' + red.toString(16).padStart(2, '0') + green.toString(16).padStart(2, '0') + blue.toString(16).padStart(2, '0');
  }

  private async patchReaderTypography(patch: Partial<ReaderTypography>): Promise<boolean> {
    const current: ReaderTypography = this.readerTypography();
    const typography: ReaderTypography = normalizeTypography({
      useBookStyles: patch.useBookStyles ?? current.useBookStyles,
      paragraphSpacing: patch.paragraphSpacing ?? current.paragraphSpacing,
      letterSpacing: patch.letterSpacing ?? current.letterSpacing,
      wordSpacing: patch.wordSpacing ?? current.wordSpacing,
      fontWeight: patch.fontWeight ?? current.fontWeight,
      headingScale: patch.headingScale ?? current.headingScale,
      indent: patch.indent ?? current.indent,
      textAlign: patch.textAlign ?? current.textAlign,
      sideMargin: patch.sideMargin ?? current.sideMargin,
      topMargin: patch.topMargin ?? current.topMargin,
      bottomMargin: patch.bottomMargin ?? current.bottomMargin,
      maxColumnCount: patch.maxColumnCount ?? current.maxColumnCount,
      columnThreshold: patch.columnThreshold ?? current.columnThreshold,
      writingMode: patch.writingMode ?? current.writingMode,
      fontFamily: patch.fontFamily ?? current.fontFamily,
      customFontId: patch.customFontId ?? current.customFontId
    });
    return await this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight,
      theme: this.settings.theme, flow: this.settings.flow, typography: typography });
  }

  private async refreshReaderFonts(): Promise<void> {
    const sequence: number = ++this.readerFontRefreshSequence;
    try {
      const assets: ReaderFontAsset[] = await this.fontLibrary.list();
      if (sequence !== this.readerFontRefreshSequence) return;
      this.readerFonts = assets;
      this.readerFontLibraryReady = true;
    } catch (error) {
      if (sequence !== this.readerFontRefreshSequence) return;
      this.readerFontLibraryReady = false;
      if (this.applicationVisible) this.showNotice('读取字体目录失败：' + this.errorText(error));
    }
  }

  private async importReaderFont(): Promise<void> {
    if (this.context === null || !this.readerFontLibraryReady || this.readerFontImporting ||
      this.route !== 'reader' || this.panel !== 'settings' || !this.readerTypographyOpen) return;
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || !this.isReaderSession(book.id, sessionId)) return;
    const pickerId: string = util.generateRandomUUID(false);
    this.readerFontPickerId = pickerId;
    this.readerFontOperationId = pickerId;
    this.readerFontImporting = true;
    try {
      const documentPicker: picker.DocumentViewPicker = new picker.DocumentViewPicker(this.context);
      const uris: string[] = await documentPicker.select({
        fileSuffixFilters: ['TrueType / OpenType 字体|.ttf,.otf'], maxSelectNumber: 1
      });
      if (this.readerFontPickerId !== pickerId || !this.isReaderSession(book?.id ?? '', sessionId) ||
        this.panel !== 'settings' || !this.readerTypographyOpen || uris.length !== 1 || !uris[0]) return;
      const asset: ReaderFontAsset = await this.fontLibrary.importUri(uris[0]);
      // Import is durable even if the picker owner has since closed. Refresh
      // the global catalog, but never apply the result to a different view.
      await this.refreshReaderFonts();
      if (this.readerFontPickerId !== pickerId || !this.isReaderSession(book?.id ?? '', sessionId) ||
        this.panel !== 'settings' || !this.readerTypographyOpen || !this.readerFontLibraryReady) return;
      const saved: boolean = await this.patchReaderTypography({ fontFamily: 'book', customFontId: asset.id });
      if (saved && this.readerFontPickerId === pickerId && this.isReaderSession(book.id, sessionId) &&
        this.readerTypography().customFontId === asset.id) {
        this.getUIContext().getPromptAction().showToast({ message: '已导入并选择字体：' + asset.name, duration: 2200 });
      }
    } catch (error) {
      if (this.readerFontPickerId === pickerId && this.isReaderSession(book?.id ?? '', sessionId)) {
        this.showNotice('字体导入失败：' + this.errorText(error));
      }
    } finally {
      if (this.readerFontOperationId === pickerId) {
        this.readerFontOperationId = '';
        this.readerFontPickerId = '';
        this.readerFontImporting = false;
      }
    }
  }

  private async removeReaderFont(asset: ReaderFontAsset): Promise<void> {
    const book: Book | null = this.activeBook;
    const sessionId: string = this.activeSessionId;
    if (book === null || !this.isReaderSession(book.id, sessionId) || !this.readerFontLibraryReady ||
      this.readerFontImporting || this.readerFontPendingDeleteId !== asset.id) return;
    const operationId: string = util.generateRandomUUID(false);
    this.readerFontOperationId = operationId;
    this.readerFontImporting = true;
    try {
      // The visible selection can still be awaiting an earlier Preferences write.
      // Persist a replacement even for an apparently unselected asset before reclaiming it.
      const currentFontId: string = this.readerTypography().customFontId;
      const saved: boolean = await this.patchReaderTypography({ customFontId: currentFontId === asset.id ? '' : currentFontId });
      if (!this.isReaderSession(book.id, sessionId)) return;
      if (!saved || this.readerTypography().customFontId === asset.id) throw new Error('无法确认保存字体切换，未删除字体');
      await this.fontLibrary.remove(asset.id);
      this.readerFontPendingDeleteId = '';
      await this.refreshReaderFonts();
      if (this.isReaderSession(book.id, sessionId)) {
        this.getUIContext().getPromptAction().showToast({ message: '字体文件已删除', duration: 1800 });
      }
    } catch (error) {
      if (this.isReaderSession(book.id, sessionId)) this.showNotice('删除字体失败：' + this.errorText(error));
    } finally {
      if (this.readerFontOperationId === operationId) {
        this.readerFontOperationId = '';
        this.readerFontImporting = false;
      }
    }
  }

  private selectReaderFontFamily(value: ReaderFontFamily): void {
    this.readerFontErrorId = '';
    this.readerFontErrorText = '';
    void this.patchReaderTypography({ fontFamily: value, customFontId: '' });
  }

  private selectReaderCustomFont(asset: ReaderFontAsset): void {
    if (!this.readerFontLibraryReady || !this.readerFonts.some((item: ReaderFontAsset): boolean => item.id === asset.id)) return;
    void this.patchReaderTypography({ fontFamily: 'book', customFontId: asset.id });
  }

  private closeReaderTypography(): void {
    this.closeReaderCustomCss();
    this.closeReaderControls();
    this.readerTypographyOpen = false;
    if (this.readerFontPickerId.length > 0 && this.readerFontOperationId === this.readerFontPickerId) {
      this.readerFontOperationId = '';
      this.readerFontImporting = false;
    }
    this.readerFontPickerId = '';
    this.readerFontPendingDeleteId = '';
  }

  private selectReaderTextAlign(value: ReaderTextAlign): void {
    void this.patchReaderTypography({ textAlign: value });
  }

  private selectReaderWritingMode(value: ReaderWritingMode): void {
    void this.patchReaderTypography({ writingMode: value });
  }

  private openReaderTypography(): void {
    if (this.route === 'reader' && this.panel === 'settings') {
      this.readerTypographyOpen = true;
      void this.refreshReaderFonts();
    }
  }

  private openReaderCustomCss(): void {
    if (this.route !== 'reader' || this.panel !== 'settings' || !this.readerTypographyOpen) return;
    const value = normalizeCustomCss(this.settings.customCss ?? { enabled: false, text: '' });
    this.readerCustomCssEditorId = util.generateRandomUUID();
    this.readerCustomCssText = value.text;
    this.readerCustomCssEnabled = value.enabled;
    this.readerCustomCssSaving = false;
    this.readerCustomCssMessage = '';
    this.readerCustomCssOpen = true;
  }

  private closeReaderCustomCss(): void {
    this.readerCustomCssEditorId = '';
    this.readerCustomCssOpen = false;
    this.readerCustomCssSaving = false;
    this.readerCustomCssText = '';
    this.readerCustomCssMessage = '';
  }

  private editReaderCustomCss(text: string): void {
    if (!this.readerCustomCssOpen || this.readerCustomCssSaving) return;
    this.readerCustomCssText = text;
    this.readerCustomCssMessage = '';
  }

  private async saveReaderCustomCss(): Promise<void> {
    if (!this.readerCustomCssOpen || this.readerCustomCssSaving || this.route !== 'reader' ||
      this.panel !== 'settings' || !this.readerTypographyOpen) return;
    if (this.readerCustomCssText.length > MAX_CUSTOM_CSS_LENGTH || this.readerCustomCssText.indexOf('\u0000') >= 0) {
      this.readerCustomCssMessage = '样式最多 32768 个字符，不能包含空字符。';
      return;
    }
    const editorId: string = this.readerCustomCssEditorId;
    this.readerCustomCssSaving = true;
    this.readerCustomCssMessage = '';
    const saved: boolean = await this.updateSettings({
      fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight,
      theme: this.settings.theme, flow: this.settings.flow,
      customCss: normalizeCustomCss({ enabled: this.readerCustomCssEnabled, text: this.readerCustomCssText })
    });
    if (this.readerCustomCssEditorId !== editorId || !this.readerCustomCssOpen) return;
    this.readerCustomCssSaving = false;
    this.readerCustomCssMessage = saved ? '已保存。关闭开关可停用并保留样式。' : '未能确认保存，请重试。';
  }

  private openReaderControls(): void {
    if (this.route !== 'reader' || this.panel !== 'settings' || !this.readerTypographyOpen) return;
    this.readerControlsDraft = normalizeControls(this.settings.controls ?? defaultReaderControls());
    this.readerControlsEditorId = util.generateRandomUUID();
    this.readerControlsSaving = false;
    this.readerControlsMessage = '';
    this.readerControlsOpen = true;
  }

  private closeReaderControls(): void {
    this.readerControlsEditorId = '';
    this.readerControlsOpen = false;
    this.readerControlsSaving = false;
    this.readerControlsMessage = '';
  }

  private readerTapLabel(action: string): string {
    if (action === 'prev') return '上一页';
    if (action === 'next') return '下一页';
    if (action === 'toolbar') return '菜单';
    if (action === 'toc') return '目录';
    if (action === 'bookmarks') return '书签';
    if (action === 'search') return '搜索';
    if (action === 'settings') return '设置';
    return '无操作';
  }

  private cycleReaderTapZone(index: number): void {
    if (!this.readerControlsOpen || this.readerControlsSaving || index < 0 || index > 8 || !Number.isInteger(index)) return;
    const actions: ReaderTapAction[] = ['prev', 'next', 'toolbar', 'toc', 'bookmarks', 'search', 'settings', 'none'];
    const zones: ReaderTapAction[] = this.readerControlsDraft.tapZones.slice();
    zones[index] = actions[(actions.indexOf(zones[index]) + 1) % actions.length];
    this.readerControlsDraft = { tapZones: zones, keyboardEnabled: this.readerControlsDraft.keyboardEnabled };
    this.readerControlsMessage = '';
  }

  private resetReaderControls(): void {
    if (!this.readerControlsOpen || this.readerControlsSaving) return;
    this.readerControlsDraft = defaultReaderControls();
    this.readerControlsMessage = '';
  }

  private chooseReaderControlsPreset(index: number): void {
    if (!this.readerControlsOpen || this.readerControlsSaving || !Number.isInteger(index) || index < 0 || index > 4) return;
    const presets: ReaderTapAction[][] = [
      ['prev', 'toolbar', 'next', 'prev', 'toolbar', 'next', 'prev', 'toolbar', 'next'],
      ['prev', 'prev', 'next', 'prev', 'toolbar', 'next', 'prev', 'next', 'next'],
      ['prev', 'prev', 'next', 'prev', 'toolbar', 'next', 'next', 'next', 'next'],
      ['toolbar', 'toolbar', 'toolbar', 'prev', 'next', 'next', 'prev', 'next', 'next'],
      ['next', 'toolbar', 'next', 'next', 'prev', 'next', 'next', 'next', 'next']
    ];
    this.readerControlsDraft = { tapZones: presets[index].slice(), keyboardEnabled: this.readerControlsDraft.keyboardEnabled };
    this.readerControlsMessage = '';
  }

  private async saveReaderControls(): Promise<void> {
    if (!this.readerControlsOpen || this.readerControlsSaving || this.route !== 'reader' || this.panel !== 'settings' ||
      !this.readerTypographyOpen) return;
    if (!this.readerControlsDraft.tapZones.includes('toolbar') && !this.readerControlsDraft.tapZones.includes('settings')) {
      this.readerControlsMessage = '请至少保留一个“菜单”或“设置”区，方便再次打开设置。';
      return;
    }
    const editorId: string = this.readerControlsEditorId;
    this.readerControlsSaving = true;
    this.readerControlsMessage = '';
    const saved: boolean = await this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight,
      theme: this.settings.theme, flow: this.settings.flow, controls: normalizeControls(this.readerControlsDraft) });
    if (!this.readerControlsOpen || this.readerControlsEditorId !== editorId) return;
    this.readerControlsSaving = false;
    this.readerControlsMessage = saved ? '已保存，点击区按正文可见区域等分。' : '未能确认保存，请重试。';
  }

  private async changeFont(delta: number): Promise<void> {
    if (this.readerTypography().useBookStyles) return;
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
    if (this.route !== 'shelf' || this.isLoading || this.removingBook || this.importingBooks || this.groupBusy || this.groupPanel || this.tagBusy || this.tagPanel) return;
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
    if (this.dashboardSaving || this.groupBusy) return true;
    if (this.route === 'statistics' && this.dashboardEditing) { this.discardDashboard(); return true; }
    if (this.importingBooks) {
      this.importCancelRequested = true;
      return true;
    }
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
    if (this.tagPanel) { this.closeTagPanel(); return true; }
    if (this.route === 'bookDetail') { this.closeBookDetail(); return true; }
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
    if (this.route === 'reader' && this.readerControlsOpen) {
      this.closeReaderControls();
      return true;
    }
    if (this.route === 'reader' && this.readerCustomCssOpen) {
      this.closeReaderCustomCss();
      return true;
    }
    if (this.route === 'reader' && this.readerTypographyOpen) {
      this.closeReaderTypography();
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
    if (this.route === 'reader' && this.readerToolbarVisible) {
      this.readerToolbarVisible = false;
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
    if (this.openedShelfGroupId.length > 0) { this.closeShelfFolder(); return true; }
    return false;
  }

  private clearNotice(): void {
    this.noticeText = '';
  }

  private themeBackground(): string {
    if (this.settings.theme === 'dark') return '#18211D';
    if (this.settings.theme === 'sepia') return '#EFE4CF';
    return '#F4F6F4';
  }

  private themeForeground(): string {
    if (this.settings.theme === 'dark') return '#E7ECE8';
    if (this.settings.theme === 'sepia') return '#382F25';
    return '#202C25';
  }

  private themeSurface(): string {
    if (this.settings.theme === 'dark') return '#222D27';
    if (this.settings.theme === 'sepia') return '#F7F0E3';
    return '#FFFFFF';
  }

  private themeSurfaceMuted(): string {
    if (this.settings.theme === 'dark') return '#1D2721';
    if (this.settings.theme === 'sepia') return '#E9DFCD';
    return '#EDF1EE';
  }

  private themeAccent(): string {
    if (this.settings.theme === 'dark') return '#A9C9B2';
    if (this.settings.theme === 'sepia') return '#58725A';
    return '#37664F';
  }

  private themeAccentSoft(): string {
    if (this.settings.theme === 'dark') return '#2C3D32';
    if (this.settings.theme === 'sepia') return '#E7DDC9';
    return '#E8F0EA';
  }

  private themeOnAccent(): string {
    return this.settings.theme === 'dark' ? '#19281F' : '#FFFFFF';
  }

  private themeMutedForeground(): string {
    if (this.settings.theme === 'dark') return '#A5B1A8';
    if (this.settings.theme === 'sepia') return '#756B5B';
    return '#6E7B72';
  }

  private themeDanger(): string {
    return this.settings.theme === 'dark' ? '#EEB1A4' : '#965B48';
  }

  private themeDangerSoft(): string {
    return this.settings.theme === 'dark' ? '#45312A' : '#F5EAE4';
  }

  private themeBorder(): string {
    if (this.settings.theme === 'dark') return '#35433A';
    if (this.settings.theme === 'sepia') return '#DED2BF';
    return '#E1E8E3';
  }

  private pageBackdropColor(): string {
    if (this.route !== 'reader') return this.themeBackground();
    if (this.settings.theme === 'dark') return '#1C2420';
    if (this.settings.theme === 'sepia') return '#EEE1C6';
    return '#F8F6EF';
  }

  private formatSize(size: number): string {
    if (size >= 1024 * 1024) return (size / (1024 * 1024)).toFixed(1) + ' MB';
    if (size >= 1024) return Math.round(size / 1024).toString() + ' KB';
    return size.toString() + ' B';
  }

  build() {
    Stack() {
      this.appBackground();
      if (this.route === 'reader') {
        this.readerPage();
      } else if (this.route === 'bookDetail') {
        this.bookDetailPage();
      } else if (this.route === 'bookNotes') {
        this.libraryBookNotesPage();
      } else if (this.route === 'librarySearch') {
        this.librarySearchPage();
      } else {
        Row() {
          if (this.homeWide) this.navigationRail();
          Column() {
            if (this.route === 'notes') {
              this.globalNotesPage();
            } else if (this.route === 'statistics') {
              this.statisticsPage();
            } else if (this.route === 'settings') {
              this.settingsPage();
            } else {
              this.shelfPage();
            }
            if (!this.homeWide) this.bottomDock();
          }.layoutWeight(1).height('100%');
        }.width('100%').height('100%');
      }
      if (this.route !== 'reader' && this.readerEffects().immersiveLight && this.readerEffects().lightIntensity > 0) {
        this.immersiveLightLayer();
      }
      if (this.libraryExportOpen) this.libraryNotesExportPanel();
      if (this.libraryEditingAnnotation !== null) this.libraryAnnotationEditor();
      if (this.libraryPendingRemoval !== null) this.libraryNoteRemovalPanel();
      if (this.groupPanel) this.shelfGroupPanel();
      if (this.tagPanel) this.shelfTagPanel();
      if (this.pendingRemoval !== null) {
        Column() {
          Column({ space: 14 }) {
            Text('移除《' + (this.pendingRemoval?.title ?? '') + '》？').fontSize(18).fontWeight(FontWeight.Medium)
              .fontColor(this.themeForeground()).width('100%');
            Text('将删除本机副本、阅读进度及书签，原始文件不受影响。').fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
            Row({ space: 12 }) {
              Button('取消').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.removingBook)
                .onClick((): void => { this.pendingRemoval = null; });
              Button(this.removingBook ? '正在移除…' : '确认移除').fontColor(this.themeOnAccent())
                .backgroundColor(this.themeDanger()).layoutWeight(1).enabled(!this.removingBook)
                .onClick((): void => { void this.confirmRemoveBook(); });
            }.width('100%');
          }.padding(22).width('86%').backgroundColor(this.themeSurface()).borderRadius(22)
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
            Text(this.noticeText).fontSize(15).fontColor(this.themeForeground()).width('100%');
            Button('知道了').fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).onClick((): void => this.clearNotice());
          }.padding(20).width('86%').backgroundColor(this.themeSurface()).borderRadius(22)
            .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
        }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000')
          .onClick((): void => {});
      }
    }
    .width('100%').height('100%').backgroundColor(this.pageBackdropColor())
    .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
    .onAreaChange((_previous: Area, area: Area): void => { this.homeWide = Number(area.width) > 600; });
  }

  @Builder
  private immersiveLightLayer() {
    Stack({ alignContent: Alignment.TopStart }) {
      Column().width('100%').height('34%').position({ x: 0, y: 0 })
        .linearGradient({ angle: 180, colors: [[this.immersiveLightColor(), 0], ['#00000000', 1]] })
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP])
        .hitTestBehavior(HitTestMode.None);
      Column().width('100%').height('26%').position({ x: 0, y: '74%' })
        .linearGradient({ angle: 0, colors: [[this.immersiveLightColor(), 0], ['#00000000', 1]] })
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM])
        .hitTestBehavior(HitTestMode.None);
    }.width('100%').height('100%').opacity(this.readerEffects().lightIntensity / 100 * 0.22)
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no');
  }

  @Builder
  private appBackground() {
    Stack() {
      Column().width('100%').height('100%').backgroundColor(this.pageBackdropColor())
        .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
        .hitTestBehavior(HitTestMode.None);
      // The Web paints its own reading effect above this backdrop; only the
      // system edges show this native continuation. Home pages use the overlay.
      if (this.route === 'reader' && this.readerEffects().immersiveLight && this.readerEffects().lightIntensity > 0) {
        this.immersiveLightLayer();
      }
    }.width('100%').height('100%')
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])
      .hitTestBehavior(HitTestMode.None).accessibilityLevel('no');
  }

  @Builder
  private readerAnimationChoice(value: ReaderPageAnimation, label: string) {
    Button(label + (this.readerEffects().pageAnimation === value ? ' ✓' : '')).fontSize(13).layoutWeight(1)
      .fontColor(this.readerEffects().pageAnimation === value ? this.themeOnAccent() : this.themeForeground())
      .backgroundColor(this.readerEffects().pageAnimation === value ? this.themeAccent() : this.themeSurfaceMuted())
      .onClick((): void => { this.selectReaderPageAnimation(value); });
  }

  @Builder
  private readerEffectsContent() {
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        Column({ space: 4 }) {
          Text('沉浸光感').fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Text('让柔和边缘光晕陪伴阅读').fontSize(12).fontColor(this.themeMutedForeground());
        }.layoutWeight(1).alignItems(HorizontalAlign.Start);
        Toggle({ type: ToggleType.Switch, isOn: this.readerEffects().immersiveLight }).selectedColor(this.themeAccent())
          .accessibilityText('沉浸光感开关')
          .onChange((value: boolean): void => { void this.patchReaderEffects({ immersiveLight: value }); });
      }.width('100%');
      Stack({ alignContent: Alignment.Center }) {
        Column().width('100%').height('100%').linearGradient({ angle: 135,
          colors: [[this.immersiveLightColor(), 0], ['#00000000', 0.65], [this.immersiveLightColor(), 1]] })
          .opacity(this.readerEffects().immersiveLight ? this.readerEffects().lightIntensity / 100 * 0.48 : 0);
        Column({ space: 5 }) {
          Text('纸上有光，阅读有境').fontSize(16).fontColor(this.themeForeground());
          Text('光感预览').fontSize(11).fontColor(this.themeMutedForeground());
        }
      }.width('100%').height(88).backgroundColor(this.themeBackground()).borderRadius(16).clip(true)
        .accessibilityText('沉浸光感预览');
      Text('光感强度 · ' + this.readerEffects().lightIntensity.toFixed(0) + '%')
        .fontSize(13).fontColor(this.themeMutedForeground()).width('100%');
      Slider({ value: this.readerEffects().lightIntensity, min: 0, max: 100, step: 1 })
        .enabled(this.readerEffects().immersiveLight).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
        .accessibilityText('光感强度')
        .onChange((value: number): void => { void this.patchReaderEffects({ lightIntensity: Math.round(value) }); });
      Row() {
        Text('清冷').fontSize(12).fontColor(this.themeMutedForeground());
        Text('光感冷暖 · ' + this.readerEffects().lightWarmth.toFixed(0) + '%')
          .fontSize(13).fontColor(this.themeMutedForeground()).layoutWeight(1).textAlign(TextAlign.Center);
        Text('暖光').fontSize(12).fontColor(this.themeMutedForeground());
      }.width('100%');
      Slider({ value: this.readerEffects().lightWarmth, min: 0, max: 100, step: 1 })
        .enabled(this.readerEffects().immersiveLight).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
        .accessibilityText('光感冷暖')
        .onChange((value: number): void => { void this.patchReaderEffects({ lightWarmth: Math.round(value) }); });
      Text('翻页动画').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).width('100%');
      Row({ space: 8 }) {
        this.readerAnimationChoice('slide', '平移');
        this.readerAnimationChoice('cover', '左右覆盖');
      }.width('100%');
      Row({ space: 8 }) {
        this.readerAnimationChoice('fade', '淡入');
        this.readerAnimationChoice('none', '关闭');
      }.width('100%');
      Text('左右覆盖让前后两页层叠切换。动画用于分页，连续滚动保留自然滚动。').fontSize(12).lineHeight(19)
        .fontColor(this.themeMutedForeground()).width('100%');
    }.width('100%').alignItems(HorizontalAlign.Start);
  }

  @Builder
  private annotationRemovalPanel() {
    Column() {
      Column({ space: 12 }) {
        Text('删除这条批注？').fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
        Text(this.pendingAnnotationRemoval?.text ?? '').fontSize(13).fontColor(this.themeMutedForeground()).maxLines(4).width('100%');
        Text('同时删除附加想法，删除后无法撤销。').fontSize(12).fontColor(this.themeDanger()).width('100%');
        Row({ space: 12 }) {
          Button('取消').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1)
            .enabled(!this.notesImporting).onClick((): void => { this.pendingAnnotationRemoval = null; });
          Button(this.notesImporting ? '删除中…' : '确认删除').fontColor(this.themeOnAccent()).backgroundColor(this.themeDanger())
            .layoutWeight(1).enabled(!this.notesImporting).onClick((): void => {
              if (this.pendingAnnotationRemoval !== null) void this.removeAnnotation(this.pendingAnnotationRemoval);
            });
        }.width('100%');
      }.padding(20).width('86%').backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private notesImportConfirmPanel() {
    Column() {
      Column({ space: 12 }) {
        Text('确认导入 Anx 笔记？').fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
        Text((this.pendingNotesImport?.match === 'exactMd5' ? '原文件 MD5 匹配。确认后最多导入 ' :
          '笔记未提供 MD5，仅匹配到书名和作者。确认后最多导入 ') +
          (this.pendingNotesImport?.payload.notes.length ?? 0).toString() + ' 条笔记（含批注和书签）。重复内容会跳过，同位置不同内容的书签保留原记录，不覆盖现有想法。')
          .fontSize(13).fontColor(this.themeMutedForeground()).width('100%');
        Row({ space: 12 }) {
          Button('取消').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1)
            .enabled(!this.notesImporting).onClick((): void => { this.cancelNotesImport(); });
          Button(this.notesImporting ? '导入中…' : '确认导入').fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent())
            .layoutWeight(1).enabled(!this.notesImporting).onClick((): void => { void this.confirmNotesImport(); });
        }.width('100%');
      }.padding(20).width('86%').backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#25000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private dockIcon(destination: string) {
    Shape() {
      if (destination === 'shelf') {
        Path().commands('M3 10 L12 3 L21 10 M5 9 L5 21 L10 21 L10 14 L14 14 L14 21 L19 21 L19 9');
      } else if (destination === 'statistics') {
        Path().commands('M4 20 L4 12 L8 12 L8 20 Z M10 20 L10 4 L14 4 L14 20 Z M16 20 L16 8 L20 8 L20 20 Z');
      } else if (destination === 'notes') {
        Path().commands('M5 3 H19 V21 H5 Z M9 3 V21 M12 8 H16 M12 12 H16');
      } else {
        Path().commands('M4 6 H8 M12 6 H20 M4 12 H13 M17 12 H20 M4 18 H6 M10 18 H20 M10 3 V9 M15 9 V15 M8 15 V21');
      }
    }.width(18).height(18).viewPort({ x: 0, y: 0, width: 24, height: 24 }).fill('#00000000')
      .stroke(this.route === destination ? this.themeAccent() : this.themeMutedForeground()).strokeWidth(1.7)
      .accessibilityLevel('no').hitTestBehavior(HitTestMode.None);
  }

  @Builder
  private dockItem(destination: string, label: string, rail: boolean = false) {
    Button({ type: ButtonType.Normal }) {
      Row({ space: 6 }) {
        this.dockIcon(destination);
        Text(label).fontSize(12).maxLines(1)
          .fontWeight(this.route === destination ? FontWeight.Medium : FontWeight.Regular)
          .fontColor(this.route === destination ? this.themeAccent() : this.themeMutedForeground());
      }.width('100%').height('100%').justifyContent(FlexAlign.Center).alignItems(VerticalAlign.Center);
    }.width(rail ? 92 : '100%').height(44).layoutWeight(rail ? 0 : 1).padding({ left: 4, right: 4, top: 0, bottom: 0 })
      .borderRadius(14).backgroundColor(this.route === destination ? this.themeAccentSoft() : '#00000000')
      .accessibilityText(label).onClick((): void => {
        if (destination === 'shelf') this.openShelf();
        else if (destination === 'statistics') void this.openStatistics();
        else if (destination === 'notes') void this.openGlobalNotes();
        else void this.openSettings();
      });
  }

  @Builder
  private bottomDock() {
    Column() {
      Row({ space: 4 }) {
        this.dockItem('shelf', '书架');
        if (this.homeNavigation.showStatistics) this.dockItem('statistics', '统计');
        if (this.homeNavigation.showNotes) this.dockItem('notes', '笔记');
        this.dockItem('settings', '设置');
      }.width('100%').height(54).padding({ left: 10, right: 10, top: 9, bottom: 1 });
    }.width('100%').backgroundColor(this.themeSurface())
      .border({ width: { top: 1 }, color: this.themeBorder() })
      .expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.BOTTOM]);
  }

  @Builder
  private navigationRail() {
    Column({ space: 10 }) {
      Text('纸舟').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeAccent()).margin({ top: 20, bottom: 14 });
      this.dockItem('shelf', '书架', true);
      if (this.homeNavigation.showStatistics) this.dockItem('statistics', '统计', true);
      if (this.homeNavigation.showNotes) this.dockItem('notes', '笔记', true);
      Blank();
      this.dockItem('settings', '设置', true);
    }.width(112).height('100%').padding({ bottom: 12 }).backgroundColor(this.themeSurface())
      .border({ width: 0, color: this.themeBorder() });
  }

  @Builder
  private statisticsMetric(label: string, value: string) {
    Column({ space: 6 }) {
      Text(label).fontSize(12).fontColor(this.themeMutedForeground());
      Text(value).fontSize(21).fontWeight(FontWeight.Medium).fontColor(this.themeAccent()).maxLines(2);
    }.layoutWeight(1).alignItems(HorizontalAlign.Start).padding(14)
      .backgroundColor(this.themeSurfaceMuted()).borderRadius(16);
  }

  @Builder
  private dashboardTrend(days: StatisticsDay[], cumulative: boolean) {
    Shape() {
      Polyline().points(this.dashboardTrendPoints(days, cumulative)).fill(Color.Transparent).stroke(this.themeAccent()).strokeWidth(2.5);
    }.width('100%').height(60).viewPort({ x: 0, y: 0, width: 300, height: 60 })
      .accessibilityText(days.map((day: StatisticsDay): string => day.date + ' 阅读' + this.formatReadingTime(day.durationMs / 1000)).join('；'));
  }

  @Builder
  private dashboardCardContent(id: string) {
    if (id === 'totalTime') {
      Text(this.formatReadingTime(this.dashboard.totalDurationMs / 1000)).fontSize(22).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
    } else if (id === 'libraryTotals') {
      Text(this.dashboard.booksRead.toString() + ' 本 · ' + this.dashboard.readingDays.toString() + ' 天 · ' + this.dashboard.notesCount.toString() + ' 条笔记')
        .fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
    } else if (id === 'booksTotal') {
      Text(this.dashboard.booksRead.toString() + ' 本').fontSize(21).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
    } else if (id === 'readingDaysTotal') {
      Text(this.dashboard.readingDays.toString() + ' 天').fontSize(21).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
    } else if (id === 'notesTotal') {
      Text(this.dashboard.notesCount.toString() + ' 条').fontSize(21).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
    } else if (id === 'readingStreak') {
      Text(this.dashboard.currentStreak.toString() + ' 天').fontSize(28).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
      Text('最长连续 ' + this.dashboard.longestStreak.toString() + ' 天').fontSize(12).fontColor(this.themeMutedForeground());
    } else if (id === 'periodSummary') {
      Text(this.formatReadingTime(this.statistics.totalDurationMs / 1000)).fontSize(23).fontWeight(FontWeight.Medium).fontColor(this.themeAccent());
      Text('占累计阅读 ' + this.dashboardPercentage().toFixed(1) + '%').fontSize(12).fontColor(this.themeMutedForeground());
      Progress({ value: this.dashboardPercentage(), total: 100, type: ProgressType.Linear }).width('100%').color('#56896E').backgroundColor(this.themeAccentSoft());
    } else if (id === 'randomHighlight') {
      Text(this.dashboard.highlight === null ? '阅读时添加一条批注或书签，它会出现在这里。' : this.dashboard.highlight.text.length > 0 ? this.dashboard.highlight.text : '空摘录书签')
        .fontSize(15).lineHeight(24).fontColor(this.themeForeground()).maxLines(5).width('100%');
      if (this.dashboard.highlight !== null) {
        if (this.dashboard.highlight.note.length > 0) Text(this.dashboard.highlight.note).fontSize(13).fontColor(this.themeMutedForeground()).maxLines(3).width('100%');
        Text('《' + this.dashboard.highlight.title + '》').fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
        Button('打开原文').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(!this.dashboardEditing)
          .onClick((): void => { if (this.dashboard.highlight !== null) void this.openDashboardBook(this.dashboard.highlight.bookId, this.dashboard.highlight.location); });
      }
    } else if (id === 'completionProgress') {
      Text(this.completionPercentage().toFixed(1) + '%').fontSize(24).fontColor(this.themeAccent());
      Text('进度60%至93%的前五本，平均阅读进度').fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
      ForEach(this.dashboard.completionBooks, (book: DashboardBook) => {
        Text(book.title + ' · ' + (book.progress * 100).toFixed(1) + '%').fontSize(13).fontColor(this.themeForeground()).maxLines(1).width('100%')
          .onClick((): void => { void this.openDashboardBook(book.bookId); });
      }, (book: DashboardBook): string => book.bookId);
    } else if (id === 'topBook') {
      Text(this.dashboardTopBook()?.title ?? '这个范围还没有可打开的阅读记录').fontSize(17).fontColor(this.themeForeground()).maxLines(2).width('100%');
      Text(this.formatReadingTime((this.dashboardTopBook()?.durationMs ?? 0) / 1000)).fontSize(22).fontColor(this.themeAccent());
      this.dashboardTrend(this.dashboardTopDays, false);
      Text('近30天每日时长 · 点击继续阅读').fontSize(11).fontColor(this.themeMutedForeground());
    } else if (id === 'continueReading') {
      Text(this.dashboard.continueBook?.title ?? '导入一本书，开始阅读').fontSize(15).fontColor(this.themeForeground()).maxLines(1).width('100%');
      Text(((this.dashboard.continueBook?.progress ?? 0) * 100).toFixed(1) + '% · 点击继续').fontSize(12).fontColor(this.themeAccent());
    } else if (id === 'readingDurationLast7') {
      Text(this.formatReadingTime(this.dashboardWindowDuration(this.dashboard.last7) / 1000)).fontSize(18).fontColor(this.themeAccent());
      this.dashboardTrend(this.dashboard.last7, true);
    } else if (id === 'readingDurationLast30') {
      Text(this.formatReadingTime(this.dashboardWindowDuration(this.dashboard.last30) / 1000)).fontSize(18).fontColor(this.themeAccent());
      this.dashboardTrend(this.dashboard.last30, true);
    }
  }

  @Builder
  private dashboardDragPreview(id: string) {
    Text(dashboardTileLabel(id)).fontSize(16).fontColor(this.themeAccent()).padding(18).backgroundColor(this.themeSurface()).borderRadius(16);
  }

  @Builder
  private statisticsDashboard() {
    Column({ space: 14 }) {
      Row({ space: 6 }) {
        Column({ space: 3 }) {
          Text('阅读概览').fontSize(19).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Text('把最近的阅读节奏放在一起').fontSize(12).fontColor(this.themeMutedForeground());
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        if (this.dashboardEditing) {
          Button('添加卡片').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(!this.dashboardSaving)
            .onClick((): void => { this.dashboardAddOpen = !this.dashboardAddOpen; });
          Button('取消').fontSize(12).fontColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).enabled(!this.dashboardSaving)
            .onClick((): void => { this.discardDashboard(); });
          Button(this.dashboardSaving ? '保存中…' : '保存').fontSize(12).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).enabled(!this.dashboardSaving)
            .onClick((): void => { void this.saveDashboard(); });
        } else {
          Button('编辑布局').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => { this.editDashboard(); });
        }
      }.width('100%');
      if (this.dashboardEditing) Text('拖动卡片或用箭头排序，至少保留一张；点击保存后生效。离开会放弃未保存调整。')
        .fontSize(12).lineHeight(20).fontColor(this.themeMutedForeground()).width('100%');
      if (this.dashboardAddOpen && this.dashboardEditing) {
        Flex({ wrap: FlexWrap.Wrap }) {
          ForEach(this.availableDashboardTiles(), (id: string) => {
            Button('＋ ' + dashboardTileLabel(id)).fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).margin(4)
              .enabled(!this.dashboardSaving).onClick((): void => { this.changeDashboardTile(id, 'add'); });
          }, (id: string): string => id);
        }.width('100%');
      }
      Flex({ wrap: FlexWrap.Wrap, justifyContent: FlexAlign.SpaceBetween }) {
        ForEach(this.dashboardTiles, (id: string, index: number) => {
          Column({ space: 10 }) {
            Text(dashboardTileLabel(id)).fontSize(13).fontColor(this.themeMutedForeground()).width('100%');
            Scroll() { Column({ space: 6 }) { this.dashboardCardContent(id); }.width('100%').alignItems(HorizontalAlign.Start); }
              .width('100%').layoutWeight(1).scrollBar(BarState.Off);
            if (this.dashboardEditing) {
              Row({ space: 4 }) {
                Button('↑').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).layoutWeight(1).enabled(!this.dashboardSaving && index > 0).accessibilityText('上移' + dashboardTileLabel(id))
                  .onClick((): void => { this.changeDashboardTile(id, 'up'); });
                Button('↓').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).layoutWeight(1).enabled(!this.dashboardSaving && index + 1 < this.dashboardTiles.length).accessibilityText('下移' + dashboardTileLabel(id))
                  .onClick((): void => { this.changeDashboardTile(id, 'down'); });
                Button('移除').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1).enabled(!this.dashboardSaving && this.dashboardTiles.length > 1)
                  .onClick((): void => { this.changeDashboardTile(id, 'remove'); });
              }.width('100%');
            }
          }.width(this.dashboardTileWidth(id)).height(this.dashboardTileHeight(id)).padding(16).margin({ bottom: 10 })
            .alignItems(HorizontalAlign.Start).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(20)
            .onClick((): void => { void this.openDashboardCard(id); })
            .draggable(this.dashboardEditing && !this.dashboardSaving)
            .onDragStart((_event: DragEvent): DragItemInfo => this.startDashboardDrag(id))
            .onDrop((_event: DragEvent): void => { this.dropDashboardTile(id); })
            .onDragEnd((): void => { this.dashboardDraggedId = ''; });
        }, (id: string): string => id);
      }.width('100%').onAreaChange((_old: Area, area: Area): void => { this.dashboardColumns = Math.max(4, Math.floor(Number(area.width) / 200) * 2); });
    }.width('100%');
  }

  @Builder
  private statisticsPage() {
    Column({ space: 14 }) {
      Row() {
        Column({ space: 4 }) {
          Text('READING').fontSize(10).fontWeight(FontWeight.Medium).fontColor(this.themeAccent()).letterSpacing(1.4);
          Text('阅读统计').fontSize(30).fontWeight(FontWeight.Bold).fontColor(this.themeForeground());
          Text('记录你的阅读时间与习惯').fontSize(13).fontColor(this.themeMutedForeground());
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        Button('刷新').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14)
          .enabled(!this.statisticsLoading).onClick((): void => { void this.reloadStatistics(); });
      }.width('100%');
      Row({ space: 5 }) {
        Button(this.statisticsPeriod === 'day' ? '日' : '日').layoutWeight(1).height(40)
          .fontColor(this.statisticsPeriod === 'day' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.statisticsPeriod === 'day' ? this.themeAccentSoft() : this.themeSurface())
          .border({ width: 1, color: this.statisticsPeriod === 'day' ? this.themeAccentSoft() : this.themeBorder() }).borderRadius(13)
          .onClick((): void => { void this.changeStatisticsPeriod('day'); });
        Button('周').layoutWeight(1).height(40).fontColor(this.statisticsPeriod === 'week' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.statisticsPeriod === 'week' ? this.themeAccentSoft() : this.themeSurface())
          .border({ width: 1, color: this.statisticsPeriod === 'week' ? this.themeAccentSoft() : this.themeBorder() }).borderRadius(13)
          .onClick((): void => { void this.changeStatisticsPeriod('week'); });
        Button('月').layoutWeight(1).height(40).fontColor(this.statisticsPeriod === 'month' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.statisticsPeriod === 'month' ? this.themeAccentSoft() : this.themeSurface())
          .border({ width: 1, color: this.statisticsPeriod === 'month' ? this.themeAccentSoft() : this.themeBorder() }).borderRadius(13)
          .onClick((): void => { void this.changeStatisticsPeriod('month'); });
        Button('年').layoutWeight(1).height(40).fontColor(this.statisticsPeriod === 'year' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.statisticsPeriod === 'year' ? this.themeAccentSoft() : this.themeSurface())
          .border({ width: 1, color: this.statisticsPeriod === 'year' ? this.themeAccentSoft() : this.themeBorder() }).borderRadius(13)
          .onClick((): void => { void this.changeStatisticsPeriod('year'); });
        Button('全部').layoutWeight(1).height(40).fontColor(this.statisticsPeriod === 'all' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.statisticsPeriod === 'all' ? this.themeAccentSoft() : this.themeSurface())
          .border({ width: 1, color: this.statisticsPeriod === 'all' ? this.themeAccentSoft() : this.themeBorder() }).borderRadius(13)
          .onClick((): void => { void this.changeStatisticsPeriod('all'); });
      }.width('100%').padding(4).backgroundColor(this.themeSurfaceMuted()).borderRadius(17);
      Row({ space: 5 }) {
        Button('‹').fontSize(22).width(42).height(42).fontColor(this.themeAccent()).backgroundColor('#00000000')
          .accessibilityText('上一个统计周期').onClick((): void => { void this.moveStatistics(-1); });
        Text(this.statisticsRangeLabel()).fontSize(14).fontColor(this.themeForeground()).layoutWeight(1).textAlign(TextAlign.Center);
        Button('›').fontSize(22).width(42).height(42).fontColor(this.themeAccent()).backgroundColor('#00000000')
          .accessibilityText('下一个统计周期').onClick((): void => { void this.moveStatistics(1); });
        Button('今天').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
          .onClick((): void => { void this.moveStatistics(0); });
      }.width('100%');
      if (this.statisticsPeriod === 'all' && this.statistics.years.length > 0) {
        Scroll() {
          Row({ space: 5 }) {
            ForEach(this.statistics.years, (year: number) => {
            Button(year.toString()).fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeSurface()).borderRadius(12)
                .onClick((): void => { void this.selectStatisticsYear(year); });
            }, (year: number): string => year.toString());
          }
        }.width('100%').height(40).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off);
      }
      if (this.statisticsLoading) {
        Column({ space: 12 }) {
          LoadingProgress().color(this.themeAccent()).width(36).height(36);
          Text('正在汇总阅读记录…').fontSize(14).fontColor(this.themeMutedForeground());
        }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
      } else if (this.statisticsError.length > 0) {
        Column({ space: 14 }) {
          Text(this.statisticsError).fontSize(14).fontColor(this.themeDanger());
          Button('重试').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => { void this.reloadStatistics(); });
        }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
      } else {
        Scroll() {
          Column({ space: 18 }) {
            this.statisticsDashboard();
            Column({ space: 14 }) {
              Row({ space: 12 }) {
                this.statisticsMetric('阅读时长', this.formatReadingTime(this.statistics.totalDurationMs / 1000));
                this.statisticsMetric('阅读会话', this.statistics.sessionCount.toString() + ' 次');
              }.width('100%');
              Row({ space: 12 }) {
                this.statisticsMetric('阅读天数', this.statistics.activeDays.toString() + ' 天');
                this.statisticsMetric('阅读书籍', this.statistics.bookCount.toString() + ' 本');
              }.width('100%');
              Text('仅记录前台已打开正文的时间，后台和加载期间暂停。').fontSize(12).lineHeight(20).fontColor(this.themeMutedForeground());
              if (this.statistics.unassignedDurationMs > 0) {
                Text('含历史未关联时长 ' + this.formatReadingTime(this.statistics.unassignedDurationMs / 1000) + '，已计入总量。')
                  .fontSize(12).lineHeight(20).fontColor(this.themeMutedForeground());
              }
            }.width('100%').padding(16).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() })
              .borderRadius(20).alignItems(HorizontalAlign.Start);
            Column({ space: 10 }) {
              Text('阅读日历').fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).width('100%');
              Text(this.statisticsPeriod === 'all' ? '总量和排行覆盖全部历史；切换年份查看日历，点击日期只筛当天排行。' : '颜色随时长加深；点击日期查看当天排行，再点取消。')
                .fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
              Row({ space: 4 }) {
                ForEach(['一', '二', '三', '四', '五', '六', '日'], (label: string) => {
                  Text(label).fontSize(11).fontColor(this.themeMutedForeground()).layoutWeight(1).textAlign(TextAlign.Center);
                }, (label: string): string => label);
              }.width('100%');
              ForEach(this.statisticsWeeks, (week: StatisticsWeek) => {
                Row({ space: 4 }) {
                  ForEach(week.days, (day: StatisticsDay, index: number) => {
                    if (day.date.length === 0) {
                      Text('').layoutWeight(1).height(34);
                    } else {
                      Text(day.date.endsWith('-01') ? day.date.substring(5).replace('-', '/') : day.date.substring(8)).fontSize(11)
                        .fontColor(statisticsHeatLevel(day.durationMs) > 2 ? this.themeOnAccent() : this.themeForeground())
                        .layoutWeight(1).height(34).textAlign(TextAlign.Center)
                        .backgroundColor(this.statisticsColor(day.durationMs)).borderRadius(7)
                        .border({ width: this.statisticsSelectedDate === day.date ? 2 : 0, color: '#B08756' })
                        .accessibilityText(day.date + '，阅读' + this.formatReadingTime(day.durationMs / 1000))
                        .onClick((): void => { void this.chooseStatisticsDay(day.date); });
                    }
                  }, (day: StatisticsDay, index: number): string => day.date.length > 0 ? day.date : week.key + '-' + index.toString());
                }.width('100%');
              }, (week: StatisticsWeek): string => week.key);
              Row({ space: 5 }) {
                Text('少').fontSize(11).fontColor(this.themeMutedForeground());
                ForEach([0, 1, 2, 3, 4], (level: number) => {
                  Text('').width(17).height(13).borderRadius(3).backgroundColor(this.statisticsColor(level === 0 ? 0 : level === 1 ? 1000 : level === 2 ? 900000 : level === 3 ? 1800000 : 3600000));
                }, (level: number): string => level.toString());
                Text('多').fontSize(11).fontColor(this.themeMutedForeground());
              }.width('100%').justifyContent(FlexAlign.End);
            }.width('100%').padding(16).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(20);
            if (this.statisticsPeriod === 'year' || this.statisticsPeriod === 'all') {
              Column({ space: 10 }) {
                Text('每月时长').fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).width('100%');
                ForEach(this.statisticsMonths, (month: StatisticsMonth) => {
                  Column({ space: 5 }) {
                    Row() {
                      Text(month.month.substring(5) + ' 月').fontSize(12).fontColor(this.themeMutedForeground());
                      Blank();
                      Text(this.formatReadingTime(month.durationMs / 1000)).fontSize(12).fontColor(this.themeForeground());
                    }.width('100%');
                    Progress({ value: month.durationMs, total: this.statisticsMonthBarTotal(), type: ProgressType.Linear })
                      .color('#56896E').backgroundColor(this.themeAccentSoft()).width('100%');
                  }.width('100%').onClick((): void => { void this.chooseStatisticsMonth(month.month); });
                }, (month: StatisticsMonth): string => month.month);
              }.width('100%').padding(16).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(20);
            }
            if (this.statisticsPeriod !== 'year' && this.statisticsPeriod !== 'all') {
              Column({ space: 10 }) {
                Text('每日时长').fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).width('100%');
                ForEach(this.statistics.days, (day: StatisticsDay) => {
                  Column({ space: 5 }) {
                    Row() {
                      Text(day.date.substring(5)).fontSize(12).fontColor(this.themeMutedForeground());
                      Blank();
                      Text(this.formatReadingTime(day.durationMs / 1000)).fontSize(12).fontColor(this.themeForeground());
                    }.width('100%');
                    Progress({ value: day.durationMs, total: this.statisticsBarTotal(), type: ProgressType.Linear })
                      .color('#56896E').backgroundColor(this.themeAccentSoft()).width('100%');
                  }.width('100%').onClick((): void => { void this.chooseStatisticsDay(day.date); });
                }, (day: StatisticsDay): string => day.date);
              }.width('100%').padding(16).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(20);
            }
            Column({ space: 12 }) {
              Row() {
                Text(this.statistics.rankingDate.length > 0 ? this.statistics.rankingDate + ' 排行' : this.statisticsPeriod === 'all' ? '全部历史阅读排行' : '本周期阅读排行')
                  .fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).layoutWeight(1);
                if (this.statisticsSelectedDate.length > 0) {
                  Button('全部').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                    .onClick((): void => { void this.chooseStatisticsDay(this.statisticsSelectedDate); });
                }
              }.width('100%');
              if (this.statistics.books.length === 0) Text('这个日期范围还没有阅读记录。').fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
              ForEach(this.visibleStatisticsBooks(), (book: StatisticsBook) => {
                Column({ space: 7 }) {
                  Row({ space: 8 }) {
                    Column({ space: 4 }) {
                      Text(book.removed ? book.title + ' · ' + book.bookId.substring(0, 8) : book.title).fontSize(15).fontColor(this.themeForeground()).maxLines(2).width('100%');
                      Text(book.removed ? '书籍已移除，历史时长保留 · ' + book.bookId : book.bookId.length === 0 ? '升级前记录未保存书籍归属' : book.author.length > 0 ? book.author : '未知作者')
                        .fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
                    }.layoutWeight(1).alignItems(HorizontalAlign.Start);
                    Text(this.formatReadingTime(book.durationMs / 1000)).fontSize(13).fontColor(this.themeAccent());
                  }.width('100%');
                  Progress({ value: book.durationMs, total: Math.max(1, this.statistics.rankingDurationMs), type: ProgressType.Linear })
                    .width('100%').color('#89B797').backgroundColor(this.themeAccentSoft());
                  Text(book.sessionCount.toString() + ' 次阅读').fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
                }.width('100%').padding(12).backgroundColor(this.themeSurfaceMuted()).borderRadius(12)
                  .onClick((): void => { void this.openStatisticsBook(book); });
              }, (book: StatisticsBook): string => 'statistics-' + book.bookId);
              if (this.statistics.books.length > 20) {
                Row({ space: 12 }) {
                  Button('上一页').layoutWeight(1).enabled(this.statisticsBookPage > 0).onClick((): void => { this.statisticsBookPage--; });
                  Text((this.statisticsBookPage + 1).toString()).fontSize(13).fontColor(this.themeMutedForeground());
                  Button('下一页').layoutWeight(1).enabled((this.statisticsBookPage + 1) * 20 < this.statistics.books.length)
                    .onClick((): void => { this.statisticsBookPage++; });
                }.width('100%');
              }
            }.width('100%').padding(16).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(20);
          }.width('100%').padding({ bottom: 16 });
        }.width('100%').layoutWeight(1);
      }
    }.width('100%').layoutWeight(1).padding({ left: this.homeWide ? 32 : 20, right: this.homeWide ? 32 : 20, top: 24 });
  }

  @Builder
  private librarySearchPage() {
    Column({ space: 12 }) {
      Row({ space: 8 }) {
        Button('‹').fontSize(24).fontColor(this.themeForeground()).backgroundColor(this.themeSurface()).borderRadius(14)
          .width(42).height(42).accessibilityText('返回书架')
          .onClick((): void => { this.openShelf(); });
        TextInput({ placeholder: '搜索书籍或笔记', text: this.librarySearchDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted())
          .fontSize(15).backgroundColor(this.themeSurface()).borderRadius(14).layoutWeight(1).maxLength(256).defaultFocus(true)
          .onChange((value: string): void => { this.changeLibrarySearchDraft(value); })
          .onSubmit((): void => { void this.startLibrarySearch(); });
        if (this.librarySearchDraft.length > 0) {
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000').accessibilityText('清除搜索')
            .onClick((): void => { this.changeLibrarySearchDraft(''); });
        }
        Button('搜索').fontSize(13).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(14)
          .onClick((): void => { void this.startLibrarySearch(); });
      }.width('100%');
      if (this.librarySearchLoading) {
        Column({ space: 12 }) {
          LoadingProgress().color(this.themeAccent()).width(36).height(36);
          Text('正在搜索…').fontSize(14).fontColor(this.themeMutedForeground());
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else if (this.librarySearchError.length > 0) {
        Column({ space: 12 }) {
          Text(this.librarySearchError).fontSize(14).fontColor(this.themeDanger()).width('100%');
          Button('重试').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
            .onClick((): void => { void this.startLibrarySearch(); });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else if (this.librarySearchQuery.length === 0) {
        Text('输入书名、作者或笔记内容').fontSize(16).fontColor(this.themeMutedForeground())
          .width('100%').layoutWeight(1).textAlign(TextAlign.Center);
      } else {
        List({ space: 10 }) {
          ListItem() {
            Text('书籍').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).width('100%').padding({ top: 8, bottom: 4 });
          }
          if (this.librarySearchResults.books.length === 0) {
            ListItem() {
              Text('这里什么都没有').fontSize(14).fontColor(this.themeMutedForeground()).width('100%').padding(16);
            }
          } else {
            ForEach(this.librarySearchResults.books, (book: Book) => {
              ListItem() {
                Column({ space: 8 }) {
                  Text(book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).width('100%');
                  Text(book.author.length > 0 ? book.author : '未知作者').fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
                  Text('阅读进度 ' + (book.progress * 100).toFixed(1) + '%').fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
                }.width('100%').padding(16).backgroundColor(this.themeSurface()).borderRadius(16)
                  .onClick((): void => { void this.openLibrarySearchBook(book); });
              }
            }, (book: Book): string => JSON.stringify([book.id, book.title, book.author, book.progress.toString()]));
          }
          ListItem() {
            Text('笔记').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).width('100%').padding({ top: 14, bottom: 4 });
          }
          if (this.librarySearchResults.noteGroups.length === 0) {
            ListItem() {
              Text('这里什么都没有').fontSize(14).fontColor(this.themeMutedForeground()).width('100%').padding(16);
            }
          } else {
            ForEach(this.librarySearchResults.noteGroups, (group: LibrarySearchGroup) => {
              ListItemGroup({ space: 10 }) {
                ListItem() {
                  Text(group.book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeMutedForeground())
                    .width('100%').padding({ top: 10, bottom: 4 });
                }
                ForEach(group.notes, (note: LibrarySearchNote) => {
                  ListItem() {
                    Column({ space: 8 }) {
                      Text(note.kind === 'bookmark' ? '书签' : note.kind === 'underline' ? '下划线' : '高亮')
                        .fontSize(12).fontColor(note.kind === 'bookmark' ? this.themeMutedForeground() : note.color).width('100%');
                      Text(note.text || note.chapter || '阅读位置').fontSize(15).fontColor(this.themeForeground()).width('100%');
                      if (note.note.length > 0) {
                        Text('想法：' + note.note).fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
                      }
                      Text(note.chapter).fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
                      Text(new Date(note.createdAt).toLocaleString()).fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
                    }.width('100%').padding(16).backgroundColor(this.themeSurface()).borderRadius(16)
                      .onClick((): void => { void this.jumpToLibrarySearchNote(group, note); });
                  }
                }, (note: LibrarySearchNote): string => JSON.stringify([note.kind, note.id, note.location, note.text,
                  note.note, note.chapter, note.createdAt.toString(), note.updatedAt.toString()]));
              }
            }, (group: LibrarySearchGroup): string => this.librarySearchResultId + ':' + group.book.id);
          }
        }.width('100%').layoutWeight(1);
      }
    }.width('100%').height('100%').padding({ left: this.homeWide ? 30 : 18, right: this.homeWide ? 30 : 18, top: 18 })
      .backgroundColor(this.themeBackground());
  }

  @Builder
  private globalNotesPage() {
    Column({ space: 14 }) {
      Row() {
        Column({ space: 4 }) {
          Text('LIBRARY').fontSize(10).fontWeight(FontWeight.Medium).fontColor(this.themeAccent()).letterSpacing(1.4);
          Text('笔记').fontSize(30).fontWeight(FontWeight.Bold).fontColor(this.themeForeground());
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        Button('刷新').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14)
          .onClick((): void => { void this.reloadGlobalNotes(); });
      }.width('100%');
      if (this.globalNotesLoading) {
        Text('正在载入笔记…').fontSize(13).fontColor(this.themeMutedForeground()).width('100%');
      }
      if (this.globalNotesError.length > 0) {
        Text(this.globalNotesError).fontSize(14).fontColor(this.themeDanger()).width('100%');
        Button('重试').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => { void this.reloadGlobalNotes(); });
      } else {
        Text(this.totalLibraryNotes().toString() + ' 条笔记 · ' + this.globalNotesBooks.length.toString() + ' 本书')
          .fontSize(13).fontColor(this.themeMutedForeground()).width('100%');
        if (!this.globalNotesLoading && this.globalNotesBooks.length === 0) {
          Column({ space: 12 }) {
            Text('还没有笔记').fontSize(20).fontColor(this.themeForeground());
            Text('在阅读时添加高亮、下划线或书签，它们会出现在这里。')
              .fontSize(14).fontColor(this.themeMutedForeground()).textAlign(TextAlign.Center);
            Button('去书架看看').fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(14)
              .onClick((): void => { this.openShelf(); });
          }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(24);
        } else {
          List({ space: 12 }) {
            LazyForEach(this.globalNotesDataSource, (item: NotesBookSummary) => {
              ListItem() {
                Row({ space: 16 }) {
                  Text(item.book.title.substring(0, 1) || '书').fontSize(26).fontColor(this.themeAccent()).width(58).height(78)
                    .textAlign(TextAlign.Center).backgroundColor(this.themeAccentSoft()).borderRadius(14);
                  Column({ space: 9 }) {
                    Text(item.book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).maxLines(2)
                      .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                    Text(item.numberOfNotes.toString() + ' 条笔记').fontSize(13).fontColor(this.themeAccent()).width('100%');
                    Text('阅读进度 ' + (item.book.progress * 100).toFixed(1) + '%').fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
                    Progress({ value: item.book.progress * 100, total: 100, type: ProgressType.Linear })
                      .width('100%').color(this.themeAccent()).backgroundColor(this.themeSurfaceMuted());
                  }.layoutWeight(1).alignItems(HorizontalAlign.Start);
                  Text('›').fontSize(25).fontColor(this.themeMutedForeground());
                }.padding(16).width('100%').backgroundColor(this.themeSurface())
                  .border({ width: 1, color: this.themeBorder() }).borderRadius(20)
                  .accessibilityText(item.book.title + '，' + item.numberOfNotes.toString() + '条笔记')
                  .onClick((): void => { void this.openLibraryNotes(item.book.id); });
              }
            }, (item: NotesBookSummary): string => this.globalNotesDataSource.dataKey(item));
          }.width('100%').layoutWeight(1);
        }
      }
    }.width('100%').layoutWeight(1).padding({ left: this.homeWide ? 30 : 20, right: this.homeWide ? 30 : 20, top: 24 })
      .backgroundColor(this.themeBackground());
  }

  @Builder
  private libraryNotesExportPanel() {
    Column() {
      Column({ space: 14 }) {
        Row() {
          Text((this.libraryExportSelectedOnly ? '所选导出 · ' : '整书导出 · ') + this.libraryExportCount.toString() + ' 条')
            .fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(24).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .enabled(!this.libraryNotesExporting).onClick((): void => { this.closeLibraryNotesExport(); });
        }.width('100%');
        Row({ space: 10 }) {
          Button('时间' + (this.notesExportPreferences.sortField === 'createdTime' ? (this.notesExportPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
            .fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.changeNotesExportPreferences('createdTime'); });
          Button('章节' + (this.notesExportPreferences.sortField === 'cfi' ? (this.notesExportPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
            .fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.changeNotesExportPreferences('cfi'); });
        }.width('100%');
        if (this.notesExportPreferences.sortField === 'cfi') {
          Row() {
            Text('合并相邻同名章节').fontSize(14).fontColor(this.themeForeground()).layoutWeight(1);
            Toggle({ type: ToggleType.Switch, isOn: this.notesExportPreferences.mergeChapters }).selectedColor(this.themeAccent())
              .enabled(!this.libraryNotesExporting).onChange((value: boolean): void => { void this.changeNotesExportPreferences('', value); });
          }.width('100%');
        }
        Row({ space: 8 }) {
          Button('Copy').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('copy'); });
          Button('Markdown').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('markdown'); });
          Button('Text').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('text'); });
        }.width('100%');
        Row({ space: 8 }) {
          Button('GBK CSV').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('csv'); });
          Button('JSON v1').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesExporting)
            .onClick((): void => { void this.exportLibraryNotes('json'); });
        }.width('100%');
        Text(this.libraryNotesExporting ? '正在处理，请勿重复操作…' : '导出包含书签和被筛选隐藏的所选项；CSV/JSON 不合并章节。')
          .fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
        Text('JSON 包含原文件 MD5；包含书签的本机导入往返仍待接入。CSV 无法无损编码的字符会在保存前报错。')
          .fontSize(11).fontColor(this.themeDanger()).width('100%');
      }.padding(18).width('94%').backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.End).padding({ bottom: 10 })
      .backgroundColor('#55000000').onClick((): void => {});
  }

  @Builder
  private libraryBookNotesPage() {
    Stack() {
      Column({ space: 12 }) {
        Row() {
          Button('‹').fontSize(27).fontColor(this.themeForeground()).backgroundColor('#00000000').accessibilityText('返回全局笔记')
            .onClick((): void => { void this.openGlobalNotes(); });
          Text(this.libraryNotesBook?.title ?? '笔记').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeForeground())
            .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).layoutWeight(1);
          Button('刷新').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(!this.libraryNotesSaving && !this.libraryNotesExporting && !this.libraryExportOpen)
            .onClick((): void => { void this.reloadLibraryNotes(); });
        }.width('100%');
        if (this.libraryNotesLoading) {
          Text('正在载入本书笔记…').fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
        }
        if (this.libraryNotesError.length > 0) {
          Text(this.libraryNotesError).fontSize(14).fontColor(this.themeDanger()).width('100%');
          Button('重试').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => { void this.reloadLibraryNotes(); });
        } else if (this.libraryNotesBook !== null) {
          Row() {
            if (this.isSelectingLibraryNotes()) {
              Button((this.libraryNotesList.length > 0 && this.librarySelectedNoteIds.length === this.libraryNotesList.length ? '清除全选' : '全选') +
                ' · 已选 ' + this.librarySelectedNoteIds.length.toString())
                .fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(this.libraryNotesActionReady(true))
                .onClick((): void => { this.selectAllVisibleLibraryNotes(); });
              Button(this.libraryNotesSaving ? '删除中…' : this.librarySelectionDeleteConfirm ? '确认删除' : '删除')
                .fontSize(12).fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft()).enabled(this.libraryNotesActionReady(true))
                .onClick((): void => { void this.removeSelectedLibraryNotes(); });
              Button('所选导出').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                .enabled(this.libraryNotesActionReady(true)).onClick((): void => { this.openLibraryNotesExport(true); });
              Blank();
            } else {
              Text(this.libraryNotesList.length.toString() + ' 条笔记').fontSize(13).fontColor(this.themeMutedForeground()).layoutWeight(1);
              Button('导出全部').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                .enabled(this.libraryNotesActionReady()).onClick((): void => { this.openLibraryNotesExport(); });
            }
            Button('筛选').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
              .enabled(this.libraryNotesActionReady(true)).onClick((): void => {
                this.librarySelectionDeleteConfirm = false;
                this.libraryNotesFilterOpen = true;
              });
          }.width('100%');
          if (this.libraryNotesList.length === 0 && !this.libraryNotesLoading) {
            Column({ space: 12 }) {
              Text(this.libraryAnnotations.length + this.libraryBookmarks.length === 0 ? '还没有笔记' : '没有符合筛选条件的笔记')
                .fontSize(16).fontColor(this.themeMutedForeground());
              if (this.libraryAnnotations.length + this.libraryBookmarks.length > 0) {
                Button('重置筛选').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => { this.resetNotesFilters(true); });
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
                          Text(this.isLibraryNoteSelected(item) ? '●' : '○').fontSize(19).fontColor(this.themeAccent())
                            .accessibilityText(this.isLibraryNoteSelected(item) ? '已选择' : '未选择');
                        }
                        Text(item.kind === 'bookmark' ? '书签' : item.kind === 'underline' ? '下划线' : '高亮')
                          .fontSize(12).fontColor(item.kind === 'bookmark' ? this.themeMutedForeground() : item.color).layoutWeight(1);
                        Text((item.progress * 100).toFixed(1) + '%').fontSize(12).fontColor(this.themeMutedForeground());
                      }.width('100%');
                      Text(item.text || item.chapter || '阅读位置').fontSize(15).fontColor(this.themeForeground()).width('100%');
                      if (item.note.length > 0) Text('想法：' + item.note).fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
                      Text(item.chapter).fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
                      Text(new Date(item.createdAt).toLocaleString()).fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
                    }.width('100%').onClick((): void => { void this.jumpFromLibraryNotes(item); })
                      .gesture(LongPressGesture({ repeat: false }).onAction((): void => { this.toggleLibraryNoteSelection(item); }));
                    if (!this.isSelectingLibraryNotes()) {
                      Row({ space: 10 }) {
                        Button('跳转').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(this.libraryNotesActionReady())
                          .onClick((): void => { void this.jumpFromLibraryNotes(item); });
                        if (item.kind !== 'bookmark') {
                          Button('编辑').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(this.libraryNotesActionReady())
                            .onClick((): void => { this.editLibraryAnnotation(item); });
                        }
                        Button('删除').fontSize(12).fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft()).enabled(this.libraryNotesActionReady())
                          .onClick((): void => { this.requestLibraryNoteRemoval(item); });
                      }.width('100%');
                    }
                  }.width('100%').padding(16).backgroundColor(this.isLibraryNoteSelected(item) ? this.themeAccentSoft() : this.themeSurface()).borderRadius(16)
                    .border({ width: this.isLibraryNoteSelected(item) ? 2 : 0, color: this.themeAccent() });
                }
              }, (item: NotesListItem): string => this.libraryNotesDataSource.dataKey(item) +
                (this.isSelectingLibraryNotes() ? ':selecting' : ':browse') + (this.isLibraryNoteSelected(item) ? ':selected' : ':unselected'));
            }.width('100%').layoutWeight(1);
          }
        }
      }.width('100%').height('100%').padding(16).backgroundColor(this.themeSurfaceMuted());
      if (this.libraryNotesFilterOpen) this.notesFiltersPanel(true);
    }.width('100%').height('100%');
  }

  @Builder
  private libraryAnnotationEditor() {
    Column() {
      Column({ space: 12 }) {
        Row() {
          Text('编辑笔记').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(23).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .accessibilityText('关闭笔记编辑').onClick((): void => { this.closeLibraryAnnotationEditor(); });
        }.width('100%');
        Scroll() {
          Column({ space: 12 }) {
            Text(this.libraryEditingAnnotation?.text ?? '').fontSize(14).fontColor(this.themeMutedForeground()).width('100%');
            Row({ space: 10 }) {
              Button(this.libraryAnnotationKind === 'highlight' ? '高亮 ✓' : '高亮').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                .layoutWeight(1).enabled(!this.libraryNotesSaving).onClick((): void => { this.libraryAnnotationKind = 'highlight'; });
              Button(this.libraryAnnotationKind === 'underline' ? '下划线 ✓' : '下划线').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                .layoutWeight(1).enabled(!this.libraryNotesSaving).onClick((): void => { this.libraryAnnotationKind = 'underline'; });
            }.width('100%');
            Row({ space: 16 }) {
              ForEach(ANNOTATION_COLORS, (color: string) => {
                Button(this.libraryAnnotationColor === color ? '✓' : '').fontColor(this.themeForeground()).width(30).height(30).borderRadius(15)
                  .backgroundColor(color).accessibilityText(this.annotationColorLabel(color))
                  .enabled(!this.libraryNotesSaving).onClick((): void => { this.libraryAnnotationColor = color; });
              }, (color: string): string => color);
            }.width('100%').justifyContent(FlexAlign.Center);
            TextArea({ placeholder: '写下你的想法', text: this.libraryAnnotationNote }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).fontSize(15).height(140)
              .backgroundColor(this.themeSurfaceMuted()).borderRadius(12).onChange((value: string): void => { this.libraryAnnotationNote = value.substring(0, 10000); });
          }.width('100%');
        }.width('100%').layoutWeight(1);
        Button(this.libraryNotesSaving ? '保存中…' : '保存').fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).width('100%')
          .enabled(this.libraryNotesActionReady()).onClick((): void => { void this.saveLibraryAnnotation(); });
      }.padding(18).width('94%').height('76%').backgroundColor(this.themeSurface()).borderRadius(20);
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private libraryNoteRemovalPanel() {
    Column() {
      Column({ space: 14 }) {
        Text('删除这条笔记？').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).width('100%');
        Text(this.libraryPendingRemoval?.text || this.libraryPendingRemoval?.chapter || '阅读位置')
          .fontSize(14).fontColor(this.themeMutedForeground()).maxLines(5).width('100%');
        Text('删除后无法撤销。').fontSize(13).fontColor(this.themeDanger()).width('100%');
        Row({ space: 12 }) {
          Button('取消').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1).enabled(!this.libraryNotesSaving)
            .onClick((): void => { this.libraryPendingRemoval = null; });
          Button(this.libraryNotesSaving ? '删除中…' : '确认删除').fontColor(this.themeOnAccent()).backgroundColor(this.themeDanger())
            .layoutWeight(1).enabled(!this.libraryNotesSaving).onClick((): void => { void this.confirmLibraryNoteRemoval(); });
        }.width('100%');
      }.padding(22).width('88%').backgroundColor(this.themeSurface()).borderRadius(20);
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000');
  }

  @Builder
  private shelfGroupPanel() {
    Column() {
      Column({ space: 12 }) {
        Row() {
          Column({ space: 3 }) {
            Text(this.groupBookTarget === null ? '书架分组' : '选择分组')
              .fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground());
            if (this.groupBookTarget !== null) {
              Text(this.groupBookTarget.title).fontSize(12).fontColor(this.themeMutedForeground())
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
            }
          }.alignItems(HorizontalAlign.Start).layoutWeight(1);
          Button('×').fontSize(23).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .enabled(!this.groupBusy).onClick((): void => { this.closeGroupPanel(); });
        }.width('100%');
        if (this.groupBookTarget !== null) {
          Button('未分组').fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
            .borderRadius(14).width('100%').enabled(!this.groupBusy)
            .onClick((): void => { void this.chooseShelfGroup('ungrouped'); });
          if (this.shelfGroups.length === 0) {
            Column({ space: 8 }) {
              Text('还没有自定义分组').fontSize(14).fontColor(this.themeMutedForeground());
              Text('可以在下方新建分组并直接归入这本书。').fontSize(12).fontColor(this.themeMutedForeground());
            }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
          } else {
            List({ space: 7 }) {
              ForEach(this.shelfGroups, (group: ShelfGroup) => {
                ListItem() {
                  Button(group.name).fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeSurfaceMuted())
                    .borderRadius(14).width('100%').enabled(!this.groupBusy)
                    .onClick((): void => { void this.chooseShelfGroup(group.id); });
                }
              }, (group: ShelfGroup): string => group.id);
            }.width('100%').layoutWeight(1);
          }
        } else {
          Row({ space: 8 }) {
            Button(this.shelfSettings.group === 'all' ? '全部书籍 ✓' : '全部书籍').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground())
              .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).layoutWeight(1)
              .onClick((): void => { void this.chooseShelfGroup('all'); });
            Button(this.shelfSettings.group === 'ungrouped' ? '未分组 ✓' : '未分组').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground())
              .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).layoutWeight(1)
              .onClick((): void => { void this.chooseShelfGroup('ungrouped'); });
          }.width('100%');
          if (this.shelfGroups.length === 0) {
            Column({ space: 8 }) {
              Text('还没有自定义分组').fontSize(14).fontColor(this.themeMutedForeground());
              Text('创建分组后，可从书籍卡片中将书移入。').fontSize(12).fontColor(this.themeMutedForeground());
            }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
          } else {
            List({ space: 7 }) {
              ForEach(this.shelfGroups, (group: ShelfGroup) => {
                ListItem() {
                  if (this.renamingGroupId === group.id) {
                    Row({ space: 6 }) {
                      TextInput({ placeholder: '分组名称', text: this.groupNameDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted())
                        .fontSize(13).layoutWeight(1).backgroundColor(this.themeSurfaceMuted()).borderRadius(12)
                        .enabled(!this.groupBusy)
                        .onChange((value: string): void => { this.groupNameDraft = value.substring(0, 40); });
                      Button('保存').fontSize(11).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent())
                        .enabled(!this.groupBusy).onClick((): void => { void this.renameShelfGroup(group); });
                      Button('取消').fontSize(11).fontColor(this.themeMutedForeground()).backgroundColor(this.themeAccentSoft())
                        .enabled(!this.groupBusy).onClick((): void => { this.renamingGroupId = ''; this.groupNameDraft = ''; });
                    }.width('100%');
                  } else {
                    Row({ space: 6 }) {
                      Button(group.name + (this.shelfSettings.group === group.id ? ' ✓' : ''))
                        .fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeSurfaceMuted()).borderRadius(12)
                        .layoutWeight(1).onClick((): void => { void this.chooseShelfGroup(group.id); });
                      Button('改名').fontSize(10).fontColor(this.themeMutedForeground()).backgroundColor(this.themeAccentSoft())
                        .borderRadius(10).onClick((): void => {
                          this.renamingGroupId = group.id;
                          this.groupNameDraft = group.name;
                          this.confirmDeleteGroupId = '';
                        });
                      Button(this.confirmDeleteGroupId === group.id ? '确认删除' : '删除').backgroundColor(this.themeSurfaceMuted()).fontSize(10).fontColor(this.themeForeground())
                        .fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft()).borderRadius(10)
                        .enabled(!this.groupBusy).onClick((): void => { void this.deleteShelfGroup(group); });
                    }.width('100%');
                  }
                }
              }, (group: ShelfGroup): string => group.id);
            }.width('100%').layoutWeight(1);
          }
        }
        Row({ space: 7 }) {
          TextInput({ placeholder: this.renamingGroupId.length > 0 ? '输入新名称' : '新建分组名称', text: this.groupNameDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted())
            .fontSize(13).backgroundColor(this.themeSurfaceMuted()).borderRadius(12).layoutWeight(1)
            .enabled(!this.groupBusy && this.renamingGroupId.length === 0)
            .onChange((value: string): void => { this.groupNameDraft = value.substring(0, 40); });
          Button(this.groupBusy ? '处理中…' : '新建').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeOnAccent())
            .backgroundColor(this.themeAccent()).borderRadius(13).enabled(!this.groupBusy && this.renamingGroupId.length === 0)
            .onClick((): void => { void this.createShelfGroup(); });
        }.width('100%');
        Text(this.groupBookTarget === null ? '删除分组不会删除书籍，成员会回到未分组。' : '每本书只属于一个分组；移入新组会替换当前分组。')
          .fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
      }.padding(18).width('90%').height('78%').backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000')
      .onClick((): void => {});
  }

  @Builder
  private shelfTagPanel() {
    Column() {
      Column({ space: 14 }) {
      Row() {
        Text(this.tagBookTarget === null ? '管理标签' : '《' + this.tagBookTarget.title + '》的标签')
          .fontSize(20).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).maxLines(2).layoutWeight(1);
        Button('刷新').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.tagBusy).onClick((): void => { void this.reloadPanelTags(); });
        Button('完成').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).enabled(!this.tagBusy).onClick((): void => { this.closeTagPanel(); });
      }.width('100%');
      Text(this.tagBookTarget === null ? '名称点击保存；已有标签的颜色立即保存。删除标签会移除所有书籍上的该标签，保留书籍和笔记。' :
        '点击添加或移除，立即保存；一本书可有多个标签，与分组独立。').fontSize(12).lineHeight(20).fontColor(this.themeMutedForeground()).width('100%');
      Scroll() {
        Column({ space: 10 }) {
          if (this.bookTags.length === 0) Text('还没有标签，在下方新建一个。').fontSize(14).fontColor(this.themeMutedForeground());
          ForEach(this.bookTags, (tag: BookTag) => {
            Column({ space: 6 }) {
              Row({ space: 6 }) {
                Button(tag.name + (this.tagBookTarget !== null && this.tagAttached(tag.id) ? ' ✓' : '')).backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground())
                  .fontColor(this.tagTextColor(tag.color)).backgroundColor(tag.color).layoutWeight(1).enabled(!this.tagBusy)
                  .onClick((): void => { if (this.tagBookTarget !== null) void this.togglePanelBookTag(tag); else this.editPanelTag(tag); });
                Text(tag.bookCount.toString() + ' 本').fontSize(11).fontColor(this.themeMutedForeground());
                Button('编辑').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).enabled(!this.tagBusy).onClick((): void => { this.editPanelTag(tag); });
                Button(this.confirmDeleteTagId === tag.id ? '确认删除' : '删除').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeDanger()).enabled(!this.tagBusy)
                  .onClick((): void => { void this.deletePanelTag(tag); });
              }.width('100%');
              if (this.confirmDeleteTagId === tag.id) {
                Text('从所有书籍移除此标签，书籍与笔记仍保留。').fontSize(12).fontColor(this.themeDanger()).width('100%');
                Button('取消删除').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).enabled(!this.tagBusy).onClick((): void => { this.confirmDeleteTagId = ''; });
              }
            }.width('100%');
          }, (tag: BookTag): string => tag.id + ':' + tag.name + ':' + tag.color + ':' + tag.bookCount.toString());
        }.width('100%');
      }.width('100%').layoutWeight(1).scrollBar(BarState.Auto);
      Text(this.editingTagId.length === 0 ? '新建标签' : '编辑标签').fontSize(15).fontWeight(FontWeight.Medium).fontColor(this.themeAccent()).width('100%');
      TextInput({ placeholder: '标签名称（最多40个字符）', text: this.tagNameDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).maxLength(40).enabled(!this.tagBusy)
        .onChange((value: string): void => { this.tagNameDraft = value; });
      Flex({ wrap: FlexWrap.Wrap }) {
        ForEach(TAG_COLORS, (color: string) => {
          Button(this.tagColorDraft === color ? '✓' : '').width(32).height(32).fontColor(this.tagTextColor(color)).backgroundColor(color).margin(4)
            .enabled(!this.tagBusy).accessibilityText('标签颜色' + color).onClick((): void => { void this.choosePanelTagColor(color); });
        }, (color: string): string => color);
      }.width('100%');
      Row({ space: 8 }) {
        TextInput({ placeholder: '#RRGGBB', text: this.tagColorDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).maxLength(7).fontSize(13).layoutWeight(1).enabled(!this.tagBusy)
          .onChange((value: string): void => { this.tagColorDraft = value; });
        if (this.editingTagId.length > 0) Button('应用颜色').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.tagBusy)
          .onClick((): void => { void this.choosePanelTagColor(this.tagColorDraft); });
      }.width('100%');
      Row({ space: 8 }) {
        if (this.editingTagId.length > 0) Button('放弃改名').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.tagBusy)
          .onClick((): void => { this.editingTagId = ''; this.tagNameDraft = ''; this.tagColorDraft = TAG_COLORS[0]; });
        Button(this.tagBusy ? '保存中…' : this.editingTagId.length === 0 ? (this.tagBookTarget === null ? '新建标签' : '新建并添加') : '保存名称')
          .fontSize(14).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).layoutWeight(1).enabled(!this.tagBusy)
          .onClick((): void => { void this.savePanelTag(); });
      }.width('100%');
    }.width('94%').height('88%').padding(20).backgroundColor(this.themeSurface()).borderRadius(22)
      .shadow({ radius: 24, color: '#33000000' });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000').onClick((): void => {});
  }

  @Builder
  private shelfSortMenu() {
    Menu() {
      MenuItemGroup({ header: '排序字段' }) {
        ForEach(['title', 'author', 'recent', 'progress', 'imported'], (field: string) => {
          MenuItem({ content: this.shelfSortField(field) }).selected(field === this.shelfSettings.sort).selectIcon(true)
            .contentFontColor(field === this.shelfSettings.sort ? this.themeAccent() : this.themeForeground())
            .onClick((): void => { void this.selectShelfSort(field, shelfAscending(this.shelfSettings) ? 'asc' : 'desc'); });
        }, (field: string): string => field);
      }
      MenuItemGroup({ header: '排序方向' }) {
        MenuItem({ content: '升序 ↑' }).selected(shelfAscending(this.shelfSettings)).selectIcon(true)
          .contentFontColor(this.themeForeground())
          .onClick((): void => { void this.selectShelfSort(this.shelfSettings.sort, 'asc'); });
        MenuItem({ content: '降序 ↓' }).selected(!shelfAscending(this.shelfSettings)).selectIcon(true)
          .contentFontColor(this.themeForeground())
          .onClick((): void => { void this.selectShelfSort(this.shelfSettings.sort, 'desc'); });
      }
    }.width(232).font({ size: 14 }).fontColor(this.themeForeground()).backgroundColor(this.themeSurface());
  }

  @Builder
  private shelfActionsMenu() {
    Menu() {
      MenuItem({ content: '排序', labelInfo: this.shelfSortLabel(), builder: this.shelfSortMenu.bind(this) })
        .enabled(this.canChangeHomePage()).contentFontColor(this.themeForeground()).labelFontColor(this.themeMutedForeground());
      MenuItem({ content: '管理分组' }).contentFontColor(this.themeForeground())
        .onClick((): void => { this.openGroupPanel(); });
      MenuItem({ content: '管理标签' }).contentFontColor(this.themeForeground())
        .onClick((): void => { this.openTagPanel(); });
      MenuItem({ content: '刷新书架' }).contentFontColor(this.themeForeground()).enabled(!this.groupBusy && !this.isLoading)
        .onClick((): void => { void this.reloadShelfOrganization(); });
      MenuItem({ content: this.duplicateImportPolicy === 'skip' ? '重复文件：跳过' : '重复文件：刷新原书' })
        .contentFontColor(this.themeForeground()).enabled(!this.importingBooks && !this.isLoading)
        .onClick((): void => { this.toggleDuplicateImportPolicy(); });
    }.width(264).font({ size: 14 }).fontColor(this.themeForeground()).backgroundColor(this.themeSurface())
      .subMenuExpandingMode(this.homeWide ? SubMenuExpandingMode.SIDE_EXPAND : SubMenuExpandingMode.STACK_EXPAND);
  }

  @Builder
  private shelfBookCard(book: Book) {
    Row({ space: 14 }) {
      Column() {
        ShelfCover({ coverPath: this.shelfCoverPath(book.id), format: book.format })
          .onClick((): void => { void this.openBookDetail(book); });
        Text(book.format.toUpperCase()).fontSize(10).fontWeight(FontWeight.Medium).fontColor(this.themeMutedForeground())
          .margin({ top: 7 }).accessibilityText(book.format.toUpperCase() + ' 格式');
      }.width(68);
      Column({ space: 7 }) {
        Text(book.title).fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground())
          .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
          .onClick((): void => { void this.openBookDetail(book); });
        Text(book.author.length > 0 ? book.author : book.chapterLabel || '本地书籍')
          .fontSize(12).fontColor(this.themeMutedForeground()).maxLines(1).width('100%');
        Text(this.groupNameForBook(book.id)).fontSize(11).fontColor(this.themeMutedForeground())
          .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
        if (this.tagsForBook(book.id).length > 0) {
          Row({ space: 5 }) {
            ForEach(this.tagsForBook(book.id).slice(0, 3), (tag: BookTag) => {
              Text(tag.name).fontSize(10).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis })
                .padding({ left: 7, right: 7, top: 3, bottom: 3 }).borderRadius(7)
                .backgroundColor(tag.color).fontColor(this.tagTextColor(tag.color)).constraintSize({ maxWidth: 76 });
            }, (tag: BookTag): string => tag.id + ':' + tag.name + ':' + tag.color + ':' + tag.bookCount.toString());
          }.width('100%');
        }
        Row({ space: 8 }) {
          Progress({ value: book.progress * 100, total: 100, type: ProgressType.Linear })
            .color(this.themeAccent()).backgroundColor(this.themeSurfaceMuted()).layoutWeight(1).height(4);
          Text(Math.round(book.progress * 100).toString() + '%').fontSize(11).fontColor(this.themeMutedForeground());
        }.width('100%');
        Row({ space: 8 }) {
          Text(this.formatSize(book.size)).fontSize(11).fontColor(this.themeMutedForeground());
          Blank();
          Button('⋯').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .width(40).height(40).borderRadius(12).accessibilityText('《' + book.title + '》的更多操作')
            .bindMenu([
              { value: '书籍详情', action: (): void => { void this.openBookDetail(book); } },
              { value: '管理标签', action: (): void => { this.openTagPanel(book); } },
              { value: '调整分组', action: (): void => { this.openBookGroup(book); } },
              { value: '移出文件夹', enabled: this.openedShelfGroupId.length > 0 && !this.groupBusy,
                action: (): void => { void this.moveBookOutOfFolder(book); } },
              { value: '移除本机书籍…', action: (): void => { this.requestRemoveBook(book); } }
            ]);
          Button(book.progress > 0 ? '继续阅读' : '开始阅读').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeOnAccent())
            .backgroundColor(this.themeAccent()).borderRadius(12).height(40).onClick((): void => { this.openBook(book); });
        }.width('100%');
      }.alignItems(HorizontalAlign.Start).layoutWeight(1);
    }.padding(16).width('100%').backgroundColor(this.themeSurface())
      .border({ width: 0.5, color: this.themeBorder() }).borderRadius(18)
      .draggable(this.canOrganizeShelf())
      .onDragStart((_event: DragEvent): DragItemInfo => this.startShelfBookDrag(book))
      .onDrop((_event: DragEvent): void => { void this.dropShelfBook(book); })
      .onDragEnd((): void => { this.shelfDraggedBookId = ''; });
  }

  @Builder
  private shelfFolderCard(entry: ShelfEntry) {
    Column({ space: 10 }) {
      Column({ space: 8 }) {
        Row({ space: 8 }) {
          ForEach(entry.books.slice(0, 2), (book: Book) => {
            ShelfCover({ coverPath: this.shelfCoverPath(book.id), format: book.format });
          }, (book: Book): string => this.shelfBookKey(book));
        }
        if (entry.books.length > 2) {
          Row({ space: 8 }) {
            ForEach(entry.books.slice(2, 4), (book: Book) => {
              ShelfCover({ coverPath: this.shelfCoverPath(book.id), format: book.format });
            }, (book: Book): string => this.shelfBookKey(book));
          }
        }
      }.width('100%').alignItems(HorizontalAlign.Start);
      Row({ space: 10 }) {
        Column({ space: 5 }) {
          Text(entry.name).fontSize(18).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).maxLines(2);
          Text(entry.books.length.toString() + ' 本匹配的书籍').fontSize(12).fontColor(this.themeMutedForeground());
        }.layoutWeight(1).alignItems(HorizontalAlign.Start);
        Button('打开').fontSize(12).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(12)
          .enabled(!this.groupBusy).onClick((): void => { this.openShelfFolder(entry.groupId); });
      }.width('100%');
    }.padding(16).width('100%').backgroundColor(this.themeAccentSoft())
      .border({ width: 1, color: this.themeBorder() }).borderRadius(20)
      .accessibilityText('文件夹“' + entry.name + '”，' + entry.books.length.toString() + '本匹配书籍')
      .onClick((): void => { this.openShelfFolder(entry.groupId); })
      .onDrop((_event: DragEvent): void => { void this.dropShelfBook(entry.books[0]); });
  }

  @Builder
  private shelfPage() {
    Column() {
      Row({ space: 8 }) {
        Column({ space: 5 }) {
          Text($r('app.string.app_name')).fontSize(11).fontColor(this.themeMutedForeground()).fontWeight(FontWeight.Medium).letterSpacing(1.2);
          Text(this.openedShelfGroupId.length > 0 ? this.openedShelfGroupName() : '我的书架')
            .fontSize(28).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).maxLines(2);
          Text(this.books.length.toString() + ' 本书 · 离线书库').fontSize(12).fontColor(this.themeMutedForeground());
        }.alignItems(HorizontalAlign.Start).layoutWeight(1);
        Button('⋯').fontSize(24).fontColor(this.themeMutedForeground()).backgroundColor(this.themeSurface())
          .border({ width: 0.5, color: this.themeBorder() }).borderRadius(14).width(42).height(42)
          .accessibilityText('书架排序、管理和导入选项')
          .bindMenu(this.shelfActionsMenu);
        Button('＋ 导入').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).fontWeight(FontWeight.Medium)
          .fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(14).height(42)
          .onClick((): void => { this.pickAndImport(); });
      }.width('100%').padding({ left: this.homeWide ? 30 : 22, right: this.homeWide ? 30 : 22, top: 22, bottom: 14 });
      if (this.openedShelfGroupId.length > 0) {
        Row({ space: 8 }) {
          Button('‹ 书架').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.groupBusy).onClick((): void => { this.closeShelfFolder(); });
          Button('改名').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.groupBusy).onClick((): void => { this.editShelfFolder(); });
          Button(this.confirmDeleteGroupId === this.openedShelfGroupId ? '确认解散' : '解散').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeDanger())
            .enabled(!this.groupBusy).onClick((): void => { void this.dissolveShelfFolder(); });
          Blank();
          if (this.groupBusy) LoadingProgress().width(20).height(20).color(this.themeAccent());
        }.width('100%').padding({ left: this.homeWide ? 30 : 22, right: this.homeWide ? 30 : 22, bottom: 10 });
      }
      if (this.openedShelfGroupId.length > 0) {
        Text('当前筛选显示 ' + this.shelfEntries.length.toString() + ' / ' + this.shelfFolderMemberCount().toString() + ' 本')
          .fontSize(12).fontColor(this.themeMutedForeground()).width('100%').padding({ left: 22, right: 22, bottom: 8 });
      }
      if (this.confirmDeleteGroupId.length > 0 && this.confirmDeleteGroupId === this.openedShelfGroupId) {
        Row({ space: 8 }) {
          Text('解散会移出全部成员，书籍、进度和笔记保留。').fontSize(12).fontColor(this.themeDanger()).layoutWeight(1);
          Button('取消').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.groupBusy).onClick((): void => { this.confirmDeleteGroupId = ''; });
        }.width('100%').padding({ left: 22, right: 22, bottom: 8 });
      }
      Row({ space: 8 }) {
        TextInput({ placeholder: '搜索书名或作者', text: this.shelfQuery }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted())
          .fontSize(14).backgroundColor(this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(14).layoutWeight(1)
          .onChange((value: string): void => { this.changeShelfQuery(value); });
        Button('全库').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(13).height(40)
          .accessibilityText('搜索书籍或笔记').onClick((): void => { this.openLibrarySearch(); });
      }.width('100%').padding({ left: this.homeWide ? 30 : 20, right: this.homeWide ? 30 : 20, bottom: 10 });
      Scroll() {
      Row({ space: 7 }) {
        Button(this.shelfStatusLabel()).fontSize(11).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
          .borderRadius(11).height(34).onClick((): void => { this.cycleShelfStatus(); });
        Divider().vertical(true).height(18).color(this.themeBorder()).margin({ left: 2, right: 2 });
        Button(this.shelfSettings.format === 'all' ? '全部格式 ✓' : '全部格式').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
          .fontColor(this.shelfSettings.format === 'all' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.shelfSettings.format === 'all' ? this.themeAccentSoft() : this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(12)
          .onClick((): void => { this.updateShelf(this.shelfSettings.sort, 'all', this.shelfSettings.status); });
        Button(this.shelfSettings.format === 'txt' ? 'TXT ✓' : 'TXT').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
          .fontColor(this.shelfSettings.format === 'txt' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.shelfSettings.format === 'txt' ? this.themeAccentSoft() : this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(12)
          .onClick((): void => { this.updateShelf(this.shelfSettings.sort, 'txt', this.shelfSettings.status); });
        Button(this.shelfSettings.format === 'epub' ? 'EPUB ✓' : 'EPUB').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
          .fontColor(this.shelfSettings.format === 'epub' ? this.themeAccent() : this.themeMutedForeground())
          .backgroundColor(this.shelfSettings.format === 'epub' ? this.themeAccentSoft() : this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(12)
          .onClick((): void => { this.updateShelf(this.shelfSettings.sort, 'epub', this.shelfSettings.status); });
      }.padding({ left: 22, right: 22 });
      }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').height(42);
      if (this.shelfGroups.length > 0 || this.shelfSettings.group !== 'all') {
      Scroll() {
        Row({ space: 7 }) {
          Button(this.shelfSettings.group === 'all' ? '全部 ✓' : '全部').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
            .fontColor(this.shelfSettings.group === 'all' ? this.themeAccent() : this.themeMutedForeground())
            .backgroundColor(this.shelfSettings.group === 'all' ? this.themeAccentSoft() : this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(12)
            .onClick((): void => { this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, 'all'); });
          Button(this.shelfSettings.group === 'ungrouped' ? '未分组 ✓' : '未分组').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
            .fontColor(this.shelfSettings.group === 'ungrouped' ? this.themeAccent() : this.themeMutedForeground())
            .backgroundColor(this.shelfSettings.group === 'ungrouped' ? this.themeAccentSoft() : this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(12)
            .onClick((): void => { this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, 'ungrouped'); });
          ForEach(this.shelfGroups, (group: ShelfGroup) => {
            Button(this.shelfSettings.group === group.id ? group.name + ' ✓' : group.name).backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
              .fontColor(this.shelfSettings.group === group.id ? this.themeAccent() : this.themeMutedForeground())
              .backgroundColor(this.shelfSettings.group === group.id ? this.themeAccentSoft() : this.themeSurface()).border({ width: 1, color: this.themeBorder() }).borderRadius(12)
              .onClick((): void => { this.updateShelf(this.shelfSettings.sort, this.shelfSettings.format, this.shelfSettings.status, group.id); });
          }, (group: ShelfGroup): string => group.id);
        }.padding({ left: 22, right: 22, bottom: 8 });
      }.scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off).width('100%').height(40);
      }
      if (this.bookTags.length > 0 || this.shelfTagFilter.length > 0) {
      Scroll() {
        Row({ space: 6 }) {
          Button('标签').fontSize(11).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12)
            .onClick((): void => { this.openTagPanel(); });
          Button(this.shelfTagFilter.length === 0 ? '全部 ✓' : '全部').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
            .fontColor(this.shelfTagFilter.length === 0 ? this.themeAccent() : this.themeMutedForeground())
            .backgroundColor(this.shelfTagFilter.length === 0 ? this.themeAccentSoft() : this.themeSurface())
            .border({ width: 1, color: this.themeBorder() })
            .onClick((): void => { this.chooseTagFilter(''); });
          if (this.bookTags.length > 0) Button(this.shelfTagFilter.includes(NO_TAG_FILTER) ? '无标签 ✓' : '无标签').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
            .fontColor(this.shelfTagFilter.includes(NO_TAG_FILTER) ? this.themeAccent() : this.themeMutedForeground())
            .backgroundColor(this.shelfTagFilter.includes(NO_TAG_FILTER) ? this.themeAccentSoft() : this.themeSurface())
            .border({ width: 1, color: this.themeBorder() }).onClick((): void => { this.chooseTagFilter(NO_TAG_FILTER); });
          ForEach(this.bookTags, (tag: BookTag) => {
            Button(tag.name + (this.shelfTagFilter.includes(tag.id) ? ' ✓' : '')).backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
              .fontColor(this.tagTextColor(tag.color)).backgroundColor(tag.color).onClick((): void => { this.chooseTagFilter(tag.id); });
          }, (tag: BookTag): string => tag.id + ':' + tag.name + ':' + tag.color + ':' + tag.bookCount.toString());
         }.padding({ left: this.homeWide ? 30 : 22, right: this.homeWide ? 30 : 22, bottom: 8 });
       }.width('100%').height(40).scrollable(ScrollDirection.Horizontal).scrollBar(BarState.Off);
      }
      if (this.isLoading) {
        Column({ space: 12 }) {
          LoadingProgress().color(this.themeAccent()).width(38).height(38);
          Text(this.statusText.length > 0 ? this.statusText : '正在整理书架…').fontSize(14).fontColor(this.themeMutedForeground());
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else if (this.books.length === 0) {
        Column({ space: 14 }) {
          Text('读').fontSize(46).fontWeight(FontWeight.Bold).fontColor(this.themeAccent())
            .width(88).height(104).textAlign(TextAlign.Center).padding({ top: 20 })
            .backgroundColor(this.themeAccentSoft()).borderRadius(10).shadow({ radius: 16, color: '#18000000', offsetY: 5 });
          Text('你的下一本书，在这里开始').fontSize(19).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Text('导入 TXT 或 EPUB，离线阅读并自动保存进度。').fontSize(14).fontColor(this.themeMutedForeground());
          Button('选择本地书籍').fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(18)
            .onClick((): void => { this.pickAndImport(); });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center).padding(28);
      } else if (this.shelfEntries.length === 0) {
        Column({ space: 12 }) {
          Text('没有匹配的书籍').fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Text('试试清空搜索词或切换格式、进度筛选。').fontSize(13).fontColor(this.themeMutedForeground());
          Button('清除筛选').fontSize(13).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(16)
            .onClick((): void => { this.shelfQuery = ''; this.shelfTagFilter = []; void this.updateShelf(this.shelfSettings.sort, 'all', 'all', 'all'); });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else {
        List({ space: 12 }) {
          ForEach(this.visibleShelfEntries(), (entry: ShelfEntry) => {
            ListItem() {
              if (entry.books.length > 1) this.shelfFolderCard(entry);
              else this.shelfBookCard(entry.books[0]);
            }.width('100%');
          }, (entry: ShelfEntry): string => this.shelfEntryKey(entry));
        }
        .width('100%').layoutWeight(1).padding({ left: 18, right: 18, bottom: 8 })
        .backgroundColor(this.themeBackground()).divider({ strokeWidth: 0, color: '#00000000', startMargin: 0, endMargin: 0 });
        if (this.shelfEntries.length > 50) {
          Row({ space: 12 }) {
            Button('上一页').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(this.shelfPageIndex > 0)
              .onClick((): void => { this.shelfPageIndex--; });
            Text((this.shelfPageIndex + 1).toString() + ' / ' + Math.ceil(this.shelfEntries.length / 50).toString())
              .fontSize(12).fontColor(this.themeMutedForeground()).layoutWeight(1).textAlign(TextAlign.Center);
            Button('下一页').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled((this.shelfPageIndex + 1) * 50 < this.shelfEntries.length)
              .onClick((): void => { this.shelfPageIndex++; });
          }.width('100%').padding({ left: 22, right: 22, bottom: 10 });
        }
      }
      if (this.importingBooks) {
        Button(this.importCancelRequested ? '当前书籍完成后停止' : '停止后续导入').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground())
          .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).enabled(!this.importCancelRequested)
          .onClick((): void => { this.importCancelRequested = true; });
      }
      if (this.statusText.length > 0 && this.route === 'shelf') {
        Text(this.statusText).fontSize(13).fontColor(this.themeMutedForeground()).padding({ left: 22, right: 22, bottom: 12 });
      }
    }
    .width('100%').layoutWeight(1).backgroundColor(this.themeBackground());
  }

  @Builder
  private detailFact(label: string, value: string) {
    Row({ space: 16 }) {
      Text(label).fontSize(13).fontColor(this.themeMutedForeground()).width(92);
      Text(value).fontSize(14).fontColor(this.themeForeground()).layoutWeight(1);
    }.width('100%').alignItems(VerticalAlign.Top);
  }

  @Builder
  private bookDetailPage() {
    Column() {
      Row({ space: 10 }) {
        Button(this.detailEditing ? '取消编辑' : '‹ 返回').fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
          .enabled(!this.detailBusy && !this.tagPanel).onClick((): void => { this.closeBookDetail(); });
        Text('书籍详情').fontSize(21).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).layoutWeight(1);
        if (!this.detailEditing) Button('编辑').fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
          .enabled(this.detailActionReady()).onClick((): void => { this.editBookDetail(); });
        if (this.detailEditing) Button('保存').fontSize(14).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent())
          .enabled(this.detailActionReady()).onClick((): void => { void this.saveBookDetail(); });
      }.width('100%').padding({ left: 18, right: 18, top: 16, bottom: 14 });
      if (this.detailLoading || this.detailBusy) LoadingProgress().width(30).height(30).color(this.themeForeground());
      if (this.detailError.length > 0) Text(this.detailError).fontSize(13).fontColor(this.themeDanger()).padding(16).width('100%');
      if (this.bookDetails !== null) {
        Scroll() {
          Column({ space: 22 }) {
            Column({ space: 14 }) {
              if (this.detailCoverPixelMap !== null) {
                Image(this.detailCoverPixelMap).width(140).height(196).objectFit(ImageFit.Contain).borderRadius(12)
                  .accessibilityText('《' + this.bookDetails!.book.title + '》封面');
              } else {
                Text('读').fontSize(56).fontWeight(FontWeight.Bold).fontColor('#EFF3E8').width(140).height(196)
                  .textAlign(TextAlign.Center).padding({ top: 50 }).backgroundColor('#54786A').borderRadius(12);
              }
              if (this.detailCoverUnavailable) Text('封面暂时无法显示，可刷新或重新选择图片').fontSize(12).fontColor(this.themeDanger());
              if (this.detailEditing) Button('更换封面').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                .enabled(this.detailActionReady()).onClick((): void => { void this.chooseBookCover(); });
              if (this.detailEditing) {
                TextInput({ placeholder: '书名', text: this.detailTitleDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).maxLength(512).enabled(!this.detailBusy)
                  .onChange((value: string): void => { this.detailTitleDraft = value; });
                TextInput({ placeholder: '作者', text: this.detailAuthorDraft }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).maxLength(512).enabled(!this.detailBusy)
                  .onChange((value: string): void => { this.detailAuthorDraft = value; });
                Text('保存书名和作者后生效。评分、标签和封面会单独保存。').fontSize(12).fontColor(this.themeAccent());
              } else {
                Text(this.bookDetails!.book.title).fontSize(24).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).textAlign(TextAlign.Center).width('100%');
                Text(this.bookDetails!.book.author.length > 0 ? this.bookDetails!.book.author : '未知作者').fontSize(15).fontColor(this.themeMutedForeground()).textAlign(TextAlign.Center).width('100%');
              }
              Rating({ rating: this.detailRatingValue, indicator: false }).stars(5).stepSize(0.5).width(180).height(36)
                .enabled(this.detailActionReady()).accessibilityText('书籍评分，满分5星，可选半星')
                .onChange((value: number): void => { void this.changeBookRating(value); });
              Row({ space: 8 }) {
                Text(this.detailRatingValue.toString() + ' / 5').fontSize(15).fontColor(this.themeAccent());
                Button('清除评分').fontSize(11).fontColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).enabled(this.detailActionReady())
                  .onClick((): void => { void this.changeBookRating(0); });
              }
            }.width('100%').padding(20).backgroundColor(this.themeSurface()).borderRadius(20);
            Column({ space: 12 }) {
              Row() {
                Text('标签').fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).layoutWeight(1);
                if (this.detailEditing) Button('管理本书标签').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                  .enabled(this.detailActionReady()).onClick((): void => { if (this.bookDetails !== null) this.openTagPanel(this.bookDetails.book); });
              }.width('100%');
              if (this.tagsForBook(this.detailBookId).length === 0) Text('暂无标签').fontSize(13).fontColor(this.themeMutedForeground());
              Flex({ wrap: FlexWrap.Wrap }) {
                ForEach(this.tagsForBook(this.detailBookId), (tag: BookTag) => {
                  Text(tag.name).fontSize(13).fontColor(this.tagTextColor(tag.color)).backgroundColor(tag.color).padding(8).borderRadius(12).margin(4);
                }, (tag: BookTag): string => tag.id + ':' + tag.name + ':' + tag.color);
              }.width('100%');
            }.width('100%').alignItems(HorizontalAlign.Start).padding(18).backgroundColor(this.themeSurface()).borderRadius(18);
            Column({ space: 14 }) {
              this.detailFact('格式', this.bookDetails!.book.format.toUpperCase());
              this.detailFact('文件大小', this.formatSize(this.bookDetails!.book.size));
              this.detailFact('导入日期', this.detailDate(this.bookDetails!.book.createdAt));
              this.detailFact('最近阅读', this.detailDate(this.bookDetails!.book.lastReadAt, true));
              this.detailFact('阅读进度', (this.bookDetails!.book.progress * 100).toFixed(1) + '%');
              this.detailFact('累计阅读', this.formatReadingTime(Math.floor(this.bookDetails!.totalDurationMs / 1000)));
              this.detailFact('阅读会话', this.bookDetails!.sessionCount.toString() + ' 次');
              if (this.bookDetails!.book.chapterLabel.length > 0) this.detailFact('当前章节', this.bookDetails!.book.chapterLabel);
            }.width('100%').padding(18).backgroundColor(this.themeSurface()).borderRadius(18);
            Column({ space: 12 }) {
              Text('逐日阅读记录').fontSize(17).fontWeight(FontWeight.Medium).fontColor(this.themeForeground()).width('100%');
              if (this.bookDetails!.dayCount === 0) Text('这本书还没有阅读记录').fontSize(13).fontColor(this.themeMutedForeground());
              ForEach(this.bookDetails!.days, (day: BookReadingDay) => {
                Row({ space: 12 }) {
                  Text(day.date).fontSize(13).fontColor(this.themeMutedForeground()).layoutWeight(1);
                  Text(this.formatReadingTime(Math.floor(day.durationMs / 1000))).fontSize(14).fontColor(this.themeForeground());
                  Text(day.sessionCount.toString() + ' 次').fontSize(11).fontColor(this.themeMutedForeground());
                }.width('100%');
              }, (day: BookReadingDay): string => day.date + ':' + day.durationMs.toString() + ':' + day.sessionCount.toString());
              if (this.bookDetails!.dayCount > 50) {
                Row({ space: 10 }) {
                  Button('较新记录').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.detailLoading && !this.detailBusy && this.bookDetails!.dayOffset > 0)
                    .onClick((): void => { void this.reloadBookDetail(Math.max(0, (this.bookDetails?.dayOffset ?? 0) - 50)); });
                  Text((Math.floor(this.bookDetails!.dayOffset / 50) + 1).toString() + ' / ' + Math.ceil(this.bookDetails!.dayCount / 50).toString()).fontSize(12).layoutWeight(1).textAlign(TextAlign.Center);
                  Button('更早记录').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(!this.detailLoading && !this.detailBusy && this.bookDetails!.dayOffset + 50 < this.bookDetails!.dayCount)
                    .onClick((): void => { void this.reloadBookDetail((this.bookDetails?.dayOffset ?? 0) + 50); });
                }.width('100%');
              }
            }.width('100%').padding(18).backgroundColor(this.themeSurface()).borderRadius(18);
            Row({ space: 12 }) {
              Button('刷新详情').fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).layoutWeight(1)
                .enabled(!this.detailBusy && !this.detailLoading).onClick((): void => { void this.reloadBookDetail(); });
              Button(this.bookDetails!.book.progress > 0 ? '继续阅读' : '开始阅读').fontSize(14).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).layoutWeight(1)
                .enabled(this.detailActionReady() && !this.detailEditing).onClick((): void => { void this.readBookFromDetail(); });
            }.width('100%');
          }.width('100%').padding({ left: 18, right: 18, bottom: 24 });
        }.width('100%').layoutWeight(1).scrollBar(BarState.Auto);
      } else if (!this.detailLoading) {
        Button('重新加载').fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
          .onClick((): void => { void this.reloadBookDetail(); });
      }
    }.width('100%').height('100%').backgroundColor(this.themeBackground());
  }

  @Builder
  private readerPage() {
    Stack({ alignContent: Alignment.TopStart }) {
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
            if (this.route === 'reader' && this.readerError.length === 0) void this.probeReaderStartup(this.activeSessionId);
          })
          .onPageEnd((): void => {
            if (this.route === 'reader' && !this.engineReady && this.readerError.length === 0) void this.probeReaderStartup(this.activeSessionId);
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
            Text(this.readerError).fontSize(14).fontColor(this.themeMutedForeground()).textAlign(TextAlign.Center).padding({ left: 24, right: 24 });
            Button('重试').fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(16)
              .onClick((): void => { this.retryReader(); });
            Button('返回书架').fontColor(this.themeForeground()).backgroundColor(this.themeSurfaceMuted()).borderRadius(16)
              .onClick((): void => { this.closeReader(); });
          }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor(this.themeBackground());
        } else if (this.readerLoading) {
          Column({ space: 12 }) {
            LoadingProgress().color(this.themeAccent()).width(34).height(34);
            Text(this.statusText.length > 0 ? this.statusText : '正在打开书籍…').fontSize(14).fontColor(this.themeMutedForeground());
          }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor(this.themeBackground());
        }
        if (this.panel === 'toc') {
          this.tocPanel();
        } else if (this.panel === 'bookmarks') {
          this.bookmarkPanel();
        } else if (this.panel === 'settings') {
          this.readerSettingsPanel();
          if (this.readerOtherOpen) this.readerOtherSettingsPanel();
          if (this.readerTypographyOpen) this.readerTypographyPanel();
          if (this.readerCustomCssOpen) this.readerCustomCssPanel();
          if (this.readerControlsOpen) this.readerControlsPanel();
        } else if (this.panel === 'search') {
          this.searchPanel();
        } else if (this.panel === 'selection') {
          this.selectionPanel();
        } else if (this.panel === 'notes') {
          this.notesPanel();
          if (this.notesFilterOpen) this.notesFiltersPanel();
        }
      }.width('100%').height('100%').backgroundColor(this.themeBackground());
      if (this.readerToolbarVisible && this.panel.length === 0 && !this.readerLoading && this.readerError.length === 0 && !this.imagePreviewOpen) {
        // A full-height overlay anchors both bars without resizing the Web viewport.
        // Row.align() only aligns a Row's contents, so it cannot anchor a toolbar in Stack.
        Column() {
          Row({ space: 10 }) {
            Button('‹').fontSize(27).fontColor(this.themeForeground()).backgroundColor('#00000000')
              .width(44).height(44).accessibilityText('返回书架')
              .onClick((): void => { this.closeReader(); });
            Column({ space: 3 }) {
              Text(this.activeBook?.title ?? '阅读').fontSize(16).fontWeight(FontWeight.Medium)
                .fontColor(this.themeForeground()).maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
              Text(this.activeBook?.chapterLabel ?? '离线阅读').fontSize(11).fontColor(this.themeMutedForeground())
                .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
            }.alignItems(HorizontalAlign.Start).layoutWeight(1);
            Button('⋯').fontSize(24).fontColor(this.themeForeground()).backgroundColor(this.themeSurfaceMuted())
              .width(44).height(44).borderRadius(14).accessibilityText('搜索、书签和笔记')
              .bindMenu([
                { value: '搜索正文', action: (): void => { this.setReaderPanel('search'); } },
                { value: '书签', action: (): void => { this.setReaderPanel('bookmarks'); } },
                { value: '笔记', action: (): void => { this.setReaderPanel('notes'); } }
              ]);
          }.width('100%').padding({ left: 8, right: 12, top: 12, bottom: 8 })
            .backgroundColor(this.settings.theme === 'dark' ? '#F2232B26' : '#F2FFFEFA');
          Blank().layoutWeight(1).hitTestBehavior(HitTestMode.None);
          Column({ space: 8 }) {
            Row({ space: 8 }) {
              Text(this.readingPercent.toFixed(0) + '%').fontSize(12).fontColor(this.themeMutedForeground()).width(38).textAlign(TextAlign.Center);
              Button('‹').fontSize(20).fontColor(this.themeForeground()).backgroundColor(this.themeSurfaceMuted())
                .width(36).height(36).borderRadius(12).accessibilityText('上一页')
                .onClick((): void => { this.sendCommand({ type: 'prev' }); });
              Slider({ value: this.readingPercent, min: 0, max: 100, step: 1, style: SliderStyle.OutSet })
                .layoutWeight(1).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => {
                  this.readingPercent = value;
                  this.sendCommand({ type: 'fraction', fraction: value / 100 });
                });
              Button('›').fontSize(20).fontColor(this.themeForeground()).backgroundColor(this.themeSurfaceMuted())
                .width(36).height(36).borderRadius(12).accessibilityText('下一页')
                .onClick((): void => { this.sendCommand({ type: 'next' }); });
            }.width('100%');
            Row({ space: 10 }) {
              Button('章节').fontSize(14).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
                .layoutWeight(1).height(40).borderRadius(14).accessibilityText('打开章节目录')
                .onClick((): void => { this.setReaderPanel('toc'); });
              Button('Aa  阅读设置').fontSize(14).fontColor(this.themeForeground()).backgroundColor(this.themeSurfaceMuted())
                .layoutWeight(1).height(40).borderRadius(14).accessibilityText('阅读设置与排版')
                .onClick((): void => { this.setReaderPanel('settings'); });
            }.width('100%');
          }.width('100%').padding({ left: 14, right: 14, top: 8, bottom: 14 })
            .backgroundColor(this.settings.theme === 'dark' ? '#F2232B26' : '#F2FFFEFA');
        }.width('100%').height('100%').zIndex(2).hitTestBehavior(HitTestMode.Transparent);
      }
    }.width('100%').height('100%').backgroundColor(this.themeBackground());
  }

  @Builder
  private searchPanel() {
    Column({ space: 10 }) {
      Row({ space: 8 }) {
        Text('搜索正文').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
        Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
          .onClick((): void => { this.cancelSearch(); this.panel = ''; });
      }.width('100%');
      Row({ space: 8 }) {
        TextInput({ placeholder: '输入关键词', text: this.searchQuery }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted())
          .fontSize(15).backgroundColor(this.themeSurfaceMuted()).borderRadius(12).layoutWeight(1)
          .onChange((value: string): void => { this.searchQuery = value.substring(0, 100); })
          .onSubmit((): void => { void this.startSearch(); });
        Button(this.searchRunning ? '停止' : '搜索').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeOnAccent())
          .backgroundColor(this.themeAccent()).borderRadius(14)
          .onClick((): void => { if (this.searchRunning) this.cancelSearch(); else void this.startSearch(); });
      }.width('100%');
      if (this.searchStatus.length > 0) {
        Text(this.searchStatus).fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
      }
      if (this.searchResults.length === 0 && !this.searchRunning) {
        Column({ space: 8 }) {
          Text(this.searchProgressLabel()).fontSize(15).fontColor(this.themeMutedForeground());
          Text('搜索结果只保存在当前阅读会话，不会上传书籍内容。').fontSize(12).fontColor(this.themeMutedForeground());
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else {
        List({ space: 5 }) {
          ForEach(this.searchPageItems(), (item: ReaderSearchResult) => {
            ListItem() {
              Column({ space: 5 }) {
                Text(item.label || '正文命中').fontSize(13).fontWeight(FontWeight.Medium).fontColor(this.themeForeground())
                  .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                Text(item.excerpt).fontSize(13).fontColor(this.themeMutedForeground()).maxLines(3)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
              }.alignItems(HorizontalAlign.Start).width('100%').padding(12)
                .backgroundColor(this.themeSurfaceMuted()).borderRadius(14)
                .onClick((): void => { void this.jumpToSearch(item); });
            }
          }, (item: ReaderSearchResult, position: number): string => item.cfi + ':' + position.toString());
        }.width('100%').layoutWeight(1).padding({ left: 2, right: 2, bottom: 4 });
        if (this.searchResults.length > 20) {
          Row({ space: 12 }) {
            Button('上一页').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(this.searchPage > 0)
              .onClick((): void => { this.searchPage--; });
            Text((this.searchPage + 1).toString() + ' / ' + Math.ceil(this.searchResults.length / 20).toString())
              .fontSize(12).fontColor(this.themeMutedForeground()).layoutWeight(1).textAlign(TextAlign.Center);
            Button('下一页').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled((this.searchPage + 1) * 20 < this.searchResults.length)
              .onClick((): void => { this.searchPage++; });
          }.width('100%');
        }
      }
    }.width('90%').height('78%').position({ x: '5%', y: '10%' }).padding(16).backgroundColor(this.themeSurface())
      .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private tocPanel() {
    Column() {
      Column() {
        Row() {
          Text('章节目录').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .width(40).height(40).accessibilityText('关闭章节目录')
            .onClick((): void => { this.panel = ''; });
        }.width('100%').padding({ left: 18, right: 10, top: 8, bottom: 4 });
        if ((this.activeBook?.chapterLabel ?? '').length > 0) {
          Text('当前章节 · ' + (this.activeBook?.chapterLabel ?? '')).fontSize(12).fontColor(this.themeAccent())
            .maxLines(2).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
            .padding({ left: 18, right: 18, bottom: 12 });
        }
        if (this.toc.length === 0) {
          Column({ space: 8 }) {
            Text('暂无可用章节').fontSize(15).fontColor(this.themeMutedForeground());
            Text('可继续左右翻页，或使用阅读进度定位。').fontSize(12).fontColor(this.themeMutedForeground())
              .textAlign(TextAlign.Center).padding({ left: 18, right: 18 });
          }.layoutWeight(1).width('100%').justifyContent(FlexAlign.Center);
        } else {
          List({ space: 2 }) {
            ForEach(this.visibleToc(), (item: ReaderTocItem, position: number) => {
              ListItem() {
                Text(item.label).fontSize(14).fontColor(this.themeForeground()).maxLines(2)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%')
                  .padding({ left: 16 + Math.min(item.level, 4) * 12, right: 14, top: 14, bottom: 14 })
                  .onClick((): void => { this.jumpTo(item.href); });
              }
            }, (item: ReaderTocItem, position: number): string => (this.tocPage * 100 + position).toString() + ':' + item.href);
          }.width('100%').layoutWeight(1).divider({ strokeWidth: 1, color: this.themeBorder(), startMargin: 16, endMargin: 16 });
          if (this.toc.length > 100) {
            Row({ space: 12 }) {
              Button('上一页').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled(this.tocPage > 0)
                .onClick((): void => { this.tocPage--; });
              Text((this.tocPage + 1).toString() + ' / ' + Math.ceil(this.toc.length / 100).toString())
                .fontSize(12).fontColor(this.themeMutedForeground()).layoutWeight(1).textAlign(TextAlign.Center);
              Button('下一页').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).enabled((this.tocPage + 1) * 100 < this.toc.length)
                .onClick((): void => { this.tocPage++; });
            }.width('100%').padding(12);
          }
        }
      }.width('90%').height('78%').backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.Center).backgroundColor('#55000000')
      .onClick((): void => {});
  }

  @Builder
  private selectionPanel() {
    if (this.selectedReaderSelection !== null) {
      Column({ space: 10 }) {
        Row() {
          Text(this.annotationListEditing ? '编辑笔记' : this.editingAnnotation === null ? '选中文本' : '批注和想法')
            .fontSize(16).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .accessibilityText('关闭选文菜单').onClick((): void => { this.clearSelectionPanel(); });
        }.width('100%');
        Scroll() {
          Column({ space: 10 }) {
            Text(this.selectedReaderSelection.text).fontSize(13).fontColor(this.themeForeground()).maxLines(4)
              .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
            Row({ space: 10 }) {
              Button(this.selectionCopying ? '复制中…' : '复制').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).layoutWeight(1)
                .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).height(40)
                .enabled(this.selectionActionReady() && !this.selectionCopying)
                .onClick((): void => { void this.copyReaderSelection(); });
              Button('书内搜索').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).layoutWeight(1)
                .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).height(40)
                .enabled(this.selectionActionReady()).onClick((): void => { void this.searchReaderSelection(); });
            }.width('100%');
            Row({ space: 10 }) {
              Button(this.annotationKind === 'highlight' ? '高亮 ✓' : '高亮').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground())
                .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).layoutWeight(1)
                .enabled(this.annotationActionReady()).onClick((): void => { void this.chooseAnnotationKind('highlight'); });
              Button(this.annotationKind === 'underline' ? '下划线 ✓' : '下划线').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground())
                .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).layoutWeight(1)
                .enabled(this.annotationActionReady()).onClick((): void => { void this.chooseAnnotationKind('underline'); });
            }.width('100%');
            Row({ space: 18 }) {
              ForEach(ANNOTATION_COLORS, (color: string) => {
                Button(this.annotationColor === color ? '✓' : '').fontColor(this.themeForeground()).width(32).height(32)
                  .borderRadius(16).backgroundColor(color).border({ width: this.annotationColor === color ? 3 : 1, color: this.themeAccent() })
                  .accessibilityText(this.annotationColorLabel(color) + (this.annotationColor === color ? ' 已选择' : ''))
                  .enabled(this.annotationActionReady()).onClick((): void => { void this.chooseAnnotationColor(color); });
              }, (color: string): string => color);
            }.width('100%').justifyContent(FlexAlign.Center);
            if (this.annotationThoughtOpen) {
              TextArea({ placeholder: '写下你的想法', text: this.annotationNote }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).fontSize(14).height(100)
                .backgroundColor(this.themeSurfaceMuted()).borderRadius(12)
                .onChange((value: string): void => { this.annotationNote = value.substring(0, 10000); });
            }
            if (!this.annotationsReady) Text('批注尚未恢复，请打开笔记页重试后再保存。').fontSize(12).fontColor(this.themeDanger());
          }.width('100%');
        }.width('100%').layoutWeight(1);
        Row({ space: 8 }) {
          if (!this.annotationThoughtOpen) {
            Button('写想法').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(13)
              .layoutWeight(1).enabled(this.annotationActionReady()).onClick((): void => { void this.beginAnnotationThought(); });
          }
          if (this.editingAnnotation !== null) {
            Button('删除').fontSize(12).fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft()).borderRadius(13)
              .layoutWeight(1).enabled(this.annotationActionReady()).onClick((): void => {
                if (this.editingAnnotation !== null) this.requestRemoveAnnotation(this.editingAnnotation);
              });
          }
          if (this.annotationThoughtOpen || this.annotationListEditing) {
            Button(this.notesImporting ? '保存中…' : '保存想法').fontSize(12).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent())
              .borderRadius(13).layoutWeight(1).enabled(this.annotationActionReady())
              .onClick((): void => { void this.saveCurrentSelection(); });
          }
          Button('关闭').fontSize(12).fontColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).borderRadius(13)
            .layoutWeight(1).onClick((): void => { this.clearSelectionPanel(); });
        }.width('100%');
      }.width('92%').height(this.annotationThoughtOpen ? '66%' : '49%').padding(16).backgroundColor(this.themeSurface()).borderRadius(20)
        .shadow({ radius: 24, color: '#30000000', offsetY: 8 }).position({ x: '4%', y: '22%' });
    }
  }

  @Builder
  private notesPanel() {
    Column({ space: 9 }) {
      Row() {
        Text('笔记').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
        Button('导入').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(13)
          .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
          .onClick((): void => { void this.importAnxNotes(); });
        Button('导出').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(13)
          .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
          .onClick((): void => { void this.exportAnxNotes(); });
        Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
          .onClick((): void => { this.notesFilterOpen = false; this.panel = ''; });
      }.width('100%');
      Row({ space: 8 }) {
        Text('按' + (this.notesViewPreferences.sortField === 'cfi' ? '章节' : '创建时间') +
          (this.notesViewPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓'))
          .fontSize(12).fontColor(this.themeMutedForeground()).layoutWeight(1);
        Button('筛选 · ' + this.notesList.length.toString()).backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeAccent())
          .backgroundColor(this.themeAccentSoft()).borderRadius(12).onClick((): void => { this.notesFilterOpen = true; });
      }.width('100%');
      Text(this.annotationsLoading || this.annotationsInitializing ? '正在载入笔记…' :
        '显示 ' + this.notesList.length.toString() + ' 条 · 导出包含整书批注，不受当前筛选影响')
        .fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
      if (this.notesList.length === 0) {
        Column({ space: 8 }) {
          Text(this.annotations.length + this.bookmarks.length === 0 ? '还没有笔记' : '没有符合筛选条件的笔记')
            .fontSize(15).fontColor(this.themeMutedForeground());
          if (this.annotations.length + this.bookmarks.length === 0) {
            Text('在正文中选择文字即可创建高亮或下划线。').fontSize(12).fontColor(this.themeMutedForeground());
          } else {
            Button('重置筛选').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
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
                    .fontSize(11).fontColor(item.kind === 'bookmark' ? this.themeMutedForeground() : item.color).layoutWeight(1);
                  Text((item.progress * 100).toFixed(0) + '%').fontSize(11).fontColor(this.themeMutedForeground());
                }.width('100%');
                Text(item.text || item.chapter || '阅读位置').fontSize(13).fontColor(this.themeForeground()).maxLines(3)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                if (item.note.length > 0) {
                  Text('想法：' + item.note).fontSize(12).fontColor(this.themeMutedForeground()).maxLines(2)
                    .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                }
                Text(item.chapter).fontSize(11).fontColor(this.themeMutedForeground()).maxLines(1)
                  .textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                Text(new Date(item.createdAt).toLocaleString()).fontSize(10).fontColor(this.themeMutedForeground()).width('100%');
                Row({ space: 8 }) {
                  Button('跳转').fontSize(11).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(10)
                    .onClick((): void => { void this.jumpTo(item.location); });
                  if (item.kind !== 'bookmark') {
                    Button('编辑').fontSize(11).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(10)
                      .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
                      .onClick((): void => { this.editNotesItem(item); });
                    Button('删除').fontSize(11).fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft()).borderRadius(10)
                      .enabled(!this.notesImporting && !this.annotationsLoading && !this.annotationsInitializing)
                      .onClick((): void => { this.removeNotesItem(item); });
                  }
                }.width('100%');
              }.width('100%').padding(11).backgroundColor(this.themeSurfaceMuted()).borderRadius(14);
            }
          }, (item: NotesListItem): string => this.notesDataSource.dataKey(item));
        }.width('100%').layoutWeight(1);
      }
    }.width('92%').height('78%').position({ x: '4%', y: '10%' }).padding(16)
      .backgroundColor(this.themeSurface()).borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private notesFilterColorRow(kind: string, label: string, outsideReader: boolean = false) {
    Row({ space: 10 }) {
      Button(label).fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12)
        .layoutWeight(1).onClick((): void => { this.invertNotesType(kind, outsideReader); });
      ForEach(ANNOTATION_COLORS, (color: string) => {
        Button(this.notesColorEnabled(kind, color, outsideReader) ? '✓' : '').backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground())
          .width(27).height(27).borderRadius(14).backgroundColor(color)
          .opacity(this.notesColorEnabled(kind, color, outsideReader) ? 1 : 0.25)
          .border({ width: this.notesColorEnabled(kind, color, outsideReader) ? 2 : 1, color: this.themeAccent() })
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
          Text('笔记筛选').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('重置').fontSize(12).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12)
            .onClick((): void => { this.resetNotesFilters(outsideReader); });
        }.width('100%');
        Scroll() {
          Column({ space: 16 }) {
            Row({ space: 10 }) {
              Text('排序').fontSize(13).fontColor(this.themeMutedForeground());
              Button('时间' + (this.notesViewPreferences.sortField === 'createdTime' ?
                (this.notesViewPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
                .fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).layoutWeight(1)
                .onClick((): void => { void this.chooseNotesSort('createdTime', outsideReader); });
              Button('章节' + (this.notesViewPreferences.sortField === 'cfi' ?
                (this.notesViewPreferences.sortDirection === 'asc' ? ' ↑' : ' ↓') : ''))
                .fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12).layoutWeight(1)
                .onClick((): void => { void this.chooseNotesSort('cfi', outsideReader); });
            }.width('100%');
            this.notesFilterColorRow('highlight', '高亮', outsideReader);
            this.notesFilterColorRow('underline', '下划线', outsideReader);
            Row() {
              Text('显示书签').fontSize(14).fontColor(this.themeForeground()).layoutWeight(1);
              Toggle({ type: ToggleType.Switch, isOn: (outsideReader ? this.libraryNotesFilters.showBookmarks : this.notesFilters.showBookmarks) }).selectedColor(this.themeAccent())
                .onChange((value: boolean): void => { this.showNotesBookmarks(value, outsideReader); });
            }.width('100%');
            Text('点击类型可反选整行颜色，筛选立即生效。').fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
          }.width('100%').padding({ top: 8, bottom: 12 });
        }.width('100%').layoutWeight(1);
        Button('查看 ' + (outsideReader ? this.libraryNotesList.length : this.notesList.length).toString() + ' 条笔记').backgroundColor(this.themeSurfaceMuted()).fontSize(14).fontColor(this.themeOnAccent())
          .backgroundColor(this.themeAccent()).borderRadius(16).width('100%')
          .onClick((): void => { if (outsideReader) this.libraryNotesFilterOpen = false;
            else this.notesFilterOpen = false; });
      }.padding(18).width('94%').height('76%').backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%').justifyContent(FlexAlign.End).padding({ bottom: 10 })
      .backgroundColor('#55000000').onClick((): void => {});
  }
  @Builder
  private bookmarkPanel() {
    Column() {
      Row() {
        Text('书签').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
        Button('＋ 添加当前页').fontSize(12).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent())
          .borderRadius(14).onClick((): void => { this.toggleBookmark(); });
        Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
          .onClick((): void => { this.panel = ''; });
      }.width('100%').padding({ left: 18, right: 12, top: 12, bottom: 8 });
      if (this.bookmarks.length === 0) {
        Column() {
          Text('还没有书签').fontSize(15).fontColor(this.themeMutedForeground());
          Text('阅读到喜欢的段落时，添加书签。').fontSize(12).fontColor(this.themeMutedForeground()).margin({ top: 7 });
        }.width('100%').layoutWeight(1).justifyContent(FlexAlign.Center);
      } else {
        List({ space: 5 }) {
          ForEach(this.bookmarks, (bookmark: Bookmark) => {
            ListItem() {
              Row({ space: 8 }) {
                Column({ space: 5 }) {
                  Text(bookmark.label || '阅读位置').fontSize(14).fontWeight(FontWeight.Medium).fontColor(this.themeForeground())
                    .maxLines(1).textOverflow({ overflow: TextOverflow.Ellipsis }).width('100%');
                  Text(bookmark.excerpt || Math.round(bookmark.progress * 100).toString() + '%')
                    .fontSize(12).fontColor(this.themeMutedForeground()).maxLines(2).width('100%');
                }.alignItems(HorizontalAlign.Start).layoutWeight(1)
                  .onClick((): void => { this.jumpToBookmark(bookmark); });
                Button('删除').fontSize(11).fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft())
                  .borderRadius(12).onClick((): void => { this.removeBookmark(bookmark); });
              }.padding(12).backgroundColor(this.themeSurfaceMuted()).borderRadius(14).width('100%');
            }
          }, (bookmark: Bookmark): string => bookmark.id);
        }.width('100%').layoutWeight(1).padding({ left: 12, right: 12, bottom: 12 });
      }
    }.width('90%').height('72%').position({ x: '5%', y: '12%' }).backgroundColor(this.themeSurface())
      .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
  }

  @Builder
  private readerSettingsPanel() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width('100%').height('100%').backgroundColor('#55000000')
        .onClick((): void => { this.panel = ''; });
      Column({ space: 14 }) {
      Row() {
        Text('阅读设置').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
        Button('⚙').fontSize(20).fontColor(this.themeAccent()).backgroundColor('#00000000').accessibilityText('其他')
          .onClick((): void => { this.openReaderOtherSettings(); });
        Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
          .onClick((): void => { this.panel = ''; });
      }.width('100%');
      Scroll() {
        Column({ space: 14 }) {
      Text('字号 · ' + this.settings.fontSize.toString()).fontSize(13).fontColor(this.themeMutedForeground());
      Row({ space: 16 }) {
        Button('−').fontSize(20).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14)
          .layoutWeight(1).enabled(!this.readerTypography().useBookStyles).onClick((): void => { this.changeFont(-1); });
        Text('Aa').fontSize(this.settings.fontSize).fontColor(this.themeForeground()).width(90).textAlign(TextAlign.Center);
        Button('＋').fontSize(20).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14)
          .layoutWeight(1).enabled(!this.readerTypography().useBookStyles).onClick((): void => { this.changeFont(1); });
      }.width('100%');
      Row({ space: 10 }) {
        Button(this.settings.theme === 'paper' ? '纸白 ✓' : '纸白').fontSize(12).fontColor('#3F5549').backgroundColor('#F2F1E8')
          .borderRadius(14).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'paper', flow: this.settings.flow }); });
        Button(this.settings.theme === 'sepia' ? '暖黄 ✓' : '暖黄').fontSize(12).fontColor('#584838').backgroundColor('#EFE4CF')
          .borderRadius(14).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'sepia', flow: this.settings.flow }); });
        Button(this.settings.theme === 'dark' ? '夜间 ✓' : '夜间').fontSize(12).fontColor('#E4E9E2').backgroundColor('#26332D')
          .borderRadius(14).layoutWeight(1).onClick((): void => { this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: this.settings.lineHeight, theme: 'dark', flow: this.settings.flow }); });
      }.width('100%');
      Text('行距 · ' + this.settings.lineHeight.toFixed(1) + ' 倍').fontSize(13).fontColor(this.themeMutedForeground());
      Slider({ value: this.settings.lineHeight, min: 1.2, max: 2.4, step: 0.1, style: SliderStyle.OutSet })
        .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
        .onChange((value: number): void => {
          this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: Math.round(value * 10) / 10, theme: this.settings.theme, flow: this.settings.flow });
        });
      Button(this.settings.flow === 'paginated' ? '当前：分页翻页' : '当前：连续滚动')
        .fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeSurfaceMuted()).borderRadius(14)
        .width('100%').onClick((): void => { this.toggleFlow(); });
      Button('字体与深度排版')
        .fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeSurfaceMuted()).borderRadius(14)
        .width('100%').onClick((): void => { this.openReaderTypography(); });
      Button('添加当前页书签').fontSize(13).fontColor(this.themeOnAccent()).backgroundColor(this.themeAccent()).borderRadius(16)
        .width('100%').onClick((): void => { this.toggleBookmark(); });
      Divider().color(this.themeBorder()).margin({ top: 4, bottom: 4 });
      this.readerEffectsContent();
        }.width('100%').padding({ left: 2, right: 2, bottom: 6 });
      }.width('100%').layoutWeight(1).scrollBar(BarState.Auto);
      }.width('92%').height('82%').constraintSize({ maxWidth: 560 }).padding(20).backgroundColor(this.themeSurface())
        .borderRadius(22).shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%');
  }

  @Builder
  private readerCustomCssPanel() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width('100%').height('100%').backgroundColor('#55000000')
        .onClick((): void => { this.closeReaderCustomCss(); });
      Column({ space: 12 }) {
        Row() {
          Text('自定义 CSS').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .accessibilityText('关闭自定义 CSS，放弃未保存编辑').onClick((): void => { this.closeReaderCustomCss(); });
        }.width('100%');
        Row() {
          Text('启用自定义样式').fontSize(14).fontColor(this.themeForeground()).layoutWeight(1);
          Toggle({ type: ToggleType.Switch, isOn: this.readerCustomCssEnabled }).selectedColor(this.themeAccent())
            .enabled(!this.readerCustomCssSaving).onChange((enabled: boolean): void => {
              this.readerCustomCssEnabled = enabled;
              this.readerCustomCssMessage = '';
            });
        }.width('100%');
        Text('保存后作用于所有书籍正文；停用会保留文本。样式按 CSS 优先级覆盖排版，不支持加载外部资源。')
          .fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
        TextArea({ placeholder: 'p {\n  color: red !important;\n}', text: this.readerCustomCssText }).fontColor(this.themeForeground()).placeholderColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted())
          .fontFamily('monospace').fontSize(14).layoutWeight(1).width('100%')
          .fontColor(this.themeForeground()).backgroundColor(this.themeSurfaceMuted())
          .maxLength(MAX_CUSTOM_CSS_LENGTH).enabled(!this.readerCustomCssSaving)
          .onChange((text: string): void => { this.editReaderCustomCss(text); });
        Text(this.readerCustomCssText.length.toString() + ' / 32768 字符 · 无效 CSS 由阅读器忽略')
          .fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
        if (this.readerCustomCssMessage.length > 0) {
          Text(this.readerCustomCssMessage).fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
        }
        Row({ space: 8 }) {
          Button('恢复示例').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).layoutWeight(1).enabled(!this.readerCustomCssSaving)
            .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => {
              this.editReaderCustomCss('p {\n  color: red !important;\n}\n');
            });
          Button('清空').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).layoutWeight(1).enabled(!this.readerCustomCssSaving)
            .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).onClick((): void => { this.editReaderCustomCss(''); });
          Button(this.readerCustomCssSaving ? '保存中…' : '保存并应用').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).layoutWeight(1)
            .enabled(!this.readerCustomCssSaving).fontColor(this.settings.theme === 'dark' ? '#18211D' : this.themeOnAccent()).backgroundColor(this.themeAccent())
            .onClick((): void => { void this.saveReaderCustomCss(); });
        }.width('100%');
      }.width('92%').height('82%').padding(18).backgroundColor(this.themeSurface()).borderRadius(22);
    }.width('100%').height('100%');
  }

  @Builder
  private readerControlsPanel() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width('100%').height('100%').backgroundColor('#55000000')
        .onClick((): void => { this.closeReaderControls(); });
      Column({ space: 14 }) {
        Row() {
          Text('点击与键盘').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .accessibilityText('关闭点击与键盘设置').onClick((): void => { this.closeReaderControls(); });
        }.width('100%');
        Scroll() {
          Column({ space: 14 }) {
            Text('正文分为九区，点击下方格子依次切换操作。修改后保存生效。')
              .fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
            Column({ space: 7 }) {
              ForEach([0, 1, 2], (row: number) => {
                Row({ space: 7 }) {
                  ForEach([0, 1, 2], (column: number) => {
                    Button(this.readerTapLabel(this.readerControlsDraft.tapZones[row * 3 + column])).backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground())
                      .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12)
                      .layoutWeight(1).height(64).enabled(!this.readerControlsSaving)
                      .accessibilityText('第' + (row + 1).toString() + '行第' + (column + 1).toString() + '列，' +
                        this.readerTapLabel(this.readerControlsDraft.tapZones[row * 3 + column]) + '，点击切换')
                      .onClick((): void => { this.cycleReaderTapZone(row * 3 + column); });
                  }, (column: number): string => column.toString());
                }.width('100%');
              }, (row: number): string => row.toString());
            }.width('100%');
            Text('快速预设').fontSize(13).fontColor(this.themeForeground()).width('100%');
            Row({ space: 6 }) {
              ForEach([0, 1, 2, 3, 4], (index: number) => {
                Button((index + 1).toString()).backgroundColor(this.themeSurfaceMuted()).fontSize(13).fontColor(this.themeForeground()).layoutWeight(1).height(38)
                  .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(10)
                  .enabled(!this.readerControlsSaving).accessibilityText('应用点击预设' + (index + 1).toString())
                  .onClick((): void => { this.chooseReaderControlsPreset(index); });
              }, (index: number): string => index.toString());
            }.width('100%');
            Row({ space: 8 }) {
              Column({ space: 4 }) {
                Text('键盘翻页').fontSize(14).fontColor(this.themeForeground());
                Text('方向键、Page Up / Down、空格；编辑输入时不响应')
                  .fontSize(11).fontColor(this.themeMutedForeground());
              }.layoutWeight(1).alignItems(HorizontalAlign.Start);
              Toggle({ type: ToggleType.Switch, isOn: this.readerControlsDraft.keyboardEnabled }).selectedColor(this.themeAccent())
                .enabled(!this.readerControlsSaving).onChange((enabled: boolean): void => {
                  this.readerControlsDraft = { tapZones: this.readerControlsDraft.tapZones.slice(), keyboardEnabled: enabled };
                  this.readerControlsMessage = '';
                });
            }.width('100%');
            Text('至少保留一个菜单或设置区；关闭或返回会取消未保存的修改。')
              .fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
            if (this.readerControlsMessage.length > 0) {
              Text(this.readerControlsMessage).fontSize(12).fontColor(this.themeMutedForeground()).width('100%');
            }
          }.width('100%');
        }.width('100%').layoutWeight(1);
        Row({ space: 8 }) {
          Button('恢复默认').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).layoutWeight(1).height(42).enabled(!this.readerControlsSaving)
            .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12)
            .onClick((): void => { this.resetReaderControls(); });
          Button(this.readerControlsSaving ? '保存中…' : '保存并应用').backgroundColor(this.themeSurfaceMuted()).fontSize(12).fontColor(this.themeForeground()).layoutWeight(1).height(42)
            .enabled(!this.readerControlsSaving).fontColor(this.settings.theme === 'dark' ? '#19281F' : this.themeOnAccent())
            .backgroundColor(this.themeAccent()).borderRadius(12).onClick((): void => { void this.saveReaderControls(); });
        }.width('100%');
      }.width('92%').height('82%').padding(18).backgroundColor(this.themeSurface()).borderRadius(22);
    }.width('100%').height('100%');
  }

  @Builder
  private readerTypographyPanel() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width('100%').height('100%').backgroundColor('#55000000')
        .onClick((): void => { this.closeReaderTypography(); });
      Column({ space: 10 }) {
        Row() {
          Text('字体与深度排版').fontSize(19).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .accessibilityText('关闭字体与深度排版').onClick((): void => { this.closeReaderTypography(); });
        }.width('100%');
        Scroll() {
          Column({ space: 14 }) {
            Button('点击与键盘').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft())
              .width('100%').height(42).borderRadius(14).onClick((): void => { this.openReaderControls(); });
            Button('自定义 CSS').fontSize(13).fontColor(this.themeAccent()).backgroundColor(this.themeSurfaceMuted())
              .width('100%').borderRadius(14).onClick((): void => { this.openReaderCustomCss(); });
            Row() {
              Column({ space: 3 }) {
                Text('尊重书籍原始排版').fontSize(14).fontColor(this.themeForeground());
                Text('开启后使用书内字号、行距、缩进和字重').fontSize(11).fontColor(this.themeMutedForeground());
              }.layoutWeight(1).alignItems(HorizontalAlign.Start);
              Toggle({ type: ToggleType.Switch, isOn: this.readerTypography().useBookStyles }).selectedColor(this.themeAccent())
                .onChange((enabled: boolean): void => { void this.patchReaderTypography({ useBookStyles: enabled }); });
            }.width('100%');

            Column({ space: 7 }) {
              Text('字体').fontSize(14).fontColor(this.themeForeground());
              Row({ space: 6 }) {
                Button(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'book' ? '书内 ✓' : '书内').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'book' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderFontFamily('book'); });
                Button(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'system' ? '系统 ✓' : '系统').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'system' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderFontFamily('system'); });
                Button(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'serif' ? '衬线 ✓' : '衬线').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'serif' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderFontFamily('serif'); });
                Button(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'sans-serif' ? '无衬线 ✓' : '无衬线').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().customFontId.length === 0 && this.readerTypography().fontFamily === 'sans-serif' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderFontFamily('sans-serif'); });
              }.width('100%');
              Text('已导入字体会覆盖书内字体；选择通用字体会清除当前自定义字体。').fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
              Row({ space: 8 }) {
                Text('本地字体').fontSize(13).fontColor(this.themeMutedForeground()).layoutWeight(1);
                Button(this.readerFontImporting ? '处理中…' : '＋ 导入 TTF / OTF').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground())
                  .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(12)
                  .enabled(this.readerFontLibraryReady && !this.readerFontImporting)
                  .onClick((): void => { void this.importReaderFont(); });
              }.width('100%');
              Text('单个字体上限 ' + (READER_FONT_MAX_BYTES / 1048576).toString() + ' MiB · 字体库 ' +
                (READER_FONT_LIBRARY_MAX_BYTES / 1048576).toString() + ' MiB · 最多 ' + READER_FONT_MAX_COUNT.toString() + ' 项')
                .fontSize(11).fontColor(this.themeMutedForeground()).width('100%');
              if (!this.readerFontLibraryReady) {
                Text('本地字体库暂不可用。').fontSize(11).fontColor(this.themeDanger());
              } else if (this.readerFonts.length === 0) {
                Text('尚未导入字体文件。').fontSize(11).fontColor(this.themeMutedForeground());
              }
              ForEach(this.readerFonts, (asset: ReaderFontAsset): void => {
                Row({ space: 7 }) {
                  Button((this.readerTypography().customFontId === asset.id ? '✓ ' : '') + asset.name + '.' + asset.extension)
                    .fontSize(11).fontColor(this.themeForeground())
                    .backgroundColor(this.readerTypography().customFontId === asset.id ? this.themeAccentSoft() : this.themeSurfaceMuted())
                    .borderRadius(12).layoutWeight(1).labelStyle({ maxLines: 1 })
                    .enabled(!this.readerFontImporting)
                    .onClick((): void => { this.selectReaderCustomFont(asset); });
                  if (this.readerFontPendingDeleteId === asset.id) {
                    Button('确认').fontSize(10).fontColor(this.themeOnAccent()).backgroundColor(this.themeDanger()).borderRadius(10)
                      .enabled(!this.readerFontImporting).onClick((): void => { void this.removeReaderFont(asset); });
                    Button('取消').fontSize(10).fontColor(this.themeMutedForeground()).backgroundColor(this.themeSurfaceMuted()).borderRadius(10)
                      .enabled(!this.readerFontImporting).onClick((): void => { this.readerFontPendingDeleteId = ''; });
                  } else {
                    Button('删除').fontSize(10).fontColor(this.themeDanger()).backgroundColor(this.themeDangerSoft()).borderRadius(10)
                      .enabled(!this.readerFontImporting).onClick((): void => { this.readerFontPendingDeleteId = asset.id; });
                  }
                }.width('100%');
              }, (asset: ReaderFontAsset): string => asset.id);
              if (this.readerFontErrorId === this.readerTypography().customFontId && this.readerFontErrorText.length > 0) {
                Text('字体未能载入，已使用通用字体：' + this.readerFontErrorText + '。可重新选择或删除此项。')
                  .fontSize(11).fontColor(this.themeDanger()).width('100%');
              }
              Text('字体文件保存在本机私有目录；暂不提供在线字体下载。').fontSize(10).fontColor(this.themeMutedForeground()).width('100%');
            }.width('100%').alignItems(HorizontalAlign.Start);

            Column({ space: 4 }) {
              Text('段间距 · ' + this.readerTypography().paragraphSpacing.toFixed(1) + ' em').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().paragraphSpacing, min: 0, max: 5, step: 0.1, style: SliderStyle.OutSet })
                .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ paragraphSpacing: Math.round(value * 10) / 10 }); });
            }.width('100%');

            Column({ space: 4 }) {
              Text('段首缩进 · ' + this.readerTypography().indent.toFixed(1) + ' em').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().indent, min: -0.5, max: 8, step: 0.5, style: SliderStyle.OutSet })
                .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ indent: Math.round(value * 2) / 2 }); });
              Text('负值表示不覆盖书内缩进。').fontSize(11).fontColor(this.themeMutedForeground());
            }.width('100%');

            Column({ space: 4 }) {
              Text('字间距 · ' + this.readerTypography().letterSpacing.toFixed(1) + ' px').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().letterSpacing, min: -3, max: 7, step: 0.5, style: SliderStyle.OutSet })
                .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ letterSpacing: Math.round(value * 2) / 2 }); });
            }.width('100%');

            Column({ space: 4 }) {
              Text('词间距 · ' + this.readerTypography().wordSpacing.toFixed(1) + ' px').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().wordSpacing, min: -3, max: 7, step: 0.5, style: SliderStyle.OutSet })
                .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ wordSpacing: Math.round(value * 2) / 2 }); });
            }.width('100%');

            Column({ space: 4 }) {
              Text('字重 · ' + this.readerTypography().fontWeight.toString()).fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().fontWeight, min: 100, max: 900, step: 100, style: SliderStyle.OutSet })
                .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ fontWeight: Math.round(value / 100) * 100 }); });
            }.width('100%');

            Column({ space: 4 }) {
              Text('标题字号 · ' + this.readerTypography().headingScale.toFixed(1) + ' 倍').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().headingScale, min: 0.5, max: 2, step: 0.1, style: SliderStyle.OutSet })
                .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ headingScale: Math.round(value * 10) / 10 }); });
            }.width('100%');

            Column({ space: 7 }) {
              Text('段落对齐').fontSize(14).fontColor(this.themeForeground());
              Row({ space: 5 }) {
                Button(this.readerTypography().textAlign === 'auto' ? '自动 ✓' : '自动').backgroundColor(this.themeSurfaceMuted()).fontSize(10).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().textAlign === 'auto' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderTextAlign('auto'); });
                Button(this.readerTypography().textAlign === 'left' ? '左对齐 ✓' : '左对齐').backgroundColor(this.themeSurfaceMuted()).fontSize(10).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().textAlign === 'left' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderTextAlign('left'); });
                Button(this.readerTypography().textAlign === 'center' ? '居中 ✓' : '居中').backgroundColor(this.themeSurfaceMuted()).fontSize(10).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().textAlign === 'center' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderTextAlign('center'); });
                Button(this.readerTypography().textAlign === 'right' ? '右对齐 ✓' : '右对齐').backgroundColor(this.themeSurfaceMuted()).fontSize(10).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().textAlign === 'right' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderTextAlign('right'); });
                Button(this.readerTypography().textAlign === 'justify' ? '两端 ✓' : '两端').backgroundColor(this.themeSurfaceMuted()).fontSize(10).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().textAlign === 'justify' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderTextAlign('justify'); });
              }.width('100%');
            }.width('100%').alignItems(HorizontalAlign.Start);

            Column({ space: 7 }) {
              Text('文字方向').fontSize(14).fontColor(this.themeForeground());
              Row({ space: 6 }) {
                Button(this.readerTypography().writingMode === 'auto' ? '跟随书籍 ✓' : '跟随书籍').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().writingMode === 'auto' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderWritingMode('auto'); });
                Button(this.readerTypography().writingMode === 'horizontal-tb' ? '横排 ✓' : '横排').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().writingMode === 'horizontal-tb' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderWritingMode('horizontal-tb'); });
                Button(this.readerTypography().writingMode === 'vertical-rl' ? '竖排 ✓' : '竖排').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().writingMode === 'vertical-rl' ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { this.selectReaderWritingMode('vertical-rl'); });
              }.width('100%');
            }.width('100%').alignItems(HorizontalAlign.Start);

            Column({ space: 4 }) {
              Text('左右留白 · ' + this.readerTypography().sideMargin.toFixed(1) + '%').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().sideMargin, min: 0, max: 20, step: 0.5, style: SliderStyle.OutSet })
                .blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ sideMargin: Math.round(value * 2) / 2 }); });
            }.width('100%');

            Column({ space: 4 }) {
              Text('上留白 · ' + this.readerTypography().topMargin.toFixed(0) + ' px').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().topMargin, min: 0, max: 200, step: 4, style: SliderStyle.OutSet })
                .blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ topMargin: Math.round(value) }); });
              Text('下留白 · ' + this.readerTypography().bottomMargin.toFixed(0) + ' px').fontSize(13).fontColor(this.themeMutedForeground());
              Slider({ value: this.readerTypography().bottomMargin, min: 0, max: 200, step: 4, style: SliderStyle.OutSet })
                .blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                .onChange((value: number): void => { void this.patchReaderTypography({ bottomMargin: Math.round(value) }); });
            }.width('100%');

            Column({ space: 7 }) {
              Text('每屏分栏').fontSize(14).fontColor(this.themeForeground());
              Row({ space: 6 }) {
                Button(this.readerTypography().maxColumnCount === 0 ? '自动 ✓' : '自动').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().maxColumnCount === 0 ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { void this.patchReaderTypography({ maxColumnCount: 0 }); });
                Button(this.readerTypography().maxColumnCount === 1 ? '单栏 ✓' : '单栏').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().maxColumnCount === 1 ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { void this.patchReaderTypography({ maxColumnCount: 1 }); });
                Button(this.readerTypography().maxColumnCount === 2 ? '双栏 ✓' : '双栏').backgroundColor(this.themeSurfaceMuted()).fontSize(11).fontColor(this.themeForeground()).layoutWeight(1)
                  .backgroundColor(this.readerTypography().maxColumnCount === 2 ? this.themeAccentSoft() : this.themeSurfaceMuted())
                  .onClick((): void => { void this.patchReaderTypography({ maxColumnCount: 2 }); });
              }.width('100%');
            }.width('100%').alignItems(HorizontalAlign.Start);

            if (this.readerTypography().maxColumnCount === 0) {
              Column({ space: 4 }) {
                Text('自动分栏宽度 · ' + this.readerTypography().columnThreshold.toFixed(0) + ' px').fontSize(13).fontColor(this.themeMutedForeground());
                Slider({ value: this.readerTypography().columnThreshold, min: 400, max: 1200, step: 20, style: SliderStyle.OutSet })
                  .blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
                  .onChange((value: number): void => { void this.patchReaderTypography({ columnThreshold: Math.round(value) }); });
              }.width('100%');
            }

            Text('负数缩进保留书内值。页边距单位为 px，左右留白为百分比。').fontSize(11).lineHeight(18).fontColor(this.themeMutedForeground()).width('100%');
          }.width('100%').alignItems(HorizontalAlign.Start).padding(4);
        }.width('100%').layoutWeight(1);
      }.width('92%').height('82%').padding(18).backgroundColor(this.themeSurface()).borderRadius(22)
        .shadow({ radius: 28, color: '#30000000', offsetY: 8 });
    }.width('100%').height('100%');
  }

  @Builder
  private annotationOtherSettingsContent() {
    Column({ space: 12 }) {
      Row({ space: 12 }) {
        Text('选中即标注').fontSize(16).fontColor(this.themeForeground()).layoutWeight(1);
        Toggle({ type: ToggleType.Switch, isOn: this.annotationPreferences.autoMarkSelection }).selectedColor(this.themeAccent())
          .onChange((enabled: boolean): void => { void this.setAutoMarkSelection(enabled); });
      }.width('100%');
      Text('开启后选择一段文本直接按上次的样式划线').fontSize(13).lineHeight(22).fontColor(this.themeMutedForeground()).width('100%');
    }.width('100%').alignItems(HorizontalAlign.Start);
  }

  @Builder
  private readerOtherSettingsPanel() {
    Stack({ alignContent: Alignment.Center }) {
      Column().width('100%').height('100%').backgroundColor('#55000000')
        .onClick((): void => { this.readerOtherOpen = false; });
      Column({ space: 16 }) {
        Row() {
          Text('其他').fontSize(20).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
          Button('×').fontSize(22).fontColor(this.themeMutedForeground()).backgroundColor('#00000000')
            .accessibilityText('关闭其他设置').onClick((): void => { this.readerOtherOpen = false; });
        }.width('100%');
        Scroll() { this.annotationOtherSettingsContent(); }.width('100%').layoutWeight(1);
      }.width('92%').height('54%').padding(20).backgroundColor(this.themeSurface()).borderRadius(22)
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
          Button('‹').fontSize(27).fontColor(this.themeForeground()).backgroundColor('#00000000')
            .onClick((): void => { this.backAnnotationSettings(); });
          Text(this.settingsSection === 'more' ? '更多设置' : this.settingsSection === 'reading' ? '阅读' : '其他')
            .fontSize(24).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).layoutWeight(1);
        }.width('100%');
        Scroll() {
          Column({ space: 18 }) {
            if (this.settingsSection === 'more') {
              Button('阅读').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14).width('100%')
                .onClick((): void => { this.openAnnotationSettings('reading'); });
            } else if (this.settingsSection === 'reading') {
              Button('其他').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14).width('100%')
                .onClick((): void => { this.openAnnotationSettings('other'); });
            } else {
              this.annotationOtherSettingsContent();
            }
          }.width('100%').padding(20).backgroundColor(this.themeSurface()).borderRadius(20);
        }.width('100%').layoutWeight(1);
      }.width('100%').layoutWeight(1).padding(18).backgroundColor(this.themeSurfaceMuted());
    }
  }

  @Builder
  private baseSettingsPage() {
    Column() {
      Row() {
        Button('‹').fontSize(27).fontColor(this.themeForeground()).backgroundColor('#00000000')
          .onClick((): void => { this.route = 'shelf'; });
        Text('设置').fontSize(24).fontWeight(FontWeight.Bold).fontColor(this.themeForeground()).margin({ left: 10 });
      }.width('100%').padding({ left: 12, top: 22, bottom: 18 });
      Scroll() {
      Column({ space: 20 }) {
        this.readerEffectsContent();
        Divider().color(this.themeBorder());
        Column({ space: 12 }) {
          Text('外观与导航').fontSize(18).fontWeight(FontWeight.Bold).fontColor(this.themeForeground());
          Row() {
            Text('显示统计入口').fontSize(14).fontColor(this.themeForeground()).layoutWeight(1);
            Toggle({ type: ToggleType.Switch, isOn: this.homeNavigation.showStatistics }).selectedColor(this.themeAccent())
              .enabled(!this.navigationSaving).onChange((value: boolean): void => { void this.updateHomeNavigation(value, this.homeNavigation.showNotes); });
          }.width('100%');
          Row() {
            Text('显示笔记入口').fontSize(14).fontColor(this.themeForeground()).layoutWeight(1);
            Toggle({ type: ToggleType.Switch, isOn: this.homeNavigation.showNotes }).selectedColor(this.themeAccent())
              .enabled(!this.navigationSaving).onChange((value: boolean): void => { void this.updateHomeNavigation(this.homeNavigation.showStatistics, value); });
          }.width('100%');
          if (this.homeNavigation.showStatistics) {
            Button('打开阅读统计').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).width('100%')
              .onClick((): void => { void this.openStatistics(); });
          }
          Text('阅读概览').fontSize(18).fontWeight(FontWeight.Bold).fontColor(this.themeForeground());
          Row({ space: 16 }) {
            Column({ space: 5 }) {
              Text('今日阅读').fontSize(12).fontColor(this.themeMutedForeground());
              Text(this.formatReadingTime(this.readingStats.todaySeconds)).fontSize(17).fontWeight(FontWeight.Medium)
                .fontColor(this.themeAccent());
            }.layoutWeight(1).alignItems(HorizontalAlign.Start);
            Column({ space: 5 }) {
              Text('累计阅读').fontSize(12).fontColor(this.themeMutedForeground());
              Text(this.formatReadingTime(this.readingStats.totalSeconds)).fontSize(17).fontWeight(FontWeight.Medium)
                .fontColor(this.themeAccent());
            }.layoutWeight(1).alignItems(HorizontalAlign.Start);
          }.width('100%');
          Text('已记录 ' + this.readingStats.sessionCount.toString() + ' 次阅读').fontSize(12).fontColor(this.themeMutedForeground());
          Text('最近七天').fontSize(14).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          ForEach(this.readingStats.days, (day: ReadingDay) => {
            Row() {
              Text(day.date.substring(5).replace('-', '/')).fontSize(12).fontColor(this.themeMutedForeground());
              Blank();
              Text(this.formatReadingTime(day.seconds)).fontSize(12).fontColor(this.themeForeground());
            }.width('100%');
          }, (day: ReadingDay): string => day.date);
          Text('仅记录本机前台已打开正文的时间；切到后台或加载失败时暂停。').fontSize(12)
            .lineHeight(20).fontColor(this.themeMutedForeground()).width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 12 }) {
          Text('字号').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Row({ space: 14 }) {
            Button('－').fontSize(18).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14)
              .enabled(!this.readerTypography().useBookStyles).onClick((): void => { this.changeFont(-1); });
            Text(this.settings.fontSize.toString() + ' pt').fontSize(17).fontColor(this.themeForeground()).width(76).textAlign(TextAlign.Center);
            Button('＋').fontSize(18).fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14)
              .enabled(!this.readerTypography().useBookStyles).onClick((): void => { this.changeFont(1); });
            Blank();
            Text('Aa').fontSize(this.settings.fontSize).fontColor(this.themeForeground());
          }.width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 12 }) {
          Text('行距').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Slider({ value: this.settings.lineHeight, min: 1.2, max: 2.4, step: 0.1, style: SliderStyle.OutSet })
            .enabled(!this.readerTypography().useBookStyles).blockColor(this.themeAccent()).trackColor(this.themeBorder()).selectedColor(this.themeAccent())
            .onChange((value: number): void => {
              this.updateSettings({ fontSize: this.settings.fontSize, lineHeight: Math.round(value * 10) / 10, theme: this.settings.theme, flow: this.settings.flow });
            });
          Text(this.settings.lineHeight.toFixed(1) + ' 倍').fontSize(12).fontColor(this.themeMutedForeground());
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 12 }) {
          Text('主题').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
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
          Text('翻页方式').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Button(this.settings.flow === 'paginated' ? '分页翻页  ·  切换为连续滚动' : '连续滚动  ·  切换为分页翻页')
            .fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(16)
            .width('100%').onClick((): void => { this.toggleFlow(); });
        }.alignItems(HorizontalAlign.Start).width('100%');
        Column({ space: 8 }) {
          Button('更多设置').fontColor(this.themeAccent()).backgroundColor(this.themeAccentSoft()).borderRadius(14).width('100%')
            .onClick((): void => { this.openAnnotationSettings('more'); });
          Text('本机离线存储').fontSize(16).fontWeight(FontWeight.Medium).fontColor(this.themeForeground());
          Text('导入的原书、阅读进度、目录和书签都保存在应用私有目录及本地数据库中。').fontSize(13)
            .lineHeight(22).fontColor(this.themeMutedForeground()).width('100%');
        }.alignItems(HorizontalAlign.Start).width('100%');
      }
      .padding(22).width('100%').alignItems(HorizontalAlign.Start).backgroundColor(this.themeSurface()).borderRadius(20);
      }.width('100%').layoutWeight(1).align(Alignment.Top);
    }
    .width('100%').layoutWeight(1).padding({ left: 18, right: 18, bottom: 18 }).backgroundColor(this.themeSurfaceMuted());
  }
}
