import { fileIo, hash } from '@kit.CoreFileKit';

/** [API 12+] Anx 身份指纹来自完整原文件字节，不对解码后的正文或缓存计算。 */
export async function calculateBookMd5(path: string, expectedSize: number): Promise<string> {
  const before: fileIo.Stat = await fileIo.stat(path);
  if (!before.isFile() || before.size <= 0 || before.size !== expectedSize) {
    throw new Error('书籍原文件缺失或大小已变化，无法核验 MD5');
  }
  // 系统异步文件摘要避免把整本书读入 ArkTS 堆，也不在 UI 线程同步计算。
  const digest: string = (await hash.hash(path, 'md5')).toLowerCase();
  const after: fileIo.Stat = await fileIo.stat(path);
  if (!after.isFile() || after.size !== before.size || after.mtime !== before.mtime) {
    throw new Error('书籍原文件在核验期间发生变化，请重试');
  }
  if (!/^[0-9a-f]{32}$/.test(digest)) throw new Error('书籍 MD5 计算结果无效，请重试');
  return digest;
}
