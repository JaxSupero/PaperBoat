import { util } from '@kit.ArkTS';
import { ReaderAnnotation } from '../model/AnnotationModels';
import { Bookmark } from '../model/ReaderModels';
import { PreparedNotesImport } from '../model/NotesImportModels';
import { AnxNotesPayload, parseAnxBookmarkProgress } from './NoteTransfer';

/** Convert a fully validated v1 file before asking the store to commit either table. */
export function prepareAnxNotesImport(payload: AnxNotesPayload, bookId: string): PreparedNotesImport {
  const result: PreparedNotesImport = { annotations: [], bookmarks: [] };
  const now: number = Date.now();
  for (const note of payload.notes) {
    const sourceCreatedAt: number = Date.parse(note.createTime);
    const sourceUpdatedAt: number = Date.parse(note.updateTime);
    const createdAt: number = Number.isFinite(sourceCreatedAt) && sourceCreatedAt >= 0 ? sourceCreatedAt : now;
    const updatedAt: number = Number.isFinite(sourceUpdatedAt) && sourceUpdatedAt >= 0 ? sourceUpdatedAt : now;
    if (note.type === 'bookmark') {
      const bookmark: Bookmark = {
        id: util.generateRandomUUID(false), bookId: bookId, location: note.cfi,
        label: note.chapter, excerpt: note.content, note: note.readerNote,
        progress: parseAnxBookmarkProgress(note.color), createdAt: createdAt, updatedAt: updatedAt
      };
      result.bookmarks.push(bookmark);
    } else {
      const annotation: ReaderAnnotation = {
        id: util.generateRandomUUID(false), bookId: bookId, location: note.cfi, text: note.content,
        chapter: note.chapter, kind: note.type === 'underline' ? 'underline' : 'highlight',
        color: '#' + note.color.toLowerCase(), note: note.readerNote,
        createdAt: createdAt, updatedAt: updatedAt, progress: 0
      };
      result.annotations.push(annotation);
    }
  }
  return result;
}
