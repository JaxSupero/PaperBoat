import { Book } from './ReaderModels';

/** NOTE-06 search projection; bookmarks stay separate in the v4 storage schema. */
export interface LibrarySearchNote {
  id: string;
  bookId: string;
  location: string;
  text: string;
  chapter: string;
  kind: string;
  color: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  progress: number;
}

/** Groups retain the order of the first hit in the global updated-time ordering. */
export interface LibrarySearchGroup {
  book: Book;
  notes: LibrarySearchNote[];
}

export interface LibrarySearchResult {
  books: Book[];
  noteGroups: LibrarySearchGroup[];
}
