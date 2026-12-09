import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { sniffUnicodeEncoding } from './TxtText';

/** Imported top-level helper callable from the @Concurrent worker. */
export function detectFileEncoding(path: string): string {
  const file: fileIo.File = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY);
  try {
    const buffer: ArrayBuffer = new ArrayBuffer(65536);
    const firstLength: number = fileIo.readSync(file.fd, buffer);
    const first: Uint8Array = new Uint8Array(buffer, 0, firstLength);
    if (firstLength >= 4 && ((first[0] === 0xFF && first[1] === 0xFE && first[2] === 0 && first[3] === 0) ||
      (first[0] === 0 && first[1] === 0 && first[2] === 0xFE && first[3] === 0xFF))) {
      throw new Error('暂不支持 UTF-32，请先将 TXT 转换为 UTF-8');
    }
    const unicode: string = sniffUnicodeEncoding(first);
    if (unicode.length > 0) {
      return unicode;
    }
    const utf8: util.TextDecoder = util.TextDecoder.create('utf-8', { fatal: true });
    try {
      utf8.decodeToString(first, { stream: true });
    } catch (_) {
      return 'gb18030';
    }
    while (true) {
      const length: number = fileIo.readSync(file.fd, buffer);
      if (length === 0) {
        break;
      }
      try {
        utf8.decodeToString(new Uint8Array(buffer, 0, length), { stream: true });
      } catch (_) {
        return 'gb18030';
      }
    }
    try {
      utf8.decodeToString(new Uint8Array(0), { stream: false });
    } catch (_) {
      return 'gb18030';
    }
    return 'utf-8';
  } finally {
    fileIo.closeSync(file);
  }
}

/** Write a complete UTF-8 cache file from the worker thread. */
export function writeUtf8File(path: string, text: string): void {
  const bytes: Uint8Array = new util.TextEncoder().encodeInto(text);
  const file: fileIo.File = fileIo.openSync(path,
    fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.CREATE | fileIo.OpenMode.TRUNC);
  try {
    let written: number = 0;
    while (written < bytes.length) {
      const remaining: ArrayBuffer = bytes.buffer.slice(bytes.byteOffset + written,
        bytes.byteOffset + bytes.length);
      const count: number = fileIo.writeSync(file.fd, remaining);
      if (count <= 0) {
        throw new Error('写入 TXT 缓存失败');
      }
      written += count;
    }
  } finally {
    fileIo.closeSync(file);
  }
}
