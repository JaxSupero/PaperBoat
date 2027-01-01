'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');

const root = path.resolve(__dirname, '..');
const helperPath = path.join(root, 'entry/src/main/resources/rawfile/reader/tap-policy.mjs');
const readerPath = path.join(root, 'entry/src/main/resources/rawfile/reader/reader.js');
const pagePath = path.join(root, 'entry/src/main/ets/pages/Index.ets');
const assetsPath = path.join(root, 'entry/src/main/ets/data/ReaderWebAssets.ets');
const readerSource = fs.readFileSync(readerPath, 'utf8');
const pageSource = fs.readFileSync(pagePath, 'utf8');

function methodBetween(source, startMarker, endMarker) {
  const start = source.indexOf(startMarker);
  assert.notEqual(start, -1, 'find method: ' + startMarker);
  const end = source.indexOf(endMarker, start);
  assert.notEqual(end, -1, 'find method end: ' + endMarker);
  return source.slice(start, end).trim();
}

function loadMethodClass(className, methods, stubs) {
  const input = 'class ' + className + ' {\n' + stubs + '\n' + methods + '\n}\nexports.' + className + ' = ' + className + ';';
  const output = ts.transpileModule(input, {
    fileName: className + '.ts',
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} };
  new Function('module', 'exports', output.outputText)(module, module.exports);
  return module.exports[className];
}

const bridgeMethod = methodBetween(pageSource, '  private async handleReaderEvent(event: ReaderEvent): Promise<void> {',
  '\n  private async acceptTocBatch');
const BridgeHarness = loadMethodClass('BridgeHarness', bridgeMethod, `
  activeBook = { id: 'book-a' };
  activeSessionId = 'session-current';
  readerError = '';
  route = 'reader';
  engineReady = true;
  readerLoading = false;
  imagePreviewOpen = false;
  panel = '';
  pendingNotesImport = null;
  pendingAnnotationRemoval = null;
  readerToolbarVisible = false;
  commands = [];
  isReaderSession(bookId, sessionId) { return this.route === 'reader' && this.activeBook.id === bookId && this.activeSessionId === sessionId; }
  sendCommand(command) { this.commands.push(command); return Promise.resolve(); }
`);

const backMethod = methodBetween(pageSource, '  onBackPress(): boolean {', '\n  private clearNotice');
const BackHarness = loadMethodClass('BackHarness', backMethod, `
  noticeText = '';
  route = 'reader';
  libraryPendingRemoval = null;
  libraryEditingAnnotation = null;
  libraryExportOpen = false;
  libraryNotesFilterOpen = false;
  librarySelectionDeleteConfirm = false;
  libraryNotesSaving = false;
  pendingRemoval = null;
  removingBook = false;
  groupPanel = false;
  pendingAnnotationRemoval = null;
  notesImporting = false;
  pendingNotesImport = null;
  readerOtherOpen = false;
  panel = '';
  notesFilterOpen = false;
  imagePreviewOpen = false;
  closingImagePreview = false;
  readerToolbarVisible = true;
  settingsSection = 'main';
  closePreviewCalls = 0;
  closeReaderCalls = 0;
  clearNotice() {}
  openShelf() {}
  closeLibraryAnnotationEditor() {}
  closeLibraryNotesExport() {}
  isSelectingLibraryNotes() { return false; }
  clearLibraryNoteSelection() {}
  closeGroupPanel() {}
  cancelNotesImport() {}
  cancelSearch() {}
  clearSelectionPanel() { this.panel = ''; }
  closeImagePreview() { this.closePreviewCalls++; this.imagePreviewOpen = false; }
  closeReader() { this.closeReaderCalls++; }
  openGlobalNotes() {}
  backAnnotationSettings() {}
  invalidateNotesNavigation() {}
`);

