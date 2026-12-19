export type ReaderFontExtension = 'ttf' | 'otf';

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
