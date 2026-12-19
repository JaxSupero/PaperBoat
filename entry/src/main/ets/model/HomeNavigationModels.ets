export interface HomeNavigationPreferences {
  showStatistics: boolean;
  showNotes: boolean;
}

export function defaultHomeNavigationPreferences(): HomeNavigationPreferences {
  return { showStatistics: true, showNotes: true };
}

export function normalizeHomeNavigationPreferences(value: HomeNavigationPreferences): HomeNavigationPreferences {
  return { showStatistics: value.showStatistics !== false, showNotes: value.showNotes !== false };
}

/** 通过稳定标识保持选中页，隐藏当前入口时回到始终可用的书架。 */
export function visibleHomeRoute(route: string, preferences: HomeNavigationPreferences): string {
  if ((route === 'statistics' && !preferences.showStatistics) ||
    ((route === 'notes' || route === 'bookNotes') && !preferences.showNotes)) return 'shelf';
  return route;
}
