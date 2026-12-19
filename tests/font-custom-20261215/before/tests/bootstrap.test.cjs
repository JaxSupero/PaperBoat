'use strict';
// Execute the shipped classic bootstrap in a VM. The DOM adapter only supplies
// status nodes and event dispatch; it does not parse HTML, load ES imports,
// emulate ArkWeb/proxy injection, enforce CSP, perform network I/O or lay out text.
// The bridge-retry tests also execute reader.js after removing its ES imports;
// no book or renderer commands are called, so module/layout coverage stays with
// the resource and real-browser integration tests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const sourceRoot = path.resolve(__dirname, '../entry/src/main/resources/rawfile/reader');
const bootstrapSource = fs.readFileSync(path.join(sourceRoot, 'bootstrap.js'), 'utf8');
const readerSource = fs.readFileSync(path.join(sourceRoot, 'reader.js'), 'utf8').replace(/^import .*;\r?\n/gm, '');
const SESSION = '9d4b2186-47c6-4c70-9e6f-1c9f2cc3a148';
const NEXT_SESSION = '660cb04b-1506-4e0d-99ea-6cc4044d8e53';
const plain = value => JSON.parse(JSON.stringify(value));

function createHost({ session = SESSION, withStatus = true } = {}) {
  const listeners = new Map();
  const localEvents = [];
  const nativeEvents = [];
  const node = () => ({
    textContent: '', hidden: true,
    style: { setProperty() {} },
    addEventListener() {}, close() {}, showModal() {}, replaceChildren() {}, remove() {}
  });
  const nodes = new Map(['reader', 'status', 'note', 'note-content', 'note-close',
    'image-preview', 'preview-image', 'image-viewport', 'image-status', 'image-close',
    'image-zoom-in', 'image-zoom-out', 'image-zoom-reset'].map(id => [id, node()]));
  if (!withStatus) nodes.delete('status');
  class HostCustomEvent {
    constructor(type, { detail }) { this.type = type; this.detail = detail; }
  }
  const context = vm.createContext({
    URLSearchParams,
    location: { search: session === null ? '' : '?session=' + session },
    document: {
      getElementById: id => nodes.get(id) || null,
      documentElement: node(),
      dispatchEvent(event) { localEvents.push(plain(event.detail)); return true; }
    },
    CustomEvent: HostCustomEvent,
    addEventListener(type, callback, capture = false) {
      const entries = listeners.get(type) || [];
      entries.push({ callback, capture });
      listeners.set(type, entries);
    }
  });
  vm.runInContext(bootstrapSource, context, { filename: 'bootstrap.js', timeout: 1000 });
  return {
    context, listeners, localEvents, nativeEvents, status: nodes.get('status'),
    probe: requestId => plain(context.ReaderBoot.probe(requestId)),
    dispatch(type, event = {}) {
      for (const entry of listeners.get(type) || []) entry.callback(event);
    },
    loadReader() { vm.runInContext(readerSource, context, { filename: 'reader.js', timeout: 1000 }); },
    attachBridge() {
      const bridge = { postMessage(text) {
        assert.equal(this, bridge, 'the actual reader binds the native proxy receiver');
        nativeEvents.push(JSON.parse(text));
      } };
      Object.defineProperty(context, 'NativeReader', { value: bridge, configurable: true, writable: true });
      return bridge;
    }
  };
}

test('classic bootstrap installs a frozen probe before Reader exists and reports module loading', () => {
  const h = createHost();
  const descriptor = Object.getOwnPropertyDescriptor(h.context, 'ReaderBoot');
  assert.equal(descriptor.writable, false);
  assert.equal(descriptor.configurable, false);
  assert.equal(Object.isFrozen(descriptor.value), true);
  assert.deepEqual(h.probe(SESSION), { phase: 'loading' });
  h.context.Reader = { command: 'not a function' };
  assert.deepEqual(h.probe(SESSION), { phase: 'loading' });
  assert.equal(h.listeners.get('error')[0].capture, true, 'resource errors use the capture phase');
  assert.equal(h.listeners.get('unhandledrejection').length, 1);
  assert.deepEqual(h.nativeEvents, []);
});

test('document session is captured once and stale probes never invoke a handshake', () => {
  const h = createHost();
  const handshakes = [];
  h.context.Reader = { command(message) { handshakes.push(plain(message)); return 'ready'; } };
  for (const requestId of [NEXT_SESSION, '', undefined, null]) {
    assert.deepEqual(h.probe(requestId), { phase: 'stale-document' });
  }
  h.context.location.search = '?session=' + NEXT_SESSION;
  assert.deepEqual(h.probe(NEXT_SESSION), { phase: 'stale-document' }, 'changing a location adapter does not rebind the old document');
  assert.deepEqual(handshakes, []);
  assert.deepEqual(h.probe(SESSION), { phase: 'ready' });
  assert.deepEqual(handshakes, [{ type: 'handshake', requestId: SESSION }]);
});

test('an entry without a session cannot answer a native UUID probe', () => {
  const h = createHost({ session: null });
  let calls = 0;
  h.context.Reader = { command() { calls++; return 'ready'; } };
  assert.deepEqual(h.probe(SESSION), { phase: 'stale-document' });
  assert.equal(calls, 0);
});

