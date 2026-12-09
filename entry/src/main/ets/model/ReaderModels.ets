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

export interface ReaderSettings {
  fontSize: number;
  lineHeight: number;
  theme: ReaderTheme;
  flow: ReaderFlow;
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
