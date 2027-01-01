// MIT. Application security boundary; no imported publication markup is trusted.
export const PUBLICATION_CSP = "default-src 'none'; script-src 'none'; connect-src 'none'; img-src blob: data:; font-src blob: data:; style-src 'unsafe-inline' blob:; media-src 'none'; frame-src 'none'; child-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const XHTML = 'http://www.w3.org/1999/xhtml';
const forbidden = new Set(['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'base', 'form', 'input', 'button', 'textarea', 'select', 'audio', 'video', 'source', 'applet', 'foreignobject', 'animate', 'animatemotion', 'animatetransform', 'set']);
const compact = value => value.replace(/[\u0000-\u0020\u007f]/g, '');
const localAsset = value => /^(blob:|data:image\/(?:png|jpeg|gif|webp|avif)|data:font\/)/i.test(compact(value));
const cssLocalAsset = value => /^(?:blob:|data:|#)/i.test(value.trim());
const cssWhitespace = char => /[\t\n\f\r ]/.test(char || '');
const cssEscape = (text, start) => {
  const hex = /^[0-9a-f]{1,6}/i.exec(text.slice(start + 1));
  if (hex) {
    let end = start + 1 + hex[0].length;
    if (text[end] === '\r' && text[end + 1] === '\n') end += 2;
    else if (cssWhitespace(text[end])) end++;
    const code = parseInt(hex[0], 16);
    return { end, value: !code || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff) ? '\ufffd' : String.fromCodePoint(code) };
  }
  const next = text[start + 1];
  return { end: Math.min(text.length, start + (next === '\r' && text[start + 2] === '\n' ? 3 : 2)), value: !next || /[\n\r\f]/.test(next) ? '' : next };
};
const cssString = (text, start) => {
  const quote = text[start];
  let value = '', i = start + 1;
  for (; i < text.length; i++) {
    if (text[i] === quote) return { value, end: i + 1, closed: true };
    if (/[\n\r\f]/.test(text[i])) break;
    if (text[i] === '\\') { const escaped = cssEscape(text, i); value += escaped.value; i = escaped.end - 1; }
    else value += text[i];
  }
  return { value, end: i, closed: false };
};
const cssName = (text, start) => {
  let value = '', i = start;
  while (i < text.length) {
    if (/[-_a-z0-9\u0080-\uffff]/i.test(text[i])) value += text[i++];
    else if (text[i] === '\\' && text[i + 1] && !/[\n\r\f]/.test(text[i + 1])) {
      const escaped = cssEscape(text, i); value += escaped.value; i = escaped.end;
    } else break;
  }
  return { value: value.toLowerCase(), end: i };
};
const cssQuote = value => '"' + value.replace(/[\\"\u0000-\u001f\u007f]/g, char => `\\${char.codePointAt(0).toString(16)} `) + '"';
const cssSkipSpace = (text, start) => {
  let i = start;
  while (i < text.length) {
    if (cssWhitespace(text[i])) i++;
    else if (text.startsWith('/*', i)) { const end = text.indexOf('*/', i + 2); i = end < 0 ? text.length : end + 2; }
    else break;
  }
  return i;
};
// Find the end without treating punctuation inside strings/escapes as syntax.
const cssRuleEnd = (text, start, functionBody = false) => {
  let depth = 0, i = start;
  for (; i < text.length; i++) {
    if (text.startsWith('/*', i)) { i = cssSkipSpace(text, i) - 1; continue; }
    if (text[i] === '"' || text[i] === "'") { i = cssString(text, i).end - 1; continue; }
    if (text[i] === '\\') { i = cssEscape(text, i).end - 1; continue; }
    if (text[i] === '(') depth++;
    else if (text[i] === ')') { if (!depth && functionBody) return i; depth--; }
    else if (!depth && !functionBody && (text[i] === ';' || text[i] === '{' || text[i] === '}')) return i;
  }
  return i;
};
const cssURLValue = text => {
  const start = cssSkipSpace(text, 0);
  if (text[start] === '"' || text[start] === "'") {
    const token = cssString(text, start);
    return token.closed && cssSkipSpace(text, token.end) === text.length ? token.value : '';
  }
  let value = '', i = start;
  for (; i < text.length; i++) {
    const char = text[i];
    if (cssWhitespace(char) || text.startsWith('/*', i)) return cssSkipSpace(text, i) === text.length ? value : '';
    if (/["'()\u0000-\u0020\u007f]/.test(char)) return '';
    if (char === '\\') { const escaped = cssEscape(text, i); value += escaped.value; i = escaped.end - 1; }
    else value += char;
  }
  return value;
};
export function sanitizeCSS(text, allowLocalAssets = true) {
  // foliate has already rewritten packaged resources to blobs. Tokenize URL
  // functions/imports so escapes, comments and quoted parentheses cannot hide
  // a remote request. Keep string content unrelated to resource loading intact.
  const clean = (source, depth = 0, imageStrings = false) => {
    if (depth > 64) return '';
    let output = '', i = 0;
    while (i < source.length) {
      if (source.startsWith('/*', i)) { i = cssSkipSpace(source, i); output += ' '; continue; }
      if (source[i] === '"' || source[i] === "'") {
        const token = cssString(source, i);
        if (imageStrings) output += allowLocalAssets ?
          (token.closed && cssLocalAsset(token.value) ? cssQuote(token.value) : 'url("")') : 'none';
        else output += source.slice(i, token.end);
        i = token.end; continue;
      }
      const isAtRule = source[i] === '@';
      const name = cssName(source, i + (isAtRule ? 1 : 0));
      if (isAtRule && name.value === 'import') {
        const end = cssRuleEnd(source, name.end);
        const start = cssSkipSpace(source, name.end);
        let value = '', resourceEnd = start;
        if (source[start] === '"' || source[start] === "'") {
          const token = cssString(source, start);
          if (token.closed) { value = token.value; resourceEnd = token.end; }
        } else {
          const urlName = cssName(source, start);
          const open = cssSkipSpace(source, urlName.end);
          if (urlName.value === 'url' && source[open] === '(') {
            const close = cssRuleEnd(source, open + 1, true);
            value = cssURLValue(source.slice(open + 1, close)); resourceEnd = Math.min(source.length, close + 1);
          }
        }
        if (allowLocalAssets && cssLocalAsset(value) && resourceEnd <= end) output += `@import ${cssQuote(value)}${clean(source.slice(resourceEnd, end), depth + 1)};`;
        i = source[end] === ';' ? end + 1 : end; continue;
      }
      const open = cssSkipSpace(source, name.end);
      if (!isAtRule && name.end > i && source[open] === '(') {
        const end = cssRuleEnd(source, open + 1, true);
        const body = source.slice(open + 1, end);
        const image = ['image-set', '-webkit-image-set', 'image'].includes(name.value);
        if (!allowLocalAssets && image) {
          // image-set(var(--string-url)) resolves its resource after tokenization.
          // Removing the resource-producing function also covers that indirection.
          output += 'none';
        } else if (name.value === 'url' || name.value === 'src' || (!allowLocalAssets && name.value === 'local')) {
          const value = cssURLValue(body);
          output += allowLocalAssets ? `url(${cssQuote(cssLocalAsset(value) ? value : '')})` : 'none';
        } else {
          output += `${source.slice(i, name.end)}(${clean(body, depth + 1, image)})`;
        }
        i = Math.min(source.length, end + 1); continue;
      }
      if (name.end > i + (isAtRule ? 1 : 0)) { output += source.slice(i, name.end); i = name.end; }
      else output += source[i++];
    }
    return output;
  };
  return clean(String(text));
}
// User styles have no publication resource namespace. Keep them as CSS text;
// imports and even local/blob/data URL references cannot load new resources.
export function sanitizeCustomCSS(text) {
  if (typeof text !== 'string' || text.length > 32768 || text.includes('\u0000')) return '';
  return sanitizeCSS(text.replace(/\r\n?/g, '\n'), false);
}
export function sanitizeDocument(doc) {
  // Remove processing instructions before any browser document is constructed.
  const pi = doc.createTreeWalker(doc, NodeFilter.SHOW_PROCESSING_INSTRUCTION);
  const instructions = [];
  for (let n = pi.nextNode(); n; n = pi.nextNode()) instructions.push(n);
  instructions.forEach(n => n.remove());
  for (const el of Array.from(doc.querySelectorAll('*'))) {
    const name = el.localName.toLowerCase();
    if (forbidden.has(name) || (name === 'meta' && el.hasAttribute('http-equiv'))) { el.remove(); continue; }
    for (const attr of Array.from(el.attributes)) {
      const key = attr.localName.toLowerCase();
      const value = attr.value;
      if (key.startsWith('on') || ['srcdoc', 'action', 'formaction', 'ping', 'download', 'target', 'nonce', 'integrity', 'srcset'].includes(key)) {
        el.removeAttributeNode(attr); continue;
      }
      if (key === 'style') attr.value = sanitizeCSS(value);
      if (['src', 'poster', 'data', 'background'].includes(key) && !localAsset(value)) el.removeAttributeNode(attr);
      if (key === 'href') {
        const text = compact(value);
        const isAnchor = name === 'a';
        // Keep book-relative anchors for foliate's resolver. Never allow a
        // publication to reference application files or executable URL schemes.
        if (isAnchor ? /^(?:javascript:|vbscript:|data:|file:|resource:|rawfile:|about:|blob:)/i.test(text) : !(localAsset(value) || text.startsWith('#'))) el.removeAttributeNode(attr);
      }
    }
    if (name === 'style') el.textContent = sanitizeCSS(el.textContent);
  }
  let head = doc.head || doc.querySelector('head');
  if (head) {
    const csp = doc.createElementNS(XHTML, 'meta');
    csp.setAttribute('http-equiv', 'Content-Security-Policy');
    csp.setAttribute('content', PUBLICATION_CSP);
    head.prepend(csp);
  }
  return doc;
}
export function sanitizeMarkup(text, type) {
  const doc = new DOMParser().parseFromString(String(text), type);
  if (doc.querySelector('parsererror')) throw new Error('书籍章节不是有效的 XHTML / SVG');
  return new XMLSerializer().serializeToString(sanitizeDocument(doc));
}
export function restrictPublication(book) {
  book.transformTarget?.addEventListener('load', ({ detail }) => {
    if (detail.isScript) detail.allow = false;
  });
  book.transformTarget?.addEventListener('data', ({ detail }) => {
    if (['application/xhtml+xml', 'text/html', 'image/svg+xml'].includes(detail.type)) {
      detail.data = Promise.resolve(detail.data).then(text => sanitizeMarkup(text, detail.type));
    } else if (detail.type === 'text/css') {
      detail.data = Promise.resolve(detail.data).then(sanitizeCSS);
    }
  });
  return book;
}
