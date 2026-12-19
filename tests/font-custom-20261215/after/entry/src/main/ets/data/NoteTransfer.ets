import { ANNOTATION_COLORS, ANNOTATION_KINDS } from '../model/AnnotationModels';

export type AnxNotesMatchKind = 'exactMd5' | 'titleAuthor' | 'none';

interface AnxNotesRootBook {
  fileMd5?: string | null;
  title?: string | null;
  author?: string | null;
  fileSize?: number | null;
  fileName?: string | null;
}

interface AnxNotesRootNote {
  cfi?: string | null;
  chapter?: string | null;
  type?: string | null;
  color?: string | null;
  content?: string | null;
  readerNote?: string | null;
  createTime?: string | null;
  updateTime?: string | null;
}

interface AnxNotesRoot {
  version?: number | null;
  book?: AnxNotesRootBook | null;
  notes?: AnxNotesRootNote[] | null;
}

export interface AnxNotesBookFingerprint extends AnxNotesRootBook {
  fileMd5: string;
  title: string;
  author: string;
  fileSize: number;
  fileName: string;
}

export interface AnxNotesNote extends AnxNotesRootNote {
  cfi: string;
  chapter: string;
  type: string;
  color: string;
  content: string;
  readerNote: string;
  // Empty creation time represents Anx's nullable/invalid createTime fallback.
  createTime: string;
  updateTime: string;
}

export interface AnxNotesPayload extends AnxNotesRoot {
  version: number;
  book: AnxNotesBookFingerprint;
  notes: AnxNotesNote[];
}

interface AnxNotesSerializedBook {
  fileMd5: string | null;
  title: string;
  author: string;
  fileSize: number | null;
  fileName: string | null;
}

interface AnxNotesSerializedNote {
  cfi: string;
  chapter: string;
  type: string;
  color: string;
  content: string;
  readerNote: string;
  createTime: string | null;
  updateTime: string;
}

interface AnxNotesSerializedPayload {
  version: number;
  book: AnxNotesSerializedBook;
  notes: AnxNotesSerializedNote[];
}

const MAX_CFI_LENGTH: number = 16384;
const MAX_TEXT_LENGTH: number = 20000;
const MAX_NOTE_LENGTH: number = 10000;
const MAX_NOTES: number = 10000;
const MAX_JSON_BYTES: number = 10 * 1024 * 1024;

function stringValue(value: string | null | undefined, label: string, fallback: string = ''): string {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') throw new Error('Anx 笔记' + label + '必须是文本');
  return value;
}

/** Count UTF-8 bytes without allocating a second copy of a possibly oversized file. */
function validateTextBudget(raw: string): void {
  if (typeof raw !== 'string') throw new Error('Anx 笔记 JSON 必须是文本');
  if (raw.length > MAX_JSON_BYTES) throw new Error('Anx 笔记 JSON 不能超过 10 MB');
  let bytes: number = 0;
  for (let index: number = 0; index < raw.length; index++) {
    const code: number = raw.charCodeAt(index);
    if (code < 0x80) bytes++;
    else if (code < 0x800) bytes += 2;
    else if (code >= 0xD800 && code <= 0xDBFF && index + 1 < raw.length &&
      raw.charCodeAt(index + 1) >= 0xDC00 && raw.charCodeAt(index + 1) <= 0xDFFF) {
      bytes += 4;
      index++;
    } else bytes += 3;
    if (bytes > MAX_JSON_BYTES) throw new Error('Anx 笔记 JSON 不能超过 10 MB');
  }
}

/** Dart DateTime.tryParse accepts ISO dates, SQLite spaces, compact dates and microseconds. */
function parseAnxDate(value: string): number {
  const parts: RegExpExecArray | null = /^([+-]?\d{4,6})-?(\d{2})-?(\d{2})(?:[Tt ](\d{2})(?::?(\d{2}))?(?::?(\d{2}))?(?:[.,](\d+))?(?: ?([zZ])| ?([+-])(\d{2})(?::?(\d{2}))?)?)?$/.exec(value);
  if (parts === null) return Number.NaN;
  const year: number = Number(parts[1]);
  const month: number = Number(parts[2]) - 1;
  const day: number = Number(parts[3]);
  const hour: number = Number(parts[4] || '0');
  const minute: number = Number(parts[5] || '0');
  const second: number = Number(parts[6] || '0');
  const millisecond: number = Number((parts[7] || '').substring(0, 3).padEnd(3, '0'));
  const date: Date = new Date(0);
  if (parts[8] || parts[9]) {
    date.setUTCFullYear(year, month, day);
    date.setUTCHours(hour, minute, second, millisecond);
    const offset: number = (Number(parts[10] || '0') * 60 + Number(parts[11] || '0')) * 60000;
    return date.getTime() - (parts[9] === '-' ? -offset : offset);
  }
  date.setFullYear(year, month, day);
  date.setHours(hour, minute, second, millisecond);
  return date.getTime();
}

