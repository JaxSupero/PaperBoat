export type BookFormat = 'txt' | 'epub';
export type ReaderTheme = 'paper' | 'sepia' | 'dark';
export type ReaderFlow = 'paginated' | 'scrolled';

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
  progress: number;
  createdAt: number;
}

export interface ShelfSettings {
  sort: string;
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

export interface ReaderSettings {
  fontSize: number;
  lineHeight: number;
  theme: ReaderTheme;
  flow: ReaderFlow;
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
