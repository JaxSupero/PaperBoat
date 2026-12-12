import { Book } from '../model/ReaderModels';
import { NotesListItem } from '../model/NotesViewModels';
import { compareAnxNotesCfi } from './NotesLibrary';

export type NotesExportFormat = 'copy' | 'markdown' | 'text' | 'csv' | 'json';

export interface NotesExportPreferences {
  sortField: string;
  sortDirection: string;
  mergeChapters: boolean;
}

export function defaultNotesExportPreferences(): NotesExportPreferences {
  return { sortField: 'cfi', sortDirection: 'asc', mergeChapters: true };
}

export function normalizeNotesExportPreferences(value: NotesExportPreferences): NotesExportPreferences {
  return {
    sortField: value.sortField === 'createdTime' ? 'createdTime' : 'cfi',
    sortDirection: value.sortDirection === 'desc' ? 'desc' : 'asc',
    mergeChapters: value.mergeChapters !== false
  };
}

export function toggleNotesExportSort(preferences: NotesExportPreferences, field: string): NotesExportPreferences {
  const safe: NotesExportPreferences = normalizeNotesExportPreferences(preferences);
  const nextField: string = field === 'createdTime' ? 'createdTime' : 'cfi';
  return {
    sortField: nextField,
    sortDirection: safe.sortField === nextField ? (safe.sortDirection === 'asc' ? 'desc' : 'asc') : safe.sortDirection,
    mergeChapters: safe.mergeChapters
  };
}

export interface NotesExportRecord {
  cfi: string;
  chapter: string;
  type: string;
  color: string;
  content: string;
  readerNote: string;
  createTime: string | null;
  updateTime: string;
}

interface NotesExportChapterGroup {
  chapter: string;
  records: NotesExportRecord[];
}

interface NotesExportBookFingerprint {
  fileMd5: string | null;
  title: string;
  author: string;
  fileSize: number | null;
  fileName: string | null;
}

interface NotesExportJsonPayload {
  version: number;
  book: NotesExportBookFingerprint;
  notes: NotesExportRecord[];
}

function isoTime(timestamp: number, nullable: boolean): string | null {
  if (!Number.isFinite(timestamp) || (nullable && timestamp <= 0)) return nullable ? null : new Date().toISOString();
  const date: Date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return nullable ? null : new Date().toISOString();
  return date.toISOString();
}

