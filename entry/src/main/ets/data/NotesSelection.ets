import { NotesListItem } from '../model/NotesViewModels';

// The local stores have separate ID spaces, so item.key is the selection ID.
export function toggleNotesSelection(selectedIds: string[], item: NotesListItem): string[] {
  if (item.id.length === 0) return selectedIds.slice();
  return selectedIds.includes(item.key) ? selectedIds.filter((id: string): boolean => id !== item.key) :
    [...selectedIds, item.key];
}

/** Preserve the fixed version's count-only test, including hidden selected items. */
export function selectAllVisibleNotes(selectedIds: string[], visible: NotesListItem[]): string[] {
  if (visible.length > 0 && selectedIds.length === visible.length) return [];
  return visible.filter((item: NotesListItem): boolean => item.id.length > 0)
    .map((item: NotesListItem): string => item.key);
}

/** Refresh drops deleted records, never merely filtered-out records. */
export function retainExistingNotesSelection(selectedIds: string[], existingIds: string[]): string[] {
  const existing: Set<string> = new Set<string>(existingIds);
  return selectedIds.filter((id: string): boolean => existing.has(id));
}
