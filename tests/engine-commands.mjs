// Exercise the actual adapter with a minimal host; browser layout is tested separately.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import { sanitizeCSS, sanitizeCustomCSS, sanitizeDocument, restrictPublication, PUBLICATION_CSP } from '../entry/src/main/resources/rawfile/reader/security.js';
import { classifyReaderTap, shouldStopPaginatedTouch, normalizeReaderControls, readerKeyAction, isReaderInputTarget, classifyReaderSwipe } from '../entry/src/main/resources/rawfile/reader/tap-policy.mjs';

const browserSource = await readFile(new URL('./engine-browser.mjs', import.meta.url), 'utf8');
const fixtureStart = browserSource.indexOf('  const txtChapters = ');
const fixtureEnd = browserSource.indexOf('\n  const manifest = ', fixtureStart);
assert.ok(fixtureStart >= 0 && fixtureEnd > fixtureStart, 'Browser TXT fixture setup exists');
let generatedFixture;
vm.runInNewContext(browserSource.slice(fixtureStart, fixtureEnd).replace('await evaluate(', 'evaluate('), { evaluate: expression => { generatedFixture = expression; } });
const fixtureContext = {};
vm.runInNewContext(generatedFixture, fixtureContext);
assert.ok(fixtureContext.__chapters[0].includes('\n'), 'CDP TXT fixture JavaScript parses and preserves real paragraph breaks');

