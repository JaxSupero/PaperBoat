import { ReaderAnnotation } from './AnnotationModels';
import { Bookmark } from './ReaderModels';

/** The entire validated mixed batch commits together; existing bookmark conflicts are preserved. */
export interface NotesImportResult {
  annotations: ReaderAnnotation[];
  bookmarks: Bookmark[];
  skippedDuplicates: number;
  skippedConflicts: number;
}

export interface PreparedNotesImport {
  annotations: ReaderAnnotation[];
  bookmarks: Bookmark[];
}
