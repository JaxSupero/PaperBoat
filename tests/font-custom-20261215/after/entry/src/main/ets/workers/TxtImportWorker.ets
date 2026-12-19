import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { Chapter, TxtChapterManifest, TxtImportResult, TxtManifest } from '../model/ReaderModels';
import { TxtSegmenter } from '../data/TxtText';
import { detectFileEncoding, writeUtf8File } from '../data/TxtEncoding';

/**
 * Only primitive strings cross the taskpool boundary. Reading, strict streaming
 * decoding, chapter recognition and cache writes all execute off the UI thread.
 */
@Concurrent
export function prepareTxtImport(sourcePath: string, cacheDir: string, bookId: string, title: string): string {
  const encoding: string = detectFileEncoding(sourcePath);
  fileIo.mkdirSync(cacheDir, true);
  const chapters: Chapter[] = [];
  const manifestChapters: TxtChapterManifest[] = [];
  let totalCharacters: number = 0;
  const segmenter: TxtSegmenter = new TxtSegmenter((chapterTitle: string, text: string, index: number): void => {
    const id: string = 'chapter-' + index.toString();
    const path: string = cacheDir + '/' + id + '.txt';
    writeUtf8File(path, text);
    const chapter: Chapter = {
      id: id, bookId: bookId, index: index, title: chapterTitle,
      href: 'txt:' + index.toString(), path: path, charCount: text.length
    };
    chapters.push(chapter);
    const item: TxtChapterManifest = {
      id: id, index: index, title: chapterTitle, href: chapter.href,
      charCount: text.length, size: text.length
    };
    manifestChapters.push(item);
    totalCharacters += text.length;
  });
  const decoder: util.TextDecoder = util.TextDecoder.create(encoding, { fatal: true });
  const source: fileIo.File = fileIo.openSync(sourcePath, fileIo.OpenMode.READ_ONLY);
  try {
    const buffer: ArrayBuffer = new ArrayBuffer(65536);
    while (true) {
      const length: number = fileIo.readSync(source.fd, buffer);
      if (length === 0) {
        break;
      }
      const text: string = decoder.decodeToString(new Uint8Array(buffer, 0, length), { stream: true }) || '';
      if (text.indexOf('\u0000') >= 0) {
        throw new Error('该文件包含二进制内容，无法作为 TXT 导入');
      }
      segmenter.push(text);
    }
    const tail: string = decoder.decodeToString(new Uint8Array(0), { stream: false }) || '';
    segmenter.push(tail);
    segmenter.finish();
  } finally {
    fileIo.closeSync(source);
  }
  const manifest: TxtManifest = {
    bookId: bookId, title: title, encoding: encoding,
    totalCharacters: totalCharacters, chapters: manifestChapters
  };
  const manifestPath: string = cacheDir + '/manifest.json';
  writeUtf8File(manifestPath, JSON.stringify(manifest));
  const result: TxtImportResult = {
    encoding: encoding, totalCharacters: totalCharacters, manifestPath: manifestPath, chapters: chapters
  };
  return JSON.stringify(result);
}
