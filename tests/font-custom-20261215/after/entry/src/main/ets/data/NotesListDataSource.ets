import { NotesListItem } from '../model/NotesViewModels';

/** Stable List data source: create visible rows on demand and rebuild changed records. */
export class NotesListDataSource implements IDataSource {
  private items: NotesListItem[] = [];
  private listeners: DataChangeListener[] = [];
  private versions: Map<string, number> = new Map<string, number>();
  private nextVersion: number = 0;

  totalCount(): number {
    return this.items.length;
  }

  getData(index: number): NotesListItem {
    if (!Number.isInteger(index) || index < 0 || index >= this.items.length) {
      throw new Error('笔记列表位置无效');
    }
    return this.items[index];
  }

  dataKey(item: NotesListItem): string {
    return item.key + ':' + (this.versions.get(item.key) ?? 0).toString();
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (!this.listeners.includes(listener)) this.listeners.push(listener);
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }

  replace(items: NotesListItem[]): void {
    const previous: Map<string, NotesListItem> = new Map<string, NotesListItem>();
    for (const item of this.items) previous.set(item.key, item);
    const versions: Map<string, number> = new Map<string, number>();
    const next: NotesListItem[] = [];
    for (const item of items) {
      const before: NotesListItem | undefined = previous.get(item.key);
      const version: number | undefined = this.versions.get(item.key);
      if (before !== undefined && version !== undefined && this.sameContent(before, item)) {
        versions.set(item.key, version);
      } else {
        this.nextVersion++;
        versions.set(item.key, this.nextVersion);
      }
      next.push(this.snapshot(item));
    }
    this.items = next;
    this.versions = versions;
    // Same-key children are retained by onDataReloaded. Changed content gets a
    // new key even when a source timestamp is unchanged, so stale row closures cannot persist.
    const listeners: DataChangeListener[] = this.listeners.slice();
    for (const listener of listeners) listener.onDataReloaded();
  }

  private sameContent(left: NotesListItem, right: NotesListItem): boolean {
    return left.id === right.id && left.bookId === right.bookId && left.location === right.location &&
      left.text === right.text && left.chapter === right.chapter && left.kind === right.kind &&
      left.color === right.color && left.note === right.note && left.createdAt === right.createdAt &&
      left.updatedAt === right.updatedAt && left.progress === right.progress;
  }

  private snapshot(item: NotesListItem): NotesListItem {
    return {
      key: item.key, id: item.id, bookId: item.bookId, location: item.location, text: item.text,
      chapter: item.chapter, kind: item.kind, color: item.color, note: item.note,
      createdAt: item.createdAt, updatedAt: item.updatedAt, progress: item.progress
    };
  }
}
