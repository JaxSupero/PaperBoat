export type ReaderFontExtension = 'ttf' | 'otf';

// Shared by import, SFNT validation, catalog validation and native font transfers.
export const READER_FONT_MAX_BYTES: number = 32 * 1024 * 1024;
export const READER_FONT_LIBRARY_MAX_BYTES: number = 256 * 1024 * 1024;
export const READER_FONT_MAX_COUNT: number = 16;
export const READER_FONT_MAX_CHUNK_BYTES: number = 256 * 1024;

export interface ReaderFontAsset {
  id: string;
  name: string;
  extension: ReaderFontExtension;
  size: number;
  sha256: string;
}

export interface ReaderFontChunk {
  offset: number;
  length: number;
  total: number;
  base64: string;
  eof: boolean;
}
