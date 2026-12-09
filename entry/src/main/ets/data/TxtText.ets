/** Pure streaming text rules shared by the importer and host-side tests. */
export function sniffUnicodeEncoding(sample: Uint8Array): string {
  if (sample.length >= 3 && sample[0] === 0xEF && sample[1] === 0xBB && sample[2] === 0xBF) {
    return 'utf-8';
  }
  if (sample.length >= 2 && sample[0] === 0xFF && sample[1] === 0xFE) {
    return 'utf-16le';
  }
  if (sample.length >= 2 && sample[0] === 0xFE && sample[1] === 0xFF) {
    return 'utf-16be';
  }
  // BOM-less UTF-16 is inferred only when there is strong alternating-NUL evidence.
  const pairs: number = Math.floor(sample.length / 2);
  if (pairs < 8) {
    return '';
  }
  let evenZeros: number = 0;
  let oddZeros: number = 0;
  for (let i: number = 0; i < pairs * 2; i += 2) {
    if (sample[i] === 0) {
      evenZeros++;
    }
    if (sample[i + 1] === 0) {
      oddZeros++;
    }
  }
  if (oddZeros / pairs > 0.35 && evenZeros / pairs < 0.05) {
    return 'utf-16le';
  }
  if (evenZeros / pairs > 0.35 && oddZeros / pairs < 0.05) {
    return 'utf-16be';
  }
  return '';
}

export function isChapterHeading(line: string): boolean {
  const text: string = line.trim();
  if (text.length === 0 || text.length > 120) {
    return false;
  }
  if (/^第[0-9零〇○一二两三四五六七八九十百千万亿壹贰叁肆伍陆柒捌玖拾佰仟]+[章回卷节部篇]/.test(text)) {
    return true;
  }
  if (/^(chapter|part|book)\s+(\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b/i.test(text)) {
    return true;
  }
  return /^(序章|序言|前言|楔子|引子|后记|尾声|终章|附录)($|\s|[：:、.．—-])/.test(text);
}

function safePrefixLength(text: string, start: number, count: number): number {
  let length: number = Math.min(count, text.length - start);
  if (length > 0 && start + length < text.length) {
    const last: number = text.charCodeAt(start + length - 1);
    const next: number = text.charCodeAt(start + length);
    if (last >= 0xD800 && last <= 0xDBFF && next >= 0xDC00 && next <= 0xDFFF) {
      length--;
    }
  }
  return length;
}

export type SegmentConsumer = (title: string, text: string, index: number) => void;

/** Keeps memory bounded even for multi-megabyte files without a single newline. */
export class TxtSegmenter {
  private pending: string = '';
  private text: string = '';
  private baseTitle: string = '正文';
  private continuation: number = 0;
  private count: number = 0;
  private pendingCR: boolean = false;
  private fragmentedLine: boolean = false;
  private started: boolean = false;
  private ended: boolean = false;
  private nonWhitespace: boolean = false;
  private limit: number;
  private consume: SegmentConsumer;

  constructor(consume: SegmentConsumer, limit: number = 32768) {
    this.consume = consume;
    this.limit = Math.max(256, Math.floor(limit));
  }

  push(raw: string): void {
    if (this.ended) {
      throw new Error('文本分段已经结束');
    }
    if (raw.length === 0) {
      return;
    }
    let input: string = raw;
    if (!this.started) {
      this.started = true;
      if (input.charCodeAt(0) === 0xFEFF) {
        input = input.substring(1);
      }
    }
    if (this.pendingCR) {
      input = '\r' + input;
      this.pendingCR = false;
    }
    if (input.endsWith('\r')) {
      input = input.substring(0, input.length - 1);
      this.pendingCR = true;
    }
    input = input.replace(/\r\n?/g, '\n');
    if (!this.nonWhitespace && input.trim().length > 0) {
      this.nonWhitespace = true;
    }
    this.pending += input;
    this.drain(false);
  }

  finish(): number {
    if (this.ended) {
      return this.count;
    }
    this.ended = true;
    if (this.pendingCR) {
      this.pending += '\n';
      this.pendingCR = false;
    }
    this.drain(true);
    this.flush();
    if (!this.nonWhitespace) {
      throw new Error('TXT 文件没有可阅读的正文');
    }
    return this.count;
  }

  private drain(final: boolean): void {
    while (this.pending.length > 0) {
      const newline: number = this.pending.indexOf('\n');
      if (newline >= 0) {
        const line: string = this.pending.substring(0, newline + 1);
        this.pending = this.pending.substring(newline + 1);
        this.line(line, !this.fragmentedLine);
        this.fragmentedLine = false;
      } else if (this.pending.length >= this.limit) {
        const length: number = safePrefixLength(this.pending, 0, this.limit);
        const fragment: string = this.pending.substring(0, length);
        this.pending = this.pending.substring(length);
        this.line(fragment, false);
        this.fragmentedLine = true;
      } else if (final) {
        const line: string = this.pending;
        this.pending = '';
        this.line(line, !this.fragmentedLine);
        this.fragmentedLine = false;
      } else {
        break;
      }
    }
  }

  private line(value: string, mayBeHeading: boolean): void {
    if (mayBeHeading && isChapterHeading(value)) {
      this.flush();
      this.baseTitle = value.trim();
      this.continuation = 0;
    }
    let position: number = 0;
    while (position < value.length) {
      const room: number = this.limit - this.text.length;
      const length: number = safePrefixLength(value, position, room);
      if (length === 0) {
        this.flush();
        continue;
      }
      this.text += value.substring(position, position + length);
      position += length;
      if (this.text.length === this.limit) {
        this.flush();
      }
    }
  }

  private flush(): void {
    if (this.text.length === 0) {
      return;
    }
    if (this.count >= 20000) {
      throw new Error('TXT 分段超过 20000，无法导入');
    }
    const title: string = this.continuation === 0 ? this.baseTitle :
      this.baseTitle + '（续' + this.continuation.toString() + '）';
    this.consume(title, this.text, this.count);
    this.count++;
    this.continuation++;
    this.text = '';
  }
}