const source = (await readFile(new URL('../entry/src/main/resources/rawfile/reader/reader.js', import.meta.url), 'utf8')).replace(/^import .*;\r?\n/gm, '');
const tick = () => new Promise(resolve => setImmediate(resolve));
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
function createHost({ lateBridge = false, search = async function* () {} } = {}) {
  const events = [];
  const fallbackEvents = [];
  const views = [];
  const listeners = new Map();
  const openGate = deferred();
  const navigationGate = deferred();
  let waitOnFirstOpen = true;
  class TestElement extends EventTarget {
    constructor() {
      super(); this.style = { setProperty() {} }; this.open = false;
      this.clientWidth = 800; this.clientHeight = 600;
      this.naturalWidth = 2; this.naturalHeight = 2;
    }
    replaceChildren() {}
    close() {
      if (!this.open) return;
      this.open = false;
      queueMicrotask(() => this.dispatchEvent(new Event('close')));
    }
    showModal() { this.open = true; }
    remove() {}
    removeAttribute(name) { delete this[name]; }
  }
  const element = () => new TestElement();
  const nodes = new Map(['reader', 'status', 'note', 'note-content', 'note-close', 'image-preview', 'preview-image', 'image-viewport', 'image-status', 'image-close', 'image-zoom-in', 'image-zoom-out', 'image-zoom-reset'].map(id => [id, element()]));
  const annotationDoc = () => {
    const selection = { isCollapsed: true, rangeCount: 0, removeAllRanges() { this.isCollapsed = true; this.rangeCount = 0; },
      toString() { return this.isCollapsed ? '' : doc.selectionRange?.toString() || ''; } };
    selection.getRangeAt = () => doc.selectionRange;
    const doc = new EventTarget();
    doc.documentElement = { clientWidth: 500, clientHeight: 700 };
    doc.defaultView = { innerWidth: 500, innerHeight: 700, getComputedStyle: () => ({ writingMode: 'horizontal-tb' }),
      frameElement: { getBoundingClientRect: () => ({ left: 0, top: 0, width: 500, height: 700 }) } };
    doc.getSelection = () => selection;
    doc.selection = selection;
    doc.annotationRange = null;
    return doc;
  };
  class TestOverlayer {
    constructor() { this.items = new Map(); this.element = { style: { setProperty(key, value) { this[key] = value; } } }; }
    add(key, range, draw, options) { this.items.set(key, { range, draw, options }); }
    remove(key) { this.items.delete(key); }
    hitTest() { return []; }
  }
  const TestOverlayerAPI = { highlight: () => 'highlight', underline: () => 'underline' };
  class TestRange {
    constructor(doc, text, cfi = 'epubcfi(/6/2!/4/2:1)') {
      this.startContainer = { ownerDocument: doc }; this.endContainer = { ownerDocument: doc };
      this.text = text; this.cfi = cfi; this.collapsed = false;
    }
    toString() { return this.text; }
    getClientRects() { return [this.getBoundingClientRect()]; }
    getBoundingClientRect() { return { left: 50, top: 100, right: 170, bottom: 120, width: 120, height: 20 }; }
  }
  class TestView extends EventTarget {
    constructor() {
      super();
      this.style = {};
      this.contents = [];
      this.goToTargets = [];
      this.nextCalls = 0;
      this.prevCalls = 0;
      const attributes = new Map();
      this.renderer = {
        attributes, styles: '',
        goToTargets: [],
        setAttribute(name, value) { attributes.set(name, value); },
        removeAttribute(name) { attributes.delete(name); },
        setStyles(value) { this.styles = value; },
        async goTo(target) { this.goToTargets.push(target); },
        getContents: () => this.contents,
      };
      this.closed = false;
      views.push(this);
    }
    async open(book) {
      this.book = book;
      if (waitOnFirstOpen) { waitOnFirstOpen = false; await openGate.promise; }
      this.contents = (book.sections || []).map((section, index) => ({ index, doc: section.doc || annotationDoc(), overlayer: new TestOverlayer() }));
    }
    async init() {}
    async goTo(target) { this.goToTargets.push(target); }
    async next() {
      this.nextCalls++;
      await navigationGate.promise;
      const event = new Event('relocate');
      Object.defineProperty(event, 'detail', { value: { cfi: 'epubcfi(/6/2!/4/2:5)', fraction: 0.25, section: { current: 0 }, range: { toString: () => 'Saved excerpt' } } });
      this.dispatchEvent(event);
    }
    async prev() { this.prevCalls++; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 500, height: 700 }; }
    resolveNavigation(cfi) {
      const match = typeof cfi === 'string' ? /\/6\/(\d+)/.exec(cfi) : null;
      const index = match ? Math.max(0, Number(match[1]) / 2 - 1) : 0;
      return { index, anchor: doc => doc.annotationRange || new TestRange(doc, 'Host annotation text', cfi) };
    }
    getCFI(index, range) { return range.cfi; }
    getSectionFractions() { return this.book.sections.map((_, index) => index / this.book.sections.length); }
    getProgressOf() { return { tocItem: { label: 'Host chapter' } }; }
    deselect() { for (const content of this.contents) content.doc.getSelection?.().removeAllRanges?.(); }
    close() { this.closed = true; }
    remove() {}
  }
  class DetailEvent extends Event { constructor(type, { detail }) { super(type); this.detail = detail; } }
  const nativeBridge = { postMessage: text => events.push(JSON.parse(text)) };
  const context = vm.createContext({
    console, performance, EventTarget, setTimeout, clearTimeout, queueMicrotask, Uint8Array, CustomEvent: DetailEvent,
    Overlayer: TestOverlayerAPI,
    ...(!lateBridge ? { NativeReader: nativeBridge } : {}),
    location: { origin: 'https://reader.local.invalid' },
    document: {
      dispatchEvent: event => { fallbackEvents.push(event.detail); return true; },
      getElementById: id => nodes.get(id),
      documentElement: element(),
      createElement: name => { assert.equal(name, 'foliate-view'); return new TestView(); },
    },
    addEventListener: (name, listener) => listeners.set(name, listener),
    sanitizeDocument: doc => doc,
    sanitizeCustomCSS,
    classifyReaderTap, shouldStopPaginatedTouch, normalizeReaderControls, readerKeyAction, isReaderInputTarget, classifyReaderSwipe,
    searchDocument: search,
    makeTextBook: (manifest, request) => ({ metadata: { title: manifest.title }, sections: [{ id: 'chapter-0', createDocument: () => request(0) }], toc: [{ label: manifest.title, href: 'txt:0' }], resolveHref: () => ({ index: 0 }), destroy() {} }),
  });
  vm.runInContext(source, context, { filename: 'reader.js' });
  return {
    command: command => context.Reader.command({ sessionId: context.currentSession, ...command }), events, views, openGate, navigationGate,
    begin: (bookId, settings) => { context.currentSession = `${bookId}-session`; return context.Reader.command({ type: 'begin', format: 'txt', bookId, sessionId: context.currentSession, title: bookId, chapters: [{ title: 'Chapter' }], ...(settings === undefined ? {} : { settings }) }); },
    getSettings: () => vm.runInContext('settings', context),
    rawCommand: command => context.Reader.command(command),
    injectBridge: () => { context.NativeReader = nativeBridge; },
    fallbackEvents, nodes, TestRange, TestOverlayer, TestOverlayerAPI,
    dispatchView(type, detail, target = views.at(-1)) { target.dispatchEvent(new DetailEvent(type, { detail })); },
    selectText(text, cfi = 'epubcfi(/6/2!/4/2,/1:0,/1:20)') {
      const content = views.at(-1).contents[0];
      content.doc.selectionRange = new TestRange(content.doc, text, cfi);
      Object.assign(content.doc.selection, { isCollapsed: false, rangeCount: 1 });
      views.at(-1).dispatchEvent(new DetailEvent('load', { detail: content }));
      content.doc.dispatchEvent(new Event('selectionchange'));
      return content;
    },
    clickImage() {
      const doc = new EventTarget();
      doc.getSelection = () => null;
      views.at(-1).dispatchEvent(new DetailEvent('load', { detail: { doc } }));
      const image = { localName: 'img', complete: true, naturalWidth: 2,
        currentSrc: 'blob:https://reader.local.invalid/fixture', getAttribute: () => null };
      const click = new Event('click', { cancelable: true });
      Object.defineProperty(click, 'target', { value: { closest: () => image } });
      doc.dispatchEvent(click);
      return click.defaultPrevented;
    },
    error: event => listeners.get('error')(event),
  };
}
{
  const host = createHost();
  const initial = host.getSettings();
  assert.equal(typeof initial.typography, 'object', 'Initial engine settings always contain a complete typography object');
  assert.equal(initial.typography.wordSpacing, 0);
  assert.equal(initial.typography.paragraphSpacing, 0.65);
  assert.equal(initial.typographyPresent, false);

  const oldSettings = { fontSize: 24, lineHeight: 1.7, theme: 'sepia', flow: 'paginated' };
  assert.equal(host.begin('style-first', {
    ...oldSettings,
    typography: {
      useBookStyles: false, paragraphSpacing: 1.25, letterSpacing: 2, wordSpacing: -1,
      fontWeight: 700, headingScale: 1.5, indent: 2, textAlign: 'left',
      sideMargin: 10, topMargin: 42, bottomMargin: 64, maxColumnCount: 2,
      columnThreshold: 800, writingMode: 'auto', fontFamily: 'book',
    },
  }), 'accepted');
  host.openGate.resolve(); await tick();
  let renderer = host.views[0].renderer;
  const layoutRestoreCfi = 'epubcfi(/6/2!/4/10[persisted-anchor]/1:7)';
  host.dispatchView('relocate', { cfi: layoutRestoreCfi, fraction: 0.25, section: { current: 0 }, range: { toString: () => 'anchor' } });
  assert.deepEqual(Object.fromEntries(renderer.attributes), {
    flow: 'paginated', margin: '64px', 'top-margin': '42px', 'bottom-margin': '64px',
    gap: '10%', 'max-inline-size': '800px', 'max-column-count': '2', zoom: 'fit-page', animated: '',
  });
  assert.match(renderer.styles, /font-size: 24px !important/);
  assert.match(renderer.styles, /letter-spacing: 2px !important/);
  assert.match(renderer.styles, /word-spacing: -1px !important/);
  assert.match(renderer.styles, /font-weight: 700 !important/);
  assert.match(renderer.styles, /text-indent: 2em !important/);
  assert.match(renderer.styles, /text-align: left !important/);
  assert.match(renderer.styles, /margin-block: 0\.625em !important/, 'Paragraph spacing is split between start and end margins like the pinned reader');
  assert.match(renderer.styles, /h1 \{ font-size: calc\(2em \* 1\.5\)/);
  assert.ok(!renderer.styles.includes('font-family:'), 'Follow-book font leaves publication family intact');

  const effectsRestoreCount = renderer.goToTargets.length;
  const effectsStyles = renderer.styles;
  host.command({ type: 'settings', settings: { ...host.getSettings(),
    effects: { immersiveLight: true, lightIntensity: 65, lightWarmth: 80, pageAnimation: 'none' } } });
  await tick();
  assert.equal(renderer.goToTargets.length, effectsRestoreCount, 'Effect-only updates do not restore or move the reading CFI');
  assert.equal(renderer.styles, effectsStyles, 'Light slider changes never rewrite publication styles or trigger reflow');
  assert.equal(renderer.attributes.has('animated'), false, 'Disabling page animation removes the real paginator animated attribute');
  host.command({ type: 'settings', settings: { ...host.getSettings(),
    effects: { immersiveLight: false, lightIntensity: -4, lightWarmth: 300, pageAnimation: 'slide' } } });
  await tick();
  assert.equal(renderer.attributes.has('animated'), true);
  assert.equal(host.getSettings().effects.lightIntensity, 0);
  assert.equal(host.getSettings().effects.lightWarmth, 100);

  host.command({ type: 'settings', settings: {
    fontSize: 999, lineHeight: 0, theme: 'paper', flow: 'paginated',
    typography: {
      useBookStyles: false, paragraphSpacing: -9, letterSpacing: 20, wordSpacing: -20,
      fontWeight: 950, headingScale: 5, indent: -8, textAlign: 'left',
      sideMargin: 80, topMargin: 999, bottomMargin: -1, maxColumnCount: 9,
      columnThreshold: 9000, writingMode: 'vertical-rl; color:red',
      fontFamily: 'serif; background:url(https://bad.invalid/)',
    },
  } });
  await tick();
  assert.equal(renderer.goToTargets.at(-1).anchor(host.views[0].contents[0].doc).cfi, layoutRestoreCfi, 'Style changes restore the page containing the previous CFI');
  assert.equal(host.views[0].goToTargets.length, 0, 'Style changes bypass the history-adding view.goTo method');
  const bounded = host.getSettings();
  assert.equal(bounded.fontSize, 36); assert.equal(bounded.lineHeight, 1.2);
  assert.deepEqual(Object.fromEntries(Object.entries(bounded.typography).filter(([key]) => key !== 'useBookStyles')), {
    paragraphSpacing: 0, letterSpacing: 7, wordSpacing: -3, fontWeight: 900,
    headingScale: 2, indent: -0.5, textAlign: 'left', sideMargin: 20,
    topMargin: 200, bottomMargin: 0, maxColumnCount: 1, columnThreshold: 1200,
    writingMode: 'auto', fontFamily: 'book', customFontId: '',
  });
  assert.ok(!renderer.styles.includes('bad.invalid') && !renderer.styles.includes('color:red'), 'Invalid CSS enum input cannot reach publication styles');
  assert.ok(!renderer.styles.includes('text-indent:'), 'Negative indentation preserves book indentation by omitting the declaration');
  assert.match(renderer.styles, /h1 \{ font-size: calc\(2em \* 2\)/, 'Heading size is bounded before interpolation');

  host.command({ type: 'settings', settings: {
    fontSize: 30, lineHeight: 2.1, theme: 'paper', flow: 'paginated',
    typography: { ...bounded.typography, useBookStyles: false, headingScale: 1 },
  } });
  await tick();
  assert.match(renderer.styles, /h1 \{ font-size: calc\(2em \* 1\)/, 'Scale 1 takes control of publication heading size');
  assert.match(renderer.styles, /h1 \{[^}]*line-height: 2\.1 !important;/, 'Scale 1 takes control of heading line height');
  assert.ok(!renderer.styles.includes('text-indent:'), 'Negative indent preserves the publication indentation');

  host.command({ type: 'settings', settings: {
    fontSize: 30, lineHeight: 2.1, theme: 'paper', flow: 'paginated',
    typography: { ...bounded.typography, useBookStyles: true, fontFamily: 'system', headingScale: 1.5 },
  } });
  await tick();
  assert.match(renderer.styles, /\* \{ font-family: system-ui !important; \}/, 'Selected font applies even with book styles enabled');
  assert.ok(!renderer.styles.includes('font-size: 30px'), 'Book-style mode leaves size and typography rules to the publication');
  assert.ok(!renderer.styles.includes('font-weight: 900') && !renderer.styles.includes('h1 {'), 'Book-style mode suppresses custom emphasis and headings');

  assert.equal(host.begin('style-old-client', oldSettings), 'accepted');
  await tick(); await tick();
  renderer = host.views.at(-1).renderer;
  assert.equal(host.getSettings().typographyPresent, false, 'Opening an old-format book clears the previous typography object');
  assert.equal(host.getSettings().typography.topMargin, 24, 'Defaults remain available to the renderer for old clients');
  assert.match(renderer.styles, /font-size: 24px !important/);
  assert.match(renderer.styles, /p \{ text-align: justify; margin-block: \.65em; \}/, 'Old four-field settings preserve their historical paragraph CSS');
  assert.ok(!renderer.styles.includes('font-weight:') && !renderer.styles.includes('text-indent:') && !renderer.styles.includes('h1 {'), 'Old four-field settings do not inherit new custom typography');
  assert.equal(renderer.attributes.get('top-margin'), '24px');
  assert.equal(renderer.attributes.get('bottom-margin'), '24px');
  host.command({ type: 'close' });
  console.log('TYPOGRAPHY ' + JSON.stringify({ checks: 5, passed: ['complete initial defaults', 'all 15 settings and CSS units applied', 'numeric and enum bounds', 'book-style mode preserves chosen font and default heading/indent', 'old four-field settings reset without typography leakage'] }));
}
{
  const host = createHost();
  const base = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
  const css = 'p {\r\ncolor: rgb(121, 42, 91) !important;\r}\n';
  host.begin('css-first', { ...base, customCss: { enabled: true, text: css } });
  host.openGate.resolve(); await tick();
  const readCss = () => JSON.parse(JSON.stringify(host.getSettings().customCss));
  let renderer = host.views.at(-1).renderer;
  assert.deepEqual(readCss(), { enabled: true, text: css.replace(/\r\n?/g, '\n') });
  assert.ok(renderer.styles.trimEnd().endsWith(css.replace(/\r\n?/g, '\n').trimEnd()), 'Custom CSS comes after built-in rules');
  host.command({ type: 'settings', settings: { ...base, customCss: { enabled: false, text: css } } }); await tick();
  assert.equal(readCss().text, css.replace(/\r\n?/g, '\n'), 'Disable preserves text');
  assert.ok(!renderer.styles.includes('rgb(121, 42, 91)'));
  for (const value of [null, [], false, 'p{}', {}, { enabled: true, text: 2 },
    { enabled: true, text: 'x'.repeat(32769) }, { enabled: true, text: 'p\0{}' }]) {
    host.command({ type: 'settings', settings: { ...base, customCss: value } }); await tick();
    assert.deepEqual(readCss(), { enabled: false, text: '' });
  }
  host.command({ type: 'settings', settings: { ...base, customCss: { enabled: 'true', text: css } } }); await tick();
  assert.equal(readCss().enabled, false);
  host.command({ type: 'settings', settings: { ...base, customCss: { enabled: true, text: 'x'.repeat(32768) } } }); await tick();
  assert.equal(readCss().text.length, 32768, 'Limit is inclusive');
  host.command({ type: 'settings', settings: { ...base, customCss: { enabled: true, text: css } } }); await tick();
  assert.equal(host.rawCommand({ type: 'settings', sessionId: 'old-session', settings: base }), 'stale');
  assert.equal(readCss().enabled, true, 'Old sessions cannot change the selected style');
  host.begin('css-old-client', base); await tick(); await tick();
  renderer = host.views.at(-1).renderer;
  assert.deepEqual(readCss(), { enabled: false, text: '' }, 'Begin without custom CSS clears previous styles');
  assert.ok(!renderer.styles.includes('rgb(121, 42, 91)'));
  host.command({ type: 'close' });
  console.log('CUSTOM_CSS ' + JSON.stringify({ checks: 6, passed: ['normalized final CSS', 'disable keeps text', 'malformed values fail closed', 'inclusive size limit', 'old sessions cannot change styles', 'old-client begin clears CSS'] }));
}
{
  const host = createHost();
  host.begin('style-queue'); host.openGate.resolve(); await tick();
  const renderer = host.views[0].renderer;
  const initialStyles = renderer.styles;
  host.command({ type: 'next' }); await tick();
  host.command({ type: 'settings', settings: { fontSize: 26, lineHeight: 1.9, theme: 'dark', flow: 'paginated' } });
  host.command({ type: 'snapshot', requestId: 'after-typography' });
  await tick();
  assert.equal(renderer.styles, initialStyles, 'A style change waits for preceding navigation');
  assert.ok(!host.events.some(event => event.type === 'snapshot' && event.requestId === 'after-typography'));
  host.navigationGate.resolve(); await tick();
  assert.match(renderer.styles, /font-size: 26px/);
  assert.equal(renderer.goToTargets.at(-1).anchor(host.views[0].contents[0].doc).cfi, 'epubcfi(/6/2!/4/2:5)', 'Restore captures the location after preceding navigation finishes');
  assert.equal(host.events.find(event => event.type === 'snapshot' && event.requestId === 'after-typography')?.location, 'epubcfi(/6/2!/4/2:5)');
  host.command({ type: 'close' });
}
{
  const host = createHost();
  host.begin('preview-book'); host.openGate.resolve(); await tick();
  host.command({ type: 'next' }); await tick(); // Leave navigation awaiting its gate.
  assert.equal(host.clickImage(), true);
  assert.equal(host.nodes.get('image-preview').open, true);
  const states = () => host.events.filter(event => event.type === 'imagePreview');
  assert.deepEqual(states(), [{ version: 1, type: 'imagePreview', bookId: 'preview-book', sessionId: 'preview-book-session', open: true }]);
  assert.equal(host.rawCommand({ type: 'closeImagePreview' }), 'stale');
  assert.equal(host.command({ type: 'closeImagePreview', sessionId: 'old-session' }), 'stale');
  assert.equal(host.command({ type: 'closeImagePreview', bookId: 'wrong-book' }), 'stale');
  assert.equal(host.nodes.get('image-preview').open, true);
  assert.equal(host.command({ type: 'closeImagePreview' }), 'accepted');
  assert.equal(host.nodes.get('image-preview').open, false, 'Native back closes immediately while navigation is pending');
  assert.equal(host.nodes.get('preview-image').src, undefined, 'Closing drops the retained image resource');
  assert.equal(states().at(-1).open, false);
  host.command({ type: 'closeImagePreview' }); await tick();
  assert.equal(states().length, 2, 'Repeated close and delayed dialog event cannot duplicate the closing event');
  host.clickImage();
  host.begin('replacement-preview'); await tick();
  assert.deepEqual(states().at(-1), { version: 1, type: 'imagePreview', bookId: 'preview-book', sessionId: 'preview-book-session', open: false }, 'Replacing a book closes its preview under the original owner');
  host.clickImage();
  assert.equal(states().at(-1).sessionId, 'replacement-preview-session');
  host.nodes.get('image-preview').close(); await tick();
  assert.deepEqual(states().at(-1), { version: 1, type: 'imagePreview', bookId: 'replacement-preview', sessionId: 'replacement-preview-session', open: false }, 'Dialog cancellation also reports the scoped closed state');
  host.navigationGate.resolve(); await tick();
  host.command({ type: 'close' });
  assert.equal(states().length, 6);
}
const annotation = (id, bookId = 'annotation-book', overrides = {}) => ({
  id, bookId, location: 'epubcfi(/6/2!/4/2,/1:0,/1:20)', text: 'Host annotation text',
  chapter: 'Host chapter', kind: 'highlight', color: '#ffd700', note: '', createdAt: 1, updatedAt: 2, progress: 0.2,
  ...overrides,
});
{
  const host = createHost();
  const zones = ['prev', 'toc', 'next', 'bookmarks', 'toolbar', 'search', 'settings', 'none', 'toolbar'];
  host.begin('controls-book', { controls: { tapZones: zones, keyboardEnabled: true } });
  zones[0] = 'none';
  assert.equal(host.getSettings().controls.tapZones[0], 'prev', 'Settings detach control arrays from caller mutations');
  host.openGate.resolve(); host.navigationGate.resolve(); await tick();
  const view = host.views.at(-1);
  const content = view.contents[0];
  host.dispatchView('load', content);
  const target = { nodeType: 1, closest: () => null };
  const dispatch = (type, properties = {}) => {
    const event = new Event(type, { cancelable: true });
    Object.defineProperties(event, Object.fromEntries(Object.entries({ target, ...properties }).map(([key, value]) => [key, { value }])));
    content.doc.dispatchEvent(event);
    return event;
  };
  for (let index = 0; index < 9; index++) {
    const before = host.events.length;
    const point = { clientX: (index % 3 + 0.5) * 500 / 3, clientY: (Math.floor(index / 3) + 0.5) * 700 / 3,
      pointerId: 1, button: 0, isPrimary: true };
    dispatch('pointerdown', point); dispatch('pointerup', point);
    const action = host.getSettings().controls.tapZones[index];
    if (action === 'none') assert.equal(host.events.length, before, 'Disabled regions emit no action');
    else {
      const expected = ['prev', 'next', 'toolbar'].includes(action) ? { type: 'tap', zone: action } : { type: 'readerAction', action };
      assert.deepEqual(host.events.at(-1), { version: 1, bookId: 'controls-book', sessionId: 'controls-book-session', ...expected });
    }
  }
  let before = host.events.length;
  assert.equal(dispatch('keydown', { key: 'PageDown' }).defaultPrevented, true);
  assert.equal(host.events.length, before + 1);
  assert.equal(host.events.at(-1).zone, 'next');
  assert.equal(view.nextCalls, 0, 'Configured keyboard waits for native panel arbitration');
  for (const properties of [{ ctrlKey: true }, { altKey: true }, { metaKey: true }, { shiftKey: true },
    { isComposing: true }, { keyCode: 229 }, { target: { nodeType: 1, isContentEditable: true } }]) {
    before = host.events.length;
    assert.equal(dispatch('keydown', { key: 'ArrowRight', ...properties }).defaultPrevented, false);
    assert.equal(host.events.length, before, 'Editing, composition and shortcuts remain untouched');
  }
  content.doc.activeElement = { nodeType: 1, closest: () => ({}) };
  before = host.events.length;
  assert.equal(dispatch('keydown', { key: 'PageUp' }).defaultPrevented, false);
  assert.equal(host.events.length, before, 'Active input is protected even if event target differs');
  content.doc.activeElement = null;
  host.command({ type: 'settings', settings: { controls: { tapZones: Array(9).fill('toolbar'), keyboardEnabled: false } } });
  await tick(); before = host.events.length;
  assert.equal(dispatch('keydown', { key: ' ' }).defaultPrevented, false);
  assert.equal(host.events.length, before, 'Keyboard switch takes effect without reopening');
  host.command({ type: 'settings', settings: {} }); await tick();
  assert.equal(host.getSettings().controls, null, 'Old-format settings clear configured controls');
  before = host.events.length;
  assert.equal(dispatch('keydown', { key: 'ArrowRight' }).defaultPrevented, true);
  await tick();
  assert.equal(host.events.length, before + 1);
  assert.equal(host.events.at(-1).type, 'tap');
  assert.equal(host.events.at(-1).zone, 'next');
  assert.equal(view.nextCalls, 0, 'Old-format keyboard settings also wait for native panel arbitration');
  host.begin('replacement-book', {}); await tick();
  before = host.events.length;
  dispatch('keydown', { key: 'PageDown' });
  dispatch('pointerdown', { clientX: 250, clientY: 350, pointerId: 1, button: 0 });
  dispatch('pointerup', { clientX: 250, clientY: 350, pointerId: 1, button: 0 });
  assert.equal(host.events.length, before, 'Old publication input handlers cannot act in a replacement session');
  console.log('CONTROLS: nine regions, session-owned panel actions, keyboard arbitration/editing/switch and legacy compatibility passed');
}
const annotationChecks = [];
{
  const host = createHost();
  host.begin('annotation-book'); await tick();
  const mutations = [
    { type: 'annotations', items: [annotation('too-early')], reset: true, final: true },
    { type: 'annotationSet', annotation: annotation('too-early') },
    { type: 'annotationRemove', annotationId: 'too-early' },
    { type: 'clearSelection' },
  ];
  for (const mutation of mutations) assert.equal(host.command(mutation), 'not-open', 'Annotation/selection commands wait for opened');
  host.openGate.resolve(); await tick();
  assert.equal(host.views[0].contents[0].overlayer.items.size, 0, 'Rejected early mutations cannot appear after open');
  const overlay = host.views[0].contents[0].overlayer;
  assert.equal(host.command({ type: 'annotationSet', annotation: annotation('gold') }), 'accepted');
  assert.equal(overlay.items.get('gold').draw, host.TestOverlayerAPI.highlight);
  assert.equal(overlay.items.get('gold').options.color, 'rgba(255,215,0,1)');
  assert.equal(overlay.element.style['--overlayer-highlight-opacity'], String(88 / 255));
  assert.equal(host.command({ type: 'annotationSet', annotation: annotation('line', 'annotation-book', { kind: 'underline', color: '#66ccff' }) }), 'accepted');
  assert.equal(overlay.items.get('line').draw, host.TestOverlayerAPI.underline);
  assert.equal(overlay.items.get('line').options.color, '#66CCFF');
  assert.equal(overlay.items.get('line').options.width, 2);
  const content = host.selectText('Selected\t range\n text');
  await new Promise(resolve => setTimeout(resolve, 120));
  const selection = host.events.filter(event => event.type === 'selection' && event.selectionId).at(-1);
  assert.equal(selection.text, 'Selected\t range\n text', 'Selection preserves exact source text');
  assert.equal(selection.location, 'epubcfi(/6/2!/4/2,/1:0,/1:20)');
  assert.equal(selection.bookId, 'annotation-book'); assert.equal(selection.sessionId, 'annotation-book-session');
  assert.deepEqual(selection.bounds, { left: 0.1, top: 1 / 7, right: 0.34, bottom: 120 / 700 });
  content.doc.dispatchEvent(new Event('selectionchange'));
  await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(host.events.filter(event => event.type === 'selection' && event.selectionId).length, 1, 'Unchanged range does not duplicate the menu event');
  assert.equal(host.command({ type: 'clearSelection' }), 'accepted');
  assert.equal(content.doc.selection.isCollapsed, true);
  assert.equal(host.events.filter(event => event.type === 'selection').at(-1).selectionId, '');
  host.dispatchView('show-annotation', { value: 'gold' });
  assert.deepEqual(host.events.filter(event => event.type === 'annotationTapped').at(-1),
    { version: 1, type: 'annotationTapped', bookId: 'annotation-book', sessionId: 'annotation-book-session', annotationId: 'gold' });
  host.dispatchView('show-annotation', { value: 'unknown' });
  assert.equal(host.events.filter(event => event.type === 'annotationTapped').length, 1);
  host.command({ type: 'close' });
  annotationChecks.push('opened barrier; exact selection text/CFI/bounds; style/color/opacity; scoped taps and clearSelection');
}
{
  const host = createHost(); host.begin('annotation-book'); host.openGate.resolve(); await tick();
  const content = host.views[0].contents[0], overlay = content.overlayer;
  host.command({ type: 'annotationSet', annotation: annotation('original') });
  const first = Array.from({ length: 100 }, (_, index) => annotation('batch-' + index));
  assert.equal(host.command({ type: 'annotations', items: first, reset: true, final: false }), 'accepted');
  assert.deepEqual([...overlay.items.keys()], ['original'], 'Partial reset remains invisible until final');
  assert.equal(host.command({ type: 'annotations', items: [annotation('poison'), annotation('bad', 'annotation-book', { color: '#123456' })], reset: false, final: true }), 'invalid');
  assert.equal(host.command({ type: 'annotations', items: [], reset: false, final: true }), 'accepted');
  assert.equal(overlay.items.size, 100); assert.ok(!overlay.items.has('poison'));
  assert.ok(!overlay.items.has('original'));
  assert.equal(host.command({ type: 'annotations', items: Array.from({ length: 101 }, (_, i) => annotation('excess-' + i)), reset: true, final: true }), 'invalid');
  assert.equal(overlay.items.size, 100, 'A 101-item batch never clears committed annotations');
  assert.equal(host.command({ type: 'annotations', items: [annotation('staged')], reset: true, final: false }), 'accepted');
  assert.equal(host.command({ type: 'annotations', items: [annotation('reset-poison'), null], reset: true, final: false }), 'invalid');
  assert.equal(host.command({ type: 'annotations', items: [annotation('tail')], reset: false, final: true }), 'accepted');
  assert.deepEqual([...overlay.items.keys()], ['staged', 'tail'], 'Invalid reset preserves the previous valid staging set');
  const before = [...overlay.items.keys()];
  for (const bad of [null, [], annotation('', 'annotation-book'), annotation('wrong', 'other-book'),
    annotation('cfi', 'annotation-book', { location: 'epubcfi(/6/2' }),
    annotation('nan', 'annotation-book', { progress: NaN }), annotation('time', 'annotation-book', { createdAt: -1 }),
    annotation('kind', 'annotation-book', { kind: 'strikethrough' }), annotation('blank', 'annotation-book', { text: ' \n ' }),
    annotation('oversized', 'annotation-book', { note: 'x'.repeat(10001) })]) {
    assert.equal(host.command({ type: 'annotationSet', annotation: bad }), 'invalid', 'Malformed annotation is rejected without mutation');
    assert.deepEqual([...overlay.items.keys()], before);
  }
  for (const reset of [undefined, 1, 'true']) assert.equal(host.command({ type: 'annotations', items: [], reset, final: true }), 'invalid');
  assert.equal(host.command({ type: 'annotations', items: [], reset: true, final: true }), 'accepted');
  assert.equal(overlay.items.size, 0, 'Empty reset/final clears the committed collection');
  host.command({ type: 'close' });
  annotationChecks.push('100-item reset/final; no partial invalid batch pollution; malformed/101-item rejection; empty reset');
}
{
  const host = createHost(); host.begin('annotation-book'); host.openGate.resolve(); await tick();
  const sourceView = host.views[0], content = sourceView.contents[0];
  content.doc.annotationRange = new host.TestRange(content.doc, 'Host\tannotation\ntext');
  assert.equal(host.command({ type: 'annotationSet', annotation: annotation('whitespace') }), 'accepted');
  assert.ok(content.overlayer.items.has('whitespace'), 'Equivalent whitespace between saved and rendered text still draws');
  const originalResolve = sourceView.resolveNavigation.bind(sourceView);
  sourceView.resolveNavigation = cfi => {
    if (cfi.includes('/1:777')) return { index: 0, anchor: () => { throw new Error('Unresolvable imported range'); } };
    return originalResolve(cfi);
  };
  assert.equal(host.command({ type: 'annotations', reset: true, final: true,
    items: [annotation('broken', 'annotation-book', { location: 'epubcfi(/6/2!/4/2,/1:777,/1:778)' }), annotation('healthy')] }), 'accepted');
  assert.deepEqual([...content.overlayer.items.keys()], ['healthy'], 'A bad DOM anchor cannot stop later healthy annotations');
  const originalAdd = content.overlayer.add.bind(content.overlayer);
  content.overlayer.add = (id, ...args) => { if (id === 'drawing-failed') throw new Error('Detached overlay'); return originalAdd(id, ...args); };
  assert.equal(host.command({ type: 'annotations', reset: true, final: true, items: [annotation('drawing-failed'), annotation('healthy-after-draw')] }), 'accepted');
  assert.ok(content.overlayer.items.has('healthy-after-draw'));
  content.overlayer = new host.TestOverlayer();
  host.dispatchView('create-overlay', { index: 0 }); await tick();
  assert.ok(content.overlayer.items.has('healthy-after-draw'), 'Recreated overlays are repopulated from committed annotations');
  const itemCount = content.overlayer.items.size;
  for (const type of ['annotationSet', 'annotations', 'annotationRemove', 'clearSelection']) {
    const mutation = { type, annotation: annotation('stale'), items: [annotation('stale')], reset: true, final: true, annotationId: 'healthy-after-draw' };
    assert.equal(host.command({ ...mutation, sessionId: 'stale-session' }), 'stale');
    assert.equal(host.command({ ...mutation, bookId: 'wrong-book' }), 'stale');
  }
  assert.equal(content.overlayer.items.size, itemCount);
  host.begin('replacement-annotation'); await tick();
  const afterReplace = host.events.length;
  host.dispatchView('show-annotation', { value: 'healthy-after-draw' }, sourceView);
  host.dispatchView('create-overlay', { index: 0 }, sourceView);
  content.doc.dispatchEvent(new Event('selectionchange')); await new Promise(resolve => setTimeout(resolve, 120));
  assert.equal(host.events.length, afterReplace, 'Old overlay, click and selection callbacks are inert after replacing a book');
  assert.equal(host.views.at(-1).contents[0].overlayer.items.size, 0, 'New book cannot inherit prior annotations');
  assert.equal(host.events.filter(event => event.type === 'error').length, 0, 'Recoverable per-annotation draw failures cannot fail reading');
  host.command({ type: 'close' });
  annotationChecks.push('whitespace normalization; isolated anchor/draw failures; overlay recreation; stale book/session/callback isolation');
}
console.log('ANNOTATION ' + JSON.stringify({ checks: annotationChecks.length, passed: annotationChecks }));
{
  const host = createHost({ lateBridge: true });
  assert.equal(host.events.length, 0, 'Module initialization cannot send through a bridge that has not been injected');
  assert.equal(host.fallbackEvents[0].type, 'ready');
  assert.equal(host.rawCommand({ type: 'handshake', requestId: 'late-session' }), 'bridge-pending');
  host.injectBridge();
  assert.equal(host.rawCommand({ type: 'handshake', requestId: 'late-session' }), 'ready');
  assert.equal(host.events.find(event => event.type === 'ready').requestId, 'late-session');
  host.begin('late-bridge-book');
  host.openGate.resolve();
  await tick();
  assert.equal(host.events.filter(event => event.type === 'opened').length, 1, 'Delayed bridge still receives the opening acknowledgement');
}
const bootstrapSource = await readFile(new URL('../entry/src/main/resources/rawfile/reader/bootstrap.js', import.meta.url), 'utf8');
for (const failureKind of ['resource', 'rejection']) {
  const sessionId = '5c563b45-d5d0-42ac-a8d6-58d6ef7a8b6d';
  const nextSessionId = 'd38005a3-4ba7-4f34-b212-7456de74404b';
  const handlers = new Map();
  const status = { hidden: true, textContent: '' };
  const context = vm.createContext({
    URLSearchParams, location: { search: '?session=' + sessionId },
    document: { getElementById: id => { assert.equal(id, 'status'); return status; } },
    addEventListener: (type, handler) => handlers.set(type, handler),
  });
  vm.runInContext(bootstrapSource, context, { filename: 'bootstrap.js' });
  assert.equal(context.ReaderBoot.probe(sessionId).phase, 'loading');
  assert.equal(context.ReaderBoot.probe(nextSessionId).phase, 'stale-document');
  if (failureKind === 'resource') handlers.get('error')({ target: { src: 'https://reader.local.invalid/reader/vendor/foliate/view.js' } });
  else handlers.get('unhandledrejection')({ reason: new Error('module parse failure') });
  assert.equal(context.ReaderBoot.probe(sessionId).phase, 'error');
  assert.match(context.ReaderBoot.probe(sessionId).message, failureKind === 'resource' ? /view\.js/ : /module parse failure/);
  assert.equal(context.ReaderBoot.probe(nextSessionId).phase, 'stale-document', 'Old failure must not fail the new document before navigation commits');
  assert.equal(status.hidden, false);
  assert.match(status.textContent, /未能启动.*重试/);
}
{
  const calls = [];
  const sessionId = 'd38005a3-4ba7-4f34-b212-7456de74404b';
  let connected = false;
  const context = vm.createContext({
    URLSearchParams, location: { search: '?session=' + sessionId },
    document: { getElementById() { throw new Error('Healthy startup must not display an error'); } },
    addEventListener() {},
    Reader: { command(message) { calls.push(message); return connected ? 'ready' : 'bridge-pending'; } },
  });
  vm.runInContext(bootstrapSource, context, { filename: 'bootstrap.js' });
  assert.equal(context.ReaderBoot.probe('old-session').phase, 'stale-document');
  assert.equal(calls.length, 0, 'Stale document check happens before calling handshake');
  assert.equal(context.ReaderBoot.probe(sessionId).phase, 'bridge-pending');
  connected = true;
  assert.equal(context.ReaderBoot.probe(sessionId).phase, 'ready');
  assert.equal(calls.at(-1).requestId, sessionId);
}
{
  const host = createHost();
  assert.equal(host.begin('closed-book'), 'accepted');
  await tick();
  assert.equal(host.views.length, 1);
  host.command({ type: 'close' });
  host.openGate.resolve();
  await tick();
  assert.equal(host.events.filter(event => event.type === 'opened' || event.type === 'error').length, 0, 'An asynchronous open must not emit stale opened/error after close');
}
{
  const host = createHost();
  host.begin('old-book');
  await tick();
  host.begin('new-book');
  await tick();
  assert.equal(host.events.filter(event => event.type === 'opened' && event.bookId === 'new-book').length, 1, 'A new book must open without waiting for an abandoned old open');
  host.openGate.resolve();
  await tick();
  assert.equal(host.events.filter(event => event.type === 'opened').length, 1, 'An abandoned open must not announce the new book a second time');
  assert.equal(host.events.filter(event => event.type === 'error').length, 0);
  const staleLocation = new Event('relocate');
  Object.defineProperty(staleLocation, 'detail', { value: { cfi: 'epubcfi(/6/2)', section: { current: 0 } } });
  host.views[0].dispatchEvent(staleLocation);
  assert.equal(host.events.filter(event => event.type === 'relocate').length, 0, 'An old renderer must not emit a relocation for the replacement book');
}
{
  const host = createHost();
  host.begin('snapshot-book');
  host.openGate.resolve();
  await tick();
  assert.equal(host.rawCommand({ type: 'next' }), 'stale', 'Book commands require sessionId');
  assert.equal(host.command({ type: 'close', sessionId: 'old-session' }), 'stale');
  assert.equal(host.command({ type: 'next' }), 'accepted');
  assert.equal(host.command({ type: 'snapshot', requestId: 'queued' }), 'null', 'The old synchronous snapshot return remains available');
  await tick();
  assert.equal(host.events.filter(event => event.type === 'snapshot').length, 0, 'Snapshot acknowledgement waits behind pending navigation');
  host.navigationGate.resolve();
  await tick();
  const confirmation = host.events.find(event => event.type === 'snapshot' && event.requestId === 'queued');
  assert.equal(confirmation.location, 'epubcfi(/6/2!/4/2:5)');
  assert.equal(confirmation.sessionId, 'snapshot-book-session');
  assert.equal(confirmation.excerpt, 'Saved excerpt');
  assert.equal(JSON.parse(host.command({ type: 'snapshot' })).location, confirmation.location);
  host.command({ type: 'close' });
  host.command({ type: 'snapshot', requestId: 'after-close' });
  await tick();
  assert.equal(host.events.find(event => event.type === 'snapshot' && event.requestId === 'after-close').location, '', 'A closed book still confirms an empty snapshot');
}
{
  const host = createHost();
  host.begin('cancel-snapshot');
  host.command({ type: 'snapshot', requestId: 'cancelled' });
  await tick();
  host.command({ type: 'close' });
  assert.equal(host.events.filter(event => event.type === 'snapshot' && event.requestId === 'cancelled').length, 1, 'Closing confirms pending snapshots immediately');
  host.openGate.resolve();
  await tick();
  assert.equal(host.events.filter(event => event.type === 'snapshot' && event.requestId === 'cancelled').length, 1, 'A cancelled snapshot confirms only once');
}
{
  const host = createHost();
  let prevented = false;
  host.error({ message: 'ResizeObserver loop completed with undelivered notifications.', error: null, preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.equal(host.events.filter(event => event.type === 'error').length, 0);
  host.error({ message: 'Actual engine failure', error: null });
  assert.equal(host.events.find(event => event.type === 'error').message, 'Actual engine failure');
  host.error({ message: 'ResizeObserver loop completed with undelivered notifications.', error: new Error('Thrown exception must be reported') });
  assert.equal(host.events.filter(event => event.type === 'error').length, 2, 'Thrown exceptions must never be filtered as resize notifications');
}
{
  const hostile = String.raw`@import "https://blocked.invalid/import.css" screen;
    @import url(//blocked.invalid/import-url.css) layer(foo);
    @\69mport '\68ttps://blocked.invalid/escaped-import.css';
    p {background:url(https://blocked.invalid/leak);mask:u\72l("https://blocked.invalid/escaped");
      cursor:URL('https://blocked.invalid/a)b'),auto;
      list-style-image:url(/**/"https://blocked.invalid/comment"/**/);
      background-image:image-set("https://blocked.invalid/image-set" 1x, url(https://blocked.invalid/image-set-url) 2x);
      --nested:paint(custom, src("https://blocked.invalid/src"));
      content:"url(https://example.invalid/text-only)"; color:red}`;
  const safe = sanitizeCSS(hostile);
  assert.ok(!safe.includes('blocked.invalid'), 'Remote URL functions/imports/image-set candidates, including escapes, are removed');
  assert.ok(safe.includes('content:"url(https://example.invalid/text-only)"'), 'Ordinary CSS strings are preserved');
  assert.ok(safe.includes('color:red'), 'Ordinary declarations are preserved');
  for (const resource of ['blob:http://127.0.0.1/local', 'data:image/png;base64,AA==', 'data:font/woff2;base64,AA==', '#local-filter']) {
    assert.ok(sanitizeCSS(`p{background:url("${resource}")}`).includes(resource), 'Local CSS resource is preserved: ' + resource);
  }
  assert.ok(sanitizeCSS('@import "blob:local-css"; @import url("data:text/css,p%7Bcolor:red%7D");').includes('@import "blob:local-css";'));
  assert.ok(sanitizeCSS(String.raw`p{background:u\72l(\62lob:local);filter:url(#local)}`).includes('url("blob:local")'));
  assert.ok(!sanitizeCSS('@import "relative.css"; p{background:url(../missing.png)}').includes('relative.css'), 'Unresolved relative assets fail closed after the foliate rewrite');
  assert.equal(sanitizeCSS('p{content:"/* not a comment */"}'), 'p{content:"/* not a comment */"}');
  assert.equal(sanitizeCSS(safe), safe, 'CSS cleanup is idempotent');
  const strict = sanitizeCustomCSS(hostile + String.raw`
    @import "blob:local-css"; @import url("data:text/css,p%7Bcolor:red%7D");
    @font-face {font-family:leak;src:local("Arial"),url("data:font/woff2;base64,AA==")}
    p {background-image:image-set("data:image/png;base64,AA==" 1x,url(blob:local) 2x);filter:u\72l(#local)}`);
  assert.ok(!strict.includes('blocked.invalid') && !strict.includes('blob:local') && !strict.includes('data:') && !strict.includes('#local') && !strict.includes('@import'));
  assert.ok(!strict.includes('local("Arial")'), 'User styles cannot load local fonts through CSS');
  assert.ok(strict.includes('content:"url(https://example.invalid/text-only)"'), 'Ordinary quoted content survives strict resource filtering');
  assert.equal(sanitizeCustomCSS('p{--asset:"data:image/png;base64,AA==";background:image-set(var(--asset) 1x)}'),
    'p{--asset:"data:image/png;base64,AA==";background:none}', 'Image-set cannot resolve a string custom property into a resource later');
  assert.equal(sanitizeCustomCSS(strict), strict, 'Strict CSS cleanup is idempotent');
  assert.equal(sanitizeCustomCSS('x'.repeat(32769)), '');
  assert.equal(sanitizeCustomCSS('p\0{}'), '');
  const target = new EventTarget();
  const book = { transformTarget: target };
  assert.equal(restrictPublication(book), book);
  const dispatch = (type, detail) => {
    const event = new Event(type); Object.defineProperty(event, 'detail', { value: detail }); target.dispatchEvent(event); return detail;
  };
  const fullCSS = dispatch('data', { type: 'text/css', data: Promise.resolve(hostile) });
  assert.equal(await fullCSS.data, safe, 'A complete asynchronous text/css resource is sanitized before Blob creation');
  assert.equal(dispatch('load', { isScript: true, allow: true }).allow, false, 'Publication scripts remain denied');
  const untouched = dispatch('data', { type: 'image/png', data: 'binary' });
  assert.equal(untouched.data, 'binary');

  // Adapter-only DOM: exercise the actual document sanitizer without claiming
  // to emulate parsing, CSS layout or browser network enforcement.
  const element = (name, attrs = {}, textContent = '') => ({
    localName: name, attributes: Object.entries(attrs).map(([localName, value]) => ({ localName, value })), textContent, removed: false,
    hasAttribute(key) { return this.attributes.some(attr => attr.localName === key); },
    removeAttributeNode(attr) { this.attributes.splice(this.attributes.indexOf(attr), 1); },
    remove() { this.removed = true; },
  });
  const inline = element('p', { style: 'background:url(https://blocked.invalid/inline);color:blue', onclick: 'attack()' });
  const style = element('style', {}, '@import "https://blocked.invalid/inline-import";p{background:url(blob:local)}');
  const script = element('script');
  const frame = element('iframe');
  const remoteImage = element('img', { src: 'https://blocked.invalid/pixel', onerror: 'attack()' });
  const localImage = element('img', { src: 'blob:local' });
  const remoteLink = element('link', { rel: 'stylesheet', href: 'https://blocked.invalid/style.css' });
  const pi = { removed: false, remove() { this.removed = true; } };
  let nextPI = pi;
  const meta = [];
  const doc = {
    head: { prepend: value => meta.push(value) },
    createTreeWalker: () => ({ nextNode() { const value = nextPI; nextPI = null; return value; } }),
    querySelectorAll: () => [inline, style, script, frame, remoteImage, localImage, remoteLink],
    createElementNS: () => ({ setAttribute(key, value) { this[key] = value; } }),
  };
  const previousNodeFilter = globalThis.NodeFilter;
  globalThis.NodeFilter = { SHOW_PROCESSING_INSTRUCTION: 64 };
  try { assert.equal(sanitizeDocument(doc), doc); }
  finally { if (previousNodeFilter === undefined) delete globalThis.NodeFilter; else globalThis.NodeFilter = previousNodeFilter; }
  assert.ok(!inline.attributes.find(attr => attr.localName === 'style').value.includes('blocked.invalid'));
  assert.equal(inline.hasAttribute('onclick'), false);
  assert.ok(!style.textContent.includes('blocked.invalid') && style.textContent.includes('blob:local'));
  assert.ok(script.removed && frame.removed && pi.removed);
  assert.equal(remoteImage.hasAttribute('src'), false); assert.equal(remoteImage.hasAttribute('onerror'), false);
  assert.equal(remoteLink.hasAttribute('href'), false); assert.equal(localImage.hasAttribute('src'), true);
  assert.equal(meta[0].content, PUBLICATION_CSP, 'The publication CSP remains unchanged');
}

const turn = () => new Promise(resolve => setTimeout(resolve, 5));
const chapterReply = (host, request, text = 'Chapter source') => host.command({ type: 'chapter', requestId: request.requestId, index: request.index, text });
{
  const scannerGate = deferred();
  let scanning = 0;
  const host = createHost({ search: async function* (_, query) {
    scanning++;
    if (query === 'old') await scannerGate.promise;
    yield { range: { cfi: 'epubcfi(/6/2!/4/2:1)' }, excerpt: query };
  } });
  host.begin('search-queue'); host.openGate.resolve(); await tick();
  assert.equal(host.command({ type: 'search', requestId: 's-old', query: 'old' }), 'accepted');
  const oldChapter = host.events.filter(event => event.type === 'chapterRequest').at(-1);
  assert.ok(oldChapter, 'Search uses existing native TXT chapter IO');
  chapterReply(host, oldChapter); await tick();
  assert.equal(scanning, 1);
  assert.equal(host.command({ type: 'next' }), 'accepted');
  host.command({ type: 'snapshot', requestId: 'during-search' });
  host.navigationGate.resolve(); await tick();
  assert.ok(host.events.some(event => event.type === 'snapshot' && event.requestId === 'during-search'), 'A stalled scanner cannot block navigation/snapshot queue');
  host.command({ type: 'search', requestId: 's-new', query: 'new' });
  const newChapter = host.events.filter(event => event.type === 'chapterRequest').at(-1);
  assert.notEqual(newChapter.requestId, oldChapter.requestId);
  chapterReply(host, newChapter); await turn();
  const newResults = host.events.filter(event => event.type === 'searchResults' && event.requestId === 's-new');
  assert.equal(newResults.flatMap(event => event.results).length, 1);
  assert.equal(newResults.at(-1).done, true);
  host.command({ type: 'searchCancel', requestId: 's-old' });
  scannerGate.resolve(); await turn();
  assert.equal(host.events.filter(event => event.type === 'searchResults' && event.requestId === 's-old').length, 0, 'A replaced scanner cannot emit late results');
  assert.equal(host.command({ type: 'search', requestId: 'missing-session', query: 'x', sessionId: 'old-session' }), 'stale');
  host.command({ type: 'search', requestId: 'waiting', query: 'waiting' });
  const waiting = host.events.filter(event => event.type === 'chapterRequest').at(-1);
  host.command({ type: 'searchCancel', requestId: 's-old' });
  assert.equal(chapterReply(host, waiting), 'accepted', 'Cancel for an old request ID cannot cancel the active query');
  host.command({ type: 'searchCancel', requestId: 'waiting' });
  await turn();
  assert.equal(host.events.filter(event => event.type === 'searchResults' && event.requestId === 'waiting').length, 0);
  host.command({ type: 'search', requestId: 'cancel-io', query: 'x' });
  const cancelledIO = host.events.filter(event => event.type === 'chapterRequest').at(-1);
  host.command({ type: 'searchCancel', requestId: 'cancel-io' });
  assert.equal(chapterReply(host, cancelledIO), 'stale', 'Cancel releases outstanding search TXT requests immediately');
  host.command({ type: 'search', requestId: 'cross-session', query: 'x' });
  const crossSession = host.events.filter(event => event.type === 'chapterRequest').at(-1);
  host.begin('replacement-search-book'); await tick();
  assert.equal(host.command({ type: 'chapter', index: 0, requestId: crossSession.requestId, sessionId: crossSession.sessionId, text: 'late' }), 'stale');
  assert.equal(host.events.filter(event => event.type === 'searchResults' && event.requestId === 'cross-session').length, 0);
  assert.equal(host.events.filter(event => event.type === 'error').length, 0, 'Cancelled search errors never replace the reader status');
  host.command({ type: 'close' });
}
{
  const host = createHost({ search: async function* () {
    for (let i = 0; i < 250; i++) yield { range: { cfi: `epubcfi(/6/2!/4/2:${i})` }, excerpt: 'bounded excerpt' };
  } });
  host.begin('search-limit'); host.openGate.resolve(); await tick();
  host.command({ type: 'search', requestId: 'limited', query: 'x' });
  chapterReply(host, host.events.filter(event => event.type === 'chapterRequest').at(-1));
  for (let i = 0; i < 100 && !host.events.some(event => event.requestId === 'limited' && event.done); i++) await turn();
  const batches = host.events.filter(event => event.type === 'searchResults' && event.requestId === 'limited');
  assert.equal(batches.reduce((count, event) => count + event.results.length, 0), 200);
  assert.ok(batches.every((event, i) => event.results.length <= 20 && event.offset === i * 20));
  assert.equal(batches.at(-1).done, true); assert.equal(batches.at(-1).truncated, true);
  host.command({ type: 'search', requestId: 'long', query: 'x'.repeat(101) });
  assert.match(host.events.find(event => event.requestId === 'long').error, /100/);
  host.command({ type: 'search', requestId: 'empty', query: '  ' });
  assert.equal(host.events.find(event => event.requestId === 'empty').done, true);
  host.command({ type: 'search', requestId: 'chapter-error', query: 'x' });
  const request = host.events.filter(event => event.type === 'chapterRequest').at(-1);
  host.command({ type: 'chapter', requestId: request.requestId, index: 0, error: 'Fixture chapter failed' });
  await turn();
  assert.match(host.events.find(event => event.requestId === 'chapter-error').error, /Fixture chapter failed/);
  assert.equal(host.events.filter(event => event.type === 'error').length, 0);
  host.command({ type: 'close' });
}

// A per-section decompression/DOM budget must not hide all later sections.
for (const wholeBookBudget of [false, true]) {
  const visited = [];
  const host = createHost({ search: async function* (doc, query, { stats, maxCharacters }) {
    visited.push(doc.index);
    if (wholeBookBudget) {
      stats.characters = maxCharacters;
      stats.limited = true;
      return;
    }
    yield { range: { cfi: `epubcfi(/6/${(doc.index + 1) * 2}!/4/2:1)` }, excerpt: query };
  } });
  host.begin('skip-large-section'); host.openGate.resolve(); await tick();
  const sourceBook = host.views[0].book;
  sourceBook.format = 'epub';
  sourceBook.sections = [
    { createDocument: async () => ({ index: 0 }), createSearchDocument: async () => {
      const error = new Error('章节较大，已跳过搜索');
      error.code = 'SEARCH_BUDGET';
      throw error;
    } },
    { createDocument: async () => ({ index: 1 }) },
    { createDocument: async () => ({ index: 2 }) },
  ];
  host.command({ type: 'search', requestId: 'skip-large', query: 'later-section-needle' });
  for (let i = 0; i < 100 && !host.events.some(event => event.requestId === 'skip-large' && event.done); i++) await turn();
  const batches = host.events.filter(event => event.type === 'searchResults' && event.requestId === 'skip-large');
  const terminal = batches.at(-1);
  assert.equal(terminal?.done, true, 'A search with skipped chapters still has one terminal batch');
  assert.equal(terminal.truncated, true);
  assert.equal(terminal.total, 3);
  assert.match(terminal.error, /跳过 1 个/);
  assert.ok(batches.slice(0, -1).every(event => !event.done && event.error === undefined), 'Skipped-section diagnostics cannot terminate the native scanner before later results');
  assert.equal(batches.filter(event => event.done).length, 1);
  if (wholeBookBudget) {
    assert.deepEqual(visited, [1], 'The shared character budget still stops scanning before another section');
    assert.equal(batches.flatMap(event => event.results).length, 0);
    assert.equal(terminal.scanned, 0, 'Neither a skipped nor a partially scanned section counts as complete');
  } else {
    assert.deepEqual(visited, [1, 2], 'Both normal sections after an oversized first section are scanned');
    assert.deepEqual(batches.flatMap(event => event.results).map(hit => hit.cfi), ['epubcfi(/6/4!/4/2:1)', 'epubcfi(/6/6!/4/2:1)']);
    assert.equal(terminal.scanned, 2, 'Skipped chapters never inflate the completed section count');
    assert.deepEqual(batches.map(event => event.offset), [0, 0, 1, 2]);
  }
  assert.equal(host.events.filter(event => event.type === 'error').length, 0);
  host.command({ type: 'close' });
}

const paginatorSource = (await readFile(new URL('../entry/src/main/resources/rawfile/reader/vendor/foliate/paginator.js', import.meta.url), 'utf8')).replace('export class Paginator', 'class Paginator');
function createPaginatorHost() {
  const observers = [], frames = [], raf = [];
  let reads = 0;
  const rect = () => ({ left: 0, top: 0, right: 800, bottom: 600, width: 800, height: 600 });
  class Element extends EventTarget {
    constructor(name = 'div') {
      super(); this.localName = name; this.nodeType = 1;
      const cssProperties = new Map();
      const propertyName = name => name.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
      this.style = {
        setProperty(name, value, priority = '') { cssProperties.set(name, { value: String(value), priority }); this[propertyName(name)] = String(value); },
        getPropertyValue(name) { return cssProperties.get(name)?.value ?? this[propertyName(name)] ?? ''; },
        getPropertyPriority(name) { return cssProperties.get(name)?.priority ?? ''; },
        removeProperty(name) { const value = this.getPropertyValue(name); cssProperties.delete(name); delete this[propertyName(name)]; return value; },
      };
      this.children = []; this.attributes = new Map();
      this.classList = { toggle() {} }; this.scrollLeft = 0; this.scrollTop = 0;
    }
    append(...nodes) { this.children.push(...nodes); }
    prepend(...nodes) { this.children.unshift(...nodes); }
    removeChild(node) { this.children.splice(this.children.indexOf(node), 1); }
    replaceChildren(...nodes) { this.children = nodes; }
    setAttribute(key, value) { this.attributes.set(key, value); }
    getAttribute(key) { return this.attributes.get(key) ?? null; }
    hasAttribute(key) { return this.attributes.has(key); }
    getBoundingClientRect() { return rect(); }
    attachShadow() {
      const elements = new Map(['top', 'background', 'container', 'header', 'footer'].map(id => [id, new Element()]));
      return { innerHTML: '', getElementById: id => elements.get(id) };
    }
  }
  const computed = () => { reads++; return { writingMode: 'horizontal-tb', direction: 'ltr', backgroundColor: 'white', backgroundImage: 'none', background: 'white', getPropertyValue: key => ({ '--_max-inline-size': '720', '--_max-column-count-spread': '1', '--_margin': '24', '--_gap': '8' })[key] }; };
  const makeDocument = (body = true) => {
    const fontGate = deferred();
    const document = {
      body: body ? Object.assign(new Element('body'), { querySelectorAll: () => [] }) : null,
      documentElement: new Element('html'), head: new Element('head'), fonts: { ready: fontGate.promise }, fontGate,
      addEventListener() {},
      defaultView: { getComputedStyle: computed, focus() {} },
      createElement: name => new Element(name), createTreeWalker: () => ({ nextNode: () => null }),
      createRange: () => ({ setStart() {}, setEnd() {} }), hasFocus: () => false,
    };
    if (document.body) document.body.ownerDocument = document;
    return document;
  };
  class Observer {
    constructor(callback) { this.callback = callback; this.targets = new Set(); this.disconnected = false; observers.push(this); }
    observe(target) { assert.ok(target, 'ResizeObserver observes a valid node'); this.targets.add(target); this.disconnected = false; }
    disconnect() { this.targets.clear(); this.disconnected = true; }
    fire() { this.callback([]); } // A notification may already be queued at disconnect.
  }
  const document = {
    hidden: false,
    createElement(name) { const node = new Element(name); if (name === 'iframe') frames.push(node); return node; },
    createRange: () => ({ selectNodeContents() {}, getBoundingClientRect: rect }),
  };
  class DetailEvent extends Event { constructor(type, { detail }) { super(type); this.detail = detail; } }
  const context = vm.createContext({
    console, document, HTMLElement: Element, ResizeObserver: Observer, Event, CustomEvent: DetailEvent,
    NodeFilter: { SHOW_ELEMENT: 1, SHOW_TEXT: 4, SHOW_CDATA_SECTION: 8, FILTER_ACCEPT: 1, FILTER_REJECT: 2, FILTER_SKIP: 3 },
    matchMedia: () => ({ addEventListener() {}, removeEventListener() {} }), getComputedStyle: computed,
    requestAnimationFrame: callback => { raf.push(callback); return raf.length; },
    setTimeout, clearTimeout, innerWidth: 800, innerHeight: 600,
    customElements: { define() {} },
  });
  vm.runInContext(paginatorSource + '\nglobalThis.TestView = View; globalThis.TestPaginator = Paginator;', context, { filename: 'paginator.js' });
  return { context, observers, frames, raf, makeDocument, get reads() { return reads; }, flushRAF() { for (const callback of raf.splice(0)) callback(); } };
}
{
  const host = createPaginatorHost();
  let expands = 0, loads = 0;
  const view = new host.context.TestView({ container: {}, onExpand: () => expands++ });
  const layout = { flow: 'scrolled', gap: 10, columnWidth: 500, margin: 20 };
  const frame = host.frames[0];
  frame.contentDocument = host.makeDocument(false);
  const loading = view.load('blob:chapter', () => loads++, () => layout);
  view.render(layout); view.expand(); host.observers[0].fire();
  assert.equal(expands, 0, 'A body-less/loading iframe must not render or expand');
  const doc = host.makeDocument(); frame.contentDocument = doc;
  frame.dispatchEvent(new Event('load'));
  assert.equal(await loading, true); assert.equal(loads, 1); assert.ok(expands > 0);
  const count = expands;
  view.destroy(); view.destroy();
  assert.equal(host.observers[0].disconnected, true);
  host.observers[0].fire(); view.render(layout); view.expand(); doc.fontGate.resolve(); await tick();
  assert.equal(expands, count, 'Queued ResizeObserver/font callbacks cannot expand a destroyed view');
}
{
  const host = createPaginatorHost();
  const view = new host.context.TestView({ container: {}, onExpand: () => assert.fail('A cancelled load cannot expand') });
  let loads = 0;
  const loading = view.load('blob:abandoned', () => loads++, () => ({}));
  view.destroy();
  assert.equal(await loading, false, 'Destroy settles an abandoned iframe load');
  host.frames[0].contentDocument = host.makeDocument(); host.frames[0].dispatchEvent(new Event('load'));
  assert.equal(loads, 0, 'Destroy removes the pending iframe load callback');
}
{
  const host = createPaginatorHost();
  const paginator = new host.context.TestPaginator();
  paginator.open({ sections: [{ load: async () => 'blob:first' }, { load: async () => 'blob:second' }] });
  paginator.addEventListener('load', () => paginator.setStyles('body{color:blue}'));
  const first = paginator.goTo({ index: 0 }); await tick();
  host.frames[0].contentDocument = host.makeDocument(false);
  host.observers[0].fire(); paginator.render();
  const firstDoc = host.makeDocument(); host.frames[0].contentDocument = firstDoc;
  host.frames[0].dispatchEvent(new Event('load')); await first;
  assert.ok(host.raf.length > 0, 'Actual setStyles queues a RAF callback');
  const second = paginator.goTo({ index: 1 }); await tick();
  const reads = host.reads;
  host.flushRAF(); firstDoc.fontGate.resolve(); await tick();
  assert.equal(host.reads, reads, 'RAF and font callbacks cannot use a replaced view/document');
  const secondDoc = host.makeDocument(); host.frames[1].contentDocument = secondDoc;
  host.frames[1].dispatchEvent(new Event('load')); await second;
  paginator.setStyles('body{color:red}');
  paginator.destroy(); paginator.destroy();
  const afterDestroy = host.reads;
  host.flushRAF(); secondDoc.fontGate.resolve(); await tick();
  for (const observer of host.observers) { assert.equal(observer.disconnected, true); observer.fire(); }
  assert.equal(host.reads, afterDestroy, 'RAF/fonts/ResizeObserver do not touch destroyed documents');
  assert.equal(paginator.getContents().length, 0);
}
console.log('PASS: delayed bridge/bootstrap/session/snapshot; immediate closeImagePreview during pending navigation, scoped imagePreview events and stale-session/book rejection; bounded cancellable search, TXT IO cancellation, query replacement, stale-session isolation, independent navigation, 20-result batches and 200-result cap; CSS sanitization; paginator lifecycle');