test('actual reader reports bridge-pending then emits scoped ready when the native bridge arrives late', () => {
  const h = createHost();
  assert.deepEqual(h.probe(SESSION), { phase: 'loading' });
  h.loadReader();
  assert.equal(h.localEvents.filter(event => event.type === 'ready').length, 1, 'initial unscoped ready is only a local fallback without the bridge');
  assert.deepEqual(h.probe(SESSION), { phase: 'bridge-pending' });
  assert.deepEqual(h.nativeEvents, []);
  h.attachBridge();
  assert.deepEqual(h.probe(NEXT_SESSION), { phase: 'stale-document' });
  assert.deepEqual(h.nativeEvents, [], 'an old document cannot announce readiness for the new session');
  assert.deepEqual(h.probe(SESSION), { phase: 'ready' });
  assert.deepEqual(h.nativeEvents, [{ version: 1, type: 'ready', engine: 'foliate-js', protocol: 1, requestId: SESSION }]);
  assert.equal(h.status.hidden, true);
});

test('actual reader tolerates missing proxy methods and a throwing proxy getter until reinjection', () => {
  const h = createHost();
  Object.defineProperty(h.context, 'NativeReader', { get() { throw new Error('proxy not injected'); }, configurable: true });
  h.loadReader();
  assert.deepEqual(h.probe(SESSION), { phase: 'bridge-pending' });
  Object.defineProperty(h.context, 'NativeReader', { value: { postMessage: undefined }, configurable: true });
  assert.deepEqual(h.probe(SESSION), { phase: 'bridge-pending' });
  h.attachBridge();
  assert.deepEqual(h.probe(SESSION), { phase: 'ready' });
  assert.equal(h.nativeEvents.at(-1).requestId, SESSION);
});

test('script and stylesheet failures are captured before the module installs Reader', () => {
  for (const target of [
    { src: 'https://reader.local.invalid/reader/reader.js' },
    { href: 'https://reader.local.invalid/reader/reader.css' }
  ]) {
    const h = createHost();
    h.dispatch('error', { target });
    const resource = target.src || target.href;
    assert.deepEqual(h.probe(SESSION), { phase: 'error', message: '阅读资源加载失败：' + resource });
    assert.equal(h.status.hidden, false);
    assert.equal(h.status.textContent, '阅读页面未能启动，请重试。');
  }
});

test('an old failure cannot reject a new session and a late Reader cannot hide the old document failure', () => {
  const h = createHost();
  h.dispatch('error', { message: 'module evaluation failed' });
  let calls = 0;
  h.context.Reader = { command() { calls++; return 'ready'; } };
  assert.deepEqual(h.probe(NEXT_SESSION), { phase: 'stale-document' }, 'session mismatch is checked before stored failure');
  assert.deepEqual(h.probe(SESSION), { phase: 'error', message: 'module evaluation failed' });
  assert.equal(calls, 0, 'failed bootstrap does not call a late module handshake');
  const replacement = createHost({ session: NEXT_SESSION });
  replacement.loadReader();
  replacement.attachBridge();
  assert.deepEqual(replacement.probe(NEXT_SESSION), { phase: 'ready' }, 'new document owns independent error and readiness state');
});

test('bootstrap catches runtime errors and promise rejection messages with a bounded diagnostic', () => {
  for (const [type, event, expected] of [
    ['error', { message: 'module syntax or evaluation failure' }, 'module syntax or evaluation failure'],
    ['error', {}, '阅读页面启动失败'],
    ['unhandledrejection', { reason: { message: 'dependency rejected' } }, 'dependency rejected'],
    ['unhandledrejection', { reason: 'plain rejection' }, 'plain rejection'],
    ['unhandledrejection', { reason: undefined }, '阅读页面启动失败'],
    ['error', { message: '错'.repeat(900) }, '错'.repeat(600)]
  ]) {
    const h = createHost();
    h.dispatch(type, event);
    assert.deepEqual(h.probe(SESSION), { phase: 'error', message: expected });
    assert.equal(h.status.hidden, false);
  }
});

test('bootstrap can preserve an actionable error even if the status node is unavailable', () => {
  const h = createHost({ withStatus: false });
  assert.doesNotThrow(() => h.dispatch('error', { message: 'DOM not ready' }));
  assert.deepEqual(h.probe(SESSION), { phase: 'error', message: 'DOM not ready' });
});

test('after Reader installs, real reader owns runtime errors without poisoning future boot probes', () => {
  const h = createHost();
  h.attachBridge();
  h.loadReader();
  h.nativeEvents.length = 0;
  let prevented = false;
  h.dispatch('error', { message: 'runtime error after boot' });
  h.dispatch('unhandledrejection', { reason: 'runtime promise rejection', preventDefault() { prevented = true; } });
  assert.equal(prevented, true);
  assert.deepEqual(h.nativeEvents.filter(event => event.type === 'error').map(event => event.message),
    ['runtime error after boot', 'runtime promise rejection']);
  assert.deepEqual(h.probe(SESSION), { phase: 'ready' });
  assert.equal(h.nativeEvents.at(-1).requestId, SESSION);
});