function normalizeTime(value: string | null | undefined, label: string, fallback: string): string {
  const text: string = stringValue(value, label);
  if (text.length === 0) return fallback;
  const timestamp: number = parseAnxDate(text);
  // Upstream uses nullable creation time / current update time for unparseable dates.
  if (!Number.isFinite(timestamp)) return fallback;
  if (!Number.isSafeInteger(timestamp) || timestamp < 0 || timestamp > 8640000000000000) {
    throw new Error('Anx 笔记' + label + '超出支持范围');
  }
  return new Date(timestamp).toISOString();
}

/** Missing bookmark progress follows Anx's zero fallback; malformed/non-finite ratios are refused locally. */
export function parseAnxBookmarkProgress(value: string): number {
  const text: string = value.trim();
  if (text.length === 0) return 0;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) {
    throw new Error('Anx 书签进度无效，必须在 0 到 1 之间');
  }
  const progress: number = Number(text);
  if (!Number.isFinite(progress) || progress < 0 || progress > 1) {
    throw new Error('Anx 书签进度无效，必须在 0 到 1 之间');
  }
  return progress;
}

function validateNote(source: AnxNotesRootNote, fallbackUpdateTime: string): AnxNotesNote {
  if (source === null || typeof source !== 'object' || Array.isArray(source)) {
    throw new Error('Anx 笔记列表中的每条笔记必须是对象');
  }
  const cfi: string = stringValue(source.cfi, '位置').trim();
  const content: string = stringValue(source.content, '选中文本');
  const readerNote: string = stringValue(source.readerNote, '想法');
  const type: string = stringValue(source.type, '样式', 'highlight').trim().toLowerCase();
  const color: string = stringValue(source.color, '颜色').trim().toLowerCase().replace(/^#/, '');
  // Keep the same accepted location/text/type/color range as ReaderStore.normalizeAnnotation.
  if (cfi.length < 10 || cfi.length > MAX_CFI_LENGTH || !cfi.startsWith('epubcfi(') || !cfi.endsWith(')')) {
    throw new Error('Anx 笔记位置无效');
  }
  if (content.length === 0 && type !== 'bookmark') throw new Error('Anx 笔记选中文本不能为空');
  if (content.length > MAX_TEXT_LENGTH) throw new Error('Anx 笔记选中文本过长');
  if (readerNote.length > MAX_NOTE_LENGTH) throw new Error('Anx 笔记想法过长');
  if (type !== 'bookmark' && !ANNOTATION_KINDS.includes(type)) throw new Error('Anx 笔记样式无效');
  // Anx bookmarks store a progress ratio in color; local imports require a finite 0..1 value.
  if (type === 'bookmark') parseAnxBookmarkProgress(color);
  else if (!ANNOTATION_COLORS.includes('#' + color)) throw new Error('Anx 笔记颜色无效，仅支持原版五色');
  return {
    cfi: cfi,
    chapter: stringValue(source.chapter, '章节').substring(0, 512),
    type: type,
    color: color,
    content: content,
    readerNote: readerNote,
    createTime: normalizeTime(source.createTime, '创建时间', ''),
    updateTime: normalizeTime(source.updateTime, '更新时间', fallbackUpdateTime)
  };
}

function normalizePayload(root: AnxNotesRoot): AnxNotesPayload {
  if (root === null || typeof root !== 'object' || Array.isArray(root)) {
    throw new Error('Anx 笔记 JSON 根必须是对象');
  }
  // The pinned v1 schema defaults an absent/null version to 1. Explicit other values are unsupported.
  if (root.version !== null && root.version !== undefined && root.version !== 1) {
    throw new Error('只支持 Anx 笔记 JSON v1');
  }
  const sourceBook: AnxNotesRootBook | null | undefined = root.book;
  if (sourceBook === null || sourceBook === undefined || typeof sourceBook !== 'object' || Array.isArray(sourceBook)) {
    throw new Error('Anx 笔记 JSON 缺少有效书籍指纹对象');
  }
  const sourceNotes: AnxNotesRootNote[] | null | undefined = root.notes;
  if (!Array.isArray(sourceNotes)) throw new Error('Anx 笔记 JSON 缺少有效笔记列表');
  if (sourceNotes.length > MAX_NOTES) throw new Error('Anx 笔记不能超过 10000 条');
  const fileSize: number | null | undefined = sourceBook.fileSize;
  if (fileSize !== null && fileSize !== undefined && (typeof fileSize !== 'number' || !Number.isFinite(fileSize) ||
    fileSize < 0 || !Number.isSafeInteger(Math.trunc(fileSize)))) {
    throw new Error('Anx 笔记书籍文件大小无效');
  }
  const book: AnxNotesBookFingerprint = {
    fileMd5: stringValue(sourceBook.fileMd5, '书籍 MD5').trim(),
    title: stringValue(sourceBook.title, '书名'),
    author: stringValue(sourceBook.author, '作者'),
    // The upstream num.toInt() allows fractional JSON numbers and truncates them.
    fileSize: fileSize === null || fileSize === undefined ? 0 : Math.trunc(fileSize),
    fileName: stringValue(sourceBook.fileName, '文件名')
  };
  const fallbackUpdateTime: string = new Date().toISOString();
  const notes: AnxNotesNote[] = [];
  // Bound normalized text before JSON.stringify allocates its output; raw UTF-8 is checked separately.
  let textLength: number = book.fileMd5.length + book.title.length + book.author.length + book.fileName.length;
  if (textLength > MAX_JSON_BYTES) throw new Error('Anx 笔记 JSON 不能超过 10 MB');
  for (const source of sourceNotes) {
    const note: AnxNotesNote = validateNote(source, fallbackUpdateTime);
    textLength += note.cfi.length + note.chapter.length + note.type.length + note.color.length + note.content.length +
      note.readerNote.length + note.createTime.length + note.updateTime.length;
    if (textLength > MAX_JSON_BYTES) throw new Error('Anx 笔记 JSON 不能超过 10 MB');
    notes.push(note);
  }
  return { version: 1, book: book, notes: notes };
}

/**
 * Pinned schema: Anxcye/anx-reader ba108a33dc54b276f1e1689ca7a92260d6d4b394,
 * lib/service/notes/notes_json.dart (v1); this is not a full database backup.
 * Invalid entries are rejected rather than silently skipped; budgets and palette are local limits.
 */
export function parseAnxNotesJson(raw: string): AnxNotesPayload {
  validateTextBudget(raw);
  let root: AnxNotesRoot;
  try {
    root = JSON.parse(raw) as AnxNotesRoot;
  } catch (_) {
    throw new Error('Anx 笔记 JSON 无法解析');
  }
  return normalizePayload(root);
}

/** Serializes the supported v1 subset, preserving nullable fingerprint/creation-time semantics. */
export function serializeAnxNotesJson(payload: AnxNotesPayload): string {
  const safe: AnxNotesPayload = normalizePayload(payload);
  const notes: AnxNotesSerializedNote[] = safe.notes.map((note: AnxNotesNote): AnxNotesSerializedNote => ({
    cfi: note.cfi, chapter: note.chapter, type: note.type, color: note.color, content: note.content,
    readerNote: note.readerNote, createTime: note.createTime.length > 0 ? note.createTime : null, updateTime: note.updateTime
  }));
  const output: AnxNotesSerializedPayload = {
    version: 1,
    book: {
      fileMd5: safe.book.fileMd5.length > 0 ? safe.book.fileMd5 : null,
      title: safe.book.title,
      author: safe.book.author,
      fileSize: safe.book.fileSize > 0 ? safe.book.fileSize : null,
      fileName: safe.book.fileName.length > 0 ? safe.book.fileName : null
    },
    notes: notes
  };
  const raw: string = JSON.stringify(output, null, 2);
  validateTextBudget(raw);
  return raw;
}

/** MD5 conflicts refuse import; title/author fallback is allowed only when an MD5 is unavailable. */
export function matchAnxNotesFingerprint(fingerprint: AnxNotesBookFingerprint,
  title: string, author: string, fileMd5: string): AnxNotesMatchKind {
  const sourceMd5: string = fingerprint.fileMd5.trim().toLowerCase();
  const targetMd5: string = fileMd5.trim().toLowerCase();
  if (sourceMd5.length > 0 && targetMd5.length > 0) return sourceMd5 === targetMd5 ? 'exactMd5' : 'none';
  if (fingerprint.title.trim().toLocaleLowerCase() === title.trim().toLocaleLowerCase() &&
    fingerprint.author.trim().toLocaleLowerCase() === author.trim().toLocaleLowerCase() &&
    fingerprint.title.trim().length > 0) return 'titleAuthor';
  return 'none';
}