test('tap classification selects edges and center, rejecting selection, controls, long press, drag and invalid input', async () => {
  const { classifyReaderTap } = await import('../entry/src/main/resources/rawfile/reader/tap-policy.mjs');
  const base = { startX: 150, startY: 250, endX: 150, endY: 250, startTime: 100, endTime: 180, viewportWidth: 500 };
  assert.equal(classifyReaderTap({ ...base, startX: 40, endX: 40 }), 'prev');
  assert.equal(classifyReaderTap({ ...base, startX: 460, endX: 460 }), 'next');
  assert.equal(classifyReaderTap(base), 'toolbar');
  assert.equal(classifyReaderTap({ ...base, startX: 140, startY: 250, endX: 151, endY: 250 }), 'toolbar');
  assert.equal(classifyReaderTap({ ...base, startTime: 0, endTime: 401 }), '');
  assert.equal(classifyReaderTap({ ...base, startX: 100, endX: 120 }), '');
  assert.equal(classifyReaderTap({ ...base, selected: true }), '');
  assert.equal(classifyReaderTap({ ...base, interactive: true }), '');
  assert.equal(classifyReaderTap({ ...base, primary: false }), '');
  assert.equal(classifyReaderTap({ ...base, viewportWidth: 0 }), '');
});

test('single-finger horizontal swipes respect threshold, axis, selection, RTL and scrolling', async () => {
  const { classifyReaderSwipe } = await import('../entry/src/main/resources/rawfile/reader/tap-policy.mjs');
  const base = { startX: 330, startY: 350, endX: 100, endY: 355, startTime: 0, endTime: 180, viewportWidth: 420, flow: 'paginated' };
  assert.equal(classifyReaderSwipe(base), 'next');
  assert.equal(classifyReaderSwipe({ ...base, rtl: true }), 'prev');
  assert.equal(classifyReaderSwipe({ ...base, startX: 100, endX: 330 }), 'prev');
  assert.equal(classifyReaderSwipe({ ...base, startX: 100, endX: 330, rtl: true }), 'next');
  for (const change of [{ flow:'scrolled' },{ selected:true },{ interactive:true },{ cancelled:true },{ multitouch:true },
    { primary:false },{ endTime:421 },{ endTime:-1 },{ endX:300 },{ endY:550 },{ viewportWidth:NaN }]) {
    assert.equal(classifyReaderSwipe({ ...base, ...change }), '', JSON.stringify(change));
  }
});

test('nine-region taps use visible width and height, validate actions, and retain legacy hit regions', async () => {
  const { classifyReaderTap, normalizeReaderControls } = await import('../entry/src/main/resources/rawfile/reader/tap-policy.mjs');
  const actions = ['prev', 'toc', 'next', 'bookmarks', 'toolbar', 'search', 'settings', 'none', 'toolbar'];
  const controls = normalizeReaderControls({ tapZones: actions, keyboardEnabled: false });
  actions[0] = 'settings';
  assert.equal(controls.tapZones[0], 'prev', 'Normalization owns a copy of the native array');
  assert.equal(controls.keyboardEnabled, false);
  for (let index = 0; index < 9; index++) {
    const x = (index % 3 + 0.5) * 100;
    const y = (Math.floor(index / 3) + 0.5) * 200;
    const input = { startX: x, startY: y, endX: x, endY: y, startTime: 1, endTime: 40,
      viewportWidth: 300, viewportHeight: 600, controls };
    assert.equal(classifyReaderTap(input), controls.tapZones[index] === 'none' ? '' : controls.tapZones[index]);
    assert.equal(classifyReaderTap({ ...input, selected: true }), '');
    assert.equal(classifyReaderTap({ ...input, interactive: true }), '');
    assert.equal(classifyReaderTap({ ...input, endY: 600 }), '');
    assert.equal(classifyReaderTap({ ...input, endX: -1 }), '');
    assert.equal(classifyReaderTap({ ...input, viewportHeight: 0 }), '');
  }
  const bad = normalizeReaderControls({ tapZones: ['evil', 'toc', 'next', 'bookmarks', 'toolbar', 'search', 'settings', 'none', 'toolbar'] });
  assert.equal(bad.tapZones[0], 'prev');
  assert.deepEqual(normalizeReaderControls({ tapZones: ['none'] }).tapZones,
    ['prev', 'toolbar', 'next', 'prev', 'toolbar', 'next', 'prev', 'toolbar', 'next']);
  assert.equal(normalizeReaderControls(), null);
  const edge = { startX: 90, startY: 10, endX: 90, endY: 10, startTime: 1, endTime: 40,
    viewportWidth: 300, viewportHeight: 600 };
  assert.equal(classifyReaderTap(edge), 'toolbar', 'Old clients keep 28 percent edge width');
  assert.equal(classifyReaderTap({ ...edge, controls: normalizeReaderControls({}) }), 'prev', 'Configured hosts get equal thirds');
});

