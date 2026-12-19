import { StatisticsDay } from './StatisticsModels';

export interface DashboardBook {
  bookId: string;
  title: string;
  author: string;
  progress: number;
  removed: boolean;
  durationMs: number;
}

export interface DashboardHighlight {
  id: string;
  bookId: string;
  title: string;
  text: string;
  note: string;
  location: string;
}

export interface DashboardSummary {
  totalDurationMs: number;
  readingDays: number;
  booksRead: number;
  libraryBooks: number;
  notesCount: number;
  finishedBooks: number;
  inProgressBooks: number;
  currentStreak: number;
  longestStreak: number;
  weekDurationMs: number;
  monthDurationMs: number;
  last7: StatisticsDay[];
  last30: StatisticsDay[];
  completionBooks: DashboardBook[];
  topBook: DashboardBook | null;
  continueBook: DashboardBook | null;
  highlight: DashboardHighlight | null;
}