/** Convert the selected view collection without consulting the filtered list. */
export function notesExportRecords(items: NotesListItem[]): NotesExportRecord[] {
  return items.map((item: NotesListItem): NotesExportRecord => {
    const bookmarkColor: string = item.kind === 'bookmark' ? item.progress.toString() : item.color.replace(/^#/, '');
    const update: string | null = isoTime(item.updatedAt, false);
    return {
      cfi: item.location,
      chapter: item.chapter,
      type: item.kind,
      color: bookmarkColor,
      content: item.text,
      readerNote: item.note,
      createTime: isoTime(item.createdAt, true),
      updateTime: update === null ? new Date(0).toISOString() : update
    };
  });
}

function chapterGroups(records: NotesExportRecord[], mergeChapters: boolean): NotesExportChapterGroup[] {
  const groups: NotesExportChapterGroup[] = [];
  if (!mergeChapters) {
    for (const record of records) groups.push({ chapter: record.chapter, records: [record] });
    return groups;
  }
  let current: NotesExportChapterGroup | null = null;
  for (const record of records) {
    if (current === null || current.chapter !== record.chapter) {
      current = { chapter: record.chapter, records: [] };
      groups.push(current);
    }
    current.records.push(record);
  }
  return groups;
}

function plainGroup(group: NotesExportChapterGroup): string {
  let output: string = '';
  if (group.chapter.length > 0) output += group.chapter + '\n';
  for (const record of group.records) {
    if (record.content.length > 0) output += '\t' + record.content + '\n';
    if (record.readerNote.length > 0) output += '\t\t' + record.readerNote + '\n';
    output += '\n';
  }
  return output.trim();
}

function markdownGroup(group: NotesExportChapterGroup): string {
  let output: string = '## ' + group.chapter + '\n\n';
  for (const record of group.records) {
    if (record.content.length > 0) output += '> ' + record.content + '\n\n';
    if (record.readerNote.length > 0) output += record.readerNote + '\n\n';
    output += '\n';
  }
  return output;
}

export function sortNotesExportRecords(records: NotesExportRecord[], field: string, direction: string): NotesExportRecord[] {
  const sorted: NotesExportRecord[] = records.slice();
  sorted.sort((left: NotesExportRecord, right: NotesExportRecord): number => {
    const epoch: string = new Date(0).toISOString();
    const order: number = field === 'createdTime' ?
      Date.parse(left.createTime ?? epoch) - Date.parse(right.createTime ?? epoch) : compareAnxNotesCfi(left.cfi, right.cfi);
    return direction === 'desc' ? -order : order;
  });
  return sorted;
}

export function formatNotesCopy(book: Book, records: NotesExportRecord[], mergeChapters: boolean = false): string {
  const groups: NotesExportChapterGroup[] = chapterGroups(records, mergeChapters);
  return book.title + '\n\t' + book.author + '\n\n' + groups.map(plainGroup).join('\n\n');
}

export function formatNotesMarkdown(book: Book, records: NotesExportRecord[], mergeChapters: boolean = false): string {
  const groups: NotesExportChapterGroup[] = chapterGroups(records, mergeChapters);
  return '# ' + book.title + '\n\n *' + book.author + '*\n\n' + groups.map(markdownGroup).join('');
}

export function formatNotesText(records: NotesExportRecord[], mergeChapters: boolean = false): string {
  return chapterGroups(records, mergeChapters).map(plainGroup).join('\n\n');
}

function csvCell(value: string): string {
  if (/[",\r\n]/.test(value)) return '"' + value.replace(/"/g, '""') + '"';
  return value;
}

export function formatNotesCsv(book: Book, records: NotesExportRecord[]): string {
  const rows: string[][] = [
    ['Book', 'Author', 'Chapter', 'Content', 'Reader Note', 'Type', 'Color', 'Create Time', 'Update Time']
  ];
  for (const record of records) {
    rows.push([book.title, book.author, record.chapter, record.content, record.readerNote, record.type,
      '#' + record.color, record.createTime ?? '', record.updateTime]);
  }
  return rows.map((row: string[]): string => row.map(csvCell).join(',')).join('\r\n');
}

function bookFileName(book: Book): string | null {
  const parts: string[] = book.path.split(/[\\/]/);
  if (parts.length === 0) return null;
  const value: string = parts[parts.length - 1];
  return value.length > 0 ? value : null;
}

export function formatNotesJson(book: Book, records: NotesExportRecord[]): string {
  const payload: NotesExportJsonPayload = {
    version: 1,
    book: {
      fileMd5: /^[0-9a-f]{32}$/i.test(book.fileMd5 ?? '') ? book.fileMd5.toLowerCase() : null,
      title: book.title,
      author: book.author,
      fileSize: book.size > 0 ? book.size : null,
      fileName: bookFileName(book)
    },
    notes: records
  };
  return JSON.stringify(payload, null, 2);
}

export function formatNotesExport(format: NotesExportFormat, book: Book, records: NotesExportRecord[], mergeChapters: boolean = false): string {
  if (format === 'copy') return formatNotesCopy(book, records, mergeChapters);
  if (format === 'markdown') return formatNotesMarkdown(book, records, mergeChapters);
  if (format === 'text') return formatNotesText(records, mergeChapters);
  if (format === 'csv') return formatNotesCsv(book, records);
  return formatNotesJson(book, records);
}

export function notesExportFileName(book: Book, format: NotesExportFormat): string {
  if (format === 'markdown') return book.title.replace(/\n/g, ' ') + '.md';
  if (format === 'text') return book.title + '.txt';
  if (format === 'csv') return book.title + '.csv';
  return book.title.replace(/\n/g, ' ') + '.notes.json';
}

export function notesExportSuffix(format: NotesExportFormat): string {
  if (format === 'markdown') return '.md';
  if (format === 'text') return '.txt';
  if (format === 'csv') return '.csv';
  return '.notes.json';
}

export function notesExportMimeType(format: NotesExportFormat): string {
  if (format === 'markdown') return 'text/markdown';
  if (format === 'text') return 'text/plain';
  if (format === 'csv') return 'text/csv';
  return 'application/json';
}

export function notesExportLabel(format: NotesExportFormat): string {
  if (format === 'copy') return '复制';
  if (format === 'markdown') return 'Markdown';
  if (format === 'text') return '文本';
  if (format === 'csv') return 'GBK CSV';
  return 'JSON v1';
}
