'use strict';
// Run the actual NOTE-04 ArkTS helper with host TypeScript translation.
// This verifies preference values, not device Preferences or the ArkTS compiler.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const ts = require(process.env.READER_TYPESCRIPT || 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js');
const sourceRoot = path.resolve(__dirname, '../entry/src/main/ets');
const modules = new Map();
function loadArkts(filename) {
  const absolute = path.resolve(filename);
  if (modules.has(absolute)) return modules.get(absolute).exports;
  const output = ts.transpileModule(fs.readFileSync(absolute, 'utf8'), {
    fileName: absolute.replace(/\.ets$/, '.ts'),
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    reportDiagnostics: true
  });
  const errors = (output.diagnostics || []).filter(item => item.category === ts.DiagnosticCategory.Error);
  assert.equal(errors.length, 0, errors.map(item => ts.flattenDiagnosticMessageText(item.messageText, '\n')).join('\n'));
  const module = { exports: {} }; modules.set(absolute, module);
  new Function('require', 'module', 'exports', output.outputText)(name => {
    assert.ok(name.startsWith('.'), 'annotation defaults must not depend on device kits');
    return loadArkts(path.resolve(path.dirname(absolute), name + '.ets'));
  }, module, module.exports);
  return module.exports;
}
const { defaultAnnotationPreferences, normalizeAnnotationPreferences } = loadArkts(path.join(sourceRoot, 'data/AnnotationDefaults.ets'));
const defaults = { annotationType: 'highlight', annotationColor: '#66ccff', autoMarkSelection: false };

// Explicit expected values express the fixed preference contract, not a copy of the normalizer.
test('annotation defaults are fresh highlight/blue/manual values and corrupt root values fall back safely', () => {
  assert.deepEqual(defaultAnnotationPreferences(), defaults);
  const first = defaultAnnotationPreferences(); first.annotationType = 'underline'; first.autoMarkSelection = true;
  assert.deepEqual(defaultAnnotationPreferences(), defaults, 'one selection cannot change a later default object');
  for (const input of [undefined, null, false, true, 1, 'underline', [], ['underline']]) {
    assert.deepEqual(normalizeAnnotationPreferences(input), defaults);
  }
});

test('only the two exact annotation types are accepted and an invalid type leaves other valid fields intact', () => {
  for (const annotationType of ['highlight', 'underline']) {
    assert.deepEqual(normalizeAnnotationPreferences({ annotationType, annotationColor: 'FF0000', autoMarkSelection: true }),
      { annotationType, annotationColor: '#ff0000', autoMarkSelection: true });
  }
  for (const annotationType of [undefined, null, '', 'Highlight', 'UNDERLINE', ' underline ', 'bookmark', 1, {}, []]) {
    assert.deepEqual(normalizeAnnotationPreferences({ annotationType, annotationColor: '#Ff0000', autoMarkSelection: true }),
      { annotationType: 'highlight', annotationColor: '#ff0000', autoMarkSelection: true });
  }
});

test('all five supported colors accept bare or prefixed mixed case while unsupported colors independently fall back to blue', () => {
  const colors = [
    ['66CCFF', '#66ccff'], ['FF0000', '#ff0000'], ['00FF00', '#00ff00'],
    ['EB3BFF', '#eb3bff'], ['FFD700', '#ffd700']
  ];
  for (const [bare, expected] of colors) {
    const mixed = bare.split('').map((letter, index) => index % 2 ? letter.toLowerCase() : letter).join('');
    for (const annotationColor of [bare, bare.toLowerCase(), '#' + bare, '#' + mixed, ' \t' + mixed + '\n ']) {
      assert.deepEqual(normalizeAnnotationPreferences({ annotationType: 'underline', annotationColor, autoMarkSelection: true }),
        { annotationType: 'underline', annotationColor: expected, autoMarkSelection: true });
    }
  }
  for (const annotationColor of [undefined, null, 0, true, {}, [], '', '#fff', '#ffffff', '66ccff88', '##66ccff', 'rgb(102,204,255)']) {
    assert.deepEqual(normalizeAnnotationPreferences({ annotationType: 'underline', annotationColor, autoMarkSelection: true }),
      { annotationType: 'underline', annotationColor: '#66ccff', autoMarkSelection: true });
  }
});

test('auto marking is enabled only by the primitive boolean true and never by truthy disk-like values', () => {
  assert.deepEqual(normalizeAnnotationPreferences({ annotationType: 'underline', annotationColor: 'FFD700', autoMarkSelection: true }),
    { annotationType: 'underline', annotationColor: '#ffd700', autoMarkSelection: true });
  for (const autoMarkSelection of [undefined, null, false, 0, 1, -1, '', 'true', 'false', [], {}, new Boolean(true)]) {
    assert.deepEqual(normalizeAnnotationPreferences({ annotationType: 'underline', annotationColor: 'FFD700', autoMarkSelection }),
      { annotationType: 'underline', annotationColor: '#ffd700', autoMarkSelection: false });
  }
});

test('normalizing a frozen draft creates an independent canonical snapshot and excludes current-record fields', () => {
  const input = Object.freeze({ annotationType: 'underline', annotationColor: ' #eB3bFF ', autoMarkSelection: true,
    bookId: 'book-a', annotationId: 'note-a', note: 'local draft' });
  const normalized = normalizeAnnotationPreferences(input);
  assert.deepEqual(normalized, { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true });
  assert.notEqual(normalized, input);
  const again = normalizeAnnotationPreferences(normalized);
  assert.deepEqual(again, normalized); assert.notEqual(again, normalized);
  normalized.annotationType = 'highlight'; normalized.annotationColor = '#ff0000'; normalized.autoMarkSelection = false;
  assert.deepEqual(again, { annotationType: 'underline', annotationColor: '#eb3bff', autoMarkSelection: true });
  assert.equal(input.annotationColor, ' #eB3bFF '); assert.equal(input.autoMarkSelection, true);
});
