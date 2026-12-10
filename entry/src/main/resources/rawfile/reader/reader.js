// MIT. HarmonyOS-specific host adapter. No Flutter runtime or network server.
import './vendor/foliate/view.js';
import { EPUB } from './vendor/foliate/epub.js';
import { makeZipLoader } from './zip-loader.js';
import { makeTextBook, textSourceOf, textRange } from './text-book.js';
import { restrictPublication, sanitizeDocument } from './security.js';
import { searchDocument, searchTextBoundary } from './search.js';

// API 12 devices may ship an older ArkWeb than the SDK compiler version.
if (!Object.groupBy) Object.groupBy = (items, key) => {
  const result = Object.create(null);
  for (const [index, value] of Array.from(items).entries()) (result[key(value, index)] ??= []).push(value);
  return result;
};
if (!Map.groupBy) Map.groupBy = (items, key) => {
  const result = new Map();
  for (const [index, value] of Array.from(items).entries()) {
    const k = key(value, index);
    if (!result.has(k)) result.set(k, []);
    result.get(k).push(value);
  }
  return result;
};
const host = document.getElementById('reader');
const status = document.getElementById('status');
const note = document.getElementById('note');
const noteContent = document.getElementById('note-content');
document.getElementById('note-close').addEventListener('click', () => note.close());
// Keep a private bound method. The publication cannot script its sandbox and
// never receives this reference, application file paths, or a storage API.
let nativePost = null;
function connectNativeBridge() {
  try {
    const bridge = globalThis.NativeReader;
    if (typeof bridge?.postMessage !== 'function') return false;
    nativePost = bridge.postMessage.bind(bridge);
    return true;
  } catch { return false; }
}
connectNativeBridge();
let current = null;
let view = null;
let book = null;
let last = null;
let transfer = null;
let queue = Promise.resolve();
let generation = 0;
let settings = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
let requestNumber = 0;
const pendingChapters = new Map();
const pendingSnapshots = new Set();
let readyView = null;
let activeSearch = null;
let chapterSearch = null;
const SEARCH_LIMIT = 200;
const SEARCH_BATCH = 20;
const SEARCH_CHARACTERS = 50 * 1024 * 1024;
const MAX_BYTES = 100 * 1024 * 1024;
const emit = (type, data = {}) => {
  const event = { version: 1, type, ...(current ? { bookId: current.bookId, sessionId: current.sessionId } : {}), ...data };
  if (nativePost) nativePost(JSON.stringify(event));
  else document.dispatchEvent(new CustomEvent('reader-event', { detail: event }));
};
const showStatus = (text = '') => { status.textContent = text; status.hidden = !text; };
const report = (error, code = 'READ_FAILED', recoverable = false) => {
  const message = error instanceof Error ? error.message : String(error);
  showStatus(message);
  emit('error', { code, message, recoverable });
};
function cleanSettings(value = {}) {
  const next = { ...settings };
  if (Number.isFinite(value.fontSize)) next.fontSize = Math.max(12, Math.min(40, value.fontSize));
  if (Number.isFinite(value.lineHeight)) next.lineHeight = Math.max(1.2, Math.min(2.6, value.lineHeight));
  if (['paper', 'sepia', 'dark'].includes(value.theme)) next.theme = value.theme;
  if (['paginated', 'scrolled'].includes(value.flow)) next.flow = value.flow;
  return next;
}
function applySettings() {
  const colors = settings.theme === 'dark' ? ['#1c2420', '#cdd8cd'] : settings.theme === 'sepia' ? ['#eee1c6', '#44382a'] : ['#f8f6ef', '#26382f'];
  document.documentElement.style.setProperty('--paper', colors[0]);
  document.documentElement.style.setProperty('--ink', colors[1]);
  document.documentElement.style.colorScheme = settings.theme === 'dark' ? 'dark' : 'light';
  if (!view?.renderer) return;
  const renderer = view.renderer;
  renderer.setAttribute('flow', settings.flow);
  renderer.setAttribute('margin', '24');
  renderer.setAttribute('gap', '8%');
  renderer.setAttribute('max-inline-size', '720');
  renderer.setAttribute('max-column-count', '1');
  renderer.setAttribute('zoom', 'fit-page');
  renderer.setStyles?.(`
    :root { color-scheme: ${settings.theme === 'dark' ? 'dark' : 'light'}; background: ${colors[0]} !important; color: ${colors[1]} !important; font-size: ${settings.fontSize}px !important; }
    html, body { background: ${colors[0]} !important; color: ${colors[1]} !important; }
    body { font-size: 1rem !important; line-height: ${settings.lineHeight} !important; overflow-wrap: break-word; }
    p, li, blockquote { font-size: 1em !important; line-height: inherit !important; }
    p { text-align: justify; margin-block: .65em; }
    a { color: ${settings.theme === 'dark' ? '#a9c9a6' : '#315f4b'} !important; }
    img, svg { max-width: 100%; object-fit: contain; }
  `);
}
const plainName = value => {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(plainName).filter(Boolean).join('、');
  if (value?.name) return plainName(value.name);
  if (value && typeof value === 'object') return plainName(Object.values(value)[0]);
  return '';
};
function flattenTOC(items, level = 0, output = []) {
  if (level > 64) throw new Error('书籍目录层级过深');
  for (const item of items || []) {
    if (output.length >= 20000) throw new Error('书籍目录超过 20000 项');
    let index = -1;
    try { index = book.resolveHref(item.href)?.index ?? -1; } catch {}
    output.push({ label: String(item.label || '未命名章节').slice(0, 512), href: String(item.href || '').slice(0, 8192), index, level });
    if (item.subitems) flattenTOC(item.subitems, level + 1, output);
  }
  return output;
}
async function emitDirectory(toc, owner) {
  // Even 32 maximum-length href/label pairs fit well below the native 1 MiB
  // message guard. Yield between batches so a large directory cannot block
  // rendering, closing, or a replacement book.
  for (let offset = 0; offset < toc.length || offset === 0; offset += 32) {
    if (current !== owner) return;
    emit('toc', { toc: toc.slice(offset, offset + 32), offset, total: toc.length, final: offset + 32 >= toc.length });
    if (offset + 32 < toc.length) await new Promise(resolve => setTimeout(resolve, 0));
  }
}
function onRelocate({ detail }) {
  const index = detail.section?.current ?? view.renderer.getContents?.()[0]?.index ?? 0;
  const location = detail.cfi;
  if (!location) return;
  last = { location, fraction: Number.isFinite(detail.fraction) ? Math.max(0, Math.min(1, detail.fraction)) : 0,
    label: String(detail.tocItem?.label || current.title || ''), index,
    excerpt: (detail.range?.toString?.() || '').replace(/\s+/g, ' ').slice(0, 120) };
  emit('relocate', last);
}
async function tryFootnote(event) {
  const { a, href } = event.detail;
  const types = a.getAttributeNS('http://www.idpf.org/2007/ops', 'type') || a.getAttribute('epub:type') || '';
  if (!types.split(/\s+/).includes('noteref') && a.getAttribute('role') !== 'doc-noteref') return;
  event.preventDefault();
  const owner = current;
  const sourceBook = book;
  const resolved = sourceBook.resolveHref(href);
  if (!resolved || resolved.index < 0) throw new Error('脚注位置无效');
  const doc = await sourceBook.sections[resolved.index].createDocument();
  if (current !== owner || book !== sourceBook) return;
  const target = typeof resolved.anchor === 'function' ? resolved.anchor(doc) : null;
  const text = target?.textContent?.trim();
  if (!text) return emit('error', { code: 'FOOTNOTE_MISSING', message: '未找到脚注内容', recoverable: true });
  noteContent.textContent = text.slice(0, 20000);
  note.showModal();
  emit('footnote', { text: text.slice(0, 1000) });
}
function setupView() {
  view = document.createElement('foliate-view');
  host.replaceChildren(view);
  const owner = current;
  const sourceView = view;
  const active = () => current === owner && view === sourceView;
  view.addEventListener('relocate', event => { if (active()) onRelocate(event); });
  view.addEventListener('external-link', event => { event.preventDefault(); if (active()) emit('externalBlocked'); });
  view.addEventListener('link', event => {
    if (!active()) { event.preventDefault(); return; }
    tryFootnote(event).catch(error => { if (active()) report(error, 'FOOTNOTE_FAILED', true); });
  });
  view.addEventListener('load', ({ detail: { doc } }) => {
    if (!active()) return;
    // Parent listeners still work in Chromium even without allow-scripts.
    let start;
    doc.addEventListener('pointerdown', event => start = { x: event.clientX, y: event.clientY, time: performance.now() });
    doc.addEventListener('pointerup', event => {
      if (!active()) return;
      if (!start || performance.now() - start.time > 400 || Math.abs(start.x - event.clientX) + Math.abs(start.y - event.clientY) > 16) return;
      if (event.target.closest('a') || doc.getSelection()?.toString()) return;
      emit('tapped');
    });
    doc.addEventListener('keydown', event => {
      if (!active()) return;
      if (['ArrowRight', 'PageDown', ' '].includes(event.key)) { event.preventDefault(); enqueue(() => sourceView.next()); }
      if (['ArrowLeft', 'PageUp'].includes(event.key)) { event.preventDefault(); enqueue(() => sourceView.prev()); }
    });
  });
}
function cancelSearch(requestId) {
  const job = activeSearch;
  if (!job || requestId !== undefined && requestId !== job.requestId) return;
  activeSearch = null;
  job.cancelled = true;
  job.abort();
  // Release only chapter requests created by this search. A renderer may be
  // reading the same TXT section concurrently and must keep its own request.
  for (const [id, request] of pendingChapters) if (request.search === job) {
    clearTimeout(request.timeout);
    pendingChapters.delete(id);
    request.reject(new Error('搜索已取消'));
  }
}
async function searchSection(job, section) {
  const previous = chapterSearch;
  chapterSearch = job;
  let loading;
  try { loading = Promise.resolve((section.createSearchDocument || section.createDocument)()); }
  finally { chapterSearch = previous; }
  return Promise.race([loading.then(doc => {
    if (activeSearch !== job || current !== job.owner) return null;
    return sanitizeDocument(doc);
  }), job.aborted]);
}
async function runSearch(job) {
  const active = () => activeSearch === job && current === job.owner
    && book === job.book && view === job.view && !job.cancelled;
  const stats = { characters: 0, limited: false };
  let batch = [], sent = 0, scanned = 0, skipped = 0, lastProgress = performance.now();
  let previousTxtDoc = null, previousTxtIndex = -1;
  const send = (done = false, truncated = false, error) => {
    if (!active()) return;
    const results = batch;
    batch = [];
    // A per-section budget only excludes that section. Keep partial coverage
    // explicit, but send its diagnostic only at the end so the host keeps scanning.
    const skippedMessage = done && skipped > 0 ? `已跳过 ${skipped} 个超过搜索限制的章节` : '';
    const message = [error, skippedMessage].filter(Boolean).join('；').slice(0, 512);
    emit('searchResults', { requestId: job.requestId, results, offset: sent,
      scanned, total: job.book.sections.length, done, truncated: truncated || skipped > 0, ...(message ? { error: message } : {}) });
    sent += results.length;
    lastProgress = performance.now();
  };
  // A long no-match section still sends a bounded heartbeat. It never changes
  // the section count until that section has actually finished scanning.
  stats.onProgress = () => { if (performance.now() - lastProgress >= 250) send(); };
  try {
    for (const [index, section] of job.book.sections.entries()) {
      if (!active()) return;
      if (typeof section.createDocument === 'function') {
        let doc;
        try { doc = await searchSection(job, section); }
        catch (error) {
          if (error?.code !== 'SEARCH_BUDGET') throw error;
          if (!active()) return;
          skipped++;
          previousTxtDoc = null;
          previousTxtIndex = -1;
          send();
          await new Promise(resolve => setTimeout(resolve, 0));
          continue;
        }
        if (!active()) return;
        if (!doc) throw new Error('无法读取搜索章节');
        const txtText = job.book.format === 'txt' ? textSourceOf(doc) : null;
        if (previousTxtDoc && typeof txtText === 'string' && section.continuation) {
          for (const match of searchTextBoundary(previousTxtDoc, doc, job.query)) {
            if (!active()) return;
            const cfi = job.view.getCFI(previousTxtIndex, match.range);
            if (typeof cfi !== 'string' || cfi.length > 16384 || !cfi.startsWith('epubcfi(')) throw new Error('搜索位置超出安全限制');
            const label = (plainName(job.view.getProgressOf(previousTxtIndex, match.range)?.tocItem?.label) || `第 ${previousTxtIndex + 1} 节`).slice(0, 512);
            batch.push({ label, excerpt: match.excerpt, cfi });
            if (sent + batch.length >= SEARCH_LIMIT) { send(true, true); return; }
            if (batch.length >= SEARCH_BATCH) send();
          }
        }
        for await (const match of searchDocument(doc, job.query, { active, stats, maxCharacters: SEARCH_CHARACTERS })) {
          if (!active()) return;
          const cfi = job.view.getCFI(index, match.range);
          // Never truncate a CFI into an invalid navigation target.
          if (typeof cfi !== 'string' || cfi.length > 16384 || !cfi.startsWith('epubcfi(')) throw new Error('搜索位置超出安全限制');
          const label = (plainName(job.view.getProgressOf(index, match.range)?.tocItem?.label) || `第 ${index + 1} 节`).slice(0, 512);
          batch.push({ label, excerpt: match.excerpt.slice(0, 240), cfi });
          if (sent + batch.length >= SEARCH_LIMIT) { send(true, true); return; }
          if (batch.length >= SEARCH_BATCH) {
            send();
            await new Promise(resolve => setTimeout(resolve, 0));
          }
        }
        if (!active()) return;
        if (stats.limited) { send(true, true); return; }
        previousTxtDoc = typeof txtText === 'string' ? doc : null;
        previousTxtIndex = index;
      }
      scanned++;
      send();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
    send(true);
  } catch (error) {
    if (active()) send(true, false, error instanceof Error ? error.message.slice(0, 512) : '搜索失败，请重试');
  } finally {
    if (activeSearch === job) activeSearch = null;
  }
}
function startSearch(message) {
  if (typeof message.requestId !== 'string' || !message.requestId || message.requestId.length > 128) return 'invalid';
  cancelSearch();
  const reply = error => emit('searchResults', { requestId: message.requestId, results: [], offset: 0,
    scanned: 0, total: book?.sections.length || 0, done: true, truncated: false, ...(error ? { error } : {}) });
  if (typeof message.query !== 'string' || message.query.length > 100) { reply('搜索词不能超过 100 字'); return 'accepted'; }
  const query = message.query.trim();
  if (!query) { reply(); return 'accepted'; }
  if (!book || !view || readyView !== view) { reply('书籍尚未打开，请稍后重试'); return 'accepted'; }
  const job = { requestId: message.requestId, query, owner: current, book, view, cancelled: false };
  job.aborted = new Promise(resolve => { job.abort = () => resolve(null); });
  activeSearch = job;
  // Searching has its own task. Never await it from the navigation/snapshot
  // queue: chapter IO, scanning and batches must not block turning a page.
  void runSearch(job);
  return 'accepted';
}
function clearCurrent() {
  cancelSearch();
  readyView = null;
  generation += 1;
  for (const confirm of Array.from(pendingSnapshots)) confirm(null);
  for (const request of pendingChapters.values()) { clearTimeout(request.timeout); request.reject(new Error('阅读已关闭')); }
  pendingChapters.clear();
  try { view?.close(); } catch {}
  try { book?.destroy?.(); } catch {}
  view?.remove();
  view = null; book = null; last = null; transfer = null;
  // A renderer can still be awaiting an iframe load after close. New books
  // must not depend on that abandoned promise completing.
  queue = Promise.resolve();
  note.close();
}
const requestChapter = (index, owner = current) => new Promise((resolve, reject) => {
  if (current !== owner) { reject(new Error('阅读已关闭')); return; }
  const requestId = String(++requestNumber);
  const timeout = setTimeout(() => { pendingChapters.delete(requestId); reject(new Error('读取 TXT 章节超时，请重新打开书籍')); }, 20000);
  pendingChapters.set(requestId, { resolve, reject, timeout, index, bookId: current.bookId, chunks: [], search: chapterSearch });
  emit('chapterRequest', { index, requestId });
});
async function renderBook(newBook, owner = current) {
  if (current !== owner) { newBook.destroy?.(); return; }
  book = newBook;
  if (!book.sections.length) throw new Error('EPUB 没有正文');
  // A valid EPUB may omit navigation; retain a useful spine-based directory.
  if (!book.toc?.length) book.toc = book.sections.map((section, index) => ({ label: `第 ${index + 1} 节`, href: section.id }));
  setupView();
  const sourceView = view;
  const active = () => current === owner && view === sourceView;
  const discardIfStale = () => {
    if (active()) return false;
    // open() can create its renderer after clearCurrent() already ran.
    try { sourceView.close(); } catch {}
    sourceView.remove();
    try { newBook.destroy?.(); } catch {}
    return true;
  };
  await sourceView.open(newBook);
  if (discardIfStale()) return;
  applySettings();
  showStatus('正在排版…');
  const restore = owner.location;
  const resolved = restore ? sourceView.resolveNavigation(restore) : null;
  if (restore && (!resolved || resolved.index < 0 || resolved.index >= newBook.sections.length)) emit('error', { code: 'RESTORE_INVALID', message: '保存的位置已失效，已回到正文开头', recoverable: true });
  await sourceView.init({ lastLocation: resolved && resolved.index >= 0 ? restore : undefined, showTextStart: true });
  if (discardIfStale()) return;
  // Wait for embedded fonts before acknowledging opening and persisting CFI.
  await Promise.all(sourceView.renderer.getContents().map(({ doc }) => doc.fonts?.ready));
  if (discardIfStale()) return;
  showStatus();
  const toc = flattenTOC(newBook.toc);
  readyView = sourceView;
  emit('opened', { metadata: { title: (plainName(newBook.metadata?.title) || owner.title).slice(0, 512), author: plainName(newBook.metadata?.author).slice(0, 512), language: plainName(newBook.metadata?.language).slice(0, 64) }, sectionCount: newBook.sections.length, fixedLayout: !!sourceView.isFixedLayout });
  if (last) emit('relocate', last);
  await emitDirectory(toc, owner);
}
async function finishEPUB() {
  const owner = current;
  if (!transfer || transfer.received !== transfer.size) throw new Error('EPUB 传输不完整');
  const bytes = new Uint8Array(transfer.size);
  let offset = 0;
  for (const chunk of transfer.chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  transfer.chunks.length = 0;
  transfer = null;
  showStatus('正在解析 EPUB…');
  const loader = makeZipLoader(bytes);
  const encryption = await loader.loadText('META-INF/encryption.xml');
  if (encryption) {
    const algorithms = [...new DOMParser().parseFromString(encryption, 'application/xml').querySelectorAll('EncryptionMethod')].map(el => el.getAttribute('Algorithm'));
    if (algorithms.some(x => !['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'].includes(x))) throw new Error('暂不支持受 DRM 保护的 EPUB');
  }
  await renderBook(restrictPublication(await new EPUB(loader).init()), owner);
}
function enqueue(work) {
  const owner = current;
  const expectedGeneration = generation;
  queue = queue.then(() => { if (current === owner && generation === expectedGeneration) return work(); }).catch(error => { if (current === owner && generation === expectedGeneration) report(error); });
}
function matchesSession(message) {
  return !!current && message.sessionId === current.sessionId
    && (message.bookId === undefined || message.bookId === current.bookId);
}
function snapshot(message) {
  const owner = matchesSession(message) ? current : null;
  const known = owner ? last : null;
  if (typeof message.requestId !== 'string' || !message.requestId) {
    if (known) emit('relocate', known);
    return JSON.stringify(known);
  }
  let confirmed = false;
  const confirm = location => {
    if (confirmed) return;
    confirmed = true;
    pendingSnapshots.delete(confirm);
    emit('snapshot', { bookId: owner?.bookId ?? String(message.bookId || ''), sessionId: owner?.sessionId ?? String(message.sessionId || ''),
      requestId: message.requestId, location: '', fraction: 0, label: '', excerpt: '', index: -1, ...(location || {}) });
  };
  pendingSnapshots.add(confirm);
  // Even an unknown/closed session receives an empty acknowledgement so the
  // native persistence barrier can always finish without waiting for a timeout.
  if (!owner) Promise.resolve().then(() => confirm(null));
  else queue = queue.then(() => confirm(current === owner ? last : null)).catch(() => confirm(null));
  return JSON.stringify(known);
}
function command(message) {
  if (!message || typeof message !== 'object' || typeof message.type !== 'string') return 'invalid';
  try {
    if (message.type === 'handshake') {
      if (!connectNativeBridge()) return 'bridge-pending';
      emit('ready', { engine: 'foliate-js', protocol: 1, requestId: String(message.requestId || '') });
      return 'ready';
    }
    if (message.type === 'snapshot') return snapshot(message);
    if (message.type !== 'begin' && (current ? !matchesSession(message) : message.sessionId !== undefined)) return 'stale';
    if (message.type === 'search') return startSearch(message);
    if (message.type === 'searchCancel') {
      if (typeof message.requestId !== 'string' || !message.requestId || message.requestId.length > 128) return 'invalid';
      cancelSearch(message.requestId);
      return 'accepted';
    }
    if (message.type === 'chapter' || message.type === 'chapterChunk') {
      const request = pendingChapters.get(String(message.requestId));
      if (!request || message.index !== request.index || (message.bookId && message.bookId !== request.bookId)) return 'stale';
      if (message.error) { clearTimeout(request.timeout); pendingChapters.delete(String(message.requestId)); request.reject(new Error(String(message.error))); return 'accepted'; }
      if (typeof message.text !== 'string') throw new Error('TXT 章节回复格式无效');
      if (message.type === 'chapterChunk') {
        request.chunks.push(message.text);
        if (request.chunks.reduce((n, text) => n + text.length, 0) > 1024 * 1024) throw new Error('TXT 章节过大');
        if (!message.final) return 'accepted';
      }
      clearTimeout(request.timeout); pendingChapters.delete(String(message.requestId));
      request.resolve(message.type === 'chapterChunk' ? request.chunks.join('') : message.text);
      return 'accepted';
    }
    if (message.type === 'begin') {
      if (typeof message.bookId !== 'string' || !message.bookId || !['txt', 'epub'].includes(message.format)) throw new Error('书籍参数无效');
      if (typeof message.sessionId !== 'string' || !message.sessionId) throw new Error('阅读会话参数无效');
      clearCurrent();
      current = { bookId: message.bookId, sessionId: message.sessionId,
        title: String(message.title || '未命名书籍'), location: String(message.location || '') };
      settings = cleanSettings(message.settings); applySettings();
      showStatus('正在载入书籍…');
      if (message.format === 'epub') {
        if (!Number.isInteger(message.size) || message.size <= 0 || message.size > MAX_BYTES) throw new Error('EPUB 文件超过 100 MB 或为空');
        transfer = { size: message.size, received: 0, chunks: [] };
      } else {
        const owner = current;
        enqueue(() => renderBook(makeTextBook({ ...message, title: owner.title }, index => requestChapter(index, owner)), owner));
      }
      return 'accepted';
    }
    if (message.type === 'chunk') {
      if (!transfer || typeof message.data !== 'string' || message.data.length > 300000) throw new Error('EPUB 数据块无效');
      const text = atob(message.data);
      const bytes = Uint8Array.from(text, char => char.charCodeAt(0));
      if (transfer.received + bytes.length > transfer.size) throw new Error('EPUB 数据大小不匹配');
      transfer.received += bytes.length; transfer.chunks.push(bytes);
      return 'accepted';
    }
    if (message.type === 'end') { enqueue(finishEPUB); return 'accepted'; }
    if (message.type === 'settings') { settings = cleanSettings(message.settings); applySettings(); return 'accepted'; }
    if (message.type === 'close') {
      if (last) emit('relocate', last);
      clearCurrent(); current = null; showStatus(); return 'accepted';
    }
    if (!view || !book) return 'not-open';
    if (message.type === 'next') enqueue(() => view.next());
    else if (message.type === 'prev') enqueue(() => view.prev());
    else if (message.type === 'fraction') {
      if (!Number.isFinite(message.fraction)) throw new Error('阅读进度无效');
      enqueue(() => view.goToFraction(Math.max(0, Math.min(1, message.fraction))));
    } else if (message.type === 'go') {
      const target = message.target;
      const resolved = view.resolveNavigation(target);
      if (!resolved || !Number.isInteger(resolved.index) || resolved.index < 0 || resolved.index >= book.sections.length) throw new Error('目录或书签位置无效');
      enqueue(() => view.goTo(target));
    } else return 'unsupported';
    return 'accepted';
  } catch (error) { report(error, 'COMMAND_INVALID', true); return 'error'; }
}
Object.defineProperty(globalThis, 'Reader', { value: Object.freeze({ command }), writable: false, configurable: false });
globalThis.addEventListener('error', event => {
  // Chromium schedules these resize notifications in the next frame; they do
  // not indicate a failed book. Do not suppress thrown exceptions or other errors.
  if (!event.error && ['ResizeObserver loop completed with undelivered notifications.', 'ResizeObserver loop limit exceeded'].includes(event.message)) {
    event.preventDefault();
    return;
  }
  report(event.error || new Error(event.message));
});
globalThis.addEventListener('unhandledrejection', event => { event.preventDefault(); report(event.reason); });
globalThis.addEventListener('pagehide', () => { if (last) emit('relocate', last); });
showStatus();
emit('ready', { engine: 'foliate-js', protocol: 1 });
