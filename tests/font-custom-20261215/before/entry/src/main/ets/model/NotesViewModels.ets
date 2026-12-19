// NOTE-05 view state is separate from reading layout and transient filter state.
export interface NotesViewPreferences {
  sortField: string;
  sortDirection: string;
}

export interface NotesFilters {
  enabledTypeColors: string[];
  showBookmarks: boolean;
}

/** IDs from the separate annotation/bookmark stores share a namespaced view key. */
export interface NotesListItem {
  key: string;
  id: string;
  bookId: string;
  location: string;
  text: string;
  chapter: string;
  kind: string;
  color: string;
  note: string;
  createdAt: number;
  updatedAt: number;
  progress: number;
}
