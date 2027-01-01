import { ReaderFontExtension, READER_FONT_MAX_BYTES } from '../model/ReaderFontModels';

export interface ParsedOpenTypeFont {
  name: string;
}

interface FontTable {
  tag: string;
  offset: number;
  length: number;
  checksum: number;
}

interface CffIndex {
  next: number;
  starts: number[];
  ends: number[];
}

/** [API 12+] Bounded SFNT structure validation. FontFace.load still owns engine decoding. */
class FontStructure {
  private bytes: Uint8Array;
  private view: DataView;
  private tables: Map<string, FontTable> = new Map<string, FontTable>();
  private glyphCount: number = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.view = new DataView(bytes.buffer as ArrayBuffer, bytes.byteOffset, bytes.byteLength);
  }

  parse(extension: ReaderFontExtension): ParsedOpenTypeFont {
    const size: number = this.bytes.byteLength;
    if (size < 32 || size > READER_FONT_MAX_BYTES) {
      throw new Error('字体文件须为 32 字节至 ' + (READER_FONT_MAX_BYTES / (1024 * 1024)).toString() + ' MiB');
    }
    const signature: number = this.view.getUint32(0);
    if (signature !== 0x00010000 && signature !== 0x4f54544f) {
      throw new Error('字体签名无效；仅接受 TrueType/OpenType SFNT');
    }
    if ((signature === 0x00010000 && extension !== 'ttf') || (signature === 0x4f54544f && extension !== 'otf')) {
      throw new Error('字体扩展名与内部格式不匹配');
    }
    const count: number = this.view.getUint16(4);
    const directoryEnd: number = 12 + count * 16;
    if (count === 0 || count > 256 || directoryEnd > size) throw new Error('字体表目录无效');
    let power: number = 1;
    let selector: number = 0;
    while (power * 2 <= count) { power *= 2; selector++; }
    if (this.view.getUint16(6) !== power * 16 || this.view.getUint16(8) !== selector ||
      this.view.getUint16(10) !== count * 16 - power * 16) throw new Error('字体表检索参数无效');
    const ordered: FontTable[] = [];
    for (let index: number = 0; index < count; index++) {
      const at: number = 12 + index * 16;
      const tag: string = String.fromCharCode(this.bytes[at], this.bytes[at + 1], this.bytes[at + 2], this.bytes[at + 3]);
      const table: FontTable = {
        tag: tag, offset: this.view.getUint32(at + 8), length: this.view.getUint32(at + 12),
        checksum: this.view.getUint32(at + 4)
      };
      if (!/^[\x20-\x7e]{4}$/.test(tag) || this.tables.has(tag) || table.offset % 4 !== 0 ||
        table.offset < directoryEnd || table.offset > size || table.length > size - table.offset) {
        throw new Error('字体表目录包含重复、重叠或越界项目');
      }
      this.tables.set(tag, table);
      if (table.length > 0) ordered.push(table);
      if (this.checksum(table.offset, table.length, tag === 'head' ? table.offset + 8 : -1) !== table.checksum) {
        throw new Error('字体表校验和不匹配：' + tag);
      }
    }
    ordered.sort((left: FontTable, right: FontTable): number => left.offset - right.offset);
    for (let index: number = 1; index < ordered.length; index++) {
      if (ordered[index].offset < ordered[index - 1].offset + ordered[index - 1].length) {
        throw new Error('字体表内容重叠');
      }
    }
    if (this.checksum(0, size, -1) !== 0xb1b0afba) throw new Error('字体整体校验和不匹配');
    const head: FontTable = this.table('head', 54);
    const maxp: FontTable = this.table('maxp', signature === 0x00010000 ? 32 : 6);
    const hhea: FontTable = this.table('hhea', 36);
    this.table('post', 32);
    this.table('OS/2', 68);
    if (this.view.getUint32(head.offset) !== 0x00010000 || this.view.getUint32(head.offset + 12) !== 0x5f0f3cf5 ||
      this.view.getUint16(head.offset + 18) < 16 || this.view.getUint16(head.offset + 18) > 16384 ||
      this.view.getInt16(head.offset + 52) !== 0 || this.view.getUint32(hhea.offset) !== 0x00010000 ||
      this.view.getInt16(hhea.offset + 32) !== 0) throw new Error('字体度量头无效');
    const maxpVersion: number = this.view.getUint32(maxp.offset);
    if (maxpVersion !== (signature === 0x00010000 ? 0x00010000 : 0x00005000)) {
      throw new Error('字体轮廓与 maxp 版本不匹配');
    }
    this.glyphCount = this.view.getUint16(maxp.offset + 4);
    const metrics: number = this.view.getUint16(hhea.offset + 34);
    if (this.glyphCount === 0 || metrics === 0 || metrics > this.glyphCount) throw new Error('字体字形度量数量无效');
    this.table('hmtx', metrics * 4 + (this.glyphCount - metrics) * 2);
    const name: string = this.names();
    this.cmap();
    if (signature === 0x00010000) this.trueType(head);
    else this.cff();
    return { name: name };
  }

  private table(tag: string, minimum: number): FontTable {
    const value: FontTable | undefined = this.tables.get(tag);
    if (value === undefined || value.length < minimum) throw new Error('字体缺少有效表：' + tag);
    return value;
  }

  private checksum(start: number, length: number, excluded: number): number {
    let sum: number = 0;
    for (let index: number = 0; index < length; index += 4) {
      let word: number = 0;
      for (let part: number = 0; part < 4; part++) {
        const at: number = start + index + part;
        const value: number = index + part < length && (excluded < 0 || at < excluded || at >= excluded + 4) ? this.bytes[at] : 0;
        word = word * 256 + value;
      }
      sum = (sum + word) >>> 0;
    }
    return sum;
  }

  private names(): string {
    const name: FontTable = this.table('name', 6);
    const version: number = this.view.getUint16(name.offset);
    const count: number = this.view.getUint16(name.offset + 2);
    const strings: number = this.view.getUint16(name.offset + 4);
    let recordsEnd: number = 6 + count * 12;
    if (version > 1 || count === 0 || count > 4096 || recordsEnd > name.length) throw new Error('字体名称表结构无效');
    if (version === 1) {
      if (recordsEnd + 2 > name.length) throw new Error('字体语言名称记录无效');
      const languages: number = this.view.getUint16(name.offset + recordsEnd);
      recordsEnd += 2 + languages * 4;
      if (recordsEnd > name.length) throw new Error('字体语言名称记录越界');
      for (let index: number = 0; index < languages; index++) {
        const at: number = name.offset + 6 + count * 12 + 2 + index * 4;
        const length: number = this.view.getUint16(at);
        const relative: number = this.view.getUint16(at + 2);
        if (relative + length > name.length - strings || length % 2 !== 0) throw new Error('字体语言名称字符串越界');
      }
    }
    if (strings < recordsEnd || strings > name.length) throw new Error('字体名称字符串区域无效');
    let family: string = '';
    let preferred: string = '';
    for (let index: number = 0; index < count; index++) {
      const at: number = name.offset + 6 + index * 12;
      const platform: number = this.view.getUint16(at);
      const encoding: number = this.view.getUint16(at + 2);
      const id: number = this.view.getUint16(at + 6);
      const length: number = this.view.getUint16(at + 8);
      const relative: number = this.view.getUint16(at + 10);
      if (relative + length > name.length - strings) throw new Error('字体名称记录偏移无效');
      const unicode: boolean = platform === 0 || (platform === 3 && (encoding === 0 || encoding === 1 || encoding === 10));
      if (!unicode || (id !== 1 && id !== 16) || length === 0) continue;
      if (length % 2 !== 0) throw new Error('字体 Unicode 名称长度无效');
      let label: string = '';
      for (let offset: number = 0; offset < length; offset += 2) {
        const code: number = this.view.getUint16(name.offset + strings + relative + offset);
        if (code !== 0 && code >= 32 && (code < 0x7f || code > 0x9f)) label += String.fromCharCode(code);
      }
      label = label.replace(/\s+/g, ' ').trim().substring(0, 80);
      if (id === 16 && preferred.length === 0) preferred = label;
      if (id === 1 && family.length === 0) family = label;
    }
    const result: string = preferred.length > 0 ? preferred : family;
    if (result.length === 0) throw new Error('字体名称表缺少可显示的 Unicode 字体族名称');
    return result;
  }

  private cmap(): void {
    const table: FontTable = this.table('cmap', 4);
    const count: number = this.view.getUint16(table.offset + 2);
    if (this.view.getUint16(table.offset) !== 0 || count === 0 || count > 256 || 4 + count * 8 > table.length) {
      throw new Error('字体字符映射目录无效');
    }
    const seen: Set<number> = new Set<number>();
    let unicode: boolean = false;
    for (let index: number = 0; index < count; index++) {
      const record: number = table.offset + 4 + index * 8;
      const platform: number = this.view.getUint16(record);
      const encoding: number = this.view.getUint16(record + 2);
      const relative: number = this.view.getUint32(record + 4);
      if (relative < 4 + count * 8 || relative + 2 > table.length) throw new Error('字体字符映射偏移无效');
      const at: number = table.offset + relative;
      const format: number = this.view.getUint16(at);
      const wide: boolean = format === 8 || format === 10 || format === 12 || format === 13;
      const minimum: number = format === 14 ? 10 : wide ? 12 : 6;
      if (relative + minimum > table.length) throw new Error('字体字符映射头截断');
      const length: number = format === 14 ? this.view.getUint32(at + 2) :
        wide ? this.view.getUint32(at + 4) : this.view.getUint16(at + 2);
      if (length < minimum || length > table.length - relative) throw new Error('字体字符映射长度无效');
      if ((platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10))) &&
        (format === 0 || format === 4 || format === 6 || format === 10 || format === 12 || format === 13)) unicode = true;
      if (seen.has(relative)) continue;
      seen.add(relative);
      if (format === 0) {
        if (length !== 262) throw new Error('字体 cmap 0 长度无效');
        for (let offset: number = 6; offset < 262; offset++) this.glyph(this.bytes[at + offset]);
      } else if (format === 4) this.cmap4(at, length);
      else if (format === 6 || format === 10) {
        const base: number = format === 6 ? 10 : 20;
        if (length < base) throw new Error('字体字符映射数组截断');
        const first: number = format === 6 ? this.view.getUint16(at + 6) : this.view.getUint32(at + 12);
        const entries: number = format === 6 ? this.view.getUint16(at + 8) : this.view.getUint32(at + 16);
        if (entries > (length - base) / 2 || first + entries > (format === 6 ? 0x10000 : 0x110000)) {
          throw new Error('字体字符映射数组越界');
        }
        for (let offset: number = 0; offset < entries; offset++) this.glyph(this.view.getUint16(at + base + offset * 2));
      } else if (format === 12 || format === 13) this.cmapGroups(at, length, format);
      else if (format === 14) this.cmapVariation(at, length);
      else if (platform === 0 || platform === 3) throw new Error('尚不支持此字体的字符映射格式');
    }
    if (!unicode) throw new Error('字体缺少受支持的 Unicode 字符映射');
  }

  private glyph(value: number): void {
    if (value >= this.glyphCount) throw new Error('字体字符映射指向不存在的字形');
  }

  private cmap4(at: number, length: number): void {
    if (length < 24) throw new Error('字体 cmap 4 头截断');
    const doubled: number = this.view.getUint16(at + 6);
    const count: number = doubled / 2;
    if (doubled === 0 || doubled % 2 !== 0 || 16 + count * 8 > length ||
      this.view.getUint16(at + 14 + count * 2) !== 0) throw new Error('字体 cmap 4 分段无效');
    let previous: number = -1;
    for (let index: number = 0; index < count; index++) {
      const end: number = this.view.getUint16(at + 14 + index * 2);
      const start: number = this.view.getUint16(at + 16 + count * 2 + index * 2);
      const delta: number = this.view.getInt16(at + 16 + count * 4 + index * 2);
      const rangeAt: number = at + 16 + count * 6 + index * 2;
      const range: number = this.view.getUint16(rangeAt);
      if (start > end || start <= previous || range % 2 !== 0 || (index === count - 1 && end !== 0xffff)) {
        throw new Error('字体 cmap 4 范围无效');
      }
      for (let code: number = start; code <= end; code++) {
        let glyph: number = (code + delta) & 0xffff;
        if (range !== 0) {
          const address: number = rangeAt + range + (code - start) * 2;
          if (address < at + 16 + count * 8 || address + 2 > at + length) throw new Error('字体 cmap 4 字形偏移越界');
          glyph = this.view.getUint16(address);
          if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
        }
        this.glyph(glyph);
      }
      previous = end;
    }
  }

  private cmapGroups(at: number, length: number, format: number): void {
    if (length < 16) throw new Error('字体 cmap 分组头截断');
    const count: number = this.view.getUint32(at + 12);
    if (count > (length - 16) / 12) throw new Error('字体 cmap 分组越界');
    let previous: number = -1;
    for (let index: number = 0; index < count; index++) {
      const address: number = at + 16 + index * 12;
      const first: number = this.view.getUint32(address);
      const last: number = this.view.getUint32(address + 4);
      const glyph: number = this.view.getUint32(address + 8);
      if (first > last || first <= previous || last > 0x10ffff) throw new Error('字体 cmap 分组范围无效');
      this.glyph(glyph + (format === 12 ? last - first : 0));
      previous = last;
    }
  }

  private cmapVariation(at: number, length: number): void {
    const count: number = this.view.getUint32(at + 6);
    if (count > (length - 10) / 11) throw new Error('字体 cmap 变体记录越界');
    let previous: number = -1;
    for (let index: number = 0; index < count; index++) {
      const record: number = at + 10 + index * 11;
      const selector: number = this.bytes[record] * 65536 + this.view.getUint16(record + 1);
      if (selector <= previous || selector > 0x10ffff) throw new Error('字体 cmap 变体选择符无效');
      previous = selector;
      for (let kind: number = 0; kind < 2; kind++) {
        const offset: number = this.view.getUint32(record + 3 + kind * 4);
        if (offset === 0) continue;
        if (offset < 10 + count * 11 || offset + 4 > length) throw new Error('字体 cmap 变体偏移越界');
        const entries: number = this.view.getUint32(at + offset);
        const step: number = kind === 0 ? 4 : 5;
        if (entries > (length - offset - 4) / step) throw new Error('字体 cmap 变体数组越界');
        let last: number = -1;
        for (let item: number = 0; item < entries; item++) {
          const address: number = at + offset + 4 + item * step;
          const code: number = this.bytes[address] * 65536 + this.view.getUint16(address + 1);
          const end: number = code + (kind === 0 ? this.bytes[address + 3] : 0);
          if (code <= last || end > 0x10ffff) throw new Error('字体 cmap 变体字符范围无效');
          if (kind === 1) this.glyph(this.view.getUint16(address + 3));
          last = end;
        }
      }
    }
  }

  private trueType(head: FontTable): void {
    const format: number = this.view.getInt16(head.offset + 50);
    if (format !== 0 && format !== 1) throw new Error('字体 loca 格式无效');
    const step: number = format === 0 ? 2 : 4;
    const loca: FontTable = this.table('loca', (this.glyphCount + 1) * step);
    const glyf: FontTable = this.table('glyf', 0);
    const offsets: number[] = [];
    const references: number[][] = [];
    let previous: number = 0;
    for (let index: number = 0; index <= this.glyphCount; index++) {
      const value: number = format === 0 ? this.view.getUint16(loca.offset + index * 2) * 2 :
        this.view.getUint32(loca.offset + index * 4);
      if (value < previous || value > glyf.length || value % 2 !== 0) throw new Error('字体 loca 字形范围无效');
      offsets.push(value);
      previous = value;
    }
    for (let index: number = 0; index < this.glyphCount; index++) {
      const at: number = glyf.offset + offsets[index];
      const end: number = glyf.offset + offsets[index + 1];
      const components: number[] = [];
      references.push(components);
      if (at === end) continue;
      if (end - at < 10) throw new Error('字体字形头截断');
      const contours: number = this.view.getInt16(at);
      if (this.view.getInt16(at + 2) > this.view.getInt16(at + 6) ||
        this.view.getInt16(at + 4) > this.view.getInt16(at + 8)) throw new Error('字体字形边界无效');
      if (contours >= 0) this.simpleGlyph(at + 10, end, contours);
      else if (contours === -1) this.compositeGlyph(at + 10, end, components);
      else throw new Error('字体轮廓数量无效');
    }
    // A composite cycle can make even a small valid SFNT exhaust an engine's recursion budget.
    const marks: number[] = new Array<number>(this.glyphCount).fill(0);
    for (let start: number = 0; start < this.glyphCount; start++) {
      const stack: number[] = [start];
      const positions: number[] = [0];
      while (stack.length > 0) {
        const top: number = stack.length - 1;
        const glyph: number = stack[top];
        if (marks[glyph] === 2) { stack.pop(); positions.pop(); continue; }
        marks[glyph] = 1;
        if (positions[top] >= references[glyph].length) {
          marks[glyph] = 2; stack.pop(); positions.pop(); continue;
        }
        const child: number = references[glyph][positions[top]++];
        if (marks[child] === 1 || stack.length > 64) throw new Error('字体复合字形循环或嵌套过深');
        if (marks[child] === 0) { stack.push(child); positions.push(0); }
      }
    }
  }

  private simpleGlyph(at: number, end: number, contours: number): void {
    if (at + contours * 2 + 2 > end) throw new Error('字体轮廓端点截断');
    let points: number = 0;
    for (let index: number = 0; index < contours; index++) {
      const next: number = this.view.getUint16(at + index * 2) + 1;
      if (next <= points) throw new Error('字体轮廓端点顺序无效');
      points = next;
    }
    at += contours * 2;
    const instructionLength: number = this.view.getUint16(at);
    at += 2 + instructionLength;
    if (at > end) throw new Error('字体字形指令截断');
    let decoded: number = 0;
    let coordinateBytes: number = 0;
    while (decoded < points) {
      if (at >= end) throw new Error('字体字形标志截断');
      const flag: number = this.bytes[at++];
      let repeat: number = 1;
      if ((flag & 8) !== 0) {
        if (at >= end) throw new Error('字体字形重复标志截断');
        repeat += this.bytes[at++];
      }
      decoded += repeat;
      if (decoded > points) throw new Error('字体字形重复标志越界');
      coordinateBytes += repeat * (((flag & 2) !== 0 ? 1 : (flag & 16) !== 0 ? 0 : 2) +
        ((flag & 4) !== 0 ? 1 : (flag & 32) !== 0 ? 0 : 2));
    }
    if (coordinateBytes > end - at) throw new Error('字体字形坐标截断');
  }

  private compositeGlyph(at: number, end: number, components: number[]): void {
    let flags: number = 0;
    do {
      if (at + 4 > end || components.length >= 1024) throw new Error('字体复合字形记录截断');
      flags = this.view.getUint16(at);
      const glyph: number = this.view.getUint16(at + 2);
      this.glyph(glyph);
      components.push(glyph);
      const transforms: number = ((flags & 8) !== 0 ? 1 : 0) + ((flags & 64) !== 0 ? 1 : 0) + ((flags & 128) !== 0 ? 1 : 0);
      if (transforms > 1 || (flags & 0xe000) !== 0) throw new Error('字体复合字形标志无效');
      at += 4 + ((flags & 1) !== 0 ? 4 : 2) + ((flags & 8) !== 0 ? 2 : (flags & 64) !== 0 ? 4 : (flags & 128) !== 0 ? 8 : 0);
      if (at > end) throw new Error('字体复合字形变换截断');
    } while ((flags & 32) !== 0);
    if ((flags & 256) !== 0 && (at + 2 > end || this.view.getUint16(at) > end - at - 2)) {
      throw new Error('字体复合字形指令截断');
    }
  }

  private cffIndex(at: number, end: number): CffIndex {
    if (at + 2 > end) throw new Error('字体 CFF INDEX 头截断');
    const count: number = this.view.getUint16(at);
    if (count === 0) return { next: at + 2, starts: [], ends: [] };
    if (at + 3 > end) throw new Error('字体 CFF INDEX 偏移头截断');
    const step: number = this.bytes[at + 2];
    const data: number = at + 3 + (count + 1) * step;
    if (step < 1 || step > 4 || data > end) throw new Error('字体 CFF INDEX 偏移格式无效');
    const starts: number[] = [];
    const ends: number[] = [];
    let previous: number = 0;
    for (let index: number = 0; index <= count; index++) {
      let offset: number = 0;
      for (let part: number = 0; part < step; part++) offset = offset * 256 + this.bytes[at + 3 + index * step + part];
      if ((index === 0 && offset !== 1) || offset < previous || offset > end - data + 1) {
        throw new Error('字体 CFF INDEX 对象越界');
      }
      if (index < count) starts.push(data + offset - 1);
      if (index > 0) ends.push(data + offset - 1);
      previous = offset;
    }
    return { next: data + previous - 1, starts: starts, ends: ends };
  }

  private cffDict(at: number, end: number): Map<number, number[]> {
    const values: Map<number, number[]> = new Map<number, number[]>();
    let stack: number[] = [];
    while (at < end) {
      const code: number = this.bytes[at++];
      if (code <= 21) {
        let op: number = code;
        if (code === 12) {
          if (at >= end) throw new Error('字体 CFF DICT 操作符截断');
          op = 1200 + this.bytes[at++];
        }
        values.set(op, stack);
        stack = [];
      } else {
        let value: number = 0;
        const extra: number = code === 28 ? 2 : code === 29 ? 4 : code >= 247 && code <= 254 ? 1 : 0;
        if (at + extra > end || stack.length >= 48) throw new Error('字体 CFF DICT 数值截断');
        if (code === 28) value = this.view.getInt16(at);
        else if (code === 29) value = this.view.getInt32(at);
        else if (code >= 32 && code <= 246) value = code - 139;
        else if (code >= 247 && code <= 250) value = (code - 247) * 256 + this.bytes[at] + 108;
        else if (code >= 251 && code <= 254) value = -(code - 251) * 256 - this.bytes[at] - 108;
        else if (code === 30) {
          let ended: boolean = false;
          while (at < end && !ended) {
            const real: number = this.bytes[at++];
            if ((real >> 4) === 13 || (real & 15) === 13) throw new Error('字体 CFF 实数格式无效');
            ended = (real >> 4) === 15 || (real & 15) === 15;
          }
          if (!ended) throw new Error('字体 CFF 实数截断');
        } else throw new Error('字体 CFF DICT 数值格式无效');
        at += extra;
        stack.push(value);
      }
    }
    if (stack.length > 0) throw new Error('字体 CFF DICT 缺少操作符');
    return values;
  }

  private cff(): void {
    const table: FontTable = this.table('CFF ', 4);
    const end: number = table.offset + table.length;
    const headerSize: number = this.bytes[table.offset + 2];
    if (this.bytes[table.offset] !== 1 || headerSize < 4 || headerSize > table.length ||
      this.bytes[table.offset + 3] < 1 || this.bytes[table.offset + 3] > 4) throw new Error('字体 CFF 头无效');
    const names: CffIndex = this.cffIndex(table.offset + headerSize, end);
    const top: CffIndex = this.cffIndex(names.next, end);
    if (names.starts.length !== 1 || names.starts[0] === names.ends[0] || top.starts.length !== 1) {
      throw new Error('字体 CFF 字体目录无效');
    }
    const strings: CffIndex = this.cffIndex(top.next, end);
    const globals: CffIndex = this.cffIndex(strings.next, end);
    const dict: Map<number, number[]> = this.cffDict(top.starts[0], top.ends[0]);
    const charStrings: number[] | undefined = dict.get(17);
    if (charStrings === undefined || charStrings.length !== 1 || !Number.isInteger(charStrings[0]) ||
      charStrings[0] < globals.next - table.offset || charStrings[0] >= table.length) throw new Error('字体 CFF 缺少字形程序');
    const glyphs: CffIndex = this.cffIndex(table.offset + charStrings[0], end);
    if (glyphs.starts.length !== this.glyphCount) throw new Error('字体 CFF 字形数量不匹配');
    for (let index: number = 0; index < glyphs.starts.length; index++) {
      if (glyphs.starts[index] === glyphs.ends[index]) throw new Error('字体 CFF 字形程序为空');
    }
    const privateValues: number[] | undefined = dict.get(18);
    if (privateValues !== undefined) this.cffPrivate(table, privateValues);
    const fdArray: number[] | undefined = dict.get(1236);
    if (dict.has(1230)) {
      if (fdArray === undefined || fdArray.length !== 1 || fdArray[0] < 0 || fdArray[0] >= table.length) {
        throw new Error('字体 CFF CID 字体目录无效');
      }
      const fonts: CffIndex = this.cffIndex(table.offset + fdArray[0], end);
      if (fonts.starts.length === 0 || fonts.starts.length > 256) throw new Error('字体 CFF FDArray 数量无效');
      for (let index: number = 0; index < fonts.starts.length; index++) {
        const font: Map<number, number[]> = this.cffDict(fonts.starts[index], fonts.ends[index]);
        const values: number[] | undefined = font.get(18);
        if (values === undefined) throw new Error('字体 CFF CID 缺少私有字典');
        this.cffPrivate(table, values);
      }
      this.cffFdSelect(table, dict.get(1237), fonts.starts.length);
    }
    const charset: number[] | undefined = dict.get(15);
    if (charset !== undefined && (charset.length !== 1 || charset[0] < 0 || charset[0] >= table.length)) {
      throw new Error('字体 CFF charset 偏移无效');
    }
    if (charset !== undefined && charset[0] > 2) this.cffCharset(table, charset[0]);
  }

  private cffPrivate(table: FontTable, values: number[]): void {
    if (values.length !== 2 || !Number.isInteger(values[0]) || !Number.isInteger(values[1]) ||
      values[0] < 0 || values[1] < 0 || values[1] + values[0] > table.length) throw new Error('字体 CFF 私有字典越界');
    const start: number = table.offset + values[1];
    const dict: Map<number, number[]> = this.cffDict(start, start + values[0]);
    const subrs: number[] | undefined = dict.get(19);
    if (subrs !== undefined) {
      if (subrs.length !== 1 || !Number.isInteger(subrs[0]) || subrs[0] < values[0] ||
        values[1] + subrs[0] >= table.length) throw new Error('字体 CFF 局部子程序越界');
      this.cffIndex(start + subrs[0], table.offset + table.length);
    }
  }

  private cffFdSelect(table: FontTable, values: number[] | undefined, count: number): void {
    if (values === undefined || values.length !== 1 || !Number.isInteger(values[0]) || values[0] < 0 || values[0] >= table.length) {
      throw new Error('字体 CFF FDSelect 偏移无效');
    }
    let at: number = table.offset + values[0];
    const end: number = table.offset + table.length;
    const format: number = this.bytes[at++];
    if (format === 0) {
      if (at + this.glyphCount > end) throw new Error('字体 CFF FDSelect 截断');
      for (let index: number = 0; index < this.glyphCount; index++) {
        if (this.bytes[at + index] >= count) throw new Error('字体 CFF 字体索引无效');
      }
    } else if (format === 3) {
      if (at + 2 > end) throw new Error('字体 CFF FDSelect 头截断');
      const ranges: number = this.view.getUint16(at);
      at += 2;
      if (ranges === 0 || at + ranges * 3 + 2 > end) throw new Error('字体 CFF FDSelect 范围截断');
      let previous: number = -1;
      for (let index: number = 0; index < ranges; index++) {
        const first: number = this.view.getUint16(at + index * 3);
        if ((index === 0 && first !== 0) || first <= previous || first >= this.glyphCount ||
          this.bytes[at + index * 3 + 2] >= count) throw new Error('字体 CFF FDSelect 范围无效');
        previous = first;
      }
      if (this.view.getUint16(at + ranges * 3) !== this.glyphCount) throw new Error('字体 CFF FDSelect 结束位置无效');
    } else throw new Error('字体 CFF FDSelect 格式不受支持');
  }

  private cffCharset(table: FontTable, offset: number): void {
    let at: number = table.offset + offset;
    const end: number = table.offset + table.length;
    const format: number = this.bytes[at++];
    let covered: number = 1;
    if (format === 0) {
      if (at + (this.glyphCount - 1) * 2 > end) throw new Error('字体 CFF charset 截断');
      return;
    }
    if (format !== 1 && format !== 2) throw new Error('字体 CFF charset 格式无效');
    const step: number = format === 1 ? 3 : 4;
    while (covered < this.glyphCount) {
      if (at + step > end) throw new Error('字体 CFF charset 范围截断');
      covered += 1 + (format === 1 ? this.bytes[at + 2] : this.view.getUint16(at + 2));
      at += step;
    }
    if (covered !== this.glyphCount) throw new Error('字体 CFF charset 数量不匹配');
  }
}

export function parseOpenTypeFont(bytes: Uint8Array, extension: ReaderFontExtension): ParsedOpenTypeFont {
  return new FontStructure(bytes).parse(extension);
}
