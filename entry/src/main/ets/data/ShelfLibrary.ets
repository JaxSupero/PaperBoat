import { Book, ShelfBookGroup, ShelfEntry, ShelfGroup, ShelfSettings } from '../model/ReaderModels';

export function defaultShelfSettings(): ShelfSettings {
  return { sort: 'recent', format: 'all', status: 'all', group: 'all' };
}

export function normalizeShelfSettings(value: ShelfSettings): ShelfSettings {
  const settings: ShelfSettings = {
    sort: value.sort === 'imported' || value.sort === 'title' || value.sort === 'author' || value.sort === 'progress' ? value.sort : 'recent',
    format: value.format === 'txt' || value.format === 'epub' ? value.format : 'all',
    status: value.status === 'unread' || value.status === 'reading' || value.status === 'finished' ? value.status : 'all',
    group: typeof value.group === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(value.group) ? value.group : 'all'
  };
  if (value.direction === 'asc' || value.direction === 'desc') settings.direction = value.direction;
  return settings;
}

/** 旧书架没有方向键。保留旧书名升序、时间和进度降序，直到用户显式选择方向。 */
export function shelfAscending(settings: ShelfSettings): boolean {
  if (settings.direction === 'asc' || settings.direction === 'desc') return settings.direction === 'asc';
  return settings.sort === 'title' || settings.sort === 'author';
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
  const sign: number = shelfAscending(safe) ? 1 : -1;
  return visible.sort((left: Book, right: Book): number => {
    let order: number = 0;
    if (safe.sort === 'title') order = left.title.localeCompare(right.title);
    else if (safe.sort === 'author') order = left.author.localeCompare(right.author);
    else if (safe.sort === 'progress') order = left.progress - right.progress;
    else if (safe.sort === 'imported') order = left.createdAt - right.createdAt;
    else order = left.lastReadAt - right.lastReadAt;
    if (order !== 0) return order * sign;
    if (right.createdAt !== left.createdAt) return right.createdAt - left.createdAt;
    return left.id.localeCompare(right.id);
  });
}

/** Group after filtering and sorting, as the pinned bookshelf does. Never reorder the input. */
export function deriveShelfEntries(books: Book[], assignments: ShelfBookGroup[], groups: ShelfGroup[],
  openedGroupId: string = ''): ShelfEntry[] {
  const groupByBook: Map<string, string> = new Map<string, string>();
  const names: Map<string, string> = new Map<string, string>();
  for (const group of groups) names.set(group.id, group.name);
  for (const assignment of assignments) {
    if (names.has(assignment.groupId)) groupByBook.set(assignment.bookId, assignment.groupId);
  }
  const entries: ShelfEntry[] = [];
  const folders: Map<string, ShelfEntry> = new Map<string, ShelfEntry>();
  for (const book of books) {
    const groupId: string = groupByBook.get(book.id) ?? '';
    if (openedGroupId.length > 0 && groupId !== openedGroupId) continue;
    if (openedGroupId.length > 0 || groupId.length === 0) {
      entries.push({ id: 'book:' + book.id, groupId: groupId, name: book.title, books: [book] });
    } else {
      const folder: ShelfEntry | undefined = folders.get(groupId);
      if (folder !== undefined) folder.books.push(book);
      else {
        const next: ShelfEntry = { id: 'folder:' + groupId, groupId: groupId, name: names.get(groupId) ?? '', books: [book] };
        folders.set(groupId, next);
        entries.push(next);
      }
    }
  }
  // A group with just one matching book is a normal draggable card, including after filtering.
  return entries.map((entry: ShelfEntry): ShelfEntry => entry.books.length === 1 ?
    { id: 'book:' + entry.books[0].id, groupId: entry.groupId, name: entry.books[0].title, books: entry.books } : entry);
}