test('keyboard policy preserves editing, selection, composition and shortcuts', async () => {
  const { readerKeyAction, isReaderInputTarget } = await import('../entry/src/main/resources/rawfile/reader/tap-policy.mjs');
  for (const key of ['ArrowRight', 'PageDown', ' ']) assert.equal(readerKeyAction({ key }), 'next');
  for (const key of ['ArrowLeft', 'PageUp']) assert.equal(readerKeyAction({ key }), 'prev');
  assert.equal(readerKeyAction({ key: 'Enter' }), '');
  for (const flag of ['interactive', 'selected', 'defaultPrevented', 'isComposing', 'ctrlKey', 'metaKey', 'altKey', 'shiftKey']) {
    assert.equal(readerKeyAction({ key: 'ArrowRight', [flag]: true }), '', flag);
  }
  assert.equal(readerKeyAction({ key: 'PageDown', enabled: false }), '');
  assert.equal(isReaderInputTarget({ nodeType: 1, isContentEditable: true }), true);
  const input = { nodeType: 1, closest: selector => selector.includes('input') ? {} : null };
  assert.equal(isReaderInputTarget(input), true);
  assert.equal(isReaderInputTarget({ nodeType: 3, parentElement: input }), true);
  assert.equal(isReaderInputTarget({ nodeType: 1, closest: () => null }), false);
});

test('packaged reader allowlist contains only the exact tap policy module', () => {
  const assets = fs.readFileSync(assetsPath, 'utf8');
  assert.ok(fs.existsSync(helperPath));
  assert.equal((assets.match(/'tap-policy\.mjs'/g) || []).length, 1);
  assert.match(readerSource, /from '\.\/tap-policy\.mjs'/);
});

test('reader bridge ignores stale book/session tap events and routes current taps', async () => {
  const page = new BridgeHarness();
  await page.handleReaderEvent({ type: 'tap', bookId: 'book-a', sessionId: 'old-session', zone: 'toolbar' });
  await page.handleReaderEvent({ type: 'tap', bookId: 'other-book', sessionId: 'session-current', zone: 'toolbar' });
  assert.equal(page.readerToolbarVisible, false);
  assert.deepEqual(page.commands, []);
  await page.handleReaderEvent({ type: 'tap', bookId: 'book-a', sessionId: 'session-current', zone: 'toolbar' });
  assert.equal(page.readerToolbarVisible, true);
  await page.handleReaderEvent({ type: 'tap', bookId: 'book-a', sessionId: 'session-current', zone: 'next' });
  assert.deepEqual(page.commands, [{ type: 'next', bookId: 'book-a', sessionId: 'session-current' }]);
});

test('reader taps cannot navigate through loading, selection, images or import confirmation', async () => {
  for (const [field, value] of [['readerLoading', true], ['imagePreviewOpen', true], ['panel', 'selection'],
    ['pendingNotesImport', {}], ['pendingAnnotationRemoval', {}]]) {
    const page = new BridgeHarness(); page[field] = value;
    await page.handleReaderEvent({ type: 'tap', bookId: 'book-a', sessionId: 'session-current', zone: 'toolbar' });
    await page.handleReaderEvent({ type: 'tap', bookId: 'book-a', sessionId: 'session-current', zone: 'next' });
    assert.equal(page.readerToolbarVisible, false); assert.deepEqual(page.commands, []);
  }
});

test('native Back dismisses reader overlays before toolbar and only then closes the reader', () => {
  const page = new BackHarness();
  page.panel = 'toc';
  assert.equal(page.onBackPress(), true);
  assert.equal(page.panel, '');
  assert.equal(page.readerToolbarVisible, true);
  assert.equal(page.closeReaderCalls, 0);

  page.imagePreviewOpen = true;
  assert.equal(page.onBackPress(), true);
  assert.equal(page.closePreviewCalls, 1);
  assert.equal(page.readerToolbarVisible, true);
  assert.equal(page.closeReaderCalls, 0);

  assert.equal(page.onBackPress(), true);
  assert.equal(page.readerToolbarVisible, false);
  assert.equal(page.closeReaderCalls, 0);
  assert.equal(page.onBackPress(), true);
  assert.equal(page.closeReaderCalls, 1);
});
