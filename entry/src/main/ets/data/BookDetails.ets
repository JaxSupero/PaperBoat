const MAX_BOOK_TEXT_LENGTH: number = 512;
const BOOK_CONTROL_CHARACTERS: RegExp = /[\u0000-\u001f\u007f]/;

export function normalizedBookTitle(value: string): string {
  const normalized: string = value.replace(/[\r\n]+/g, ' ').trim();
  if (normalized.length === 0) throw new Error('书名不能为空');
  if (normalized.length > MAX_BOOK_TEXT_LENGTH) throw new Error('书名不能超过 512 个字符');
  if (BOOK_CONTROL_CHARACTERS.test(normalized)) throw new Error('书名包含不可用控制字符');
  return normalized;
}

export function normalizedBookAuthor(value: string): string {
  const normalized: string = value.trim();
  if (normalized.length > MAX_BOOK_TEXT_LENGTH) throw new Error('作者不能超过 512 个字符');
  if (BOOK_CONTROL_CHARACTERS.test(normalized)) throw new Error('作者包含不可用控制字符');
  return normalized;
}

export function normalizedBookRating(value: number): number {
  if (!Number.isFinite(value) || value < 0 || value > 5 || !Number.isInteger(value * 2)) {
    throw new Error('评分必须是 0 到 5 之间的半星值');
  }
  return value;
}
