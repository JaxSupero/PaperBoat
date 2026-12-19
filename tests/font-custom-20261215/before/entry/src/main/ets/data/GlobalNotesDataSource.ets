import { NotesBookSummary } from '../model/GlobalNotesModels';

/** Only visible book cards are built. Content keys refresh retained cards after a new query. */
export class GlobalNotesDataSource implements IDataSource {
  private items: NotesBookSummary[] = [];
  private listeners: DataChangeListener[] = [];

  totalCount(): number {
    return this.items.length;
  }

  getData(index: number): NotesBookSummary {
    if (!Number.isInteger(index) || index < 0 || index >= this.items.length) throw new Error('笔记书籍位置无效');
    return this.items[index];
  }

  dataKey(item: NotesBookSummary): string {
    return JSON.stringify([item.book.id, item.book.title, item.book.progress.toString(), item.numberOfNotes.toString()]);
  }

  registerDataChangeListener(listener: DataChangeListener): void {
    if (!this.listeners.includes(listener)) this.listeners.push(listener);
  }

  unregisterDataChangeListener(listener: DataChangeListener): void {
    const index: number = this.listeners.indexOf(listener);
    if (index >= 0) this.listeners.splice(index, 1);
  }

  replace(items: NotesBookSummary[]): void {
    this.items = items.slice();
    const listeners: DataChangeListener[] = this.listeners.slice();
    for (const listener of listeners) listener.onDataReloaded();
  }
}
