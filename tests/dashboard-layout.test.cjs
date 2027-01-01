'use strict';
// Executes the actual ArkTS layout helper through the installed TypeScript compiler.
// This pure host suite checks layout behavior; it does not emulate ArkUI or persistence.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/APP/DevEco Studio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const filename = path.resolve(__dirname, '../entry/src/main/ets/data/DashboardLayout.ets');
const source = fs.readFileSync(filename, 'utf8');
const output = ts.transpileModule(source, {
  fileName: filename.replace(/\.ets$/, '.ts'),
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
  reportDiagnostics: true
});
const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
const loaded = { exports: {} };
new Function('module', 'exports', output.outputText)(loaded, loaded.exports);
const layout = loaded.exports;
const ids = [
  'totalTime', 'libraryTotals', 'periodSummary', 'booksTotal', 'readingDaysTotal',
  'notesTotal', 'readingStreak', 'randomHighlight', 'readingDurationLast7',
  'readingDurationLast30', 'completionProgress', 'topBook', 'continueReading'
];
const defaults = [
  'readingDaysTotal', 'booksTotal', 'periodSummary', 'topBook', 'readingStreak',
  'randomHighlight', 'completionProgress', 'readingDurationLast7', 'readingDurationLast30'
];

test('registers all thirteen fixed baseline tiles and the exact nine-tile default order', () => {
  assert.deepEqual(layout.DASHBOARD_TILE_IDS, ids);
  assert.equal(new Set(layout.DASHBOARD_TILE_IDS).size, 13);
  assert.deepEqual(layout.DEFAULT_DASHBOARD_TILES, defaults);
  assert.equal(new Set(layout.DEFAULT_DASHBOARD_TILES).size, 9);
  for (const id of defaults) assert.ok(ids.includes(id));
});

test('normalization drops unknown and duplicate identifiers while retaining the first occurrence order', () => {
  const current = Object.freeze(['unknown', 'topBook', 'totalTime', 'topBook', '', 'booksTotal', 'totalTime']);
  assert.deepEqual(layout.normalizeDashboardTiles(current), ['topBook', 'totalTime', 'booksTotal']);
  assert.deepEqual(current, ['unknown', 'topBook', 'totalTime', 'topBook', '', 'booksTotal', 'totalTime']);
  assert.deepEqual(layout.normalizeDashboardTiles(['TopBook', ' topBook ', 'continueReading']), ['continueReading']);
});

test('empty or all-unknown layouts recover defaults as independent snapshots', () => {
  for (const current of [[], ['unknown'], ['', 'no-such-tile']]) {
    const normalized = layout.normalizeDashboardTiles(Object.freeze(current));
    assert.deepEqual(normalized, defaults);
    assert.notEqual(normalized, current);
    assert.notEqual(normalized, layout.DEFAULT_DASHBOARD_TILES);
    normalized.pop();
    assert.deepEqual(layout.normalizeDashboardTiles([]), defaults);
  }
});

test('normalized layouts remain independent of caller and previously returned working arrays', () => {
  const current = ['topBook', 'totalTime'];
  const normalized = layout.normalizeDashboardTiles(current);
  current.push('booksTotal');
  normalized[0] = 'notesTotal';
  assert.deepEqual(current, ['topBook', 'totalTime', 'booksTotal']);
  assert.deepEqual(layout.normalizeDashboardTiles(['topBook', 'totalTime']), ['topBook', 'totalTime']);
});

test('adding appends a registered missing tile once and never mutates the supplied working layout', () => {
  const current = Object.freeze(['topBook', 'totalTime']);
  const added = layout.addDashboardTile(current, 'notesTotal');
  assert.deepEqual(added, ['topBook', 'totalTime', 'notesTotal']);
  assert.deepEqual(current, ['topBook', 'totalTime']);
  assert.deepEqual(layout.addDashboardTile(added, 'notesTotal'), added);
  assert.notEqual(layout.addDashboardTile(added, 'notesTotal'), added);
  assert.deepEqual(layout.addDashboardTile(current, 'unknown'), current);
  assert.deepEqual(layout.addDashboardTile([], 'continueReading'), [...defaults, 'continueReading']);
});

test('removing preserves order and refuses to remove the final remaining tile', () => {
  const current = Object.freeze(['totalTime', 'topBook', 'notesTotal']);
  assert.deepEqual(layout.removeDashboardTile(current, 'topBook'), ['totalTime', 'notesTotal']);
  assert.deepEqual(current, ['totalTime', 'topBook', 'notesTotal']);
  const singleton = Object.freeze(['topBook']);
  assert.deepEqual(layout.removeDashboardTile(singleton, 'topBook'), ['topBook']);
  assert.notEqual(layout.removeDashboardTile(singleton, 'topBook'), singleton);
  assert.deepEqual(layout.removeDashboardTile(['topBook', 'topBook'], 'topBook'), ['topBook']);
  assert.deepEqual(layout.removeDashboardTile([], 'unknown'), defaults);
  assert.deepEqual(layout.removeDashboardTile(current, 'unknown'), current);
});

