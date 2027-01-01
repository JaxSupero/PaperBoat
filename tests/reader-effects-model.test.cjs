'use strict';
// Execute the shipped settings model, validation, and preference methods.
// The preference adapter stores serialized values in memory. It does not emulate ArkUI.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT ||
  'D:/APP/DevEco Studio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const root = path.resolve(__dirname, '../entry/src/main/ets');
const modules = new Map();

function transpile(source, filename) {
  const result = ts.transpileModule(source, {
    fileName: filename.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (result.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.deepEqual(errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')), []);
  return result.outputText;
}

function load(relative) {
  const filename = path.resolve(root, relative);
  if (modules.has(filename)) return modules.get(filename).exports;
  const module = { exports: {} };
  modules.set(filename, module);
  new Function('require', 'module', 'exports', transpile(fs.readFileSync(filename, 'utf8'), filename))(
    name => {
      assert.ok(name.startsWith('.'), 'only local model dependencies are loaded');
      return load(path.relative(root, path.resolve(path.dirname(filename), name + '.ets')));
    }, module, module.exports);
  return module.exports;
}

const { defaultReaderEffects, defaultReaderSettings, defaultReaderControls, defaultReaderTypography } = load('model/ReaderModels.ets');
const { normalizeEffects, normalizeSettings } = load('data/ReaderValidation.ets');
const defaultEffects = { immersiveLight: true, lightIntensity: 35, lightWarmth: 50, pageAnimation: 'slide' };

const storeSource = fs.readFileSync(path.join(root, 'data/ReaderStore.ets'), 'utf8');
const methodsStart = storeSource.indexOf('  loadSettings(): Promise<ReaderSettings> {');
const methodsEnd = storeSource.indexOf('\n  /**', methodsStart);
assert.ok(methodsStart > 0 && methodsEnd > methodsStart, 'find real preference methods');
const preferenceClass = transpile(`
class PreferenceHarness {
  values = new Map();
  writes = [];
  flushCount = 0;
  pending = Promise.resolve();
  enqueue(task) { const result = this.pending.then(task); this.pending = result.catch(() => {}); return result; }
  preferenceStore() {
    return {
      get: async (key, fallback) => this.values.has(key) ? this.values.get(key) : fallback,
      put: async (key, value) => { this.writes.push([key, value]); this.values.set(key, value); },
      flush: async () => { this.flushCount++; }
    };
  }
  ${storeSource.slice(methodsStart, methodsEnd)}
}
exports.PreferenceHarness = PreferenceHarness;`, 'PreferenceHarness.ts');
const storeModule = { exports: {} };
new Function('module', 'exports', 'defaultReaderSettings', 'normalizeSettings', preferenceClass)(
  storeModule, storeModule.exports, defaultReaderSettings, normalizeSettings);
const { PreferenceHarness } = storeModule.exports;

test('effect defaults are independent values and old settings keep their persisted shape', () => {
  assert.deepEqual(defaultReaderEffects(), defaultEffects);
  const first = defaultReaderEffects();
  first.lightIntensity = 100;
  assert.deepEqual(defaultReaderEffects(), defaultEffects);
  const legacy = { fontSize: 23, lineHeight: 2, theme: 'sepia', flow: 'paginated' };
  assert.deepEqual(normalizeSettings(legacy), legacy);
  assert.deepEqual(normalizeEffects(normalizeSettings(legacy).effects), defaultEffects);
  assert.deepEqual(normalizeSettings(null), defaultReaderSettings());
});

test('effects reject malformed containers, booleans, numbers and animation values', () => {
  for (const input of [undefined, null, [], false, 'bad', 3]) {
    assert.deepEqual(normalizeEffects(input), defaultEffects);
    assert.deepEqual(normalizeSettings({ ...defaultReaderSettings(), effects: input }), defaultReaderSettings());
  }
  for (const input of [NaN, Infinity, -Infinity, '56', true, {}, null, undefined]) {
    assert.deepEqual(normalizeEffects({ immersiveLight: 'false', lightIntensity: input,
      lightWarmth: input, pageAnimation: 'curl' }), defaultEffects);
  }
});

test('effect levels are rounded and clamped while false and all animation options survive', () => {
  for (const pageAnimation of ['slide', 'cover', 'fade', 'none']) {
    assert.deepEqual(normalizeEffects({ immersiveLight: false, lightIntensity: -12.7,
      lightWarmth: 145.1, pageAnimation }), {
      immersiveLight: false, lightIntensity: 0, lightWarmth: 100, pageAnimation
    });
  }
  assert.deepEqual(normalizeEffects({ immersiveLight: true, lightIntensity: 35.49,
    lightWarmth: 50.5, pageAnimation: 'fade' }), {
    immersiveLight: true, lightIntensity: 35, lightWarmth: 51, pageAnimation: 'fade'
  });
  assert.equal(Object.is(normalizeEffects({ lightIntensity: -0 }).lightIntensity, -0), false);
});

test('normalizing effects preserves typography, controls and custom CSS without sharing mutable data', () => {
  const input = { ...defaultReaderSettings(), typography: { ...defaultReaderTypography(), sideMargin: 12 },
    controls: defaultReaderControls(), customCss: { enabled: true, text: 'p { color: inherit; }' },
    effects: { immersiveLight: false, lightIntensity: 87, lightWarmth: 22, pageAnimation: 'none' } };
  const output = normalizeSettings(input);
  assert.deepEqual(output, input);
  assert.notEqual(output.effects, input.effects);
  assert.notEqual(output.controls.tapZones, input.controls.tapZones);
  assert.deepEqual(normalizeSettings(JSON.parse(JSON.stringify(output))), output);
  input.effects.lightIntensity = 1;
  input.controls.tapZones[0] = 'none';
  assert.equal(output.effects.lightIntensity, 87);
  assert.equal(output.controls.tapZones[0], 'prev');
});

test('real preference methods round-trip effect controls and snapshot before queued writes', async () => {
  const store = new PreferenceHarness();
  const settings = { ...defaultReaderSettings(), effects: {
    immersiveLight: false, lightIntensity: 73.8, lightWarmth: 16.2, pageAnimation: 'fade'
  } };
  const save = store.saveSettings(settings);
  settings.effects.lightIntensity = 0;
  await save;
  assert.equal(store.flushCount, 1);
  assert.equal(store.writes[0][0], 'reading');
  assert.deepEqual(await store.loadSettings(), { ...defaultReaderSettings(), effects: {
    immersiveLight: false, lightIntensity: 74, lightWarmth: 16, pageAnimation: 'fade'
  } });
  const reading = await store.loadSettings();
  reading.effects.pageAnimation = 'none';
  assert.equal((await store.loadSettings()).effects.pageAnimation, 'fade');
});

test('real preference methods load legacy and damaged values without inventing controls or typography', async () => {
  const store = new PreferenceHarness();
  store.values.set('reading', JSON.stringify({ fontSize: 25, lineHeight: 2.1, theme: 'dark', flow: 'scrolled' }));
  const legacy = await store.loadSettings();
  assert.deepEqual(legacy, { fontSize: 25, lineHeight: 2.1, theme: 'dark', flow: 'scrolled' });
  assert.deepEqual(normalizeEffects(legacy.effects), defaultEffects);
  for (const damaged of ['{', 'null', JSON.stringify({ effects: [] }), 12]) {
    store.values.set('reading', damaged);
    assert.deepEqual(await store.loadSettings(), defaultReaderSettings());
  }
});
