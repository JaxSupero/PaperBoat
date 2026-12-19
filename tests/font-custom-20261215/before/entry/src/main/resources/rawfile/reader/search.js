// MIT. Bounded literal matching on detached publication DOM; never attach it.
import { textSourceOf, textRange } from './text-book.js';
const CHUNK = 16384;
const CONTEXT = 60;
const MAX_NODES = 100000;
const skip = new Set(['script', 'style', 'template', 'noscript']);
const blocks = new Set(['address', 'article', 'aside', 'blockquote', 'dd', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'form', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'hr', 'li', 'main', 'nav', 'ol', 'p', 'pre', 'section', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul']);
const pause = () => new Promise(resolve => setTimeout(resolve, 0));
const literal = query => new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
const excerptText = value => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ');
const excerptAt = (text, start, end) => ((start > CONTEXT ? '…' : '')
  + excerptText(text.slice(Math.max(0, start - CONTEXT), end + CONTEXT))
  + (end + CONTEXT < text.length ? '…' : '')).trim().slice(0, 240);
const blockOf = (node, root) => {
  let parent = node.parentElement;
  while (parent) {
    if (blocks.has(parent.localName?.toLowerCase())) return parent;
    if (parent === root) break;
    parent = parent.parentElement;
  }
  return root;
};

// TXT renderer sections are implementation chunks, not textual boundaries.
// A cross-section result uses a point CFI at its start, since a Range cannot
// span two documents. Never include the generated chapter heading in matching.
export function* searchTextBoundary(previous, doc, query) {
  const left = textSourceOf(previous), right = textSourceOf(doc);
  if (typeof left !== 'string' || typeof right !== 'string' || query.length < 2) return;
  const tail = left.slice(-(query.length - 1));
  const joined = tail + right.slice(0, query.length - 1);
  const matcher = literal(query);
  for (let match = matcher.exec(joined); match; match = matcher.exec(joined)) {
    matcher.lastIndex = match.index + (joined.codePointAt(match.index) > 0xffff ? 2 : 1);
    if (match.index >= tail.length || match.index + match[0].length <= tail.length) continue;
    const range = textRange(previous, left.length - tail.length + match.index);
    if (range) yield { range, excerpt: excerptAt(joined, match.index, match.index + match[0].length) };
  }
}

export async function* searchDocument(doc, query, { active, stats, maxCharacters }) {
  const raw = textSourceOf(doc);
  const matcher = literal(query);
  if (typeof raw === 'string') {
    const allowed = Math.max(0, Math.min(raw.length, maxCharacters - stats.characters));
    stats.characters += allowed;
    if (allowed < raw.length) stats.limited = true;
    const text = raw.slice(0, allowed);
    let deadline = performance.now() + 8;
    for (let match = matcher.exec(text); match; match = matcher.exec(text)) {
      if (!active()) return;
      matcher.lastIndex = match.index + (text.codePointAt(match.index) > 0xffff ? 2 : 1);
      const end = match.index + match[0].length;
      const range = textRange(doc, match.index, end);
      if (range) yield { range, excerpt: excerptAt(text, match.index, end) };
      if (performance.now() >= deadline) {
        await pause();
        if (!active()) return;
        stats.onProgress?.();
        deadline = performance.now() + 8;
      }
    }
    return;
  }
  const root = doc.body || doc.querySelector('body') || doc.documentElement;
  if (!root || doc.querySelector('parsererror')) throw new Error('书籍章节不是有效的文档');
  const walker = doc.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION, {
    acceptNode: node => node.nodeType === 1 && skip.has(node.localName?.toLowerCase())
      ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });
  let text = '', pieces = [], nextStart = 0, nodes = 0, previousBlock = null;
  let deadline = performance.now() + 8;
  const point = (offset, end) => {
    let low = 0, high = pieces.length - 1;
    while (low < high) {
      const middle = (low + high) >>> 1;
      if (end ? pieces[middle].end >= offset : pieces[middle].end > offset) high = middle;
      else low = middle + 1;
    }
    const piece = pieces[low];
    return [piece.node, piece.offset + offset - piece.start];
  };
  const matches = function* (final = false) {
    const safeEnd = final ? text.length : Math.max(0, text.length - query.length - CONTEXT);
    matcher.lastIndex = nextStart;
    for (let match = matcher.exec(text); match; match = matcher.exec(text)) {
      if (match.index >= safeEnd && !final) break;
      const advance = match.index + (text.codePointAt(match.index) > 0xffff ? 2 : 1);
      matcher.lastIndex = advance;
      if (match.index < nextStart) continue;
      nextStart = advance;
      const end = match.index + match[0].length;
      const [startNode, startOffset] = point(match.index, false);
      const [endNode, endOffset] = point(end, true);
      const range = doc.createRange();
      range.setStart(startNode, startOffset);
      range.setEnd(endNode, endOffset);
      yield { range, excerpt: excerptAt(text, match.index, end) };
    }
    nextStart = Math.max(nextStart, safeEnd);
    const retain = Math.max(0, nextStart - CONTEXT);
    text = text.slice(retain);
    pieces = pieces.filter(piece => piece.end > retain).map(piece => ({
      node: piece.node, offset: piece.offset + Math.max(0, retain - piece.start),
      start: Math.max(0, piece.start - retain), end: piece.end - retain,
    }));
    nextStart -= retain;
  };
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!active()) return;
    if (++nodes > MAX_NODES) { stats.limited = true; break; }
    const name = node.localName?.toLowerCase();
    if (node.nodeType === 1 && (name === 'br' || blocks.has(name))) {
      for (const match of matches(true)) { if (!active()) return; yield match; }
      text = ''; pieces = []; nextStart = 0; previousBlock = null;
    }
    if (node.nodeType === 3 || node.nodeType === 4) {
      const currentBlock = blockOf(node, root);
      if (previousBlock !== null && currentBlock !== previousBlock) {
        for (const match of matches(true)) { if (!active()) return; yield match; }
        text = ''; pieces = []; nextStart = 0;
      }
      previousBlock = currentBlock;
      const value = node.nodeValue || '';
      for (let offset = 0; offset < value.length; offset += CHUNK) {
        if (!active()) return;
        const allowed = Math.min(CHUNK, maxCharacters - stats.characters);
        if (allowed <= 0) { stats.limited = true; break; }
        const part = value.slice(offset, offset + allowed);
        pieces.push({ node, offset, start: text.length, end: text.length + part.length });
        text += part;
        stats.characters += part.length;
        for (const match of matches()) { if (!active()) return; yield match; }
        if (part.length < Math.min(CHUNK, value.length - offset)) { stats.limited = true; break; }
        if (performance.now() >= deadline) {
          await pause();
          if (!active()) return;
          stats.onProgress?.();
          deadline = performance.now() + 8;
        }
      }
      if (stats.limited) break;
    }
    if (nodes % 128 === 0) {
      await pause();
      if (!active()) return;
      stats.onProgress?.();
      deadline = performance.now() + 8;
    }
  }
  if (!active()) return;
  for (const match of matches(true)) { if (!active()) return; yield match; }
}
