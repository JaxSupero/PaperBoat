// MIT. HarmonyOS-specific host adapter. No Flutter runtime or network server.
import './vendor/foliate/view.js';
import { EPUB } from './vendor/foliate/epub.js';
import { makeZipLoader } from './zip-loader.js';
import { makeTextBook, textSourceOf, textRange } from './text-book.js';
import { restrictPublication, sanitizeDocument } from './security.js';
import { searchDocument, searchTextBoundary } from './search.js';
import { Overlayer } from './vendor/foliate/overlayer.js';
import { classifyReaderTap, shouldStopPaginatedTouch } from './tap-policy.mjs';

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
const imagePreview = document.getElementById('image-preview');
const previewImage = document.getElementById('preview-image');
const imageViewport = document.getElementById('image-viewport');
const imageStatus = document.getElementById('image-status');
let imageScale = 1;
let previewURL = '';
let previewOwner = null;
function sizeImagePreview() {
  if (!imagePreview.open || !previewImage.naturalWidth || !previewImage.naturalHeight) return;
  const fit = Math.min(1, imageViewport.clientWidth / previewImage.naturalWidth,
    imageViewport.clientHeight / previewImage.naturalHeight);
  previewImage.style.width = `${Math.max(1, previewImage.naturalWidth * fit * imageScale)}px`;
  previewImage.style.height = `${Math.max(1, previewImage.naturalHeight * fit * imageScale)}px`;
  imageStatus.textContent = imageScale === 1 ? '适应窗口 · 可放大后滑动查看' : `放大 ${Math.round(imageScale * 100)}% · 滑动查看`;
}
function releaseImagePreview() {
  previewImage.removeAttribute('src');
  if (previewURL) URL.revokeObjectURL(previewURL);
  previewURL = '';
  imageScale = 1;
  if (previewOwner) {
    const owner = previewOwner;
    previewOwner = null;
    emit('imagePreview', { bookId: owner.bookId, sessionId: owner.sessionId, open: false });
  }
}
function closeImagePreview() {
  imagePreview.close();
  releaseImagePreview();
}
const zoomImage = amount => { imageScale = Math.max(1, Math.min(4, imageScale + amount)); sizeImagePreview(); };
document.getElementById('image-close').addEventListener('click', closeImagePreview);
document.getElementById('image-zoom-in').addEventListener('click', () => zoomImage(.5));
document.getElementById('image-zoom-out').addEventListener('click', () => zoomImage(-.5));
document.getElementById('image-zoom-reset').addEventListener('click', () => { imageScale = 1; sizeImagePreview(); });
imagePreview.addEventListener('close', () => { if (!imagePreview.open) releaseImagePreview(); });
previewImage.addEventListener('load', sizeImagePreview);
previewImage.addEventListener('error', () => { if (imagePreview.open) imageStatus.textContent = '这张图片暂时无法解码，请返回正文'; });
addEventListener('resize', sizeImagePreview);
function openImagePreview(element) {
  if (!element) return false;
  const tag = element.localName?.toLowerCase();
  let src = '';
  if (tag === 'img') {
    if (!element.complete || !element.naturalWidth) return false;
    src = element.currentSrc || element.getAttribute('src') || '';
    if (!src.startsWith('blob:' + location.origin + '/') && !/^data:image\/(?:png|jpeg|gif|webp|avif)[;,]/i.test(src)) return false;
  } else if (tag === 'svg') {
    const doc = element.ownerDocument.implementation.createDocument('http://www.w3.org/2000/svg', 'svg');
    doc.replaceChild(doc.importNode(element, true), doc.documentElement);
    const text = new XMLSerializer().serializeToString(sanitizeDocument(doc));
    src = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  } else return false;
  closeImagePreview();
  if (tag === 'svg') previewURL = src;
  previewImage.alt = (element.getAttribute('alt') || element.getAttribute('aria-label') || '书中图片').slice(0, 200);
  imageStatus.textContent = '正在载入图片…';
  previewImage.src = src;
  imagePreview.showModal();
  previewOwner = current;
  if (previewOwner) emit('imagePreview', { open: true });
  sizeImagePreview();
  return true;
}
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
let settingsRevision = 0;
// Keep complete in-memory typography before the first native `begin`, while
// remembering whether a caller sent the newer object. Four-field clients keep
// the historical CSS path below.
let settings = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated',
  typography: cleanTypography(), typographyPresent: false };
