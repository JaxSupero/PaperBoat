import { DashboardSummary } from '../model/DashboardModels';
import { StatisticsDay } from '../model/StatisticsModels';
import { readingDateKey } from '../model/ReaderModels';
import { isStatisticsDate } from './ReadingStatistics';

export interface ReadingStreak {
  current: number;
  longest: number;
}

export function trailingReadingDays(anchor: number, count: number): StatisticsDay[] {
  const cursor: Date = new Date(anchor);
  cursor.setHours(12, 0, 0, 0);
  cursor.setDate(cursor.getDate() - count + 1);
  const days: StatisticsDay[] = [];
  for (let index: number = 0; index < count; index++) {
    days.push({ date: readingDateKey(cursor.getTime()), durationMs: 0, sessionCount: 0 });
    cursor.setDate(cursor.getDate() + 1);
  }
  return days;
}

/** 本地日期相邻，以日历逐日比较，零秒opened标记也算有记录。 */
export function dashboardReadingStreak(dates: string[], today: string): ReadingStreak {
  const sorted: string[] = dates.filter((value: string): boolean => isStatisticsDate(value));
  sorted.sort();
  let previous: string = '';
  let sequence: number = 0;
  let longest: number = 0;
  let last: string = '';
  let lastSequence: number = 0;
  for (const value of sorted) {
    if (value === previous) continue;
    const date: Date = new Date(value + 'T12:00:00');
    date.setDate(date.getDate() - 1);
    sequence = previous === readingDateKey(date.getTime()) ? sequence + 1 : 1;
    longest = Math.max(longest, sequence);
    previous = value;
    if (value <= today) {
      last = value;
      lastSequence = sequence;
    }
  }
  const yesterday: Date = new Date(today + 'T12:00:00');
  yesterday.setDate(yesterday.getDate() - 1);
  const current: number = last === today || last === readingDateKey(yesterday.getTime()) ? lastSequence : 0;
  return { current: current, longest: longest };
}

export function emptyDashboardSummary(anchor: number = Date.now()): DashboardSummary {
  return { totalDurationMs: 0, readingDays: 0, booksRead: 0, libraryBooks: 0, notesCount: 0,
    finishedBooks: 0, inProgressBooks: 0, currentStreak: 0, longestStreak: 0, weekDurationMs: 0,
    monthDurationMs: 0, last7: trailingReadingDays(anchor, 7), last30: trailingReadingDays(anchor, 30),
    completionBooks: [], topBook: null, continueBook: null, highlight: null };
}
