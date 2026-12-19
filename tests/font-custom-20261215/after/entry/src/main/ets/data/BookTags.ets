import { Book } from '../model/ReaderModels';
import { BookTagLink } from '../model/BookTagModels';

export const TAG_COLORS: string[] = ['#315d53', '#56896e', '#b67b51', '#5c7cba', '#ad5e7b', '#8062a2', '#bd8936', '#637580'];

export function normalizedTagName(value: string): string {
  if (typeof value !== 'string') throw new Error('标签名称无效');
  const name: string = value.trim();
  if (name.length === 0) throw new Error('请输入标签名称');
  if (name.length > 40) throw new Error('标签名称不能超过40个字符');
  if (/[\u0000-\u001F\u007F]/.test(name)) throw new Error('标签名称包含无效字符');
  return name;
}

export function normalizedTagColor(value: string): string {
  if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value)) throw new Error('标签颜色需为#加六位十六进制色值');
  return value.toLowerCase();
}

export const NO_TAG_FILTER: string = '__no_tag__';

/** 普通多选取交集，“无标签”与普通标签互斥；筛选仅存内存。 */
export function toggleBookTagFilter(current: string[], id: string): string[] {
  if (id === NO_TAG_FILTER) return current.includes(NO_TAG_FILTER) ? [] : [NO_TAG_FILTER];
  const selected: string[] = current.filter((value: string): boolean => value !== NO_TAG_FILTER && value !== id);
  if (!current.includes(id)) selected.push(id);
  return selected;
}

export function filterTaggedBooks(books: Book[], selected: string[], links: BookTagLink[]): Book[] {
  if (selected.length === 0) return books.slice();
  const tagsByBook: Map<string, string[]> = new Map<string, string[]>();
  for (const link of links) {
    const tags: string[] = tagsByBook.get(link.bookId) ?? [];
    tags.push(link.tagId);
    tagsByBook.set(link.bookId, tags);
  }
  return books.filter((book: Book): boolean => {
    const tags: string[] = tagsByBook.get(book.id) ?? [];
    return selected.includes(NO_TAG_FILTER) ? tags.length === 0 : selected.every((id: string): boolean => tags.includes(id));
  });
}

export function normalizedTagIds(value: string[]): string[] {
  if (!Array.isArray(value) || value.length > 200) throw new Error('所选标签数量无效');
  const ids: string[] = [];
  for (const id of value) {
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(id)) throw new Error('标签标识无效');
    if (!ids.includes(id)) ids.push(id);
  }
  return ids;
}
