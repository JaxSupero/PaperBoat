import { readingDateKey } from '../model/ReaderModels';
import { ReadingStatistics, StatisticsRange, StatisticsDay, StatisticsWeek, StatisticsMonth } from '../model/StatisticsModels';

export function isStatisticsDate(value: string): boolean {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year: number = Number(value.substring(0, 4));
  const month: number = Number(value.substring(5, 7));
  const day: number = Number(value.substring(8, 10));
  if (year < 1900 || year > 9998 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date: Date = new Date(year, month - 1, day, 12, 0, 0, 0);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** 使用本地日历推进，避免夏令时切换时重复或遗漏日期。 */
export function statisticsRange(period: string, anchor: number): StatisticsRange {
  if (!['day', 'week', 'month', 'year', 'all'].includes(period) || !Number.isSafeInteger(anchor)) {
    throw new Error('统计日期范围无效');
  }
  const selected: Date = new Date(anchor);
  if (!Number.isFinite(selected.getTime()) || selected.getFullYear() < 1900 || selected.getFullYear() > 9998) {
    throw new Error('统计日期范围无效');
  }
  selected.setHours(12, 0, 0, 0);
  const start: Date = new Date(selected.getTime());
  const end: Date = new Date(selected.getTime());
  if (period === 'week') {
    start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    end.setTime(start.getTime());
    end.setDate(end.getDate() + 6);
  } else if (period === 'month') {
    start.setDate(1);
    end.setMonth(end.getMonth() + 1, 0);
  } else if (period === 'year' || period === 'all') {
    start.setMonth(0, 1);
    end.setMonth(11, 31);
  }
  const dates: string[] = [];
  const cursor: Date = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    dates.push(readingDateKey(cursor.getTime()));
    cursor.setDate(cursor.getDate() + 1);
  }
  const startDate: string = readingDateKey(start.getTime());
  const endDate: string = readingDateKey(end.getTime());
  if (!isStatisticsDate(startDate) || !isStatisticsDate(endDate)) throw new Error('统计日期范围无效');
  const label: string = period === 'day' ? startDate : period === 'month' ? startDate.substring(0, 7) :
    period === 'all' ? '全部 · ' + startDate.substring(0, 4) + ' 年日历' :
    period === 'year' ? startDate.substring(0, 4) + ' 年' : startDate + ' — ' + endDate;
  return { period: period, anchor: selected.getTime(), startDate: startDate, endDate: endDate, label: label, dates: dates };
}

export function shiftStatisticsAnchor(period: string, anchor: number, step: number): number {
  const range: StatisticsRange = statisticsRange(period, anchor);
  const date: Date = new Date(range.anchor);
  if (step !== -1 && step !== 1) throw new Error('统计日期步长无效');
  if (period === 'month') {
    date.setDate(1);
    date.setMonth(date.getMonth() + step);
  } else if (period === 'year' || period === 'all') {
    date.setMonth(0, 1);
    date.setFullYear(date.getFullYear() + step);
  } else {
    date.setDate(date.getDate() + step * (period === 'week' ? 7 : 1));
  }
  statisticsRange(period, date.getTime());
  return date.getTime();
}

export function emptyReadingStatistics(period: string = 'week', anchor: number = Date.now()): ReadingStatistics {
  const range: StatisticsRange = statisticsRange(period, anchor);
  const days: StatisticsDay[] = range.dates.map((date: string): StatisticsDay => {
    return { date: date, durationMs: 0, sessionCount: 0 };
  });
  return { range: range, totalDurationMs: 0, sessionCount: 0, activeDays: 0, bookCount: 0,
    unassignedDurationMs: 0, days: days, books: [], rankingDate: '', rankingDurationMs: 0, years: [] };
}

/** 固定分档，空白天与短时阅读仍能清楚区分。 */
export function statisticsHeatLevel(durationMs: number): number {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return 0;
  if (durationMs < 15 * 60 * 1000) return 1;
  if (durationMs < 30 * 60 * 1000) return 2;
  if (durationMs < 60 * 60 * 1000) return 3;
  return 4;
}

export function statisticsMonths(days: StatisticsDay[]): StatisticsMonth[] {
  const months: StatisticsMonth[] = [];
  for (const day of days) {
    const month: string = day.date.substring(0, 7);
    const previous: StatisticsMonth | undefined = months.find((item: StatisticsMonth): boolean => item.month === month);
    if (previous === undefined) months.push({ month: month, durationMs: day.durationMs });
    else previous.durationMs += day.durationMs;
  }
  return months;
}

export function statisticsWeeks(days: StatisticsDay[]): StatisticsWeek[] {
  if (days.length === 0) return [];
  const first: Date = new Date(days[0].date + 'T12:00:00');
  const leading: number = (first.getDay() + 6) % 7;
  const cells: StatisticsDay[] = [];
  for (let index: number = 0; index < leading; index++) cells.push({ date: '', durationMs: 0, sessionCount: 0 });
  for (const day of days) cells.push(day);
  while (cells.length % 7 !== 0) cells.push({ date: '', durationMs: 0, sessionCount: 0 });
  const weeks: StatisticsWeek[] = [];
  for (let index: number = 0; index < cells.length; index += 7) {
    weeks.push({ key: index.toString(), days: cells.slice(index, index + 7) });
  }
  return weeks;
}
