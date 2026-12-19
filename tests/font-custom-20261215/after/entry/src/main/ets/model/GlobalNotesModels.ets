import { Book, Bookmark } from './ReaderModels';
import { ReaderAnnotation } from './AnnotationModels';

/** NOTE-06 counts existing v4 book records; this is not Anx soft-delete compatibility. */
export interface NotesBookSummary {
  book: Book;
  numberOfNotes: number;
}

/** All three supported note types, read in one ReaderStore queue operation. */
export interface NotesBookData {
  book: Book;
  annotations: ReaderAnnotation[];
  bookmarks: Bookmark[];
}
