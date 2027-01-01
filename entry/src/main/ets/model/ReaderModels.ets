export type BookFormat = 'txt' | 'epub';
export type ReaderTheme = 'paper' | 'sepia' | 'dark';
export type ReaderFlow = 'paginated' | 'scrolled';
export type ReaderTextAlign = 'auto' | 'left' | 'center' | 'right' | 'justify';
export type ReaderWritingMode = 'auto' | 'horizontal-tb' | 'vertical-rl';
export type ReaderFontFamily = 'book' | 'system' | 'serif' | 'sans-serif';

export interface Book {
  id: string;
  title: string;
  author: string;
  format: BookFormat;
  path: string;
  size: number;
  createdAt: number;
  lastReadAt: number;
  progress: number;
  location: string;
  chapterLabel: string;
  encoding: string;
  manifestPath: string;
  fileMd5: string;
}

export interface Chapter {
  id: string;
  bookId: string;
  index: number;
  title: string;
  href: string;
  path: string;
  charCount: number;
}

export interface Bookmark {
  id: string;
  bookId: string;
  location: string;
  label: string;
  excerpt: string;
  note: string;
  progress: number;
  createdAt: number;
  updatedAt: number;
}

export interface ShelfSettings {
  sort: string;
  direction?: string;
  format: string;
  status: string;
  group: string;
}

export interface ShelfGroup {
  id: string;
  name: string;
  createdAt: number;
}

export interface ShelfBookGroup {
  bookId: string;
  groupId: string;
}

/** A folder contains the directly assigned books surviving the current filters. */
export interface ShelfEntry {
  id: string;
  groupId: string;
  name: string;
  books: Book[];
}

export interface ReaderSettings {
  fontSize: number;
  lineHeight: number;
  theme: ReaderTheme;
  flow: ReaderFlow;
  typography?: ReaderTypography;
  customCss?: ReaderCustomCss;
  controls?: ReaderControls;
  effects?: ReaderEffects;
}

export type ReaderPageAnimation = 'slide' | 'cover' | 'fade' | 'none';

export interface ReaderEffects {
  immersiveLight: boolean;
  lightIntensity: number;
  lightWarmth: number;
  pageAnimation: ReaderPageAnimation;
}

export function defaultReaderEffects(): ReaderEffects {
  return { immersiveLight: true, lightIntensity: 35, lightWarmth: 50, pageAnimation: 'slide' };
}

export type ReaderTapAction = 'prev' | 'next' | 'toolbar' | 'toc' | 'bookmarks' | 'search' | 'settings' | 'none';

export interface ReaderControls {
  tapZones: ReaderTapAction[];
  keyboardEnabled: boolean;
}

export function defaultReaderControls(): ReaderControls {
  return { tapZones: ['prev', 'toolbar', 'next', 'prev', 'toolbar', 'next', 'prev', 'toolbar', 'next'], keyboardEnabled: true };
}

export interface ReaderCustomCss {
  enabled: boolean;
  text: string;
}

export interface ReaderTypography {
  useBookStyles: boolean;
  paragraphSpacing: number;
  letterSpacing: number;
  wordSpacing: number;
  fontWeight: number;
  headingScale: number;
  indent: number;
  textAlign: ReaderTextAlign;
  sideMargin: number;
  topMargin: number;
  bottomMargin: number;
  maxColumnCount: number;
  columnThreshold: number;
  writingMode: ReaderWritingMode;
  fontFamily: ReaderFontFamily;
  customFontId: string;
}

export function defaultReaderTypography(): ReaderTypography {
  return {
    useBookStyles: false,
    paragraphSpacing: 0.65,
    letterSpacing: 0,
    wordSpacing: 0,
    fontWeight: 400,
    headingScale: 1,
    indent: 0,
    textAlign: 'justify',
    sideMargin: 8,
    topMargin: 24,
    bottomMargin: 24,
    maxColumnCount: 1,
    columnThreshold: 720,
    writingMode: 'auto',
    fontFamily: 'book',
    customFontId: ''
  };
}

export interface ReadingDay {
  date: string;
  seconds: number;
}

export interface ReadingStats {
  totalSeconds: number;
  sessionCount: number;
  lastReadAt: number;
  todaySeconds: number;
  days: ReadingDay[];
}

/** 每个批次在生成后保持不变，重试时沿用相同 batchId。 */
export interface ReadingActivityBatch {
  /** v6及更早记录没有书籍归属，保持为空，不推测旧数据。 */
  bookId?: string;
  batchId: string;
  sessionId: string;
  date: string;
  durationMs: number;
  lastReadAt: number;
}

export function defaultReadingStats(): ReadingStats {
  return { totalSeconds: 0, sessionCount: 0, lastReadAt: 0, todaySeconds: 0, days: [] };
}

/** 统计以设备本地日历日期分组，不使用 UTC 日期。 */
export function readingDateKey(timestamp: number): string {
  const date: Date = new Date(timestamp);
  return date.getFullYear().toString() + '-' + (date.getMonth() + 1).toString().padStart(2, '0') + '-' +
    date.getDate().toString().padStart(2, '0');
}

export interface TxtChapterManifest {
  id: string;
  index: number;
  title: string;
  href: string;
  charCount: number;
  size: number;
}

export interface TxtManifest {
  bookId: string;
  title: string;
  encoding: string;
  totalCharacters: number;
  chapters: TxtChapterManifest[];
}

export interface TxtImportResult {
  encoding: string;
  totalCharacters: number;
  manifestPath: string;
  chapters: Chapter[];
}

export function defaultReaderSettings(): ReaderSettings {
  return { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
}
