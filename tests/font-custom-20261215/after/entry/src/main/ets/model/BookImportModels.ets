import { Book } from './ReaderModels';

export type BookImportPolicy = 'skip' | 'reimport';
export type BookImportOutcome = 'imported' | 'skipped' | 'reimported';

export interface BookImportResult {
  book: Book;
  outcome: BookImportOutcome;
}
