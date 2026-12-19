import { util } from '@kit.ArkTS';

// [API 12+] Encode before opening a destination; never label UTF-8 bytes as GBK.
export function encodeNotesExport(raw: string, gbk: boolean): Uint8Array {
  if (raw.length === 0) return new Uint8Array(0);
  const encoding: string = gbk ? 'gbk' : 'utf-8';
  const bytes: Uint8Array = util.TextEncoder.create(encoding).encodeInto(raw);
  if (gbk) {
    const decoderOptions: util.TextDecoderOptions = { fatal: true };
    const restored: string = util.TextDecoder.create('gbk', decoderOptions).decodeToString(bytes);
    if (restored !== raw) throw new Error('内容包含 GBK 无法无损表示的字符，请改用 Markdown、Text 或 JSON');
  }
  return bytes;
}