let requestNumber = 0;
const pendingChapters = new Map();
const pendingSnapshots = new Set();
const pendingFonts = new Map();
const loadingFontFaces = new Set();
let fontRequestNumber = 0;
let activeCustomFont = null;
let readyView = null;
let activeSearch = null;
let chapterSearch = null;
let selectionTimer = null;
let selectionOwner = null;
let selectionSignature = null;
let selectionNumber = 0;
let annotations = new Map();
let annotationBatch = null;
let annotationsReady = false;
const ANNOTATION_COLORS = new Set(['#66CCFF', '#FF0000', '#00FF00', '#EB3BFF', '#FFD700']);
const MAX_ANNOTATIONS = 10000;
const MAX_ANNOTATION_TEXT = 20000;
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
  const input = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const next = { ...settings };
  if (Number.isFinite(input.fontSize)) next.fontSize = Math.max(14, Math.min(36, input.fontSize));
  if (Number.isFinite(input.lineHeight)) next.lineHeight = Math.max(1.2, Math.min(2.4, input.lineHeight));
  if (['paper', 'sepia', 'dark'].includes(input.theme)) next.theme = input.theme;
  if (['paginated', 'scrolled'].includes(input.flow)) next.flow = input.flow;
  next.typographyPresent = !!input.typography && typeof input.typography === 'object' && !Array.isArray(input.typography);
  next.typography = cleanTypography(input.typography);
  return next;
}
function cleanTypography(value) {
  const defaults = {
    useBookStyles: false, paragraphSpacing: 0.65, letterSpacing: 0, wordSpacing: 0,
    fontWeight: 400, headingScale: 1, indent: 0, textAlign: 'justify',
    sideMargin: 8, topMargin: 24, bottomMargin: 24, maxColumnCount: 1,
    columnThreshold: 720, writingMode: 'auto', fontFamily: 'book', customFontId: '',
  };
  if (!value || typeof value !== 'object' || Array.isArray(value)) return defaults;
  const next = { ...defaults };
  if (typeof value.useBookStyles === 'boolean') next.useBookStyles = value.useBookStyles;
  const bounds = {
    paragraphSpacing: [0, 5], letterSpacing: [-3, 7], wordSpacing: [-3, 7],
    fontWeight: [100, 900], headingScale: [0.5, 2], indent: [-0.5, 8],
    sideMargin: [0, 20], topMargin: [0, 200], bottomMargin: [0, 200],
    columnThreshold: [400, 1200],
  };
  for (const [key, [min, max]] of Object.entries(bounds)) {
    if (Number.isFinite(value[key])) next[key] = Math.max(min, Math.min(max, value[key]));
  }
  next.fontWeight = Math.round(next.fontWeight / 100) * 100;
  if (next.indent < 0) next.indent = -0.5;
  if ([0, 1, 2].includes(value.maxColumnCount)) next.maxColumnCount = value.maxColumnCount;
  if (['auto', 'left', 'center', 'right', 'justify'].includes(value.textAlign)) next.textAlign = value.textAlign;
  if (['auto', 'horizontal-tb', 'vertical-rl'].includes(value.writingMode)) next.writingMode = value.writingMode;
  if (['book', 'system', 'serif', 'sans-serif'].includes(value.fontFamily)) next.fontFamily = value.fontFamily;
  if (typeof value.customFontId === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value.customFontId)) {
    next.customFontId = value.customFontId.toLowerCase();
  }
  return next;
}
function releaseCustomFont(font) {
  if (!font) return;
  try { document.fonts.delete(font.face); } catch {}
  try { URL.revokeObjectURL(font.url); } catch {}
}
function abortFontOperation(error) {
  error.name = 'AbortError';
  return error;
}
function cancelFontWork(fontAssetId, reason = '字体选择已变化') {
  for (const [requestId, request] of pendingFonts) {
    if (fontAssetId && request.fontAssetId !== fontAssetId) continue;
    clearTimeout(request.timeout);
    request.chunks.length = 0;
    pendingFonts.delete(requestId);
    request.reject(abortFontOperation(new Error(reason)));
  }
  for (const loading of loadingFontFaces) {
    if (fontAssetId && loading.font.id !== fontAssetId) continue;
    loading.cancel();
  }
}
async function loadCustomFontFace(font, owner) {
  let timeout;
  let cancel;
  const stopped = new Promise((resolve, reject) => {
    cancel = () => reject(abortFontOperation(new Error('阅读已关闭')));
    timeout = setTimeout(() => reject(new Error('自定义字体解码超时')), 20000);
  });
  const loading = { font, cancel };
  loadingFontFaces.add(loading);
  try {
    await Promise.race([font.face.load(), stopped]);
    if (current !== owner || settings.typography.customFontId !== font.id) {
      releaseCustomFont(font);
      return null;
    }
    document.fonts.add(font.face);
    return font;
  } catch (error) {
    releaseCustomFont(font);
    throw error;
  } finally {
    clearTimeout(timeout);
    loadingFontFaces.delete(loading);
  }
}
function requestCustomFont(fontAssetId, owner) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(fontAssetId)) {
    return Promise.reject(new Error('字体标识无效'));
  }
  if (activeCustomFont?.id === fontAssetId) return Promise.resolve(activeCustomFont);
  const requestId = `font-${++fontRequestNumber}`;
  const received = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      pendingFonts.delete(requestId);
      reject(new Error('读取自定义字体超时'));
    }, 60000);
    pendingFonts.set(requestId, {
      fontAssetId, offset: 0, total: 0, extension: '', chunks: [], timeout, resolve, reject,
    });
    emit('fontRequest', { fontAssetId, requestId });
  });
  return received.then(async payload => {
    if (current !== owner || settings.typography.customFontId !== fontAssetId) return null;
    const mime = payload.extension === 'otf' ? 'font/otf' : 'font/ttf';
    const url = URL.createObjectURL(new Blob(payload.chunks, { type: mime }));
    payload.chunks.length = 0;
    try {
      const face = new FontFace('PaperBoatImportedFont', `url("${url}")`);
      return await loadCustomFontFace({ id: fontAssetId, url, face, extension: payload.extension }, owner);
    } catch (error) {
      URL.revokeObjectURL(url);
      throw error;
    }
  });
}
async function applySettings() {
  const colors = settings.theme === 'dark' ? ['#1c2420', '#cdd8cd'] : settings.theme === 'sepia' ? ['#eee1c6', '#44382a'] : ['#f8f6ef', '#26382f'];
  document.documentElement.style.setProperty('--paper', colors[0]);
  document.documentElement.style.setProperty('--ink', colors[1]);
  document.documentElement.style.colorScheme = settings.theme === 'dark' ? 'dark' : 'light';
  if (!view?.renderer) return;
  const ownerView = view;
  const ownerBook = current;
  const restoreLocation = last?.location || '';
  const renderer = ownerView.renderer;
  const typography = settings.typography || cleanTypography();
  const previousCustomFont = activeCustomFont;
  let customFont = null;
  let customFontFailed = false;
  if (typography.customFontId) {
    try {
      customFont = await requestCustomFont(typography.customFontId, ownerBook);
    } catch (error) {
      customFontFailed = true;
      if (!(error instanceof Error && error.name === 'AbortError') && current === ownerBook && view === ownerView) {
        emit('fontError', { fontAssetId: typography.customFontId,
          message: error instanceof Error ? error.message : '自定义字体无法载入' });
      }
    }
  }
  if (current !== ownerBook || view !== ownerView) return;
  renderer.setAttribute('flow', settings.flow);
  renderer.setAttribute('margin', `${Math.max(typography.topMargin, typography.bottomMargin)}px`);
  renderer.setAttribute('top-margin', `${typography.topMargin}px`);
  renderer.setAttribute('bottom-margin', `${typography.bottomMargin}px`);
  renderer.setAttribute('gap', `${typography.sideMargin}%`);
  renderer.setAttribute('max-inline-size', `${typography.columnThreshold}px`);
  renderer.setAttribute('max-column-count', String(typography.maxColumnCount));
  renderer.setAttribute('zoom', 'fit-page');
  const fontFamily = customFont ? '* { font-family: "PaperBoatImportedFont" !important; }' :
    customFontFailed ? '* { font-family: system-ui !important; }' :
    typography.fontFamily === 'book' ? '' :
      `* { font-family: ${typography.fontFamily === 'system' ? 'system-ui' : typography.fontFamily} !important; }`;
  const customFontFace = customFont ? `@font-face { font-family: "PaperBoatImportedFont"; src: url("${customFont.url}"); font-style: normal; font-weight: 100 900; }` : '';
  const writingMode = typography.writingMode === 'auto' ? '' :
    `writing-mode: ${typography.writingMode} !important;`;
  const legacyStyles = `
    :root { font-size: ${settings.fontSize}px !important; }
    body { font-size: 1rem !important; line-height: ${settings.lineHeight} !important; }
    p, li, blockquote { font-size: 1em !important; line-height: inherit !important; }
    p { text-align: justify; margin-block: .65em; }
  `;
  const headingStyles = `
    h1 { font-size: calc(2em * ${typography.headingScale}) !important; line-height: ${settings.lineHeight} !important; }
    h2 { font-size: calc(1.5em * ${typography.headingScale}) !important; line-height: ${settings.lineHeight} !important; }
    h3 { font-size: calc(1.17em * ${typography.headingScale}) !important; line-height: ${settings.lineHeight} !important; }
    h4 { font-size: calc(1em * ${typography.headingScale}) !important; line-height: ${settings.lineHeight} !important; }
    h5 { font-size: calc(.83em * ${typography.headingScale}) !important; line-height: ${settings.lineHeight} !important; }
    h6 { font-size: calc(.67em * ${typography.headingScale}) !important; line-height: ${settings.lineHeight} !important; }
  `;
  const typographyStyles = !settings.typographyPresent ? legacyStyles : `
    ${fontFamily}
    ${typography.useBookStyles ? '' : `
      :root { font-size: ${settings.fontSize}px !important; }
      html { letter-spacing: ${typography.letterSpacing}px !important; word-spacing: ${typography.wordSpacing}px !important; }
      body { font-size: 1rem !important; line-height: ${settings.lineHeight} !important; }
      p, li, blockquote, dd { font-size: 1em !important; font-weight: ${typography.fontWeight} !important; line-height: inherit !important; }
      ${typography.textAlign === 'auto' ? '' : `p, li, blockquote, dd { text-align: ${typography.textAlign} !important; }`}
      ${typography.indent < 0 ? '' : `p, li, blockquote, dd { text-indent: ${typography.indent}em !important; }`}
      p, li, blockquote, dd { margin-block: ${typography.paragraphSpacing / 2}em !important; }
      ${headingStyles}
    `}
  `;
  renderer.setStyles?.(`
    ${customFontFace}
    :root { color-scheme: ${settings.theme === 'dark' ? 'dark' : 'light'}; background: ${colors[0]} !important; color: ${colors[1]} !important; ${writingMode} }
    html, body { background: ${colors[0]} !important; color: ${colors[1]} !important; }
    body { overflow-wrap: break-word; ${writingMode} }
    ${typographyStyles}
    a { color: ${settings.theme === 'dark' ? '#a9c9a6' : '#315f4b'} !important; }
    img, svg { max-width: 100%; object-fit: contain; }
  `);
  activeCustomFont = customFont;
  if (previousCustomFont && previousCustomFont !== customFont) releaseCustomFont(previousCustomFont);
  if (customFont) emit('fontApplied', { fontAssetId: customFont.id });
  // Restore the page containing the previous CFI without adding a navigation
  // history entry. The visible range itself changes when the page is reflowed.
  // Await this operation in the command queue before accepting later navigation.
  if (restoreLocation && current === ownerBook && view === ownerView) {
    const resolved = ownerView.resolveNavigation(restoreLocation);
    if (resolved) await renderer.goTo(resolved);
  }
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
function emitEmptySelection(force = false, owner = current) {
  if (!owner || current !== owner) return;
  if (!force && selectionSignature === '') return;
  selectionSignature = '';
  emit('selection', { selectionId: '', location: '', text: '', chapter: '', progress: 0,
    bounds: { left: 0, top: 0, right: 0, bottom: 0 } });
}
function clearSelectionTracking(notify = false) {
  if (selectionTimer !== null) clearTimeout(selectionTimer);
  selectionTimer = null;
  selectionOwner = null;
  if (notify) emitEmptySelection(false);
  else selectionSignature = null;
}
function normalizedSelectionBounds(range, doc) {
  const rect = range.getBoundingClientRect?.();
  const viewport = doc.defaultView;
  const width = Number(viewport?.innerWidth || doc.documentElement?.clientWidth || 0);
  const height = Number(viewport?.innerHeight || doc.documentElement?.clientHeight || 0);
  if (!rect || width <= 0 || height <= 0) return { left: 0, top: 0, right: 0, bottom: 0 };
  const clamp = value => Math.max(0, Math.min(1, value));
  return {
    left: clamp(rect.left / width), top: clamp(rect.top / height),
    right: clamp(rect.right / width), bottom: clamp(rect.bottom / height)
  };
}
function selectionDetails(owner, fallbackDoc, fallbackIndex) {
  if (current !== owner || !view || !book || readyView !== view) return null;
  const contents = view.renderer?.getContents?.() || [];
  const candidates = contents.length ? contents : [{ doc: fallbackDoc, index: fallbackIndex }];
  for (const content of candidates) {
    const doc = content.doc;
    const index = content.index;
    if (!doc || !Number.isInteger(index)) continue;
    const selected = doc.getSelection?.();
    if (!selected || selected.isCollapsed || selected.rangeCount < 1) continue;
    const range = selected.getRangeAt(0);
    if (range.collapsed || range.startContainer?.ownerDocument !== doc || range.endContainer?.ownerDocument !== doc) continue;
    const text = range.toString();
    if (!text.trim() || text.length > MAX_ANNOTATION_TEXT) return { tooLarge: text.length > MAX_ANNOTATION_TEXT };
    const location = view.getCFI(index, range);
    if (typeof location !== 'string' || !location.startsWith('epubcfi(') || location.length > 16384) return null;
    const progress = index === last?.index && Number.isFinite(last.fraction) ? last.fraction :
      (view.getSectionFractions?.()[index] ?? 0);
    const chapter = String(view.getProgressOf?.(index, range)?.tocItem?.label || book.sections[index]?.id || owner.title || '');
    return { location, text, chapter: chapter.slice(0, 512), progress: Math.max(0, Math.min(1, progress)),
      bounds: normalizedSelectionBounds(range, doc) };
  }
  return null;
}
function scheduleSelection(owner, doc, index) {
  if (current !== owner || !doc) return;
  selectionOwner = owner;
  if (selectionTimer !== null) clearTimeout(selectionTimer);
  selectionTimer = setTimeout(() => {
    selectionTimer = null;
    if (selectionOwner !== owner || current !== owner || !view) return;
    const details = selectionDetails(owner, doc, index);
    if (!details || details.tooLarge) {
      emitEmptySelection(false, owner);
      return;
    }
    const signature = details.location + '\\u0000' + details.text;
    if (signature === selectionSignature) return;
    selectionSignature = signature;
    emit('selection', { selectionId: 'sel-' + owner.sessionId + '-' + (++selectionNumber), ...details });
  }, 100);
}
function normalizeAnnotation(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { id, bookId, location, text, chapter, kind, color, note, createdAt, updatedAt, progress } = value;
  if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(id) || typeof bookId !== 'string' || !bookId ||
      typeof location !== 'string' || !location.startsWith('epubcfi(') || !location.endsWith(')') || location.length > 16384 ||
      typeof text !== 'string' || !text.trim() || text.length > MAX_ANNOTATION_TEXT ||
      typeof chapter !== 'string' || chapter.length > 512 || !['highlight', 'underline'].includes(kind) ||
      typeof color !== 'string' || !ANNOTATION_COLORS.has(color.toUpperCase()) ||
      typeof note !== 'string' || note.length > 10000 ||
      !Number.isSafeInteger(createdAt) || createdAt < 0 || !Number.isSafeInteger(updatedAt) || updatedAt < 0 ||
      !Number.isFinite(progress) || progress < 0 || progress > 1) return null;
  if (!current || bookId !== current.bookId) return null;
  return { id, bookId, location, text, chapter, kind, color: color.toUpperCase(), note,
    createdAt, updatedAt, progress };
}
function annotationDrawOptions(annotation, doc) {
  const hex = annotation.color.slice(1);
  const red = parseInt(hex.slice(0, 2), 16);
  const green = parseInt(hex.slice(2, 4), 16);
  const blue = parseInt(hex.slice(4, 6), 16);
  const writingMode = doc.defaultView?.getComputedStyle?.(doc.documentElement)?.writingMode || 'horizontal-tb';
  return annotation.kind === 'highlight' ? {
    color: `rgba(${red},${green},${blue},1)`, writingMode
  } : { color: annotation.color, width: 2, writingMode };
}
function drawAnnotationOnContent(annotation, content, owner = current) {
  if (current !== owner || !view || !content?.overlayer || !content.doc) return false;
  try {
    const resolved = view.resolveNavigation(annotation.location);
    if (!resolved || resolved.index !== content.index || typeof resolved.anchor !== 'function') return false;
    const range = resolved.anchor(content.doc);
    if (!range || range.collapsed || typeof range.getClientRects !== 'function') return false;
    const normalizeText = text => text.replace(/\s+/gu, ' ').trim();
    if (normalizeText(range.toString()) !== normalizeText(annotation.text)) return false;
    if (annotation.kind === 'highlight') content.overlayer.element.style.setProperty('--overlayer-highlight-opacity', String(88 / 255));
    content.overlayer.add(annotation.id, range,
      annotation.kind === 'highlight' ? Overlayer.highlight : Overlayer.underline,
      annotationDrawOptions(annotation, content.doc));
    return true;
  } catch {
    // An imported CFI may no longer resolve, or its document may be detached.
    // Keep other annotations and reading usable; retry this one on a new overlay.
    try { content.overlayer.remove(annotation.id); } catch {}
    return false;
  }
}
function removeAnnotationOverlay(annotationId, owner = current) {
  if (current !== owner || !view) return;
  for (const content of view.renderer?.getContents?.() || []) content.overlayer?.remove(annotationId);
}
function renderAnnotations(owner = current) {
  if (!annotationsReady || current !== owner || !view) return;
  for (const content of view.renderer?.getContents?.() || []) {
    for (const annotation of annotations.values()) {
      if (annotation.bookId === owner.bookId) drawAnnotationOnContent(annotation, content, owner);
    }
  }
}
function acceptAnnotationBatch(message, owner) {
  if (!Array.isArray(message.items) || message.items.length > 100 || typeof message.reset !== 'boolean' || typeof message.final !== 'boolean') return 'invalid';
  const staged = message.reset ? new Map() : annotationBatch?.owner === owner ? new Map(annotationBatch.items) : new Map(annotations);
  let stagedCount = staged.size;
  for (const raw of message.items) {
    const annotation = normalizeAnnotation(raw);
    if (!annotation) return 'invalid';
    if (!staged.has(annotation.id)) stagedCount++;
    if (stagedCount > MAX_ANNOTATIONS) return 'invalid';
    staged.set(annotation.id, annotation);
  }
  annotationBatch = { owner, count: stagedCount, items: staged };
  if (message.final) {
    const previous = annotations;
    annotations = staged;
    annotationsReady = true;
    annotationBatch = null;
    for (const content of view.renderer?.getContents?.() || []) {
      for (const annotation of previous.values()) {
        try { content.overlayer?.remove(annotation.id); } catch {}
      }
    }
    renderAnnotations(owner);
  }
  return 'accepted';
}
function setAnnotation(raw) {
  const annotation = normalizeAnnotation(raw);
  if (!annotation) return 'invalid';
  annotations.set(annotation.id, annotation);
  annotationsReady = true;
  removeAnnotationOverlay(annotation.id);
  for (const content of view.renderer?.getContents?.() || []) drawAnnotationOnContent(annotation, content);
  return 'accepted';
}
function removeAnnotation(id) {
  if (typeof id !== 'string' || !id || id.length > 128) return 'invalid';
  annotations.delete(id);
  removeAnnotationOverlay(id);
  return 'accepted';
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
  view.addEventListener('create-overlay', event => {
    if (!active()) return;
    const index = event.detail?.index;
    queueMicrotask(() => {
      if (active() && Number.isInteger(index)) {
        const content = sourceView.renderer.getContents().find(item => item.index === index);
        if (content && annotationsReady) {
          for (const annotation of annotations.values()) {
            if (annotation.bookId === owner.bookId) drawAnnotationOnContent(annotation, content, owner);
          }
        }
      }
    });
  });
  view.addEventListener('show-annotation', event => {
    if (!active()) return;
    const annotationId = event.detail?.value;
    const annotation = typeof annotationId === 'string' ? annotations.get(annotationId) : null;
    if (annotation?.bookId === owner.bookId) emit('annotationTapped', { annotationId });
  });
  view.addEventListener('load', ({ detail: { doc, index } }) => {
    if (!active()) return;
    // Selection APIs live in the publication document; never inspect or mutate
    // publication markup, and serialize only its exact range CFI and text.
    doc.addEventListener('selectionchange', () => scheduleSelection(owner, doc, index));
    scheduleSelection(owner, doc, index);
    let pointerStart = null;
    let pageTouchMoved = false;
    doc.addEventListener('click', event => {
      if (!active() || doc.getSelection()?.toString()) return;
      const image = event.target.closest?.('img, svg');
      if (!openImagePreview(image)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
    // Suppress the vendored paginator's drag-to-turn handler without preventing
    // the browser's own long-press text selection or native scrolling behavior.
    doc.addEventListener('touchstart', () => { pageTouchMoved = false; }, true);
    doc.addEventListener('touchmove', event => {
      if (!active() || !shouldStopPaginatedTouch(settings.flow, 'move', pageTouchMoved)) return;
      pageTouchMoved = true;
      event.stopImmediatePropagation();
    }, true);
    doc.addEventListener('touchend', event => {
      const stopPaginator = shouldStopPaginatedTouch(settings.flow, 'end', pageTouchMoved);
      pageTouchMoved = false;
      if (active() && stopPaginator) event.stopImmediatePropagation();
    }, true);
    doc.addEventListener('touchcancel', () => { pageTouchMoved = false; }, true);
    doc.addEventListener('pointerdown', event => {
      if (!active() || event.isPrimary === false || event.button !== 0) { pointerStart = null; return; }
      pointerStart = { x: event.clientX, y: event.clientY, time: performance.now(), pointerId: event.pointerId };
    });
    doc.addEventListener('pointercancel', () => { pointerStart = null; });
    doc.addEventListener('pointerup', event => {
      const start = pointerStart;
      pointerStart = null;
      if (!active() || !start || start.pointerId !== event.pointerId || note.open || imagePreview.open) return;
      const viewportRect = sourceView.getBoundingClientRect();
      const frameRect = doc.defaultView?.frameElement?.getBoundingClientRect();
      if (!frameRect || viewportRect.width <= 0 || viewportRect.height <= 0) return;
      const visibleContent = sourceView.renderer.getContents().find(content => content.doc === doc);
      if (visibleContent?.overlayer?.hitTest({ x: event.clientX, y: event.clientY }).length > 0) return;
      const startX = start.x + frameRect.left - viewportRect.left;
      const startY = start.y + frameRect.top - viewportRect.top;
      const endX = event.clientX + frameRect.left - viewportRect.left;
      const endY = event.clientY + frameRect.top - viewportRect.top;
      const target = event.target;
      const element = target?.nodeType === 1 ? target : target?.parentElement;
      const interactive = !!element?.closest?.('a[href], button, input, textarea, select, label, [role="button"], [contenteditable="true"], img, svg');
      const zone = classifyReaderTap({ startX: startX, startY: startY, endX: endX, endY: endY,
        startTime: start.time, endTime: performance.now(), viewportWidth: viewportRect.width,
        selected: !!doc.getSelection()?.toString(), interactive, primary: event.isPrimary !== false });
      if (zone) emit('tap', { zone });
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
  clearSelectionTracking(true);
  try { view?.deselect(); } catch {}
  readyView = null;
  annotationBatch = null;
  annotations = new Map();
  annotationsReady = false;
  generation += 1;
  settingsRevision += 1;
  for (const confirm of Array.from(pendingSnapshots)) confirm(null);
  for (const request of pendingChapters.values()) { clearTimeout(request.timeout); request.reject(new Error('阅读已关闭')); }
  pendingChapters.clear();
  cancelFontWork('', '阅读已关闭');
  for (const loading of loadingFontFaces) releaseCustomFont(loading.font);
  loadingFontFaces.clear();
  releaseCustomFont(activeCustomFont);
  activeCustomFont = null;
  try { view?.close(); } catch {}
  try { book?.destroy?.(); } catch {}
  view?.remove();
  view = null; book = null; last = null; transfer = null;
  // A renderer can still be awaiting an iframe load after close. New books
  // must not depend on that abandoned promise completing.
  queue = Promise.resolve();
  note.close();
  closeImagePreview();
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
  await applySettings();
  if (discardIfStale()) return;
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
    // Native back handling must close the modal immediately, even while the
    // navigation queue is awaiting a chapter or renderer operation.
    if (message.type === 'closeImagePreview') { closeImagePreview(); return 'accepted'; }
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
    if (message.type === 'fontChunk') {
      const request = pendingFonts.get(String(message.requestId));
      if (!request || request.fontAssetId !== message.fontAssetId) return 'stale';
      const fail = error => {
        clearTimeout(request.timeout);
        pendingFonts.delete(String(message.requestId));
        request.chunks.length = 0;
        request.reject(error);
      };
      if (message.error) { fail(new Error(String(message.error).slice(0, 300))); return 'accepted'; }
      if (!Number.isSafeInteger(message.offset) || !Number.isSafeInteger(message.total) ||
        message.total <= 0 || message.total > 8 * 1024 * 1024 || message.offset !== request.offset ||
        typeof message.data !== 'string' || message.data.length === 0 || message.data.length > 400000 ||
        !['ttf', 'otf'].includes(message.fontExtension)) {
        fail(new Error('字体分块响应无效')); return 'accepted';
      }
      if (request.total === 0) { request.total = message.total; request.extension = message.fontExtension; }
      if (request.total !== message.total || request.extension !== message.fontExtension) {
        fail(new Error('字体分块属性不一致')); return 'accepted';
      }
      let bytes;
      try {
        const binary = atob(message.data);
        bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
      } catch { fail(new Error('字体分块编码无效')); return 'accepted'; }
      if (bytes.length === 0 || bytes.length > 256 * 1024 || request.offset + bytes.length > request.total ||
        message.final !== (request.offset + bytes.length === request.total)) {
        fail(new Error('字体分块长度不一致')); return 'accepted';
      }
      request.chunks.push(bytes);
      request.offset += bytes.length;
      if (message.final) {
        clearTimeout(request.timeout);
        pendingFonts.delete(String(message.requestId));
        request.resolve({ chunks: request.chunks, extension: request.extension });
      }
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
    if (message.type === 'settings') {
      const nextSettings = cleanSettings(message.settings);
      const revision = ++settingsRevision;
      if (nextSettings.typography.customFontId !== settings.typography.customFontId) {
        // A queued `settings` command may not have begun when another one
        // arrives. Cancel all in-flight loads so earlier selections cannot
        // hold the queue or report against the later typography state.
        cancelFontWork('', '字体选择已变化');
      }
      enqueue(() => {
        if (revision !== settingsRevision) return;
        settings = nextSettings;
        return applySettings();
      });
      return 'accepted';
    }
    if (message.type === 'close') {
      if (last) emit('relocate', last);
      clearCurrent(); current = null; showStatus(); return 'accepted';
    }
    if (!view || !book) return 'not-open';
    if (['clearSelection', 'annotations', 'annotationSet', 'annotationRemove'].includes(message.type) && readyView !== view) return 'not-open';
    if (message.type === 'clearSelection') {
      clearSelectionTracking(false);
      view.deselect();
      emitEmptySelection(true);
      return 'accepted';
    }
    if (message.type === 'annotations') return acceptAnnotationBatch(message, current);
    if (message.type === 'annotationSet') return setAnnotation(message.annotation);
    if (message.type === 'annotationRemove') return removeAnnotation(message.annotationId);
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
