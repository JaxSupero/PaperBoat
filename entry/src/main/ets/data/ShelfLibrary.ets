import { Book, ShelfBookGroup, ShelfSettings } from '../model/ReaderModels';

export function defaultShelfSettings(): ShelfSettings {
  return { sort: 'recent', format: 'all', status: 'all', group: 'all' };
}

export function normalizeShelfSettings(value: ShelfSettings): ShelfSettings {
  return {
    sort: value.sort === 'imported' || value.sort === 'title' || value.sort === 'progress' ? value.sort : 'recent',
    format: value.format === 'txt' || value.format === 'epub' ? value.format : 'all',
    status: value.status === 'unread' || value.status === 'reading' || value.status === 'finished' ? value.status : 'all',
    group: typeof value.group === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value.group) ? value.group : 'all'
  };
}

export function readingStatus(book: Book): string {
  if (book.progress >= 0.999) return 'finished';
  return book.lastReadAt > 0 || book.location.length > 0 || book.progress > 0 ? 'reading' : 'unread';
}

/** Derive the displayed library without mutating persisted book order or metadata. */
export function filterShelf(books: Book[], query: string, settings: ShelfSettings,
  assignments: ShelfBookGroup[] = []): Book[] {
  const needle: string = query.trim().toLocaleLowerCase();
  const safe: ShelfSettings = normalizeShelfSettings(settings);
  const groupByBook: Map<string, string> = new Map<string, string>();
  for (const assignment of assignments) groupByBook.set(assignment.bookId, assignment.groupId);
  const visible: Book[] = books.filter((book: Book): boolean => {
    const groupId: string | undefined = groupByBook.get(book.id);
    const groupMatches: boolean = safe.group === 'all' ||
      (safe.group === 'ungrouped' ? groupId === undefined : groupId === safe.group);
    return groupMatches && (safe.format === 'all' || safe.format === book.format) &&
      (safe.status === 'all' || safe.status === readingStatus(book)) &&
      (needle.length === 0 || book.title.toLocaleLowerCase().includes(needle) || book.author.toLocaleLowerCase().includes(needle));
  });
  return visible.sort((left: Book, right: Book): number => {
    let order: number = 0;
    if (safe.sort === 'title') order = left.title.localeCompare(right.title);
    else if (safe.sort === 'progress') order = right.progress - left.progress;
    else if (safe.sort === 'imported') order = right.createdAt - left.createdAt;
    else order = right.lastReadAt - left.lastReadAt;
    if (order !== 0) return order;
    if (right.createdAt !== left.createdAt) return right.createdAt - left.createdAt;
    return left.id.localeCompare(right.id);
  });
}
