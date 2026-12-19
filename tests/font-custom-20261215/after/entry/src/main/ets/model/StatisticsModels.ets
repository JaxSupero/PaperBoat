export interface StatisticsRange {
  period: string;
  anchor: number;
  startDate: string;
  endDate: string;
  label: string;
  dates: string[];
}

export interface StatisticsDay {
  date: string;
  durationMs: number;
  sessionCount: number;
}

export interface StatisticsBook {
  bookId: string;
  title: string;
  author: string;
  removed: boolean;
  durationMs: number;
  sessionCount: number;
  lastReadAt: number;
}

export interface ReadingStatistics {
  range: StatisticsRange;
  totalDurationMs: number;
  sessionCount: number;
  activeDays: number;
  bookCount: number;
  unassignedDurationMs: number;
  days: StatisticsDay[];
  books: StatisticsBook[];
  rankingDate: string;
  rankingDurationMs: number;
  years: number[];
}

export interface StatisticsMonth {
  month: string;
  durationMs: number;
}

export interface StatisticsWeek {
  key: string;
  days: StatisticsDay[];
}
