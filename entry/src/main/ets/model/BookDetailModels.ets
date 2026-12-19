import { Book } from './ReaderModels';

export interface BookReadingDay {
  date: string;
  durationMs: number;
  sessionCount: number;
}

export interface BookDetails {
  book: Book;
  rating: number;
  coverPath: string;
  metadataEdited: boolean;
  updatedAt: number;
  totalDurationMs: number;
  sessionCount: number;
  days: BookReadingDay[];
  dayCount: number;
  dayOffset: number;
}

export interface BookCover {
  bookId: string;
  coverPath: string;
}