test('moving swaps one adjacent tile in either direction without changing caller arrays', () => {
  const current = Object.freeze(['totalTime', 'topBook', 'notesTotal']);
  assert.deepEqual(layout.moveDashboardTile(current, 'topBook', -1), ['topBook', 'totalTime', 'notesTotal']);
  assert.deepEqual(layout.moveDashboardTile(current, 'topBook', 1), ['totalTime', 'notesTotal', 'topBook']);
  assert.deepEqual(current, ['totalTime', 'topBook', 'notesTotal']);
});

test('moving never wraps across edges and ignores unknown identifiers or invalid step values', () => {
  const current = Object.freeze(['totalTime', 'topBook', 'notesTotal']);
  for (const [id, delta] of [
    ['totalTime', -1], ['notesTotal', 1], ['unknown', -1], ['unknown', 1],
    ['topBook', 0], ['topBook', 2], ['topBook', -2], ['topBook', 0.5],
    ['topBook', Number.NaN], ['topBook', Infinity]
  ]) {
    const result = layout.moveDashboardTile(current, id, delta);
    assert.deepEqual(result, current);
    assert.notEqual(result, current);
  }
  assert.deepEqual(layout.moveDashboardTile(['topBook'], 'topBook', -1), ['topBook']);
  assert.deepEqual(layout.moveDashboardTile(['topBook'], 'topBook', 1), ['topBook']);
  assert.deepEqual(layout.moveDashboardTile([], 'unknown', 1), defaults);
});

test('editing operations normalize dirty layouts before applying changes and protect internal defaults', () => {
  const dirty = Object.freeze(['bad', 'topBook', 'topBook', 'notesTotal']);
  assert.deepEqual(layout.addDashboardTile(dirty, 'continueReading'), ['topBook', 'notesTotal', 'continueReading']);
  assert.deepEqual(layout.removeDashboardTile(dirty, 'notesTotal'), ['topBook']);
  assert.deepEqual(layout.moveDashboardTile(dirty, 'notesTotal', -1), ['notesTotal', 'topBook']);
  const exportedIds = layout.DASHBOARD_TILE_IDS.slice();
  const exportedDefaults = layout.DEFAULT_DASHBOARD_TILES.slice();
  try {
    layout.DASHBOARD_TILE_IDS.splice(0, layout.DASHBOARD_TILE_IDS.length, 'foreign');
    layout.DEFAULT_DASHBOARD_TILES.splice(0, layout.DEFAULT_DASHBOARD_TILES.length, 'foreign');
    assert.deepEqual(layout.normalizeDashboardTiles([]), defaults);
    assert.deepEqual(layout.addDashboardTile(['topBook'], 'continueReading'), ['topBook', 'continueReading']);
    assert.deepEqual(layout.normalizeDashboardTiles(['foreign', 'totalTime']), ['totalTime']);
  } finally {
    layout.DASHBOARD_TILE_IDS.splice(0, layout.DASHBOARD_TILE_IDS.length, ...exportedIds);
    layout.DEFAULT_DASHBOARD_TILES.splice(0, layout.DEFAULT_DASHBOARD_TILES.length, ...exportedDefaults);
  }
});

test('every registered tile has a nonempty Chinese label and unknown identifiers have a readable fallback', () => {
  const labels = ids.map(id => layout.dashboardTileLabel(id));
  for (const label of labels) {
    assert.equal(typeof label, 'string');
    assert.match(label, /[\u4e00-\u9fff]/);
  }
  assert.equal(new Set(labels).size, ids.length);
  assert.equal(layout.dashboardTileLabel('unknown'), '未知组件');
});

test('fixed metadata spans match the pinned thirteen-card grid instead of persisting arbitrary sizes', () => {
  const sizes = { totalTime: [2,1], libraryTotals: [4,1], periodSummary: [2,1], booksTotal: [1,1], readingDaysTotal: [1,1],
    notesTotal: [1,1], readingStreak: [2,2], randomHighlight: [2,2], readingDurationLast7: [2,1], readingDurationLast30: [2,1],
    completionProgress: [4,2], topBook: [4,2], continueReading: [2,1] };
  for (const [id, size] of Object.entries(sizes)) assert.deepEqual([layout.dashboardTileColumns(id), layout.dashboardTileRows(id)], size, id);
});
