import { unzipSync } from './vendor/fflate.js';
// Lazy per-entry inflation. The EPUB bytes stay in Web memory once; images,
// stylesheets and fonts are decoded only when foliate requests them.
const MAX_ARCHIVE = 100 * 1024 * 1024;
const MAX_ENTRY = 32 * 1024 * 1024;
const MAX_EXPANDED = 512 * 1024 * 1024;
const MAX_ENTRIES = 10000;
export function makeZipLoader(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 4 || bytes.byteLength > MAX_ARCHIVE) throw new Error('EPUB 为空或超过 100 MB');
  if (bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new Error('文件不是有效的 EPUB ZIP');
  const entries = new Map();
  let total = 0;
  unzipSync(bytes, { filter(file) {
    if (entries.size >= MAX_ENTRIES) throw new Error('EPUB 包含过多资源');
    if (entries.has(file.name)) throw new Error('EPUB 有重复 ZIP 文件名');
    if (file.name.includes('\\') || file.name.startsWith('/') || file.name.split('/').includes('..') || file.name.includes('\0')) throw new Error('EPUB 包含不安全的资源路径');
    if (file.originalSize > MAX_ENTRY || (total += file.originalSize) > MAX_EXPANDED) throw new Error('EPUB 解压资源超过安全大小限制');
    if (file.compression !== 0 && file.compression !== 8) throw new Error('不支持此 EPUB ZIP 压缩方式');
    entries.set(file.name, file);
    return false;
  } });
  if (!entries.has('META-INF/container.xml')) throw new Error('EPUB 缺少 container.xml');
  // Reject DRM rather than rendering unreadable encrypted bytes.
  const read = name => {
    if (!entries.has(name)) return null;
    const files = unzipSync(bytes, { filter: file => file.name === name });
    const data = files[name];
    if (!data || data.byteLength !== entries.get(name).originalSize) throw new Error('EPUB ZIP 资源不完整');
    return data;
  };
  return {
    getSize: name => entries.get(name)?.originalSize ?? 0,
    loadText: async name => {
      const data = read(name);
      if (!data) return null;
      const encoding = data[0] === 0xff && data[1] === 0xfe ? 'utf-16le' : data[0] === 0xfe && data[1] === 0xff ? 'utf-16be' : 'utf-8';
      return new TextDecoder(encoding, { fatal: true }).decode(data);
    },
    loadBlob: async name => {
      const data = read(name);
      return data ? new Blob([data]) : null;
    },
    entryCount: entries.size,
    expandedSize: total,
  };
}
