import { ReaderAnnotation, ANNOTATION_COLORS, ANNOTATION_KINDS } from '../model/AnnotationModels';
import { Bookmark } from '../model/ReaderModels';
import { NotesFilters, NotesListItem, NotesViewPreferences } from '../model/NotesViewModels';

// Anx Reader v1.15.0-beta.3, ba108a33dc54b276f1e1689ca7a92260d6d4b394:
// lib/providers/book_notes.dart and lib/models/book_notes_state.dart.
export function defaultNotesViewPreferences(): NotesViewPreferences {
  return { sortField: 'cfi', sortDirection: 'asc' };
}

export function normalizeNotesViewPreferences(value: NotesViewPreferences): NotesViewPreferences {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return defaultNotesViewPreferences();
  }
  return {
    sortField: value.sortField === 'createdTime' ? 'createdTime' : 'cfi',
    sortDirection: value.sortDirection === 'desc' ? 'desc' : 'asc'
  };
}

/** Native colors have a leading #; the original filter keys use uppercase bare hex. */
export function notesTypeColorKey(kind: string, color: string): string {
  return kind + '#' + color.replace(/^#/, '').toUpperCase();
}

export function defaultNotesFilters(): NotesFilters {
  const enabled: string[] = [];
  for (const kind of ANNOTATION_KINDS) {
    for (const color of ANNOTATION_COLORS) enabled.push(notesTypeColorKey(kind, color));
  }
  return { enabledTypeColors: enabled, showBookmarks: true };
}

function supportedTypeColor(kind: string, color: string): boolean {
  return ANNOTATION_KINDS.includes(kind) && ANNOTATION_COLORS.includes('#' + color.replace(/^#/, '').toLowerCase());
}

function filtersFromSet(selected: Set<string>, showBookmarks: boolean): NotesFilters {
  const enabled: string[] = [];
  for (const key of selected) enabled.push(key);
  return { enabledTypeColors: enabled, showBookmarks: showBookmarks };
}

export function toggleNotesTypeColor(filters: NotesFilters, kind: string, color: string): NotesFilters {
  const selected: Set<string> = new Set<string>(filters.enabledTypeColors);
  if (supportedTypeColor(kind, color)) {
    const key: string = notesTypeColorKey(kind, color);
    if (selected.has(key)) selected.delete(key);
    else selected.add(key);
  }
  return filtersFromSet(selected, filters.showBookmarks);
}

/** Invert each of this type's five cells, including a mixed row; do not select-all. */
export function toggleNotesTypeColors(filters: NotesFilters, kind: string): NotesFilters {
  const selected: Set<string> = new Set<string>(filters.enabledTypeColors);
  if (ANNOTATION_KINDS.includes(kind)) {
    for (const color of ANNOTATION_COLORS) {
      const key: string = notesTypeColorKey(kind, color);
      if (selected.has(key)) selected.delete(key);
      else selected.add(key);
    }
  }
  return filtersFromSet(selected, filters.showBookmarks);
}

/** Every list sort click reverses the previous direction, even when changing field. */
export function toggleNotesViewSort(preferences: NotesViewPreferences, field: string): NotesViewPreferences {
  const safe: NotesViewPreferences = normalizeNotesViewPreferences(preferences);
  return {
    sortField: field === 'createdTime' ? 'createdTime' : 'cfi',
    sortDirection: safe.sortDirection === 'asc' ? 'desc' : 'asc'
  };
}

function compareNumbers(left: number, right: number): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

/** int.tryParse(..., radix:null) accepts signed decimal and 0x hexadecimal, not numeric prefixes. */
function anxIntegerOrZero(value: string): number {
  const text: string = value.trim();
  if (!/^[+-]?(?:\d+|0[xX][\da-fA-F]+)$/.test(text)) return 0;
  const sign: number = text.startsWith('-') ? -1 : 1;
  const unsigned: string = text.replace(/^[+-]/, '');
  const numeric: number = unsigned.startsWith('0x') || unsigned.startsWith('0X') ?
    parseInt(unsigned.substring(2), 16) * sign : Number(text);
  return Number.isFinite(numeric) ? numeric : 0;
}

function anxCfiComponents(value: string): string[] {
  return value.replace(/epubcfi\(\//g, '').replace(/\)/g, '').replace(/,/g, '').split('/');
}

/**
 * Preserve the pinned original's simplified comparator, NOT a full EPUB CFI parser.
 * Commas are removed (range boundaries collapse), empty components are skipped,
 * assertions/other non-integers fall back to 0. At the first differing component,
 * both-colon values compare ONLY their second segment; otherwise strip ! and parse.
 * Equal parsed fallbacks return 0 immediately; do not continue into later components.
 */
export function compareAnxNotesCfi(left: string, right: string): number {
  const leftParts: string[] = anxCfiComponents(left);
  const rightParts: string[] = anxCfiComponents(right);
  for (let index: number = 0; index < leftParts.length && index < rightParts.length; index++) {
    const first: string = leftParts[index];
    const second: string = rightParts[index];
    if (first.length === 0 || second.length === 0) continue;
    if (first !== second) {
      if (first.includes(':') && second.includes(':')) {
        return compareNumbers(anxIntegerOrZero(first.split(':')[1]), anxIntegerOrZero(second.split(':')[1]));
      }
      return compareNumbers(anxIntegerOrZero(first.replace(/!/g, '')), anxIntegerOrZero(second.replace(/!/g, '')));
    }
  }
  return compareNumbers(leftParts.length, rightParts.length);
}

function annotationListItem(annotation: ReaderAnnotation): NotesListItem {
  return {
    key: 'annotation:' + annotation.id, id: annotation.id, bookId: annotation.bookId,
    location: annotation.location, text: annotation.text, chapter: annotation.chapter,
    kind: annotation.kind, color: annotation.color, note: annotation.note,
    createdAt: annotation.createdAt, updatedAt: annotation.updatedAt, progress: annotation.progress
  };
}

function bookmarkListItem(bookmark: Bookmark): NotesListItem {
  return {
    key: 'bookmark:' + bookmark.id, id: bookmark.id, bookId: bookmark.bookId,
    location: bookmark.location, text: bookmark.excerpt.length > 0 ? bookmark.excerpt : bookmark.label,
    chapter: bookmark.label, kind: 'bookmark', color: '', note: bookmark.note ?? '',
    createdAt: bookmark.createdAt, updatedAt: bookmark.updatedAt ?? bookmark.createdAt, progress: bookmark.progress
  };
}

/** Derive only the current book's visible view; keep full source collections intact for restore/export. */
export function deriveNotesList(annotations: ReaderAnnotation[], bookmarks: Bookmark[], bookId: string,
  filters: NotesFilters, preferences: NotesViewPreferences): NotesListItem[] {
  const enabled: Set<string> = new Set<string>(filters.enabledTypeColors);
  const safe: NotesViewPreferences = normalizeNotesViewPreferences(preferences);
  const visible: NotesListItem[] = [];
  for (const annotation of annotations) {
    if (annotation.bookId === bookId && supportedTypeColor(annotation.kind, annotation.color) &&
      enabled.has(notesTypeColorKey(annotation.kind, annotation.color))) visible.push(annotationListItem(annotation));
  }
  if (filters.showBookmarks) {
    for (const bookmark of bookmarks) {
      if (bookmark.bookId === bookId) visible.push(bookmarkListItem(bookmark));
    }
  }
  return visible.sort((left: NotesListItem, right: NotesListItem): number => {
    const order: number = safe.sortField === 'createdTime' ?
      compareNumbers(left.createdAt, right.createdAt) : compareAnxNotesCfi(left.location, right.location);
    return safe.sortDirection === 'asc' ? order : -order;
  });
}
