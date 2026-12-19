/** 固定 Anx v1.15.0-beta.3 的仪表板注册项；仅处理工作副本，不执行持久化。 */
const registeredTileIds: string[] = [
  'totalTime', 'libraryTotals', 'periodSummary', 'booksTotal', 'readingDaysTotal',
  'notesTotal', 'readingStreak', 'randomHighlight', 'readingDurationLast7',
  'readingDurationLast30', 'completionProgress', 'topBook', 'continueReading'
];

const defaultTileIds: string[] = [
  'readingDaysTotal', 'booksTotal', 'periodSummary', 'topBook', 'readingStreak',
  'randomHighlight', 'completionProgress', 'readingDurationLast7', 'readingDurationLast30'
];

export const DASHBOARD_TILE_IDS: string[] = registeredTileIds.slice();
export const DEFAULT_DASHBOARD_TILES: string[] = defaultTileIds.slice();

/** 去除未知项和重复项，保留首次出现的顺序，始终返回独立数组。 */
export function normalizeDashboardTiles(value: string[]): string[] {
  const tiles: string[] = [];
  for (const id of value) {
    if (registeredTileIds.includes(id) && !tiles.includes(id)) tiles.push(id);
  }
  return tiles.length > 0 ? tiles : defaultTileIds.slice();
}

export function addDashboardTile(current: string[], id: string): string[] {
  const tiles: string[] = normalizeDashboardTiles(current);
  if (registeredTileIds.includes(id) && !tiles.includes(id)) tiles.push(id);
  return tiles;
}

export function removeDashboardTile(current: string[], id: string): string[] {
  const tiles: string[] = normalizeDashboardTiles(current);
  if (tiles.length <= 1) return tiles;
  return tiles.filter((tile: string): boolean => tile !== id);
}

/** 每次仅移动一个位置；无效步长、未知项或边界移动都保留原有顺序。 */
export function moveDashboardTile(current: string[], id: string, delta: number): string[] {
  const tiles: string[] = normalizeDashboardTiles(current);
  if (delta !== -1 && delta !== 1) return tiles;
  const source: number = tiles.indexOf(id);
  const target: number = source + delta;
  if (source < 0 || target < 0 || target >= tiles.length) return tiles;
  const previous: string = tiles[target];
  tiles[target] = tiles[source];
  tiles[source] = previous;
  return tiles;
}

export function dashboardTileColumns(id: string): number {
  if (id === 'booksTotal' || id === 'readingDaysTotal' || id === 'notesTotal') return 1;
  if (id === 'libraryTotals' || id === 'completionProgress' || id === 'topBook') return 4;
  return 2;
}

export function dashboardTileRows(id: string): number {
  return ['readingStreak', 'randomHighlight', 'completionProgress', 'topBook'].includes(id) ? 2 : 1;
}

export function dashboardTileLabel(id: string): string {
  if (id === 'totalTime') return '累计阅读时长';
  if (id === 'libraryTotals') return '阅读总览';
  if (id === 'periodSummary') return '本期阅读';
  if (id === 'booksTotal') return '阅读书籍';
  if (id === 'readingDaysTotal') return '阅读天数';
  if (id === 'notesTotal') return '笔记总数';
  if (id === 'readingStreak') return '连续阅读';
  if (id === 'randomHighlight') return '随机笔记';
  if (id === 'readingDurationLast7') return '最近7天阅读时长';
  if (id === 'readingDurationLast30') return '最近30天阅读时长';
  if (id === 'completionProgress') return '阅读完成度';
  if (id === 'topBook') return '阅读最多';
  if (id === 'continueReading') return '继续阅读';
  return '未知组件';
}
