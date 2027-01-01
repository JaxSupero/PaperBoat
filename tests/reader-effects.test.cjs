'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const root = path.resolve(__dirname, '..');
const source = fs.readFileSync(path.join(root, 'entry/src/main/resources/rawfile/reader/reader.js'), 'utf8');
const functions = source.slice(source.indexOf('function cleanEffects(value)'), source.indexOf('async function applySettings()'));
function host() {
  const attrs = new Map();
  const light = new Map();
  const calls = [];
  const media = { matches: false, addEventListener(type, fn) { this.change = fn; } };
  const renderer = { atStart: false, atEnd: false, index: 0,
    setAttribute: (name, value) => attrs.set(name, value),
    removeAttribute: name => attrs.delete(name), getContents() { return [{ index: this.index }]; } };
  const view = { renderer, style: {}, animate(frames, options) {
    calls.push({ frames, options }); return { finished: Promise.resolve(), cancel() {} };
  }, async next() { calls.push('next'); }, async prev() { calls.push('prev'); } };
  const ctx = vm.createContext({ view, book: { dir: 'ltr' }, current: {},
    settings: { flow: 'paginated', theme: 'paper', effects: { immersiveLight: true, lightIntensity: 35, lightWarmth: 50, pageAnimation: 'slide' } },
    matchMedia: () => media, document: { documentElement: { style: { setProperty: (k,v) => light.set(k,v) } } }, setTimeout, clearTimeout });
  vm.runInContext(functions, ctx);
  return { ctx, calls, media, renderer, view, attrs, light, run: code => vm.runInContext(code, ctx) };
}
test('effect defaults and hostile settings stay bounded', () => {
  const h=host();
  for(const input of [undefined, null, [], 'bad', 2]) {
    h.ctx.input=input;
    assert.equal(JSON.stringify(h.run('cleanEffects(input)')), JSON.stringify({immersiveLight:true,lightIntensity:35,lightWarmth:50,pageAnimation:'slide'}));
  }
  h.ctx.input={immersiveLight:'true',lightIntensity:-80,lightWarmth:200,pageAnimation:'javascript:bad'};
  const clean=h.run('cleanEffects(input)');
  assert.equal(clean.immersiveLight,true); assert.equal(clean.lightIntensity,0);assert.equal(clean.lightWarmth,100);assert.equal(clean.pageAnimation,'slide');
  h.ctx.input={immersiveLight:false,lightIntensity:NaN,lightWarmth:Infinity,pageAnimation:'fade'};
  const invalid=h.run('cleanEffects(input)');
  assert.equal(invalid.immersiveLight,false);assert.equal(invalid.lightIntensity,35);assert.equal(invalid.lightWarmth,50);assert.equal(invalid.pageAnimation,'fade');
});
test('lighting changes only host paint properties and respects off, warmth and dark mode', () => {
  const h=host(); h.run('applyVisualEffects()');
  assert.ok(Math.abs(Number(h.light.get('--light-opacity'))-.07)<1e-10);
  const initial=h.light.get('--light-color');
  h.run('settings.effects.lightWarmth=100; applyVisualEffects()');
  assert.notEqual(h.light.get('--light-color'),initial);
  assert.equal(h.light.get('--light-color'),'255, 201, 132');
  h.run('settings.theme="dark"; applyVisualEffects()');
  assert.ok(Number(h.light.get('--light-opacity')) < .07);
  h.run('settings.effects.immersiveLight=false; applyVisualEffects()');
  assert.equal(h.light.get('--light-opacity'),'0');
  assert.equal(h.calls.length,0);
});
test('slide uses real renderer animation, disables for reduced motion and scrolled flow', async () => {
  const h=host(); h.run('configurePageMotion()');assert.equal(h.attrs.has('animated'),true);
  h.media.matches=true; h.media.change();assert.equal(h.attrs.has('animated'),false);
  await h.run('turnPage("next")');assert.deepEqual(h.calls,['next']);
  h.media.matches=false; h.run('settings.flow="scrolled";configurePageMotion()');assert.equal(h.attrs.has('animated'),false);
  await h.run('turnPage("prev")');assert.deepEqual(h.calls,['next','prev']);
});
test('cross chapter slide gets a completed entry animation with RTL direction', async () => {
  const h=host();h.view.next=async()=>{h.calls.push('next');h.renderer.index++};
  h.run('book.dir="rtl"');await h.run('turnPage("next")');
  assert.equal(h.calls[0].options.duration,320);assert.equal(h.calls[1],'next');assert.equal(h.calls[2].options.duration,180);
  assert.match(h.calls[2].frames[0].transform,/-16px/);
});
test('fade awaits outgoing, navigation and incoming and restores opacity after failure', async () => {
  const h=host();h.run('settings.effects.pageAnimation="fade"');
  await h.run('turnPage("next")');
  assert.deepEqual(h.calls.map(x=>typeof x==='string'?x:x.options.duration),[90,'next',160]);
  assert.equal(h.view.style.opacity,'');
  h.view.next=async()=>{throw new Error('read failed')};
  await assert.rejects(h.run('turnPage("next")'),/read failed/);
  assert.equal(h.view.style.opacity,'');
});
test('cancelled or rejected animation never rejects navigation or leaves an invisible page', async () => {
  const h=host();h.run('settings.effects.pageAnimation="fade"');
  h.view.animate=()=>({finished:Promise.reject(new Error('animation cancelled')),cancel(){}});
  await h.run('turnPage("next")');assert.equal(h.view.style.opacity,'');
  h.view.animate=()=>{throw new Error('WAAPI unavailable')};
  await h.run('turnPage("prev")');assert.equal(h.view.style.opacity,'');
});
test('book boundaries do not animate or issue redundant navigation', async () => {
  const h=host();h.renderer.atStart=true;h.renderer.atEnd=true;
  await h.run('turnPage("next")');await h.run('turnPage("prev")');assert.equal(h.calls.length,0);
});

test('cover validates and falls back to readable navigation if a page copy is unavailable', async () => {
  const h=host();
  h.ctx.input={pageAnimation:'cover'};
  assert.equal(h.run('cleanEffects(input)').pageAnimation,'cover');
  h.run('settings.effects.pageAnimation="cover"; configurePageMotion()');
  assert.equal(h.attrs.has('animated'),false);
  await h.run('turnPage("next")');
  assert.deepEqual(h.calls,['next']);
  assert.equal(h.run('pageCopies.size'),0);
  h.media.matches=true;
  await h.run('turnPage("prev")');
  assert.deepEqual(h.calls,['next','prev']);
});

test('chapter boundary warms the next section and bypasses blank spacer and extra paginator delay', async () => {
  const h=host();h.renderer.page=4;h.renderer.pages=6;
  h.ctx.book.sections=[{linear:'yes'},{linear:'no'},{linear:'yes',async load(){h.calls.push('warm')}}];
  h.renderer.goTo=async target=>{h.calls.push({go:target.index});h.renderer.index=target.index};
  await h.run('turnPage("next")');
  assert.equal(h.calls[0].options.duration,100);
  assert.equal(h.calls[1],'warm');
  assert.equal(h.calls[2].go,2);
  assert.equal(h.calls[3].options.duration,220);
  assert.equal(h.view.style.opacity,'');
  assert.ok(!h.calls.includes('next'));
});
