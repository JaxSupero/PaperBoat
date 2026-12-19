import { PUBLICATION_CSP } from './security.js';
const XHTML = 'http://www.w3.org/1999/xhtml';
const textSources = new WeakMap();
export const textSourceOf = doc => textSources.get(doc);
export function textRange(doc, start, end = start) {
  const text = textSources.get(doc);
  if (typeof text !== 'string') return null;
  const paragraphs = Array.from(doc.querySelector('body').children).filter(el => el.localName === 'p');
  const point = offset => {
    let remaining = Math.max(0, Math.min(text.length, offset));
    for (const p of paragraphs) {
      const node = p.firstChild;
      const length = p.textContent === '\u00a0' ? 0 : p.textContent.length;
      if (remaining <= length) return [node, remaining];
      remaining -= length + 1;
    }
    const node = paragraphs.at(-1)?.firstChild;
    return [node, node?.length || 0];
  };
  const [startNode, startOffset] = point(start);
  const [endNode, endOffset] = point(end);
  if (!startNode || !endNode) return null;
  const range = doc.createRange();
  range.setStart(startNode, startOffset);
  range.setEnd(endNode, endOffset);
  return range;
}
export function makeTextBook(manifest, requestChapter) {
  const chapters = manifest.chapters;
  if (!Array.isArray(chapters) || !chapters.length || chapters.length > 20000) throw new Error('TXT 没有可阅读的章节');
  const urls = new Map();
  const texts = new Map();
  const read = async index => {
    if (texts.has(index)) return texts.get(index);
    const text = await requestChapter(index);
    if (typeof text !== 'string' || text.length > 1024 * 1024) throw new Error('TXT 章节超出分段限制');
    texts.set(index, text);
    while (texts.size > 3) texts.delete(texts.keys().next().value);
    return text;
  };
  const createDocument = async index => {
    const text = await read(index);
    const doc = document.implementation.createDocument(XHTML, 'html');
    doc.documentElement.setAttribute('lang', 'zh-CN');
    const head = doc.createElementNS(XHTML, 'head');
    const csp = doc.createElementNS(XHTML, 'meta');
    csp.setAttribute('http-equiv', 'Content-Security-Policy');
    csp.setAttribute('content', PUBLICATION_CSP);
    head.append(csp);
    const title = doc.createElementNS(XHTML, 'title');
    title.textContent = chapters[index].title || manifest.title;
    head.append(title);
    const body = doc.createElementNS(XHTML, 'body');
    const heading = doc.createElementNS(XHTML, 'h2');
    heading.textContent = chapters[index].title;
    heading.setAttribute('id', 'chapter-heading');
    body.append(heading);
    for (const [i, line] of text.replaceAll('\r\n', '\n').replaceAll('\r', '\n').split('\n').entries()) {
      const p = doc.createElementNS(XHTML, 'p');
      p.setAttribute('id', `p-${i}`);
      p.textContent = line || '\u00a0';
      body.append(p);
    }
    doc.documentElement.append(head, body);
    textSources.set(doc, text.replaceAll('\r\n', '\n').replaceAll('\r', '\n'));
    return doc;
  };
  const indexOf = href => {
    const match = /^txt:(\d+)(?:#(.*))?$/.exec(href);
    if (!match || +match[1] >= chapters.length) throw new Error('TXT 目录地址无效');
    return [+match[1], match[2]];
  };
  return {
    format: 'txt',
    metadata: { title: manifest.title, language: 'zh-CN' },
    toc: chapters.map((c, index) => ({ label: c.title || `第 ${index + 1} 节`, href: `txt:${index}` })),
    sections: chapters.map((c, index) => ({
      id: `chapter-${index}`,
      continuation: index > 0 && /（续\d+）$/.test(c.title || ''),
      size: Math.max(1, c.charCount || c.size || 1),
      load: async () => {
        if (!urls.has(index)) urls.set(index, URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(await createDocument(index))], { type: 'application/xhtml+xml' })));
        return urls.get(index);
      },
      unload: () => { if (urls.has(index)) URL.revokeObjectURL(urls.get(index)); urls.delete(index); },
      createDocument: () => createDocument(index),
      resolveHref: href => href.startsWith('#') ? `txt:${index}${href}` : href,
    })),
    splitTOCHref: href => {
      const [index, fragment] = indexOf(href);
      return [`chapter-${index}`, fragment];
    },
    getTOCFragment: (doc, id) => id ? doc.getElementById(id) : doc.body,
    resolveHref: href => {
      const [index, fragment] = indexOf(href);
      return { index, anchor: fragment ? doc => doc.getElementById(fragment) : () => 0 };
    },
    isExternal: href => !href.startsWith('txt:'),
    destroy: () => { for (const url of urls.values()) URL.revokeObjectURL(url); urls.clear(); texts.clear(); },
  };
}
