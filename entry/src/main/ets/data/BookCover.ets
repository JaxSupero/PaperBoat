import { image } from '@kit.ImageKit';
import { fileIo } from '@kit.CoreFileKit';

const MAX_COVER_BYTES: number = 12 * 1024 * 1024;
const MAX_COVER_DIMENSION: number = 1600;

/** The store supplies a canonical path under books/<bookId>/covers. */
export function isControlledBookCoverPath(path: string, root: string, bookId: string): boolean {
  // HarmonyOS uses POSIX paths: backslashes there are filename characters, not separators.
  // Accept them only when the actual root is a Windows host path used by local tests.
  if (root.indexOf('\\') < 0 && path.indexOf('\\') >= 0) return false;
  const canonicalPath: string = path.replace(/\\/g, '/');
  const canonicalRoot: string = root.replace(/\\/g, '/').replace(/\/$/, '');
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(bookId) || canonicalPath.indexOf('..') >= 0) return false;
  const prefix: string = canonicalRoot + '/' + bookId + '/covers/';
  if (!canonicalPath.startsWith(prefix)) return false;
  const filename: string = canonicalPath.substring(prefix.length);
  return /^[A-Za-z0-9_-]{1,80}\.png$/.test(filename);
}

/** 封面文件来自应用自己的编码器，提交前仍需拒绝空文件、截断和伪装的图片。 */
export async function verifyPackedCover(path: string): Promise<void> {
  const stat: fileIo.Stat = await fileIo.lstat(path);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size < 58 || stat.size > MAX_COVER_BYTES) {
    throw new Error('压缩后的封面大小无效');
  }
  const file: fileIo.File = await fileIo.open(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
  try {
    const data: ArrayBuffer = new ArrayBuffer(stat.size);
    if (await fileIo.read(file.fd, data) !== stat.size) throw new Error('封面编码结果不完整');
    const bytes: DataView = new DataView(data);
    if (bytes.getUint32(0) !== 0x89504e47 || bytes.getUint32(4) !== 0x0d0a1a0a ||
      bytes.getUint32(8) !== 13 || bytes.getUint32(12) !== 0x49484452 ||
      !validDimensions(bytes.getUint32(16), bytes.getUint32(20)) ||
      Math.max(bytes.getUint32(16), bytes.getUint32(20)) > MAX_COVER_DIMENSION) {
      throw new Error('封面编码结果不是有效PNG');
    }
    // 跳过 IHDR，沿块长度寻找实际的图像数据和完整 IEND，不接受只有 PNG 魔数的短写。
    let offset: number = 33;
    let hasData: boolean = false;
    while (offset <= stat.size - 12) {
      const length: number = bytes.getUint32(offset);
      const type: number = bytes.getUint32(offset + 4);
      if (length > stat.size - offset - 12) break;
      if (type === 0x49444154 && length > 0) hasData = true;
      if (type === 0x49454e44) {
        if (hasData && length === 0 && offset === stat.size - 12 && bytes.getUint32(offset + 8) === 0xae426082) return;
        break;
      }
      offset += 12 + length;
    }
    throw new Error('封面编码结果不完整');
  } finally {
    await fileIo.close(file);
  }
}

/** 详情与书架各自拥有独立的 PixelMap，退出对应视图时释放。 */
export async function loadBookCoverPixelMap(path: string, thumbnail: boolean = false): Promise<image.PixelMap> {
  if (!/^[A-Za-z0-9_-]{1,80}\.png$/.test(path.substring(path.lastIndexOf('/') + 1)) || path.indexOf('..') >= 0) {
    throw new Error('封面缓存路径无效');
  }
  const stat: fileIo.Stat = await fileIo.lstat(path);
  if (stat.isSymbolicLink() || !stat.isFile() || stat.size <= 0 || stat.size > MAX_COVER_BYTES) {
    throw new Error('封面文件不可用');
  }
  const file: fileIo.File = await fileIo.open(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
  let source: image.ImageSource | undefined = undefined;
  try {
    source = image.createImageSource(file.fd);
    const info: image.ImageInfo = await source.getImageInfo();
    if (!validDimensions(info.size.width, info.size.height)) throw new Error('封面尺寸无效');
    const bounded: image.Size = boundedSize(info.size.width, info.size.height, thumbnail ? 256 : MAX_COVER_DIMENSION);
    return await source.createPixelMap({ desiredSize: bounded });
  } finally {
    if (source !== undefined) {
      try { await source.release(); } catch (_) { /* 不覆盖解码结果。 */ }
    }
    try { await fileIo.close(file); } catch (_) { /* 独立释放，保留原始错误或已返回的 PixelMap。 */ }
  }
}

function validDimensions(width: number, height: number): boolean {
  return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 &&
    width <= 16000 && height <= 16000 && width * height <= 40000000;
}

function boundedSize(width: number, height: number, limit: number): image.Size {
  const ratio: number = Math.min(1, limit / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * ratio)), height: Math.max(1, Math.round(height * ratio)) };
}
