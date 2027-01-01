// Real Edge/CDP integration. Fetch fulfills the fixed HTTPS origin with exact
// packaged bytes/MIME; it does not emulate ArkWeb or its native resource adapter.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { randomUUID, createHash } from 'node:crypto';
import { openSync, closeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from '../entry/src/main/resources/rawfile/reader/vendor/fflate.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assets = path.join(root, 'entry/src/main/resources/rawfile/reader');
const output = path.resolve(process.env.READER_TEST_OUTPUT || path.join(root, 'tests/engine-output'));
const testOnly = process.env.READER_TEST_ONLY || '';
assert.ok(['', 'fonts'].includes(testOnly), 'READER_TEST_ONLY must be empty or fonts');
await mkdir(output, { recursive: true });
// Fixtures are retained in the project; this regression never downloads dependencies.
const fixtures = path.join(root, 'tests/engine-output');
const font = await readFile(path.join(fixtures, 'lora.woff2'));
assert.ok(font.length > 1000, 'Existing Lora font fixture is required');
assert.ok((await readFile(path.join(fixtures, 'Lora-OFL.txt'), 'utf8')).includes('SIL OPEN FONT LICENSE'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const xhtml = (title, content) => `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title><link rel="stylesheet" href="style.css"/></head><body>${content}</body></html>`;
const jpeg = Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAACAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDuvC+haPceEtGmm0qxklksYHd3t0LMxjUkkkckmiiivzvFfx5+r/M5Kv8AEl6s/9k=', 'base64');
const imageName = 'Images/插 图 100%.png';
const imageHref = imageName.split('/').map(encodeURIComponent).join('/');
const paras = Array.from({ length: 160 }, (_, i) => `<p id="p-${i}">Paragraph ${i}. A real offline book with enough text to turn pages and restore a precise position. 离线排版与进度恢复测试，图片和字体来自 EPUB 包内。</p>`).join('');
const hostileInline = '<style>@import "https://blocked.invalid/inline-import.css";#inline-css {background-image:url("https://blocked.invalid/style-element");color:inherit}</style><p id="inline-css" style="background-image:url(https://blocked.invalid/style-attribute);color:inherit">Sanitized inline styles</p>';
const files = {
  'mimetype': strToU8('application/epub+zip'),
  'META-INF/container.xml': strToU8('<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
  'OEBPS/book.opf': strToU8('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:reader-engine-test</dc:identifier><dc:title>Offline engine fixture</dc:title><dc:creator>Test Author</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-08T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="image" href="pixel.png" media-type="image/png"/><item id="font" href="lora.woff2" media-type="font/woff2"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'),
  'OEBPS/nav.xhtml': strToU8(xhtml('Contents', '<nav epub:type="toc"><ol><li><a href="ch1.xhtml">Chapter One</a></li><li><a href="ch2.xhtml#anchor">Chapter Two</a></li></ol></nav>')),
  'OEBPS/ch1.xhtml': strToU8(xhtml('One', '<h1 style="font-size:31px;line-height:1.1">Chapter One</h1><svg xmlns="http://www.w3.org/2000/svg" id="large-picture" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#6a8"/></svg><img id="local-image" src="pixel.png"/><p><a id="noteref" epub:type="noteref" href="ch2.xhtml#note">Footnote</a> <a id="outside" href="https://blocked.invalid/">External</a></p><script>parent.NativeReader.postMessage("owned");parent.__compromised=true</script><img src="https://blocked.invalid/pixel" onerror="parent.__compromised=true"/>' + hostileInline + '<p id="search-target">Cross-node bridge <em>needle</em> result.</p>' + paras)),
  'OEBPS/ch2.xhtml': strToU8(xhtml('Two', '<h1 id="anchor">Chapter Two</h1><aside id="note" epub:type="footnote"><p>Offline footnote content.</p></aside><p>' + 'a'.repeat(16380) + 'cross-boundary-search-token z</p>' + paras)),
  'OEBPS/style.css': strToU8('@font-face {font-family: "Fixture Lora";src:url("lora.woff2") format("woff2")} body {font-family:"Fixture Lora",serif} p {background-image:url("https://blocked.invalid/leak")}'),
  'OEBPS/pixel.png': png,
  'OEBPS/lora.woff2': new Uint8Array(font),
};
const imageMarkup = `<img id="fragment-image" src="pixel.png#preview"/><img id="encoded-image" src="${imageHref}?version=1#view"/><img id="jpeg-image" src="photo.jpg"/><img id="svg-image" src="illustration.svg#view"/><img id="svg-xlink-image" src="illustration-xlink.svg"/><svg xmlns="http://www.w3.org/2000/svg" width="2" height="2"><image id="svg2-inline" href="${imageHref}" width="2" height="2"/></svg>`;
files['OEBPS/ch1.xhtml'] = strToU8(new TextDecoder().decode(files['OEBPS/ch1.xhtml']).replace('</h1>', '</h1>' + imageMarkup));
files['OEBPS/book.opf'] = strToU8(new TextDecoder().decode(files['OEBPS/book.opf']).replace('</manifest>', `<item id="encoded-image" href="${imageHref}" media-type="image/png"/><item id="jpeg-image" href="photo.jpg" media-type="image/jpeg"/><item id="svg-image" href="illustration.svg" media-type="image/svg+xml"/><item id="svg-xlink-image" href="illustration-xlink.svg" media-type="image/svg+xml"/></manifest>`));
files['OEBPS/' + imageName] = png;
files['OEBPS/photo.jpg'] = jpeg;
files['OEBPS/illustration.svg'] = strToU8(`<svg xmlns="http://www.w3.org/2000/svg" width="2" height="2" viewBox="0 0 2 2"><image href="${imageHref}" width="2" height="2"/></svg>`);
files['OEBPS/illustration-xlink.svg'] = strToU8(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="2" height="2" viewBox="0 0 2 2"><image xlink:href="${imageHref}" width="2" height="2"/></svg>`);
const annotationMarkup = '<p id="annotation-space">Whitespace\t  selection\nvalue keeps its source text.</p><p id="annotation-line">Underline color persists across layout changes.</p>';
files['OEBPS/ch1.xhtml'] = strToU8(new TextDecoder().decode(files['OEBPS/ch1.xhtml']).replace('<p id="search-target">', annotationMarkup + '<p id="search-target">'));
const epub = zipSync(files, { level: 6 });
const hits = [];
const origin = 'https://reader.local.invalid';
const assetNames = [
  'index.html', 'bootstrap.js', 'reader.js', 'reader.css', 'security.js', 'text-book.js', 'zip-loader.js', 'search.js', 'tap-policy.mjs',
  'vendor/fflate.js', 'vendor/foliate/view.js', 'vendor/foliate/epub.js', 'vendor/foliate/epubcfi.js',
  'vendor/foliate/progress.js', 'vendor/foliate/overlayer.js', 'vendor/foliate/text-walker.js',
  'vendor/foliate/paginator.js', 'vendor/foliate/fixed-layout.js',
];
const packagedAssets = new Map(await Promise.all(assetNames.map(async name => [name, await readFile(path.join(assets, name))])));
const bridge = `window.__events=[];window.__chapters=[];window.NativeReader={postMessage(text){let event=JSON.parse(text);__events.push(event);if(event.type==='chapterRequest')queueMicrotask(()=>Reader.command({type:'chapterChunk',bookId:event.bookId,index:event.index,requestId:event.requestId,sessionId:event.sessionId,text:__chapters[event.index],final:true}));}};`;
const debugServer = createServer();
await new Promise(resolve => debugServer.listen(0, '127.0.0.1', resolve));
const debugPort = debugServer.address().port;
await new Promise(resolve => debugServer.close(resolve));
const browserLog = openSync(path.join(output, 'browser-startup.log'), 'w');
const browser = spawn(process.env.READER_BROWSER || 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe', ['--headless=new', '--disable-gpu', '--disable-extensions', '--no-first-run', '--enable-logging=stderr', '--v=1', `--remote-debugging-port=${debugPort}`, `--user-data-dir=${path.join(output, 'browser-profile-debug')}`, 'about:blank'], { stdio: ['ignore', browserLog, browserLog] });
closeSync(browserLog);
let browserExit;
browser.on('exit', (code, signal) => { browserExit = { code, signal }; });
browser.on('error', error => { browserExit = { error: error.message }; });
let socket;
const checks = [];
const consoleErrors = [];
const consoleMessages = [];
const networkEvents = [];
const externalRequests = [];
const fulfilledResources = [];
const interceptionErrors = [];
const startupFailures = [];
let fault = null;
const diagnostics = { origin, testOnly, transport: 'CDP Fetch fulfills packaged bytes; no application HTTP server', arkwebDeviceTested: false, checks, consoleErrors, consoleMessages, networkEvents, externalRequests, localRequests: hits, fulfilledResources, interceptionErrors, startupFailures };
let capturePage = async () => {};
try {
  let pages;
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try { pages = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json(); if (pages.length) break; } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  diagnostics.targets = pages;
  const page = pages?.find(target => target.type === 'page' && target.url === 'about:blank') ?? pages?.find(target => target.type === 'page');
  assert.ok(page, 'Browser page CDP started; exit=' + JSON.stringify(browserExit) + '; see browser-startup.log');
  diagnostics.target = page;
  socket = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { socket.addEventListener('open', resolve, { once: true }); socket.addEventListener('error', reject, { once: true }); });
  let nextID = 0;
  const requests = new Map();
  socket.addEventListener('message', event => {
    const data = JSON.parse(event.data);
    if (data.id) {
      const r = requests.get(data.id);
      if (!r) return;
      requests.delete(data.id); clearTimeout(r.timer);
      data.error ? r.reject(new Error(JSON.stringify(data.error))) : r.resolve(data.result);
    }
    else if (data.method === 'Runtime.exceptionThrown') consoleErrors.push(data.params.exceptionDetails.text + ': ' + (data.params.exceptionDetails.exception?.description || ''));
    else if (data.method === 'Runtime.consoleAPICalled') consoleMessages.push({ type: data.params.type, args: data.params.args.map(arg => arg.value ?? arg.description ?? arg.type) });
    else if (data.method === 'Log.entryAdded') consoleMessages.push(data.params.entry);
    else if (data.method === 'Network.responseReceived') networkEvents.push({ type: 'response', url: data.params.response.url, status: data.params.response.status, mimeType: data.params.response.mimeType });
    else if (data.method === 'Network.loadingFailed') networkEvents.push({ type: 'failure', ...data.params });
    else if (data.method === 'Network.requestWillBeSent' && /^https?:/.test(data.params.request.url) && new URL(data.params.request.url).origin !== origin) externalRequests.push(data.params.request.url);
    else if (data.method === 'Fetch.requestPaused') void fulfillResource(data.params).catch(error => interceptionErrors.push(String(error)));
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextID;
    const timer = setTimeout(() => { requests.delete(id); reject(new Error('CDP timeout: ' + method)); }, 20000);
    requests.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const fulfillResource = async ({ requestId, request }) => {
    const url = new URL(request.url);
    hits.push(url.pathname + url.search);
    if (url.origin !== origin) {
      await cdp('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' });
      return;
    }
    const name = url.pathname.startsWith('/reader/') ? url.pathname.slice('/reader/'.length) : '';
    const validQuery = !url.search || name === 'index.html' && /^\?session=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(url.search);
    let bytes = request.method === 'GET' && validQuery ? packagedAssets.get(name) : null;
    let responseCode = bytes ? 200 : 403;
    let mime = name.endsWith('.js') || name.endsWith('.mjs') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.html') ? 'text/html' : 'text/plain';
    if (fault?.name === name) {
      if (fault.kind === 'missing') { bytes = null; responseCode = 404; }
      else if (fault.kind === 'mime') mime = 'text/plain';
    }
    if (!bytes) { bytes = Buffer.from('Offline resource unavailable'); mime = 'text/plain'; }
    fulfilledResources.push({ url: request.url, name, responseCode, mime, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex'), ...(fault?.name === name ? { injectedFault: fault.kind } : {}) });
    await cdp('Fetch.fulfillRequest', { requestId, responseCode, responsePhrase: responseCode === 200 ? 'OK' : responseCode === 404 ? 'Not Found' : 'Forbidden', responseHeaders: [
      { name: 'Content-Type', value: mime + '; charset=utf-8' },
      { name: 'Cache-Control', value: 'no-store' },
      { name: 'X-Content-Type-Options', value: 'nosniff' },
    ], body: bytes.toString('base64') });
  };
  const evaluate = async (expression, contextId) => {
    const result = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, ...(contextId ? { contextId } : {}) });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
    return result.result.value;
  };
  capturePage = async () => {
    diagnostics.page = await evaluate(`({url:location.href,title:document.title,state:document.readyState,html:document.documentElement?.outerHTML.slice(0,16000),bridge:typeof window.NativeReader,reader:typeof window.Reader,events:window.__events})`);
    diagnostics.frames = await cdp('Page.getFrameTree');
  };
  const wait = async (expression, timeout = 20000) => {
    const end = Date.now() + timeout;
    let value;
    while (Date.now() < end) {
      value = await evaluate(expression);
      if (value) return value;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw new Error('Timed out: ' + expression + '\nEvents:' + JSON.stringify(await evaluate('window.__events')));
  };
  let sessionNumber = 0;
  let activeSession = '';
  const command = object => {
    if (object.type === 'begin') activeSession = `browser-${++sessionNumber}`;
    return evaluate(`Reader.command(${JSON.stringify({ sessionId: activeSession, ...object })})`);
  };
  const getFrameContext = async () => {
    const { frameTree } = await cdp('Page.getFrameTree');
    const frame = frameTree.childFrames?.find(x => x.frame.url.startsWith('blob:'));
    assert.ok(frame, 'Publication iframe present');
    return (await cdp('Page.createIsolatedWorld', { frameId: frame.frame.id, worldName: 'test' })).executionContextId;
  };
  const getPublicationFrame = async () => {
    const { frameTree } = await cdp('Page.getFrameTree');
    const frame = frameTree.childFrames?.find(x => x.frame.url.startsWith('blob:'));
    assert.ok(frame, 'Publication iframe present for trusted input');
    const owner = await cdp('DOM.getFrameOwner', { frameId: frame.frame.id });
    const box = await cdp('DOM.getBoxModel', { backendNodeId: owner.backendNodeId });
    const quad = box.model.content;
    return { frameId: frame.frame.id, x: quad[0], y: quad[1], width: quad[2] - quad[0], height: quad[5] - quad[1] };
  };
  const getRect = async (selector, contextId) => evaluate(`(()=>{
    const element=document.querySelector(${JSON.stringify(selector)});
    if(!element)return null;
    const rect=element.getBoundingClientRect();
    return {x:rect.x,y:rect.y,left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height};
  })()`, contextId);
  const trustedMousePoint = async (point, holdMs = 40) => {
    const box = await getPublicationFrame();
    const x = box.x + point.x;
    const y = box.y + point.y;
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, buttons: 0 });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', buttons: 1, clickCount: 1 });
    if (holdMs > 0) await new Promise(resolve => setTimeout(resolve, holdMs));
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', buttons: 0, clickCount: 1 });
    return { x, y };
  };
  const trustedMouseDrag = async (start, end) => {
    const box = await getPublicationFrame();
    const from = { x: box.x + start.x, y: box.y + start.y };
    const to = { x: box.x + end.x, y: box.y + end.y };
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...from, buttons: 0 });
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', ...from, button: 'left', buttons: 1, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', ...to, button: 'left', buttons: 1, clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', ...to, button: 'left', buttons: 0, clickCount: 1 });
    return { from, to };
  };
  const trustedTouchSequence = async (start, end, holdMs = 80) => {
    const box = await getPublicationFrame();
    const from = { x: box.x + start.x, y: box.y + start.y };
    const to = { x: box.x + end.x, y: box.y + end.y };
    const touchPoint = point => ({ x: point.x, y: point.y, id: 1, radiusX: 2, radiusY: 2, force: 1 });
    await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [touchPoint(from)] });
    if (holdMs > 0) await new Promise(resolve => setTimeout(resolve, holdMs));
    if (start.x !== end.x || start.y !== end.y) {
      await cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [touchPoint(to)] });
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    return { from, to };
  };
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('DOM.enable'); await cdp('Network.enable'); await cdp('Log.enable');
  await cdp('Network.setCacheDisabled', { cacheDisabled: true });
  await cdp('Fetch.enable', { patterns: [{ urlPattern: 'http://*', requestStage: 'Request' }, { urlPattern: 'https://*', requestStage: 'Request' }] });
  let documentSession = '';
  const pageURL = session => origin + '/reader/index.html?session=' + session;
  const probe = session => evaluate(`ReaderBoot.probe(${JSON.stringify(session)})`);
  const navigate = async (sessionId = randomUUID()) => {
    documentSession = sessionId;
    const navigation = await cdp('Page.navigate', { url: pageURL(documentSession) });
    assert.ok(!navigation.errorText, 'Reader page navigation failed: ' + JSON.stringify(navigation));
    await wait(`location.href===${JSON.stringify(pageURL(documentSession))} && typeof window.ReaderBoot?.probe==='function'`);
    return documentSession;
  };
  for (const injected of [{ name: 'vendor/foliate/view.js', kind: 'missing' }, { name: 'vendor/foliate/epub.js', kind: 'mime' }]) {
    fault = injected;
    const firstLog = consoleMessages.length;
    const firstError = consoleErrors.length;
    const failedSession = await navigate();
    const failure = await wait(`ReaderBoot.probe(${JSON.stringify(failedSession)}).phase==='error' && ReaderBoot.probe(${JSON.stringify(failedSession)})`);
    assert.ok(failure.message.length > 0);
    assert.equal(await evaluate(`typeof window.Reader?.command`), 'undefined');
    assert.equal(await evaluate(`document.getElementById('status').hidden`), false);
    assert.match(await evaluate(`document.getElementById('status').textContent`), /未能启动.*重试/);
    const nextSession = randomUUID();
    assert.equal((await probe(nextSession)).phase, 'stale-document', 'even an old failed document must reject a new session before reporting its own failure');
    startupFailures.push({ ...injected, sessionId: failedSession, failure, consoleErrors: consoleErrors.slice(firstError), consoleMessages: consoleMessages.slice(firstLog) });
    assert.ok(fulfilledResources.some(r => r.name === injected.name && r.injectedFault === injected.kind));
    checks.push(injected.kind === 'missing' ? 'Missing ES module surfaces a visible bootstrap error before Reader exists' : 'Wrong ES module MIME surfaces a visible bootstrap error before Reader exists');
  }
  fault = null;
  const normalConsoleErrorStart = consoleErrors.length;
  await navigate();
  await wait(`typeof window.Reader?.command==='function'`);
  assert.equal(await evaluate(`typeof window.NativeReader`), 'undefined');
  assert.equal((await probe(documentSession)).phase, 'bridge-pending');
  checks.push('Full ES module graph initializes before native bridge injection and reports bridge-pending');
  await evaluate(bridge);
  assert.equal((await probe(documentSession)).phase, 'ready');
  assert.equal(await evaluate(`__events.filter(e=>e.type==='ready'&&e.requestId===${JSON.stringify(documentSession)}).length`), 1);
  checks.push('Late native bridge injection reconnects through a session-scoped ready handshake');

  if (!testOnly) {
  // Probe with the next session while the old document is still current, then
  // navigate and verify that the new document alone can acknowledge it.
  const nextDocumentSession = randomUUID();
  assert.equal(await evaluate('location.href'), pageURL(documentSession));
  const readyCount = await evaluate(`__events.filter(e=>e.type==='ready').length`);
  assert.equal((await probe(nextDocumentSession)).phase, 'stale-document');
  assert.equal(await evaluate(`__events.filter(e=>e.type==='ready').length`), readyCount);
  await navigate(nextDocumentSession);
  await wait(`typeof window.Reader?.command==='function'`);
  await evaluate(bridge);
  assert.equal((await probe(documentSession)).phase, 'ready');
  checks.push('Old document rejects the next session before navigation and only the new document handshakes');
  checks.push('Ready event emitted by real browser');
  const sendEPUB = async (location, bytes = epub, readerSettings = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' }) => {
    await command({ type: 'begin', bookId: 'epub-test', format: 'epub', title: 'Fixture', size: bytes.byteLength, location, settings: readerSettings });
    assert.equal(await command({ type: 'annotations', bookId: 'epub-test', reset: true, final: true, items: [] }), 'not-open', 'EPUB cannot receive annotations before transfer and opened');
    for (let offset = 0; offset < bytes.length; offset += 48 * 1024) await command({ type: 'chunk', data: Buffer.from(bytes.subarray(offset, offset + 48 * 1024)).toString('base64') });
    await command({ type: 'end' });
  };
  await sendEPUB('');
  await wait(`__events.some(e=>e.type==='opened')`);
  await wait(`__events.some(e=>e.type==='toc'&&e.final)`);
  const opened = await evaluate(`__events.find(e=>e.type==='opened')`);
  const epubToc = await evaluate(`__events.filter(e=>e.type==='toc').flatMap(e=>e.toc)`);
  assert.equal(opened.sectionCount, 2); assert.equal(epubToc.length, 2); assert.equal(opened.metadata.title, 'Offline engine fixture');
  assert.equal(opened.toc, undefined, 'Opening acknowledgement stays small independently of directory size');
  checks.push('Real EPUB ZIP/OPF/spine/navigation parsed and rendered');
  await command({ type: 'search', requestId: 'epub-search', query: 'bridge needle' });
  await wait(`__events.some(e=>e.type==='searchResults'&&e.requestId==='epub-search'&&e.done)`);
  const epubSearch = await evaluate(`__events.filter(e=>e.type==='searchResults'&&e.requestId==='epub-search')`);
  const epubHits = epubSearch.flatMap(event => event.results);
  assert.equal(epubHits.length, 1, 'Search matches content spanning actual inline text nodes');
  assert.ok(epubHits[0].cfi.startsWith('epubcfi('));
  assert.match(epubHits[0].excerpt, /Cross-node bridge needle result/);
  await command({ type: 'go', target: epubHits[0].cfi });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===0`);
  const cfiRange = await evaluate(`(()=>{let view=document.getElementById('reader').firstChild;let resolved=view.resolveNavigation(${JSON.stringify(epubHits[0].cfi)});let range=resolved.anchor(view.renderer.getContents().find(x=>x.index===resolved.index).doc);return range.toString()})()`);
  assert.equal(cfiRange, 'bridge needle', 'CFI resolves the exact real publication range');
  checks.push('Real EPUB cross-node search returns a precise CFI which resolves and navigates to the match');
  let context = await getFrameContext();
  const annotationProbe = () => evaluate(`(()=>{
    const v=document.getElementById('reader').firstChild;
    return v.renderer.getContents().map(({index,doc,overlayer})=>({index,groups:Array.from(overlayer?.element.children||[]).map(g=>({fill:g.getAttribute('fill'),opacity:getComputedStyle(g).opacity,rects:Array.from(g.children).map(r=>({x:+r.getAttribute('x'),y:+r.getAttribute('y'),width:+r.getAttribute('width'),height:+r.getAttribute('height')}))})),selected:doc.getSelection()?.toString()}));
  })()`);
  const createRangeCFI = (id, options = {}) => evaluate(`(()=>{
    const v=document.getElementById('reader').firstChild;
    const c=v.renderer.getContents().find(c=>c.index===0);
    const p=c.doc.getElementById(${JSON.stringify(id)}),r=c.doc.createRange();
    ${options.crossNode ? "r.setStart(p.firstChild,p.firstChild.nodeValue.indexOf('bridge'));r.setEnd(p.querySelector('em').firstChild,6);" : 'r.setStart(p.firstChild,0);r.setEnd(p.lastChild,p.lastChild.nodeValue.length);'}
    const rect=r.getBoundingClientRect();
    return {location:v.getCFI(c.index,r),text:r.toString(),rect:{left:rect.left,top:rect.top,right:rect.right,bottom:rect.bottom,width:rect.width,height:rect.height}};
  })()`);
  const selectedRange = await createRangeCFI('search-target', { crossNode: true });
  assert.equal(selectedRange.text, 'bridge needle');
  assert.ok(selectedRange.location.includes(','), 'Actual noncollapsed DOM selection yields a range CFI');
  const selectionStart = await evaluate(`__events.filter(e=>e.type==='selection'&&e.selectionId).length`);
  await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents().find(c=>c.index===0);const r=v.resolveNavigation(${JSON.stringify(selectedRange.location)}).anchor(c.doc);const s=c.doc.getSelection();s.removeAllRanges();s.addRange(r);c.doc.dispatchEvent(new Event('selectionchange'));})()`);
  const selected = await wait(`__events.filter(e=>e.type==='selection'&&e.selectionId).length>${selectionStart} && __events.filter(e=>e.type==='selection'&&e.selectionId).at(-1)`);
  assert.equal(selected.text, selectedRange.text); assert.equal(selected.location, selectedRange.location);
  assert.equal(selected.bookId, 'epub-test'); assert.equal(selected.sessionId, activeSession);
  assert.ok(Object.values(selected.bounds).every(value => value >= 0 && value <= 1));
  assert.ok(selected.bounds.right > selected.bounds.left && selected.bounds.bottom > selected.bounds.top, 'Actual visible selection has nonzero normalized bounds');
  const exactSelectedText = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents().find(c=>c.index===0);return v.resolveNavigation(${JSON.stringify(selected.location)}).anchor(c.doc).toString()})()`);
  assert.equal(exactSelectedText, 'bridge needle', 'Emitted CFI resolves the exact cross-node selection');
  assert.equal(await command({ type: 'clearSelection', bookId: 'epub-test' }), 'accepted');
  assert.equal(await evaluate(`__events.filter(e=>e.type==='selection').at(-1).selectionId`), '');
  assert.equal((await annotationProbe())[0].selected, '');
  diagnostics.annotationSelection = selected;
  checks.push('Real cross-node DOM selection emits exact range CFI/text and visible bounds, and clearSelection removes it');
  const tapCount = () => evaluate(`__events.filter(e=>e.type==='tap').length`);
  const currentLocation = async () => JSON.parse(await command({ type: 'snapshot', bookId: 'epub-test' })).location;
  const frameMetrics = await evaluate(`({width:innerWidth,height:innerHeight})`, context);
  const outerMetrics = await evaluate(`({width:innerWidth,height:innerHeight})`);
  diagnostics.trustedReaderInput = { frameMetrics, outerMetrics, frameBox: await getPublicationFrame(), samples: [] };
  await evaluate(`window.__trustedPointerTrace=[];for(const name of ['pointerdown','pointerup','touchstart','touchmove','touchend'])document.addEventListener(name,e=>__trustedPointerTrace.push({type:e.type,isTrusted:e.isTrusted,pointerType:e.pointerType||''}),true)`, context);
  const fireTapZone = async (zone) => {
    const before = await tapCount();
    const box = await getPublicationFrame();
    const visibleLeft = Math.max(0, box.x), visibleRight = Math.min(outerMetrics.width, box.x + box.width);
    const visibleTop = Math.max(0, box.y), visibleBottom = Math.min(outerMetrics.height, box.y + box.height);
    assert.ok(visibleRight > visibleLeft && visibleBottom > visibleTop, 'Publication is visible to actual screen input');
    const x = visibleLeft + (visibleRight - visibleLeft) * (zone === 'prev' ? 0.12 : zone === 'next' ? 0.88 : 0.5) - box.x;
    const y = (visibleTop + visibleBottom) / 2 - box.y;
    const point = await trustedMousePoint({ x, y });
    const event = await wait(`__events.filter(e=>e.type==='tap').length>${before}&&__events.filter(e=>e.type==='tap').at(-1)`);
    assert.equal(event.zone, zone, `Trusted mouse tap at ${zone} zone should emit ${zone}`);
    diagnostics.trustedReaderInput.samples.push({ input: 'trusted-mouse-tap', expectedZone: zone, event, point, location: await currentLocation() });
    return event;
  };
  const beforeRightTap = await currentLocation();
  await fireTapZone('next');
  assert.equal(await currentLocation(), beforeRightTap, 'Web tap emits a zone but does not navigate until the host forwards next');
  assert.equal(await command({ type: 'next', bookId: 'epub-test' }), 'accepted');
  const afterRightTurn = await wait(`(()=>{const e=__events.filter(e=>e.type==='relocate').at(-1);return e&&e.location!==${JSON.stringify(beforeRightTap)}?e.location:''})()`);
  assert.notEqual(afterRightTurn, beforeRightTap, 'Forwarding the real right-zone tap to Reader.next changes the actual CFI');
  const beforeLeftTap = afterRightTurn;
  await fireTapZone('prev');
  assert.equal(await currentLocation(), beforeLeftTap, 'Left zone also waits for host forwarding');
  assert.equal(await command({ type: 'prev', bookId: 'epub-test' }), 'accepted');
  const afterLeftTurn = await wait(`(()=>{const e=__events.filter(e=>e.type==='relocate').at(-1);return e&&e.location!==${JSON.stringify(beforeLeftTap)}?e.location:''})()`);
  assert.notEqual(afterLeftTurn, beforeLeftTap, 'Forwarding the real left-zone tap to Reader.prev changes the actual CFI');
  const beforeCenterTap = await currentLocation();
  await fireTapZone('toolbar');
  assert.equal(await currentLocation(), beforeCenterTap, 'Center tap emits toolbar zone without changing CFI');
  const dragRange = await evaluate(`(()=>{const p=document.getElementById('search-target');const n=p.firstChild;const r=document.createRange();r.setStart(n,0);r.setEnd(n,Math.min(16,n.length));const box=r.getClientRects()[0];return {start:{x:box.left+1,y:(box.top+box.bottom)/2},end:{x:box.right-1,y:(box.top+box.bottom)/2},text:r.toString(),rect:{left:box.left,top:box.top,right:box.right,bottom:box.bottom}}})()`, context);
  assert.ok(dragRange.end.x - dragRange.start.x > 12, 'Real text drag has enough horizontal distance to be distinguished from a tap');
  const beforeLongPress = await tapCount();
  await trustedMousePoint({ x: (dragRange.start.x + dragRange.end.x) / 2, y: dragRange.start.y }, 480);
  await new Promise(resolve => setTimeout(resolve, 80));
  assert.equal(await tapCount(), beforeLongPress, 'A trusted long-held mouse pointer must not emit tap');
  const beforeSelectionTap = await tapCount();
  const beforeSelectionEvents = await evaluate(`__events.filter(e=>e.type==='selection'&&e.selectionId).length`);
  await trustedMouseDrag(dragRange.start, dragRange.end);
  const realSelection = await wait(`__events.filter(e=>e.type==='selection'&&e.selectionId).length>${beforeSelectionEvents}&&__events.filter(e=>e.type==='selection'&&e.selectionId).at(-1)`);
  const selectedByTrustedDrag = await evaluate(`document.getSelection()?.toString()||''`, context);
  assert.ok(selectedByTrustedDrag.length > 0, 'CDP trusted drag creates a real browser text selection');
  await new Promise(resolve => setTimeout(resolve, 100));
  assert.equal(await tapCount(), beforeSelectionTap, 'A real drag/selection must not emit tap');
  assert.ok(realSelection.location.startsWith('epubcfi('));
  assert.deepEqual(await evaluate(`window.__trustedPointerTrace.filter(e=>e.type==='pointerup').map(e=>e.isTrusted)`, context).then(values => values.slice(-4)), [true, true, true, true], 'Edge delivered trusted pointerup events into the actual publication document');
  await command({ type: 'clearSelection', bookId: 'epub-test' });
  context=await getFrameContext();
  await evaluate(`(()=>{window.__trustedPointerTrace=[];const surface=document.createElement('div');surface.id='swipe-probe-surface';surface.style.cssText='position:fixed;inset:0;z-index:2147483647;background:transparent';document.body.append(surface);for(const type of ['touchstart','touchmove','touchend','touchcancel'])document.addEventListener(type,e=>__trustedPointerTrace.push({type,isTrusted:e.isTrusted,count:e.touches.length}),{capture:true})})()`,context);
  const beforeTouchSwipe = await currentLocation();
  const beforeTouchTap = await tapCount();
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  try {
    const liveBox=await getPublicationFrame();
    const liveMetrics=await evaluate(`({width:innerWidth,height:innerHeight})`);
    const localY=liveMetrics.height*.55-liveBox.y;
    await trustedTouchSequence({ x: liveMetrics.width * .8-liveBox.x, y: localY },
      { x: liveMetrics.width * .2-liveBox.x, y: localY }, 60);
    await new Promise(resolve => setTimeout(resolve, 220));
  } finally {
    await cdp('Emulation.setTouchEmulationEnabled', { enabled: false });
  }
  assert.equal(await tapCount(), beforeTouchTap + 1, 'A trusted paginated touch swipe emits exactly one native-arbitrated page action');
  assert.equal((await evaluate(`__events.filter(e=>e.type==='tap').at(-1)`)).zone,'next');
  assert.equal(await currentLocation(), beforeTouchSwipe, 'Swipe waits for native arbitration before turning a page');
  await evaluate(`document.getElementById('swipe-probe-surface')?.remove()`,context);
  const trustedPointerTrace = await evaluate(`window.__trustedPointerTrace`, context);
  diagnostics.trustedReaderInput.samples.push({ input: 'trusted-long-press', tapCountUnchanged: true },
    { input: 'trusted-mouse-text-drag', selectedText: selectedByTrustedDrag, cfi: realSelection.location, tapCountUnchanged: true },
    { input: 'trusted-paginated-touch-swipe', locationUnchanged: true, emittedPageActions: 1,
      trustedPointerEvents: trustedPointerTrace.filter(e=>e.type.startsWith('pointer')).slice(-8), trustedTouchEvents: trustedPointerTrace.filter(e=>e.type.startsWith('touch')).slice(-8) });
  checks.push('Trusted Edge pointer taps emit left/center/right zones; host-forwarded left/right commands change real CFI while center does not');
  checks.push('Trusted long press and text selection remain protected; a horizontal touch swipe emits one page action and waits for native arbitration');
  // Keep a plain, noninteractive hit surface above fixture links/images so
  // these trusted-input checks measure viewport policy independently of them.
  const controlsBase = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
  const inputEvents = () => evaluate(`__events.filter(e=>e.type==='tap'||e.type==='readerAction')`);
  let controlsBarrierNumber = 0;
  const inputBarrier = async () => {
    const requestId = 'controls-barrier-' + (++controlsBarrierNumber);
    await command({ type: 'snapshot', bookId: 'epub-test', requestId });
    await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId===${JSON.stringify(requestId)})`);
  };
  const applyControls = async controls => {
    assert.equal(await command({ type: 'settings', settings: { ...controlsBase, ...(controls ? { controls } : {}) } }), 'accepted');
    await inputBarrier();
    context = await getFrameContext();
    await evaluate(`(()=>{document.getSelection()?.removeAllRanges();let surface=document.getElementById('controls-test-surface');if(!surface){surface=document.createElement('div');surface.id='controls-test-surface';surface.tabIndex=-1;surface.style.cssText='position:fixed;inset:0;z-index:2147483647;background:transparent';document.body.append(surface);}surface.focus();})()`, context);
  };
  const nineZones = ['prev', 'toc', 'next', 'bookmarks', 'toolbar', 'search', 'settings', 'none', 'toolbar'];
  await applyControls({ tapZones: nineZones, keyboardEnabled: true });
  const controlsLocation = await currentLocation();
  diagnostics.readerControls = { location: controlsLocation, samples: [], keyboard: [] };
  for (let index = 0; index < nineZones.length; index++) {
    const before = (await inputEvents()).length;
    const viewport = await evaluate(`(()=>{const r=document.getElementById('reader').firstChild.getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height}})()`);
    const frame = await getPublicationFrame();
    const screenPoint = { x: viewport.x + viewport.width * ((index % 3) + 0.5) / 3,
      y: viewport.y + viewport.height * (Math.floor(index / 3) + 0.5) / 3 };
    assert.ok(screenPoint.x >= frame.x && screenPoint.x < frame.x + frame.width &&
      screenPoint.y >= frame.y && screenPoint.y < frame.y + frame.height, 'Nine-zone center reaches the actual publication iframe');
    await trustedMousePoint({ x: screenPoint.x - frame.x, y: screenPoint.y - frame.y });
    await inputBarrier();
    const added = (await inputEvents()).slice(before);
    const action = nineZones[index];
    if (action === 'none') assert.deepEqual(added, [], 'A configured inactive cell emits no native action');
    else {
      assert.equal(added.length, 1, 'Each trusted cell tap emits exactly one scoped native action');
      assert.deepEqual(added[0], { version: 1, type: ['prev', 'next', 'toolbar'].includes(action) ? 'tap' : 'readerAction',
        bookId: 'epub-test', sessionId: activeSession,
        ...(['prev', 'next', 'toolbar'].includes(action) ? { zone: action } : { action }) });
    }
    assert.equal(await currentLocation(), controlsLocation, 'Configured input waits for native arbitration before navigation');
    diagnostics.readerControls.samples.push({ index, action, screenPoint, events: added });
  }
  checks.push('Trusted pointer centers of all nine reader viewport cells route their configured tap/panel actions under the current book/session');
  checks.push('Inactive custom cell emits no action, and configured toolbar cells remain usable without changing the publication CFI');
  const trustedKey = async (key, code, keyCode, modifiers = 0) => {
    const detail = { key, code, windowsVirtualKeyCode: keyCode, nativeVirtualKeyCode: keyCode, modifiers };
    await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...detail });
    await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...detail });
    await inputBarrier();
  };
  // DOM focus and the events themselves are real browser behavior, rather than
  // a direct call to the exported policy helper tested by the host suite.
  const keyboardCases = [['ArrowRight', 'ArrowRight', 39, 'next'], ['ArrowLeft', 'ArrowLeft', 37, 'prev'],
    ['PageDown', 'PageDown', 34, 'next'], ['PageUp', 'PageUp', 33, 'prev'], [' ', 'Space', 32, 'next']];
  for (const [key, code, keyCode, action] of keyboardCases) {
    await evaluate(`document.getElementById('controls-test-surface').focus()`, context);
    const before = (await inputEvents()).length;
    await trustedKey(key, code, keyCode);
    const added = (await inputEvents()).slice(before);
    assert.deepEqual(added, [{ version: 1, type: 'tap', bookId: 'epub-test', sessionId: activeSession, zone: action }]);
    diagnostics.readerControls.keyboard.push({ key, action, events: added });
  }
  assert.equal(await currentLocation(), controlsLocation, 'Enabled keyboard dispatches through the host and cannot bypass native panels');
  checks.push('Trusted Arrow/Page/Space keyboard input emits scoped page actions and leaves navigation to the native host');
  const keyboardGuardCount = (await inputEvents()).length;
  for (const [name, markup] of [
    ['input', '<input value="editable text"/>'], ['textarea', '<textarea>editable text</textarea>'],
    ['select', '<select><option>One</option><option>Two</option></select>'], ['button', '<button>Fixture button</button>'],
    ['contenteditable', '<div contenteditable="true" tabindex="0">editable text</div>'],
    ['aria-textbox', '<div role="textbox" tabindex="0">editable text</div>'],
  ]) {
    const focused = await evaluate(`(()=>{const surface=document.getElementById('controls-test-surface');surface.innerHTML=${JSON.stringify(markup)};const input=surface.firstElementChild;input.focus();return document.activeElement===input})()`, context);
    assert.equal(focused, true, 'Browser focus enters ' + name);
    await trustedKey('ArrowRight', 'ArrowRight', 39);
    await trustedKey(' ', 'Space', 32);
    assert.equal((await inputEvents()).length, keyboardGuardCount, name + ' consumes keyboard input without a reader page action');
    diagnostics.readerControls.keyboard.push({ focus: name, suppressed: true });
  }
  await evaluate(`(()=>{const surface=document.getElementById('controls-test-surface');surface.replaceChildren();surface.focus();document.getSelection()?.removeAllRanges()})()`, context);
  for (const [name, modifiers] of [['Alt', 1], ['Control', 2], ['Meta', 4], ['Shift', 8]]) {
    await trustedKey('ArrowRight', 'ArrowRight', 39, modifiers);
    assert.equal((await inputEvents()).length, keyboardGuardCount, name + ' shortcut does not become a reader page action');
  }
  await evaluate(`(()=>{const target=document.getElementById('controls-test-surface');target.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,isComposing:true}));const handled=new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true});handled.preventDefault();target.dispatchEvent(handled)})()`, context);
  await inputBarrier();
  assert.equal((await inputEvents()).length, keyboardGuardCount, 'Composition and previously handled DOM keys do not dispatch reader actions');
  assert.equal(await currentLocation(), controlsLocation, 'Editable focus and modifier shortcuts cannot directly move the publication');
  checks.push('Actual publication input/textarea/select/button/contenteditable/ARIA focus and trusted modified keys suppress reader paging; composing/handled DOM events are ignored');
  await applyControls({ tapZones: nineZones, keyboardEnabled: false });
  const disabledCount = (await inputEvents()).length;
  await trustedKey('ArrowRight', 'ArrowRight', 39);
  await trustedKey(' ', 'Space', 32);
  assert.equal((await inputEvents()).length, disabledCount, 'Disabled keyboard produces no native action');
  assert.equal(await currentLocation(), controlsLocation, 'Disabled keyboard cannot navigate directly');
  checks.push('Disabling keyboard input suppresses both page actions and direct navigation in the real document');
  await evaluate(`document.getElementById('controls-test-surface')?.remove()`, context);
  await applyControls(null);
  const legacyKeyboardLocation = await currentLocation();
  const legacyKeyboardCount = (await inputEvents()).length;
  await trustedKey('ArrowRight', 'ArrowRight', 39);
  assert.deepEqual((await inputEvents()).slice(legacyKeyboardCount), [
    { version: 1, type: 'tap', bookId: 'epub-test', sessionId: activeSession, zone: 'next' },
  ], 'Keyboard from an older host also routes through native panel arbitration');
  assert.equal(await currentLocation(), legacyKeyboardLocation, 'Absent controls cannot let keyboard bypass the native host');
  checks.push('Trusted keyboard without controls settings still emits a scoped page action and cannot navigate behind native panels');
  await evaluate(`document.getElementById('controls-test-surface')?.remove()`, context);
  await command({ type: 'go', target: selectedRange.location });
  await inputBarrier();
  context = await getFrameContext();
  const whitespaceRange = await createRangeCFI('annotation-space');
  const lineRange = await createRangeCFI('annotation-line');
  const makeAnnotation = (id, range = selectedRange, overrides = {}) => ({ id, bookId: 'epub-test', location: range.location, text: range.text, chapter: 'Chapter One', kind: 'highlight', color: '#ffd700', note: '', createdAt: 1, updatedAt: 2, progress: 0.2, ...overrides });
  const savedAnnotations = [makeAnnotation('selection-highlight'),
    makeAnnotation('selection-underline', lineRange, { kind: 'underline', color: '#66ccff' }),
    makeAnnotation('whitespace-highlight', whitespaceRange, { text: whitespaceRange.text.replace(/\s+/gu, ' '), color: '#00ff00' })];
  assert.equal(await command({ type: 'annotations', bookId: 'epub-test', reset: true, final: true, items: savedAnnotations }), 'accepted');
  const drawn = (await annotationProbe()).find(c => c.index === 0).groups;
  diagnostics.annotationRanges = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents()[0];return ${JSON.stringify(savedAnnotations)}.map(a=>{try{const resolved=v.resolveNavigation(a.location);const r=resolved.anchor(c.doc);return {id:a.id,cfi:a.location,index:resolved.index,expected:a.text,actual:r.toString(),collapsed:r.collapsed,rects:r.getClientRects().length}}catch(e){return {id:a.id,error:String(e)}}})})()`);
  diagnostics.annotationDrawing = drawn;
  assert.equal(drawn.length, 3, 'All exact and whitespace-normalized range annotations are drawn');
  const yellow = drawn.find(g => g.fill === 'rgba(255,215,0,1)');
  const cyan = drawn.find(g => g.fill === '#66CCFF');
  assert.ok(yellow?.rects.length > 0 && yellow.rects.every(r => r.width > 0 && r.height > 0));
  assert.ok(Math.abs(+yellow.opacity - 88 / 255) < 0.001, 'Highlight uses the original 0x58 opacity');
  assert.ok(cyan?.rects.length > 0 && cyan.rects.every(r => r.height === 2 && r.width > 0), 'Underline is a two-pixel stroke with the selected color');
  assert.ok(drawn.some(g => g.fill === 'rgba(0,255,0,1)'), 'Whitespace-normalized imported annotation is visible');
  diagnostics.annotationDrawing = drawn;
  checks.push('Actual SVG overlays draw highlighter and underline geometry with selected colors, opacity and normalized whitespace');
  // Click a real measured range: foliate hitTest dispatches show-annotation,
  // which the adapter must forward under the current book/session owner.
  const tapStart = await evaluate(`__events.filter(e=>e.type==='annotationTapped').length`);
  const tapCountBeforeAnnotation = await tapCount();
  const annotationHit = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents().find(c=>c.index===0);const r=v.resolveNavigation(${JSON.stringify(selectedRange.location)}).anchor(c.doc).getClientRects()[0];return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
  await trustedMousePoint(annotationHit);
  const tapped = await wait(`__events.filter(e=>e.type==='annotationTapped').length>${tapStart} && __events.filter(e=>e.type==='annotationTapped').at(-1)`);
  assert.deepEqual(tapped, { version: 1, type: 'annotationTapped', bookId: 'epub-test', sessionId: activeSession, annotationId: 'selection-highlight' });
  assert.equal(await tapCount(), tapCountBeforeAnnotation, 'Clicking a real annotation opens its editor without also paging');
  checks.push('A trusted click on measured highlighted text hits the actual overlayer and does not emit a page tap');
  const colorCases = ['#66CCFF', '#FF0000', '#00FF00', '#EB3BFF', '#FFD700'];
  for (const color of colorCases) {
    assert.equal(await command({ type: 'annotationSet', annotation: makeAnnotation('palette', lineRange, { kind: 'underline', color }) }), 'accepted');
    assert.ok((await annotationProbe())[0].groups.some(g => g.fill === color && g.rects.every(r => r.height === 2)));
  }
  await command({ type: 'annotationRemove', annotationId: 'palette' });
  assert.equal((await annotationProbe())[0].groups.length, 3);
  checks.push('All five annotation palette colors update actual underline SVG and annotationRemove clears it');
  const groupCount = () => annotationProbe().then(contents => contents.reduce((count, content) => count + content.groups.length, 0));
  const hundred = Array.from({ length: 100 }, (_, index) => makeAnnotation('bulk-' + index));
  assert.equal(await command({ type: 'annotations', items: hundred, reset: true, final: false }), 'accepted');
  assert.equal(await groupCount(), 3, 'Non-final reset does not replace visible annotations');
  assert.equal(await command({ type: 'annotations', items: [makeAnnotation('poison'), makeAnnotation('bad', selectedRange, { color: '#123456' })], reset: false, final: true }), 'invalid');
  assert.equal(await command({ type: 'annotations', items: [makeAnnotation('bulk-100')], reset: false, final: true }), 'accepted');
  assert.equal(await groupCount(), 101, 'Final commits 100+1 items without retaining the invalid batch prefix');
  assert.equal(await command({ type: 'annotations', items: [...hundred, makeAnnotation('excess')], reset: true, final: true }), 'invalid');
  assert.equal(await groupCount(), 101, '101-item reset cannot erase the visible collection');
  assert.equal(await command({ type: 'annotations', items: [makeAnnotation('staged')], reset: true, final: false }), 'accepted');
  assert.equal(await command({ type: 'annotations', items: [makeAnnotation('invalid-reset'), null], reset: true, final: false }), 'invalid');
  assert.equal(await command({ type: 'annotations', items: [], reset: false, final: true }), 'accepted');
  assert.equal(await groupCount(), 1, 'Invalid reset cannot replace the previous valid staging set');
  assert.equal(await command({ type: 'annotations', items: savedAnnotations, reset: true, final: true }), 'accepted');
  for (const bad of [null, makeAnnotation('wrong-owner', selectedRange, { bookId: 'wrong-book' }), makeAnnotation('not-cfi', selectedRange, { location: 'epubcfi(/6/2' }), makeAnnotation('bad-time', selectedRange, { createdAt: -1 })]) {
    assert.equal(await command({ type: 'annotationSet', annotation: bad }), 'invalid');
    assert.equal(await groupCount(), 3);
  }
  for (const type of ['annotations', 'annotationSet', 'annotationRemove', 'clearSelection']) {
    const mutation = { type, items: [], reset: true, final: true, annotation: makeAnnotation('stale'), annotationId: 'selection-highlight' };
    assert.equal(await command({ ...mutation, sessionId: 'old-session' }), 'stale');
    assert.equal(await command({ ...mutation, bookId: 'wrong-book' }), 'stale');
  }
  assert.equal(await groupCount(), 3);
  checks.push('Actual annotations honor atomic reset/final batches of at most 100 and reject malformed or stale input without pollution');
  // Use a deterministic injected anchor failure, while all healthy ranges still
  // resolve via the actual foliate view and render real SVG geometry.
  await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const original=v.resolveNavigation.bind(v);v.resolveNavigation=t=>t==='epubcfi(/6/2!/4/2,/1:777,/1:778)'?{index:0,anchor(){throw new Error('Imported CFI no longer exists')}}:original(t);})()`);
  assert.equal(await command({ type: 'annotations', reset: true, final: true, items: [makeAnnotation('broken-anchor', selectedRange, { location: 'epubcfi(/6/2!/4/2,/1:777,/1:778)' }), ...savedAnnotations] }), 'accepted');
  assert.equal(await groupCount(), 3, 'Broken imported anchor cannot stop later healthy real overlays');
  checks.push('A failing imported CFI anchor is isolated while later annotations still render and reading remains usable');
  // Keep the saved collection for chapter/overlay reconstruction and reopen below.
  assert.equal(await command({ type: 'annotations', reset: true, final: true, items: savedAnnotations }), 'accepted');
  diagnostics.annotationCount = await groupCount();
  assert.equal(await evaluate(`document.getElementById('local-image').complete && document.getElementById('local-image').naturalWidth`, context), 1);
  assert.equal(await evaluate(`document.fonts.ready.then(()=>document.fonts.check('20px "Fixture Lora"'))`, context), true);
  assert.ok((await evaluate(`Array.from(document.fonts).map(f=>({family:f.family,status:f.status}))`, context)).some(f => f.family.includes('Fixture Lora') && f.status === 'loaded'));
  checks.push('Packaged image and embedded WOFF2 font loaded');
  const imageChecks = await evaluate(`(async()=>{
    const ids=['local-image','fragment-image','encoded-image','jpeg-image','svg-image','svg-xlink-image'];
    const images=await Promise.all(ids.map(async id=>{
      const image=document.getElementById(id);
      if(!image.complete) await new Promise(resolve=>{image.addEventListener('load',resolve,{once:true});image.addEventListener('error',resolve,{once:true});});
      const canvas=document.createElement('canvas');canvas.width=2;canvas.height=2;
      const ctx=canvas.getContext('2d');
      if(image.naturalWidth) ctx.drawImage(image,0,0,2,2);
      const rgba=Array.from(ctx.getImageData(0,0,2,2).data);
      const alpha=rgba.filter((_,index)=>index%4===3);
      return {id,src:image.getAttribute('src'),width:image.naturalWidth,height:image.naturalHeight,rgba,alpha};
    }));
    return {images,svg2:document.getElementById('svg2-inline').getAttribute('href')};
  })()`, context);
  for (const image of imageChecks.images) {
    assert.ok(image.src.startsWith('blob:' + origin + '/'), 'Image resource stays on its Blob URL: ' + image.id);
    assert.ok(image.width > 0 && image.height > 0, 'Actual browser decoded image: ' + image.id);
    assert.ok(image.alpha.some(value => value > 0), 'Actual image contains rendered pixels: ' + image.id);
  }
  assert.ok(imageChecks.svg2.startsWith('data:image/png;base64,'), 'SVG2 image[href] embeds only its packaged raster bytes');
  diagnostics.images = imageChecks;
  const rasterPixels = imageChecks.images.find(image => image.id === 'encoded-image').rgba;
  assert.deepEqual(imageChecks.images.find(image => image.id === 'svg-image').rgba, rasterPixels,
    'Standalone SVG must paint the nested PNG exactly, not a nontransparent broken-image icon');
  assert.deepEqual(imageChecks.images.find(image => image.id === 'svg-xlink-image').rgba, rasterPixels,
    'Standalone SVG xlink:href must paint the nested PNG exactly');
  checks.push('PNG/JPEG/SVG decode with fragments and Chinese, space and percent-encoded resource paths; SVG2 href embeds packaged raster bytes');
  checks.push('Standalone SVG href and xlink:href paint the exact nested PNG RGBA pixels, excluding blank images and broken-image icons');
  const previewLocation = JSON.parse(await command({ type: 'snapshot' })).location;
  await evaluate(`getSelection().removeAllRanges();document.getElementById('jpeg-image').click()`, context);
  await wait(`document.getElementById('image-preview').open && document.getElementById('preview-image').naturalWidth===2`);
  assert.deepEqual(await evaluate(`__events.filter(e=>e.type==='imagePreview').at(-1)`),
    { version: 1, type: 'imagePreview', bookId: 'epub-test', sessionId: activeSession, open: true });
  const previewWidth = await evaluate(`parseFloat(document.getElementById('preview-image').style.width)`);
  await evaluate(`document.getElementById('image-zoom-in').click()`);
  assert.ok(await evaluate(`parseFloat(document.getElementById('preview-image').style.width)` ) > previewWidth);
  await evaluate(`document.getElementById('image-zoom-reset').click()`);
  assert.equal(await evaluate(`parseFloat(document.getElementById('preview-image').style.width)`), previewWidth);
  await evaluate(`document.getElementById('image-close').click()`);
  assert.equal(await evaluate(`document.getElementById('image-preview').open`), false);
  assert.equal(await evaluate(`document.getElementById('preview-image').getAttribute('src')`), null);
  await evaluate(`getSelection().removeAllRanges();document.getElementById('svg2-inline').dispatchEvent(new MouseEvent('click',{bubbles:true}))`, context);
  await wait(`document.getElementById('image-preview').open && document.getElementById('preview-image').naturalWidth===2`);
  const previewPixels = await evaluate(`(()=>{const c=document.createElement('canvas');c.width=2;c.height=2;const ctx=c.getContext('2d');ctx.drawImage(document.getElementById('preview-image'),0,0,2,2);return Array.from(ctx.getImageData(0,0,2,2).data)})()`);
  assert.deepEqual(previewPixels, rasterPixels, 'Inline SVG preview paints its nested PNG exactly');
  assert.equal(await command({ type: 'closeImagePreview', sessionId: 'old-session' }), 'stale');
  assert.equal(await command({ type: 'closeImagePreview', bookId: 'wrong-book' }), 'stale');
  assert.equal(await evaluate(`document.getElementById('image-preview').open`), true);
  assert.equal(await command({ type: 'closeImagePreview', bookId: 'epub-test' }), 'accepted');
  assert.equal(await evaluate(`document.getElementById('image-preview').open`), false);
  assert.equal(await evaluate(`document.getElementById('preview-image').getAttribute('src')`), null);
  assert.equal(await command({ type: 'closeImagePreview' }), 'accepted');
  assert.deepEqual(await evaluate(`__events.filter(e=>e.type==='imagePreview').map(e=>e.open)`), [true, false, true, false]);
  assert.equal(JSON.parse(await command({ type: 'snapshot' })).location, previewLocation, 'Preview operations preserve the reading CFI');
  diagnostics.imagePreview = { pixels: previewPixels, events: await evaluate(`__events.filter(e=>e.type==='imagePreview')`), locationPreserved: true };
  checks.push('Clicking raster and inline SVG opens a local preview; zoom/reset/close work without leaving the reading location');
  checks.push('Native closeImagePreview rejects stale sessions and wrong books, closes synchronously, and emits scoped imagePreview open/close events once');
  assert.equal(await evaluate(`document.querySelectorAll('script,[onerror],iframe').length`, context), 0);
  assert.equal(await evaluate(`window.__compromised === true`), false);
  assert.equal((await evaluate(`__events.filter(e=>e.type==='error')`)).length, 0);
  checks.push('Publication script/event handlers removed and not executed');
  await evaluate(`document.getElementById('noteref').click()`, context);
  await wait(`__events.some(e=>e.type==='footnote')`);
  assert.equal(await evaluate(`document.getElementById('note-content').textContent`), 'Offline footnote content.');
  await evaluate(`document.getElementById('note-close').click()`);
  checks.push('Cross-chapter footnote opens safe text popup');
  await evaluate(`document.getElementById('outside').click()`, context);
  await wait(`__events.some(e=>e.type==='externalBlocked')`);
  checks.push('External link blocked without navigation');
  const beforeAnnotationPage = JSON.parse(await command({ type: 'snapshot' })).location;
  await command({ type: 'next' });
  await command({ type: 'snapshot', requestId: 'annotation-page-turn' });
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='annotation-page-turn')`);
  assert.notEqual((await evaluate(`__events.find(e=>e.type==='snapshot'&&e.requestId==='annotation-page-turn')`)).location, beforeAnnotationPage);
  assert.equal(await groupCount(), 3, 'A real page turn retains annotation overlays');
  await evaluate(`window.__annotationFirstDoc=document.getElementById('reader').firstChild.renderer.getContents()[0].doc`);
  await command({ type: 'go', target: epubToc[1].href });
  await command({ type: 'snapshot', requestId: 'annotation-chapter-two' });
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='annotation-chapter-two'&&e.bookId==='epub-test'&&e.sessionId===${JSON.stringify(activeSession)}&&e.index===1)`);
  await wait(`(()=>{const c=document.getElementById('reader').firstChild.renderer.getContents()[0];return c?.index===1&&c.overlayer&&c.doc.getElementById('anchor')?.textContent==='Chapter Two'})()`);
  diagnostics.annotationChapterTwo = await annotationProbe();
  diagnostics.annotationChapterTwoSVG = await evaluate(`document.getElementById('reader').firstChild.renderer.getContents().map(c=>({index:c.index,svg:c.overlayer?.element.outerHTML}))`);
  assert.equal(await groupCount(), 0, 'Annotations for chapter one are absent in chapter two');
  await command({ type: 'go', target: selectedRange.location });
  await wait(`(()=>{const c=document.getElementById('reader').firstChild.renderer.getContents()[0];return c?.index===0&&c.doc!==__annotationFirstDoc&&c.overlayer?.element.children.length===3})()`);
  context = await getFrameContext();
  assert.equal(await groupCount(), 3, 'Returning to a re-created chapter rebuilds all saved annotation SVG');
  checks.push('Real page turns retain overlays; leaving and returning to a chapter recreates its document and restores annotations');
  const typographyTarget = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents()[0];const r=c.doc.createRange();r.setStart(c.doc.getElementById('p-40').firstChild,20);r.collapse(true);return v.getCFI(0,r)})()`);
  await command({ type: 'go', target: typographyTarget });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.location.includes('[p-')`);
  await evaluate(`window.__typographyHistoryChanges=0;document.getElementById('reader').firstChild.history.addEventListener('index-change',()=>__typographyHistoryChanges++)`);
  const typographyLocationBefore = await currentLocation();
  const typographyAnchorProbe = async location => evaluate(`(()=>{
    const v=document.getElementById('reader').firstChild;
    const resolved=v.resolveNavigation(${JSON.stringify(location)});
    const content=v.renderer.getContents().find(c=>c.index===resolved.index);
    const target=resolved.anchor(content.doc);target.collapse(true);
    const visible=v.lastLocation.range;
    return {location:v.lastLocation.cfi,section:content.index,
      anchorVisible:visible.isPointInRange(target.startContainer,target.startOffset),
      anchorText:target.startContainer.textContent.slice(0,80),anchorOffset:target.startOffset,
      historyChanges:__typographyHistoryChanges};
  })()`);
  const customTypography = {
    useBookStyles: false, paragraphSpacing: 1.4, letterSpacing: 1.5, wordSpacing: 2.5,
    fontWeight: 600, headingScale: 1, indent: 1, textAlign: 'left', sideMargin: 11,
    topMargin: 32, bottomMargin: 48, maxColumnCount: 2, columnThreshold: 600,
    writingMode: 'auto', fontFamily: 'serif',
  };
  await command({ type: 'settings', settings: {
    fontSize: 24, lineHeight: 1.7, theme: 'paper', flow: 'paginated', typography: customTypography,
  } });
  await new Promise(resolve => setTimeout(resolve, 350));
  context = await getFrameContext();
  const customTypographyStyle = await evaluate(`(()=>{
    const paragraph=document.getElementById('search-target');
    const heading=document.querySelector('h1');
    const body=getComputedStyle(document.body);
    const p=getComputedStyle(paragraph);
    const h=getComputedStyle(heading);
    return {fontSize:body.fontSize,lineHeight:body.lineHeight,fontFamily:body.fontFamily,
      letterSpacing:getComputedStyle(document.documentElement).letterSpacing,
      wordSpacing:getComputedStyle(document.documentElement).wordSpacing,fontWeight:p.fontWeight,
      textIndent:p.textIndent,textAlign:p.textAlign,paragraphMargin:p.marginTop,
      headingSize:h.fontSize,headingLineHeight:h.lineHeight,writingMode:body.writingMode,
      imageMaxHeight:getComputedStyle(document.getElementById('large-picture')).maxHeight,
      imageHeight:document.getElementById('large-picture').getBoundingClientRect().height,
      documentHeight:document.documentElement.clientHeight};
  })()`, context);
  assert.equal(customTypographyStyle.fontSize, '24px');
  assert.ok(Math.abs(parseFloat(customTypographyStyle.lineHeight) - 40.8) < 0.01);
  assert.equal(customTypographyStyle.letterSpacing, '1.5px');
  assert.equal(customTypographyStyle.wordSpacing, '2.5px');
  assert.equal(customTypographyStyle.fontWeight, '600');
  assert.equal(customTypographyStyle.textIndent, '24px');
  assert.equal(customTypographyStyle.textAlign, 'left');
  assert.ok(Math.abs(parseFloat(customTypographyStyle.paragraphMargin) - 16.8) < 0.2, 'Paragraph spacing is divided equally between its block margins');
  assert.equal(customTypographyStyle.fontFamily, 'serif');
  assert.equal(customTypographyStyle.headingSize, '48px', 'Scale 1 overrides a fixed author h1 size with the base heading size');
  assert.ok(Math.abs(parseFloat(customTypographyStyle.headingLineHeight) - 81.6) < 0.01);
  assert.ok(Math.abs(parseFloat(customTypographyStyle.imageMaxHeight) - customTypographyStyle.documentHeight) < 1,
    'Image height uses the full text viewport after the outer grid reserves asymmetric margins');
  assert.ok(Math.abs(customTypographyStyle.imageHeight - customTypographyStyle.documentHeight) < 1);
  const customTypographyAttributes = await evaluate(`(()=>{
    const renderer=document.getElementById('reader').firstChild.renderer;
    return ['margin','top-margin','bottom-margin','gap','max-inline-size','max-column-count']
      .map(name=>[name,renderer.getAttribute(name)]);
  })()`);
  assert.deepEqual(customTypographyAttributes, [['margin','48px'],['top-margin','32px'],['bottom-margin','48px'],
    ['gap','11%'],['max-inline-size','600px'],['max-column-count','2']]);
  const customTypographyAnchor = await typographyAnchorProbe(typographyLocationBefore);
  diagnostics.typography = { typographyTarget, typographyLocationBefore, customTypographyStyle,
    customTypographyAttributes, customTypographyAnchor };
  assert.equal(customTypographyAnchor.anchorVisible, true, 'Custom style reflow keeps the previous reading anchor on the visible page');
  assert.equal(customTypographyAnchor.historyChanges, 0, 'Custom style reflow adds no navigation history entry');
  assert.equal(await groupCount(), 3, 'Custom typography retains actual annotation overlays');

  const verticalLocationBefore = await currentLocation();
  const bookStylesTypography = { ...customTypography, useBookStyles: true, fontSize: 32,
    headingScale: 1.5, writingMode: 'vertical-rl', fontFamily: 'system' };
  await command({ type: 'settings', settings: {
    fontSize: 32, lineHeight: 2.2, theme: 'paper', flow: 'paginated', typography: bookStylesTypography,
  } });
  await new Promise(resolve => setTimeout(resolve, 350));
  context = await getFrameContext();
  const verticalTypographyStyle = await evaluate(`(()=>{
    const heading=getComputedStyle(document.querySelector('h1'));
    const body=getComputedStyle(document.body);
    return {fontSize:body.fontSize,lineHeight:body.lineHeight,fontFamily:body.fontFamily,
      headingSize:heading.fontSize,headingLineHeight:heading.lineHeight,writingMode:body.writingMode};
  })()`, context);
  assert.equal(verticalTypographyStyle.writingMode, 'vertical-rl');
  assert.equal(verticalTypographyStyle.fontFamily, 'system-ui');
  assert.equal(verticalTypographyStyle.headingSize, '31px', 'Book-style mode restores the fixed publication heading size');
  assert.ok(Math.abs(parseFloat(verticalTypographyStyle.headingLineHeight) - 34.1) < 0.02);
  assert.notEqual(verticalTypographyStyle.fontSize, '32px', 'Book-style mode leaves the publication font size in control');
  const verticalAttributes = await evaluate(`(()=>{
    const renderer=document.getElementById('reader').firstChild.renderer;
    const doc=renderer.getContents()[0].doc;
    return {direction:renderer.getAttribute('dir'),scrollProp:renderer.scrollProp,sideProp:renderer.sideProp,
      top:renderer.getAttribute('top-margin'),bottom:renderer.getAttribute('bottom-margin'),
      imageMaxWidth:getComputedStyle(doc.getElementById('large-picture')).maxWidth,
      documentWidth:doc.documentElement.clientWidth};
  })()`);
  assert.equal(verticalAttributes.direction, 'ltr', 'LTR text retains top-to-bottom inline progression in vertical pagination');
  assert.equal(verticalAttributes.scrollProp, 'scrollTop', 'Changing writing mode updates the actual pagination axis');
  assert.equal(verticalAttributes.sideProp, 'height');
  assert.ok(Math.abs(parseFloat(verticalAttributes.imageMaxWidth) - verticalAttributes.documentWidth) < 1,
    'Vertical images use the full block-axis viewport without deducting margins twice');
  assert.equal(verticalAttributes.top, '32px'); assert.equal(verticalAttributes.bottom, '48px');
  const verticalTypographyAnchor = await typographyAnchorProbe(verticalLocationBefore);
  Object.assign(diagnostics.typography, { verticalLocationBefore, verticalTypographyStyle,
    verticalAttributes, verticalTypographyAnchor });
  assert.equal(verticalTypographyAnchor.anchorVisible, true, 'Direction change keeps the previous reading anchor on the visible page');
  assert.equal(verticalTypographyAnchor.historyChanges, 0, 'Direction change adds no navigation history entry');
  assert.equal(await groupCount(), 3, 'Direction change retains annotation overlays');
  Object.assign(diagnostics.typography, { annotationCountAfterCustom: 3, annotationCountAfterVertical: 3 });
  checks.push('Real EPUB computed typography, scale-1 heading override, book-style preservation, vertical direction, margins, annotations and visible CFI anchor restoration without history entries');

  const imageLayoutProbe = async () => evaluate(`(()=>{
    const renderer=document.getElementById('reader').firstChild.renderer;
    const doc=renderer.getContents()[0].doc;
    const image=doc.getElementById('large-picture');
    const style=getComputedStyle(image);
    const rect=image.getBoundingClientRect();
    const frame=doc.defaultView.frameElement;
    const viewport=frame.parentElement.parentElement.getBoundingClientRect();
    const outer=renderer.getBoundingClientRect();
    return {maxWidth:style.maxWidth,maxHeight:style.maxHeight,imageWidth:rect.width,imageHeight:rect.height,
      viewportWidth:viewport.width,viewportHeight:viewport.height,
      top:viewport.top-outer.top,bottom:outer.bottom-viewport.bottom,
      columnWidth:parseFloat(getComputedStyle(doc.documentElement).columnWidth),
      columnGap:parseFloat(getComputedStyle(doc.documentElement).columnGap),
      scrolled:renderer.scrolled,scrollProp:renderer.scrollProp,viewSize:renderer.viewSize,size:renderer.size};
  })()`);
  diagnostics.typography.imageLayouts = [];
  for (const [label,width,height,columns,maxColumnCount] of [
    ['landscape',1280,800,2,0],['portrait',430,900,1,0],['portrait-manual-two',430,900,2,2],
  ]) {
    await cdp('Emulation.setDeviceMetricsOverride', { width,height,deviceScaleFactor:1,mobile:false });
    await command({ type:'settings', settings:{ fontSize:24,lineHeight:1.7,theme:'paper',flow:'paginated',
      typography:{...customTypography,topMargin:24,bottomMargin:72,writingMode:'horizontal-tb',maxColumnCount} } });
    await new Promise(resolve => setTimeout(resolve,250));
    const layout=await imageLayoutProbe();
    diagnostics.typography.imageLayouts.push({label,...layout});
    assert.ok(Math.abs(layout.top-24)<1 && Math.abs(layout.bottom-72)<1, 'Asymmetric margins occupy their own outer grid tracks: '+label);
    assert.ok(Math.abs(parseFloat(layout.maxHeight)-layout.viewportHeight)<1, 'Image maximum uses the already inset viewport: '+label);
    assert.ok(layout.imageHeight<=layout.viewportHeight+1 && layout.imageHeight>0);
    assert.ok(Math.abs(columns*(layout.columnWidth+layout.columnGap)-layout.viewportWidth)<3, 'Actual column geometry matches responsive count: '+label);
    const screenshot=await cdp('Page.captureScreenshot',{format:'png'});
    await writeFile(path.join(output,'typography-'+label+'.png'),Buffer.from(screenshot.data,'base64'));
  }
  for (const vertical of [false,true]) {
    await command({ type:'settings', settings:{ fontSize:24,lineHeight:1.7,theme:'paper',flow:'scrolled',
      typography:{...customTypography,topMargin:24,bottomMargin:72,writingMode:vertical?'vertical-rl':'horizontal-tb'} } });
    await new Promise(resolve => setTimeout(resolve,200));
    await evaluate(`(()=>{const doc=document.getElementById('reader').firstChild.renderer.getContents()[0].doc;const img=doc.getElementById('large-picture');img.setAttribute('width',${vertical?2400:1200});img.setAttribute('height',${vertical?800:2400})})()`);
    await new Promise(resolve => setTimeout(resolve,200));
    const layout=await imageLayoutProbe();
    diagnostics.typography.imageLayouts.push({label:vertical?'vertical-scrolled':'horizontal-scrolled',...layout});
    assert.equal(layout.scrolled,true);
    assert.equal(vertical?layout.maxWidth:layout.maxHeight,vertical?'100%':'none','Scrolled flow restores CSS limits instead of retaining the previous pixel page maximum');
    assert.ok((vertical?layout.imageWidth:layout.imageHeight)>layout.size,'A large image can extend along the scroll axis');
    assert.ok(layout.viewSize>layout.size,'The large image contributes real scrollable content');
    assert.equal(await groupCount(),3,'Flow and direction changes retain annotations');
  }
  await evaluate(`(()=>{const img=document.getElementById('reader').firstChild.renderer.getContents()[0].doc.getElementById('large-picture');img.setAttribute('width',1200);img.setAttribute('height',800)})()`);
  await cdp('Emulation.clearDeviceMetricsOverride');
  checks.push('Automatic landscape/portrait use two/one columns; manual two remains two in portrait, with actual 24/72px margins; images fill the inset page and regain their scroll-axis size in horizontal/vertical scrolling');

  const cssBase = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
  const customCssText = String.raw`
    p { color: rgb(121, 42, 91) !important; letter-spacing: 2px !important; }
    #note-close { color: rgb(255, 0, 0) !important; }
    #search-target::after { content: "</style><script>parent.__customCssOwned=true</script>"; }
    @import "https://blocked.invalid/custom-import.css";
    @\69mport "blob:custom-import";
    p { background-image: image-set("https://blocked.invalid/custom-image" 1x, url("data:image/png;base64,AA==") 2x); }
    p { mask-image: u\72l("https://blocked.invalid/custom-mask"); --resource: url(blob:custom-asset); }
  `;
  const cssSettings = { ...cssBase, customCss: { enabled: true, text: customCssText } };
  const cssLocationBefore = await currentLocation();
  const cssHistoryBefore = await evaluate(`__typographyHistoryChanges`);
  const hostButtonColor = await evaluate(`getComputedStyle(document.getElementById('note-close')).color`);
  const cssProbe = () => evaluate(`(()=>{const c=document.getElementById('reader').firstChild.renderer.getContents()[0];const p=c.doc.querySelector('p');const s=c.doc.defaultView.getComputedStyle(p);return {index:c.index,color:s.color,letterSpacing:s.letterSpacing,background:s.backgroundImage,mask:s.maskImage,scripts:c.doc.querySelectorAll('script').length,raw:Array.from(c.doc.querySelectorAll('style')).map(s=>s.textContent).join('\\n')}})()`);
  await command({ type: 'settings', settings: cssSettings });
  await command({ type: 'snapshot', requestId: 'custom-css-applied' });
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='custom-css-applied')`);
  const cssApplied = await cssProbe();
  assert.equal(cssApplied.color, 'rgb(121, 42, 91)');
  assert.equal(cssApplied.letterSpacing, '2px');
  assert.equal(cssApplied.background, 'none'); assert.equal(cssApplied.mask, 'none');
  assert.equal(cssApplied.scripts, 0);
  assert.ok(!cssApplied.raw.includes('blocked.invalid/custom-') && !cssApplied.raw.includes('blob:custom-') && !cssApplied.raw.includes('data:image/png;base64,AA=='));
  assert.equal(await evaluate(`window.__customCssOwned===true`), false);
  assert.equal(await evaluate(`getComputedStyle(document.getElementById('note-close')).color`), hostButtonColor);
  const cssAnchor = await typographyAnchorProbe(cssLocationBefore);
  assert.equal(cssAnchor.anchorVisible, true, 'Custom CSS reflow retains the old visible CFI start anchor');
  assert.equal(cssAnchor.historyChanges, cssHistoryBefore, 'Custom CSS reflow does not add navigation history');
  assert.equal(await groupCount(), 3, 'Custom CSS retains actual saved annotation overlays');
  checks.push('Custom CSS applies after built-in styles inside publication only; escaped URLs/imports/data resources are removed and HTML-looking strings cannot execute');
  checks.push('Custom CSS reflow preserves the visible CFI start anchor, navigation history and actual annotation overlays');
  await command({ type: 'go', target: epubToc[1].href });
  await command({ type: 'snapshot', requestId: 'custom-css-chapter-two' });
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='custom-css-chapter-two'&&e.sessionId===${JSON.stringify(activeSession)}&&e.index===1)`);
  await wait(`(()=>{const c=document.getElementById('reader').firstChild.renderer.getContents()[0];return c?.index===1&&c.doc.getElementById('anchor')?.textContent==='Chapter Two'&&!!c.doc.querySelector('p')})()`);
  assert.equal((await cssProbe()).color, 'rgb(121, 42, 91)', 'New chapter receives the same custom styles');
  const cssOldSession = activeSession;
  await command({ type: 'close' });
  await sendEPUB(cssLocationBefore, epub, cssSettings);
  await wait(`__events.some(e=>e.type==='opened'&&e.sessionId===${JSON.stringify(activeSession)})`);
  await command({ type: 'annotations', reset: true, final: true, items: savedAnnotations });
  assert.equal((await cssProbe()).color, 'rgb(121, 42, 91)', 'Persisted caller settings apply when reopening');
  assert.equal(await command({ type: 'settings', sessionId: cssOldSession, settings: cssBase }), 'stale');
  assert.equal((await cssProbe()).color, 'rgb(121, 42, 91)', 'Stale session cannot remove current CSS');
  await command({ type: 'settings', settings: { ...cssBase, customCss: { enabled: false, text: customCssText } } });
  await command({ type: 'snapshot', requestId: 'custom-css-disabled' });
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='custom-css-disabled')`);
  assert.notEqual((await cssProbe()).color, 'rgb(121, 42, 91)', 'Disabled CSS is absent while its text remains supplied');
  await command({ type: 'settings', settings: cssSettings });
  await command({ type: 'settings', settings: cssBase });
  await command({ type: 'snapshot', requestId: 'custom-css-old-client' });
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='custom-css-old-client')`);
  assert.notEqual((await cssProbe()).color, 'rgb(121, 42, 91)', 'Old four-field clients clear previous custom CSS');
  assert.equal(await groupCount(), 3);
  context = await getFrameContext();
  diagnostics.customCss = { applied: { ...cssApplied, raw: undefined }, anchor: cssAnchor, oldSession: cssOldSession, reopenedSession: activeSession, hostButtonColor, externalRequests: externalRequests.length };
  checks.push('Custom CSS follows new chapters and caller-persisted reopen settings; stale sessions are ignored, disabling and old four-field settings remove active styles');

  await command({ type: 'settings', settings: { fontSize: 28, lineHeight: 2.2, theme: 'dark', flow: 'scrolled' } });
  await new Promise(resolve => setTimeout(resolve, 250));
  const styles = await evaluate(`({font:getComputedStyle(document.body).fontSize,line:getComputedStyle(document.body).lineHeight,bg:getComputedStyle(document.body).backgroundColor})`, context);
  assert.equal(styles.font, '28px'); assert.equal(styles.bg, 'rgb(28, 36, 32)'); assert.ok(parseFloat(styles.line) > 60);
  checks.push('Font size, line height, dark theme and scroll layout applied');
  assert.equal(await groupCount(), 3);
  const layoutAnnotation = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents()[0];const r=v.resolveNavigation(${JSON.stringify(lineRange.location)}).anchor(c.doc).getClientRects()[0];const g=Array.from(c.overlayer.element.children).find(g=>g.getAttribute('fill')==='#66CCFF');const rect=g?.firstElementChild;return {expected:{x:r.left,y:r.bottom-2,width:r.width,height:2},actual:rect&&Object.fromEntries(['x','y','width','height'].map(k=>[k,+rect.getAttribute(k)]))}})()`);
  for (const key of ['x', 'y', 'width', 'height']) assert.ok(Math.abs(layoutAnnotation.actual[key] - layoutAnnotation.expected[key]) < 0.1, 'Overlay geometry follows changed layout: ' + key);
  diagnostics.annotationLayout = layoutAnnotation;
  checks.push('Changing font size and reading flow redraws underline against the current real Range geometry');
  await command({ type: 'go', target: epubToc[1].href });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===1`);
  await command({ type: 'next' });
  await new Promise(resolve => setTimeout(resolve, 300));
  const saved = await evaluate(`__events.filter(e=>e.type==='relocate').at(-1)`);
  assert.ok(saved.location.startsWith('epubcfi('));
  assert.equal(saved.sessionId, activeSession);
  assert.equal(JSON.parse(await command({ type: 'snapshot', requestId: 'persist-epub' })).location, saved.location);
  await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId==='persist-epub')`);
  const confirmed = await evaluate(`__events.find(e=>e.type==='snapshot'&&e.requestId==='persist-epub')`);
  assert.equal(confirmed.sessionId, activeSession); assert.equal(confirmed.location, saved.location);
  checks.push('Session-scoped navigation snapshot acknowledged after the command queue');
  await evaluate(`window.__oldAnnotationView=document.getElementById('reader').firstChild;window.__oldAnnotationDoc=__oldAnnotationView.renderer.getContents()[0].doc`);
  const annotationSession = activeSession;
  await command({ type: 'close' });
  await evaluate(`__events=[]`);
  await sendEPUB(saved.location);
  await wait(`__events.some(e=>e.type==='opened')`);
  assert.equal(await groupCount(), 0, 'Reopening does not inherit a prior session collection before native restore');
  assert.equal(await command({ type: 'annotations', reset: true, final: true, items: savedAnnotations, sessionId: annotationSession }), 'stale');
  assert.equal(await command({ type: 'annotations', reset: true, final: true, items: savedAnnotations }), 'accepted');
  assert.equal(await groupCount(), 0, 'Restored chapter-one notes do not draw on reopened chapter two');
  await evaluate(`__oldAnnotationView.dispatchEvent(new CustomEvent('show-annotation',{detail:{value:'selection-highlight'}}));__oldAnnotationView.dispatchEvent(new CustomEvent('create-overlay',{detail:{index:0}}));__oldAnnotationDoc.dispatchEvent(new Event('selectionchange'))`);
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(await evaluate(`__events.filter(e=>e.type==='annotationTapped'||e.type==='selection'&&e.selectionId).length`), 0, 'Detached old view cannot emit annotation or nonempty selection events');
  const restored = await evaluate(`__events.filter(e=>e.type==='relocate').at(-1)`);
  assert.equal(restored.index, 1);
  assert.ok(restored.fraction > 0.3 && restored.fraction < 1);
  checks.push('Directory jump, page/scroll advance and CFI reopen restoration');
  await command({ type: 'go', target: selectedRange.location });
  await wait(`(()=>{const c=document.getElementById('reader').firstChild.renderer.getContents()[0];return c?.index===0&&c.overlayer?.element.children.length===3})()`);
  const reopenTapCount = await evaluate(`__events.filter(e=>e.type==='annotationTapped').length`);
  await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents()[0];const r=v.resolveNavigation(${JSON.stringify(selectedRange.location)}).anchor(c.doc).getClientRects()[0];c.doc.getElementById('search-target').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2}));})()`);
  const reopenTapped = await wait(`__events.filter(e=>e.type==='annotationTapped').length>${reopenTapCount}&&__events.filter(e=>e.type==='annotationTapped').at(-1)`);
  assert.equal(reopenTapped.sessionId, activeSession); assert.notEqual(reopenTapped.sessionId, annotationSession);
  assert.equal(reopenTapped.annotationId, 'selection-highlight');
  assert.equal(await command({ type: 'annotations', items: [], reset: true, final: true }), 'accepted');
  assert.equal(await groupCount(), 0, 'Empty final reset clears restored annotations');
  diagnostics.annotationReopen = { restoredItems: savedAnnotations.length, oldSession: annotationSession, newSession: activeSession, tapped: reopenTapped, cleared: true };
  checks.push('Reopen restores native-supplied annotations only after opened, rejects old sessions/documents, and taps use the new owner');
  await command({ type: 'go', target: saved.location });
  await wait(`document.getElementById('reader').firstChild.renderer.getContents()[0]?.index===1`);
  await command({ type: 'search', requestId: 'epub-chunk-boundary', query: 'cross-boundary-search-token' });
  await wait(`__events.some(e=>e.type==='searchResults'&&e.requestId==='epub-chunk-boundary'&&e.done)`);
  const boundaryResults = await evaluate(`__events.filter(e=>e.type==='searchResults'&&e.requestId==='epub-chunk-boundary').flatMap(e=>e.results)`);
  assert.equal(boundaryResults.length, 1, 'Search spans a 16KiB scan chunk boundary in one real EPUB text node');
  await command({ type: 'go', target: boundaryResults[0].cfi });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===1`);
  const boundaryRange = await evaluate(`(()=>{let view=document.getElementById('reader').firstChild;let resolved=view.resolveNavigation(${JSON.stringify(boundaryResults[0].cfi)});let content=view.renderer.getContents().find(x=>x.index===resolved.index);return resolved.anchor(content.doc).toString()})()`);
  assert.equal(boundaryRange, 'cross-boundary-search-token');
  checks.push('Long EPUB text-node match crossing a search chunk boundary preserves exact CFI');
  const scanRules = await evaluate(`(async()=>{
    const {searchDocument}=await import('./search.js');
    const scan=async(html,query,budget=50000)=>{
      const doc=new DOMParser().parseFromString(html,'text/html');
      const stats={characters:0,limited:false};let matches=[];
      for await(const match of searchDocument(doc,query,{active:()=>true,stats,maxCharacters:budget})) matches.push(match.range.toString());
      return {matches,limited:stats.limited};
    };
    return {
      inline:await scan('<p>bridge <em>needle</em> result</p>','bridge needle'),
      block:await scan('<p>block-left</p><p>right-block</p>','leftright'),
      br:await scan('<p>block-left<br/>right-block</p>','leftright'),
      literal:await scan('<p>a.b aXb</p>','a.b'),
      unicode:await scan('<p>İ 😀😀</p>','😀'),
      overlap:await scan('<p>aaaa</p>','aaa'),
      budget:await scan('<p>'+ 'x'.repeat(1000)+'needle</p>','needle',500)
    };
  })()`);
  assert.deepEqual(scanRules.inline.matches, ['bridge needle']);
  assert.deepEqual(scanRules.block.matches, []);
  assert.deepEqual(scanRules.br.matches, []);
  assert.deepEqual(scanRules.literal.matches, ['a.b']);
  assert.deepEqual(scanRules.unicode.matches, ['😀', '😀']);
  assert.deepEqual(scanRules.overlap.matches, ['aaa', 'aaa']);
  assert.deepEqual(scanRules.budget, { matches: [], limited: true });
  checks.push('Actual DOM search distinguishes inline and block boundaries, escapes literal queries, preserves Unicode offsets, overlap and scan budget');
  await command({ type: 'close' });
  for (const [variant, markup] of [
    ['no-namespace', '<html><head></head><body><h1 id="anchor">Two</h1><table><tr><td>fallback-table-needle</td></tr></table></body></html>'],
    ['malformed-xhtml', '<html><head></head><body><h1 id="anchor">Two</h1><p>fallback-table-needle & unescaped</body></html>'],
  ]) {
    await evaluate('__events=[]');
    const alternate = zipSync({ ...files, 'OEBPS/ch2.xhtml': strToU8(markup) }, { level: 6 });
    await sendEPUB('', alternate);
    await wait(`__events.some(e=>e.type==='opened')`);
    await command({ type: 'search', requestId: variant, query: 'fallback-table-needle' });
    await wait(`__events.some(e=>e.type==='searchResults'&&e.requestId===${JSON.stringify(variant)}&&e.done)`);
    const results = await evaluate(`__events.filter(e=>e.type==='searchResults'&&e.requestId===${JSON.stringify(variant)}).flatMap(e=>e.results)`);
    assert.equal(results.length, 1, variant);
    await command({ type: 'go', target: results[0].cfi });
    await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===1`);
    const targetText = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const r=v.resolveNavigation(${JSON.stringify(results[0].cfi)});return r.anchor(v.renderer.getContents().find(c=>c.index===1).doc).toString()})()`);
    assert.equal(targetText, 'fallback-table-needle', variant + ' search and renderer share the same DOM tree');
    await command({ type: 'close' });
  }
  checks.push('Unvisited no-namespace and malformed XHTML chapters share renderer HTML fallback and exact search CFI');
  await evaluate('__events=[]');
  const largeSection = zipSync({ ...files, 'OEBPS/ch2.xhtml': strToU8(xhtml('Large', '<p>' + 'x'.repeat(1024 * 1024 + 1) + '</p>')) }, { level: 6 });
  await sendEPUB('', largeSection);
  await wait(`__events.some(e=>e.type==='opened')`);
  await command({ type: 'search', requestId: 'source-budget', query: 'never-present' });
  const limited = await wait(`__events.find(e=>e.type==='searchResults'&&e.requestId==='source-budget'&&e.done)`);
  assert.equal(limited.truncated, true);
  assert.equal(limited.results.length, 0);
  assert.equal(limited.scanned, 1, 'oversized second section is rejected before decompression/DOM parsing');
  assert.match(limited.error, /跳过 1 个/);
  checks.push('EPUB search rejects an oversized unvisited section before decompression and reports partial scanning');
  await command({ type: 'close' });
  await evaluate('__events=[]');
  const oversizedFirst = zipSync({ ...files, 'OEBPS/ch1.xhtml': strToU8(xhtml('Large first chapter', '<p>' + 'x'.repeat(1024 * 1024 + 1) + '</p>')) }, { level: 6 });
  // Restore into the unchanged second section, leaving the oversized first
  // section unvisited by the renderer while search applies its own source limit.
  await sendEPUB(saved.location, oversizedFirst);
  await wait(`__events.some(e=>e.type==='opened')`);
  await command({ type: 'search', requestId: 'after-source-budget', query: 'cross-boundary-search-token' });
  await wait(`__events.some(e=>e.type==='searchResults'&&e.requestId==='after-source-budget'&&e.done)`);
  const afterBudgetBatches = await evaluate(`__events.filter(e=>e.type==='searchResults'&&e.requestId==='after-source-budget')`);
  const afterBudgetHits = afterBudgetBatches.flatMap(event => event.results);
  assert.equal(afterBudgetHits.length, 1, 'An oversized first section cannot hide a match in a later normal section');
  const afterBudgetTerminal = afterBudgetBatches.at(-1);
  assert.equal(afterBudgetTerminal.truncated, true);
  assert.equal(afterBudgetTerminal.scanned, 1);
  assert.equal(afterBudgetTerminal.total, 2);
  assert.match(afterBudgetTerminal.error, /跳过 1 个/);
  assert.ok(afterBudgetBatches.slice(0, -1).every(event => !event.done && event.error === undefined), 'Only the terminal batch explains partial coverage');
  await command({ type: 'go', target: afterBudgetHits[0].cfi });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===1`);
  const afterBudgetRange = await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const r=v.resolveNavigation(${JSON.stringify(afterBudgetHits[0].cfi)});return r.anchor(v.renderer.getContents().find(c=>c.index===1).doc).toString()})()`);
  assert.equal(afterBudgetRange, 'cross-boundary-search-token');
  assert.equal(await evaluate(`__events.filter(e=>e.type==='error').length`), 0);
  checks.push('EPUB search skips an oversized first chapter, finds a later chapter and resolves its exact CFI while reporting partial coverage');
  await command({ type: 'close' });
  const txtChapters = ['第一章\n' + '离线文本。<script>正文字符串不是脚本</script>\n'.repeat(180), '第二章\n' + '继续阅读并恢复。\n'.repeat(180)];
  await evaluate(`__events=[];__chapters=${JSON.stringify(txtChapters)}`);
  const manifest = { type: 'begin', format: 'txt', bookId: 'txt-test', title: '文本测试', chapters: [{ id: 'chapter-0', index: 0, title: '第一章', href: 'txt:0', charCount: 5000, size: 5000 }, { id: 'chapter-1', index: 1, title: '第二章', href: 'txt:1', charCount: 4000, size: 4000 }], settings: { fontSize: 20, lineHeight: 1.8, theme: 'sepia', flow: 'paginated' } };
  await command(manifest);
  await wait(`__events.some(e=>e.type==='opened')`);
  assert.deepEqual(await evaluate(`__events.filter(e=>e.type==='chapterRequest').map(e=>e.index)`), [0]);
  checks.push('TXT requests first chapter only and accepts chunked native reply');
  await command({ type: 'search', requestId: 'txt-literal-search', query: '<script>' });
  await wait(`__events.some(e=>e.type==='searchResults'&&e.requestId==='txt-literal-search'&&e.done)`);
  const txtSearch = await evaluate(`__events.filter(e=>e.type==='searchResults'&&e.requestId==='txt-literal-search')`);
  const txtHits = txtSearch.flatMap(event => event.results);
  assert.ok(txtHits.length > 0 && txtHits.length <= 200);
  assert.ok(txtHits.every(hit => hit.excerpt.includes('<script>正文字符串不是脚本</script>') && hit.cfi.startsWith('epubcfi(')));
  context = await getFrameContext();
  assert.equal(await evaluate(`document.body.textContent.includes('<script>正文字符串不是脚本</script>')`, context), true);
  assert.equal(await evaluate(`document.querySelectorAll('script').length`, context), 0, 'TXT search excerpts stay plain data; malicious-looking text is never inserted as markup');
  await command({ type: 'go', target: txtHits[0].cfi });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===0`);
  const txtSearchRange = await evaluate(`(()=>{let view=document.getElementById('reader').firstChild;let resolved=view.resolveNavigation(${JSON.stringify(txtHits[0].cfi)});let content=view.renderer.getContents().find(x=>x.index===resolved.index);return resolved.anchor(content.doc).toString()})()`);
  assert.equal(txtSearchRange, '<script>');
  checks.push('Real TXT search treats script-looking book text as inert text, returns a bounded CFI result and navigates to exact match');
  assert.equal(await evaluate(`document.querySelectorAll('script').length`, context), 0);
  assert.equal(await evaluate(`document.body.textContent.includes('<script>正文字符串不是脚本</script>')`, context), true);
  await command({ type: 'go', target: 'txt:1' });
  await wait(`__events.filter(e=>e.type==='relocate').at(-1)?.index===1`);
  const txtSaved = await evaluate(`__events.filter(e=>e.type==='relocate').at(-1)`);
  await command({ type: 'close' }); await evaluate(`__events=[]`);
  await command({ ...manifest, location: txtSaved.location });
  await wait(`__events.some(e=>e.type==='opened')`);
  assert.equal(await evaluate(`__events.filter(e=>e.type==='relocate').at(-1).index`), 1);
  assert.deepEqual(await evaluate(`__events.filter(e=>e.type==='chapterRequest').map(e=>e.index)`), [1]);
  checks.push('TXT directory jump, safe literal text and CFI restoration without whole-book load');
  await command({ type: 'close' }); await evaluate(`__events=[]`);
  const longManifest = { ...manifest, bookId: 'long-txt', chapters: Array.from({ length: 20000 }, (_, index) => ({ id: `chapter-${index}`, index, title: `第 ${index + 1} 章 离线阅读`, href: `txt:${index}`, charCount: 10, size: 10 })) };
  await command(longManifest);
  await wait(`__events.some(e=>e.type==='toc'&&e.final)`, 60000);
  const longDirectory = await evaluate(`({opened:__events.filter(e=>e.type==='opened').length,count:__events.filter(e=>e.type==='toc').reduce((n,e)=>n+e.toc.length,0),max:Math.max(...__events.map(e=>JSON.stringify(e).length)),last:__events.filter(e=>e.type==='toc').at(-1)})`);
  assert.equal(longDirectory.opened, 1); assert.equal(longDirectory.count, 20000);
  assert.ok(longDirectory.max < 1024 * 1024); assert.equal(longDirectory.last.total, 20000);
  checks.push('20,000-section TXT opens with bounded directory batches below native bridge limit');
  await command({ type: 'close' }); await evaluate(`__events=[]`);
  await command({ type: 'begin', format: 'epub', bookId: 'bad', size: 10 });
  await command({ type: 'chunk', data: Buffer.from('bad').toString('base64') });
  await command({ type: 'end' });
  await wait(`__events.some(e=>e.type==='error')`);
  checks.push('Truncated EPUB produces actionable error');

  // Exercise the effects against the real renderer and its publication iframe.
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  await sendEPUB('');
  await wait(`__events.some(e=>e.type==='opened'&&e.sessionId===${JSON.stringify(activeSession)})`);
  const effectBase = { fontSize:20,lineHeight:1.8,theme:'paper',flow:'paginated' };
  let effectDrainNumber=0;
  const effectsDrain=async()=>{
    const requestId='effects-drain-'+(++effectDrainNumber);
    await command({type:'snapshot',requestId});
    return wait(`__events.some(e=>e.type==='snapshot'&&e.requestId===${JSON.stringify(requestId)})`);
  };
  const effectFrameLeft=()=>evaluate(`document.getElementById('reader').firstChild.renderer.getContents()[0].doc.defaultView.frameElement.getBoundingClientRect().left`);
  await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;window.__effectAnimations=[];const animate=v.animate.bind(v);v.animate=(frames,options)=>{__effectAnimations.push({frames,options});return animate(frames,options)}})()`);
  assert.equal(await evaluate(`document.getElementById('reader').firstChild.renderer.hasAttribute('animated')`),true);
  const effectStartX=await effectFrameLeft();
  await command({type:'next'});
  await new Promise(resolve=>setTimeout(resolve,85));
  const effectMidX=await effectFrameLeft();
  await effectsDrain();
  const effectEndX=await effectFrameLeft();
  assert.ok(Math.abs(effectMidX-effectStartX)>2&&Math.abs(effectMidX-effectEndX)>2,'Real publication column occupies an intermediate position during animated paging');
  diagnostics.readerEffects={slide:{start:effectStartX,middle:effectMidX,end:effectEndX}};
  checks.push('Default slide animation moves the actual publication column through intermediate positions');

  const beforeEffectsLocation=JSON.parse(await command({type:'snapshot'})).location;
  const beforeEffectRelocates=await evaluate(`__events.filter(e=>e.type==='relocate').length`);
  await command({type:'settings',settings:{...effectBase,effects:{immersiveLight:true,lightIntensity:100,lightWarmth:100,pageAnimation:'slide'}}});
  await effectsDrain();
  assert.equal(await evaluate(`__events.filter(e=>e.type==='relocate').length`),beforeEffectRelocates,'Effect-only controls do not reflow or relocate the publication');
  assert.equal(JSON.parse(await command({type:'snapshot'})).location,beforeEffectsLocation);
  await wait(`Number(getComputedStyle(document.body,'::after').opacity)>.19`);
  const glow=await evaluate(`(()=>{const s=getComputedStyle(document.body,'::after');return {opacity:s.opacity,events:s.pointerEvents,color:getComputedStyle(document.documentElement).getPropertyValue('--light-color')}})()`);
  assert.ok(Number(glow.opacity)>.19);assert.equal(glow.events,'none');assert.equal(glow.color.trim(),'255, 201, 132');
  const lightShot=await cdp('Page.captureScreenshot',{format:'png'});
  await writeFile(path.join(output,'effects-warm-light.png'),Buffer.from(lightShot.data,'base64'));
  await command({type:'settings',settings:{...effectBase,effects:{immersiveLight:false,lightIntensity:100,lightWarmth:0,pageAnimation:'none'}}});
  await effectsDrain();
  await new Promise(resolve=>setTimeout(resolve,220));
  assert.equal(await evaluate(`getComputedStyle(document.body,'::after').opacity`),'0');
  assert.equal(await evaluate(`document.getElementById('reader').firstChild.renderer.hasAttribute('animated')`),false);
  diagnostics.readerEffects.glow=glow;
  checks.push('Light strength, warmth and disable controls change host paint without reflow, CFI movement or input capture');

  await command({type:'settings',settings:{...effectBase,effects:{immersiveLight:true,lightIntensity:35,lightWarmth:50,pageAnimation:'fade'}}});
  await effectsDrain();
  await command({type:'next'});
  await wait(`document.getElementById('reader').firstChild.getAnimations().length>0`);
  const fadeState=await evaluate(`(()=>{const v=document.getElementById('reader').firstChild;return {opacity:getComputedStyle(v).opacity,duration:v.getAnimations()[0].effect.getTiming().duration}})()`);
  await effectsDrain();
  const effectFadeTrace=await evaluate(`__effectAnimations.filter(x=>x.options.duration===90||x.options.duration===160).map(x=>x.options.duration)`);
  assert.deepEqual(effectFadeTrace.slice(-2),[90,160]);
  assert.equal(await evaluate(`getComputedStyle(document.getElementById('reader').firstChild).opacity`),'1');
  diagnostics.readerEffects.fade={state:fadeState,durations:effectFadeTrace};
  checks.push('Fade mode runs real outgoing and incoming animations and leaves the publication fully visible');

  await command({type:'settings',settings:{...effectBase,effects:{immersiveLight:true,lightIntensity:35,lightWarmth:50,pageAnimation:'slide'}}});
  await effectsDrain();
  await evaluate(`document.getElementById('reader').firstChild.renderer.goTo({index:0,anchor:()=>1})`);
  await command({type:'next'});
  await effectsDrain();
  assert.equal(await evaluate(`document.getElementById('reader').firstChild.renderer.getContents()[0].index`),1);
  assert.ok((await evaluate(`__effectAnimations`)).some(x=>x.options.duration===220&&x.frames[0].transform),'Cross-chapter turns animate the new publication after it has loaded');
  checks.push('Animated next-page navigation crosses an EPUB chapter and animates the loaded content');

  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await new Promise(resolve=>setTimeout(resolve,80));
  assert.equal(await evaluate(`document.getElementById('reader').firstChild.renderer.hasAttribute('animated')`),false);
  const beforeReducedCount=await evaluate(`__effectAnimations.length`);
  await command({type:'next'});await effectsDrain();
  assert.equal(await evaluate(`__effectAnimations.length`),beforeReducedCount);
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await new Promise(resolve=>setTimeout(resolve,60));
  await command({type:'settings',settings:{...effectBase,flow:'scrolled'}});await effectsDrain();
  assert.equal(await evaluate(`document.getElementById('reader').firstChild.renderer.hasAttribute('animated')`),false);
  checks.push('Reduced-motion preference and scrolled reading disable page transitions while navigation continues');
  await command({type:'close'});

  assert.equal(externalRequests.length, 0);
  assert.equal(consoleErrors.length - normalConsoleErrorStart, 0, 'Normal reading/recovery must not report uncaught renderer exceptions');
  assert.equal(interceptionErrors.length, 0);
  const normalResources = fulfilledResources.filter(r => !r.injectedFault && r.responseCode === 200);
  for (const name of assetNames.filter(name => name !== 'vendor/foliate/fixed-layout.js')) {
    const response = normalResources.find(r => r.name === name);
    assert.ok(response, 'Static graph and dynamic pagination module loaded: ' + name);
    assert.equal(response.sha256, createHash('sha256').update(packagedAssets.get(name)).digest('hex'), 'Fulfilled exact source bytes: ' + name);
  }
  assert.ok(normalResources.some(r => r.name === 'vendor/foliate/paginator.js' && r.mime === 'text/javascript'));
  checks.push('Static module graph and dynamic paginator load exact packaged bytes with correct MIME at fixed HTTPS origin');
  checks.push('No external HTTP requests while reading, including hostile remote image/CSS');
  }

  // Host-local licensed system bytes are read, not distributed as a fixture or
  // included in the application. This is genuine Chromium FontFace decoding;
  // it does not claim native picker/import coverage or ArkWeb compatibility.
  const fontFixturePath = path.resolve(process.env.READER_TEST_TTF || path.join(process.env.WINDIR || 'C:\\Windows', 'Fonts', 'arial.ttf'));
  const customFontBytes = await readFile(fontFixturePath);
  const fontFixtureExtension = path.extname(fontFixturePath).slice(1).toLowerCase();
  assert.ok(['ttf', 'otf'].includes(fontFixtureExtension), 'READER_TEST_TTF must identify a local .ttf or .otf');
  assert.ok(customFontBytes.length > 0 && customFontBytes.length <= 32 * 1024 * 1024);
  assert.ok(customFontBytes.readUInt32BE(0) === 0x00010000 || customFontBytes.toString('ascii', 0, 4) === 'OTTO', 'Host fixture is an actual SFNT font, not the WOFF2 EPUB fixture');
  diagnostics.customFonts = {
    source: fontFixturePath, bytes: customFontBytes.length,
    sha256: createHash('sha256').update(customFontBytes).digest('hex'), extension: fontFixtureExtension,
    distribution: 'Host system font read-only; bytes are not copied into deliverables or HAP',
    boundary: 'Real Edge FontFace success/failure; accelerated watchdog and deferred-load injection only for timeout/cancellation. Not ArkWeb or native font import.',
    cases: [],
  };
  await command({ type: 'close' });
  await evaluate(`(() => {
    window.__fontTrace={blobs:[],revoked:[],faces:[],added:[],deleted:[],gates:[],timers:[],mode:'native',accelerate:''};
    const trace=__fontTrace;
    const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);
    const NativeFontFace=window.FontFace,add=document.fonts.add.bind(document.fonts),remove=document.fonts.delete.bind(document.fonts);
    const timeout=window.setTimeout.bind(window);
    window.setTimeout=(fn,ms,...args)=>{
      const fast=(trace.accelerate==='decode'&&ms===20000)||(trace.accelerate==='transfer'&&ms===60000);
      if(fast)trace.timers.push({requested:ms,actual:10});
      return timeout(fn,fast?10:ms,...args);
    };
    URL.createObjectURL=blob=>{
      const url=create(blob);
      if(blob.type.startsWith('font/'))trace.blobs.push({url,type:blob.type,size:blob.size,blob});
      return url;
    };
    URL.revokeObjectURL=url=>{if(trace.blobs.some(b=>b.url===url))trace.revoked.push(url);return revoke(url)};
    window.FontFace=function(family,source,descriptors){
      const face=new NativeFontFace(family,source,descriptors),load=face.load.bind(face);
      trace.faces.push({face,family,source});
      face.load=()=>{
        if(trace.mode==='deferred')return new Promise((resolve,reject)=>trace.gates.push({face,resolve:()=>load().then(resolve,reject),reject}));
        if(trace.mode==='unresolved')return new Promise(()=>{});
        return load();
      };
      return face;
    };
    document.fonts.add=face=>{trace.added.push(face);return add(face)};
    document.fonts.delete=face=>{trace.deleted.push(face);return remove(face)};
  })()`);
  const fontBaseSettings = { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' };
  const fontManifest = {
    type: 'begin', format: 'txt', bookId: 'font-control', title: 'Font protocol fixture',
    chapters: [{ id: 'font-chapter', index: 0, title: '字体测试', href: 'txt:0', charCount: 100, size: 100 }],
    settings: fontBaseSettings,
  };
  await evaluate(`__chapters=['Actual system TTF decoding and cancellation. 字体分块测试。'];__events=[]`);
  const fontEventCount = type => evaluate(`__events.filter(e=>e.type===${JSON.stringify(type)}).length`);
  const fontState = () => evaluate(`({
    blobs:__fontTrace.blobs.map(({url,type,size})=>({url,type,size})),revoked:__fontTrace.revoked.slice(),
    faces:__fontTrace.faces.length,added:__fontTrace.added.length,deleted:__fontTrace.deleted.length,
    gates:__fontTrace.gates.length,timers:__fontTrace.timers.slice(),
    registered:Array.from(document.fonts).filter(face=>face.family==='PaperBoatImportedFont').length
  })`);
  const fontStyle = () => evaluate(`(()=>{
    const doc=document.getElementById('reader').firstChild.renderer.getContents()[0].doc;
    const p=doc.querySelector('p'),body=getComputedStyle(doc.body),style=getComputedStyle(p);
    return {fontSize:body.fontSize,lineHeight:body.lineHeight,fontFamily:style.fontFamily,marginTop:style.marginTop,
      css:Array.from(doc.querySelectorAll('style')).map(s=>s.textContent).join('\\n')};
  })()`);
  const fontDrain = async () => {
    const requestId='font-barrier-'+randomUUID();
    await command({type:'snapshot',requestId});
    await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId===${JSON.stringify(requestId)})`);
  };
  const fontOpen = async (bookId='font-control', settings=fontBaseSettings) => {
    await command({...fontManifest,bookId,settings});
    await wait(`__events.some(e=>e.type==='opened'&&e.bookId===${JSON.stringify(bookId)}&&e.sessionId===${JSON.stringify(activeSession)})`);
  };
  const fontSelect = async (fontAssetId=randomUUID()) => {
    const before=await fontEventCount('fontRequest');
    await command({type:'settings',settings:{...fontBaseSettings,typography:{fontFamily:'serif',customFontId:fontAssetId}}});
    const request=await wait(`__events.filter(e=>e.type==='fontRequest').length>${before}&&__events.filter(e=>e.type==='fontRequest').at(-1)`);
    assert.equal(request.fontAssetId,fontAssetId.toLowerCase());
    assert.equal(request.sessionId,activeSession);
    return request;
  };
  const fontReply = (request, overrides={}) => command({
    type:'fontChunk', bookId:request.bookId, sessionId:request.sessionId,
    requestId:request.requestId,fontAssetId:request.fontAssetId,offset:0,total:4,
    fontExtension:fontFixtureExtension,data:'AAECAw==',final:true,...overrides,
  });
  const fontSend = async (request, bytes=customFontBytes) => {
    for(let offset=0;offset<bytes.length;offset+=256*1024){
      const chunk=bytes.subarray(offset,offset+256*1024);
      assert.equal(await fontReply(request,{offset,total:bytes.length,data:chunk.toString('base64'),final:offset+chunk.length===bytes.length}),'accepted');
    }
  };
  await fontOpen();
  const legacyFontStyle = await fontStyle();
  const importedFontId=randomUUID();
  const genuineRequest=await fontSelect(importedFontId.toUpperCase());
  const beforeGenuine=await fontState();
  await fontSend(genuineRequest);
  await fontDrain();
  const genuineState=await fontState();
  const genuineStyle=await fontStyle();
  assert.equal(genuineState.faces,beforeGenuine.faces+1);
  assert.equal(genuineState.added,beforeGenuine.added+1);
  assert.equal(genuineState.registered,1);
  assert.equal(genuineState.blobs.at(-1).type,'font/'+fontFixtureExtension);
  assert.equal(genuineState.blobs.at(-1).size,customFontBytes.length);
  assert.match(genuineStyle.fontFamily,/PaperBoatImportedFont/);
  assert.match(genuineStyle.css,/@font-face[\s\S]*blob:/);
  assert.equal(await evaluate(`document.getElementById('reader').firstChild.renderer.getContents()[0].doc.fonts.load('20px PaperBoatImportedFont').then(f=>f.length>0&&f.every(x=>x.status==='loaded'))`),true);
  const receivedDigest=await evaluate(`(async()=>{
    const bytes=await __fontTrace.blobs.at(-1).blob.arrayBuffer();
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
  })()`);
  assert.equal(receivedDigest,diagnostics.customFonts.sha256,'Browser reassembled Blob equals actual host TTF bytes');
  assert.equal(await evaluate(`__events.filter(e=>e.type==='fontApplied').at(-1).fontAssetId`),importedFontId);
  diagnostics.customFonts.cases.push({name:'genuine-system-font',request:genuineRequest,receivedDigest,blob:genuineState.blobs.at(-1),style:genuineStyle.fontFamily});
  checks.push('Real local SFNT TTF/OTF bytes survive 256KiB bridge chunks unchanged and decode/apply in outer FontFaceSet and publication CSS');

  const repeatedRequests=await fontEventCount('fontRequest');
  await command({type:'settings',settings:{...fontBaseSettings,fontSize:22,typography:{customFontId:importedFontId}}});
  await fontDrain();
  assert.equal(await fontEventCount('fontRequest'),repeatedRequests);
  assert.equal((await fontState()).faces,genuineState.faces);
  assert.equal(await fontReply(genuineRequest),'stale','Completed font request cannot be replayed');
  checks.push('Repeated selection reuses the loaded custom font without another request/blob/FontFace; completed replies are stale');

  await command({type:'settings',settings:fontBaseSettings});
  await fontDrain();
  const restoredLegacy=await fontStyle();
  const releasedState=await fontState();
  for(const key of ['fontSize','lineHeight','fontFamily','marginTop'])assert.equal(restoredLegacy[key],legacyFontStyle[key],'Four-field legacy CSS restored: '+key);
  assert.ok(!restoredLegacy.css.includes('PaperBoatImportedFont'));
  assert.ok(releasedState.revoked.includes(genuineState.blobs.at(-1).url));
  assert.equal(releasedState.registered,0);
  checks.push('Four-field legacy settings clear custom font/CSS, restore original spacing/family and revoke its Blob/FontFace');

  const invalidIdRequests=await fontEventCount('fontRequest');
  for(const customFontId of ['../../private/font.ttf','url(https://blocked.invalid/font)','not-a-uuid','',null,5]){
    await command({type:'settings',settings:{...fontBaseSettings,typography:{fontFamily:'serif',customFontId}}});
    await fontDrain();
    assert.equal(await fontEventCount('fontRequest'),invalidIdRequests);
    assert.equal((await fontStyle()).fontFamily,'serif');
  }
  checks.push('Malformed or path/CSS-shaped custom font IDs never request data or enter generated CSS');

  const badFontCases=[
    ['out-of-order-offset',[{offset:1}]],
    ['negative-offset',[{offset:-1}]],
    ['fractional-total',[{total:4.5}]],
    ['empty-total',[{total:0}]],
    ['over-32MiB-total',[{total:32*1024*1024+1}]],
    ['oversized-base64',[{data:'A'.repeat(400001)}]],
    ['over-256KiB-decoded',[{data:Buffer.alloc(256*1024+1).toString('base64'),total:256*1024+1}]],
    ['invalid-extension',[{fontExtension:'woff2'}]],
    ['invalid-base64',[{data:'!invalid base64!'}]],
    ['empty-data',[{data:''}]],
    ['premature-final',[{total:8,final:true}]],
    ['missing-final',[{final:false}]],
    ['overflow-total',[{total:3}]],
    ['changed-total',[{total:8,final:false},{offset:4,total:9,final:false}]],
    ['changed-extension',[{total:8,final:false},{offset:4,total:8,fontExtension:fontFixtureExtension==='ttf'?'otf':'ttf'}]],
    ['duplicate-offset',[{total:8,final:false},{offset:0,total:8,final:false}]],
    ['native-error',[{error:'Native font unavailable '+ 'x'.repeat(400)}]],
  ];
  for(const [label,chunks] of badFontCases){
    const request=await fontSelect();
    const before=await fontState();
    const firstError=await fontEventCount('fontError');
    for(const chunk of chunks)assert.equal(await fontReply(request,chunk),'accepted',label);
    const error=await wait(`__events.filter(e=>e.type==='fontError').length>${firstError}&&__events.filter(e=>e.type==='fontError').at(-1)`);
    await fontDrain();
    assert.equal(error.fontAssetId,request.fontAssetId,label);
    assert.equal(error.sessionId,request.sessionId,label);
    assert.ok(error.message.length>0&&error.message.length<=300,label);
    assert.equal((await fontState()).faces,before.faces,'Rejected protocol never constructs FontFace: '+label);
    assert.equal((await fontStyle()).fontFamily,'system-ui','Malformed font response explicitly falls back to system-ui: '+label);
    assert.equal(await fontReply(request),'stale','Failed request cannot be resurrected: '+label);
    diagnostics.customFonts.cases.push({name:label,error});
    checks.push('Font bridge rejects '+label+' with scoped error, fallback and discarded request');
  }

  const wrongOwner=await fontSelect();
  assert.equal(await fontReply(wrongOwner,{sessionId:'previous-session'}),'stale');
  assert.equal(await fontReply(wrongOwner,{bookId:'wrong-book'}),'stale');
  assert.equal(await fontReply(wrongOwner,{requestId:'unknown-request'}),'stale');
  assert.equal(await fontReply(wrongOwner,{fontAssetId:randomUUID()}),'stale');
  await fontSend(wrongOwner);
  await fontDrain();
  assert.equal(await evaluate(`__events.filter(e=>e.type==='fontApplied').at(-1).fontAssetId`),wrongOwner.fontAssetId);
  checks.push('Wrong session/book/request/font replies are stale without poisoning the pending valid font transfer');

  const decodeFailure=await fontSelect();
  const decodeBefore=await fontState();
  const decodeErrorCount=await fontEventCount('fontError');
  await fontSend(decodeFailure,Buffer.from('This is not a TrueType font'));
  await wait(`__events.filter(e=>e.type==='fontError').length>${decodeErrorCount}`);
  await fontDrain();
  const decodeState=await fontState();
  assert.equal(decodeState.added,decodeBefore.added);
  assert.ok(decodeState.revoked.includes(decodeState.blobs.at(-1).url));
  assert.equal((await fontStyle()).fontFamily,'system-ui');
  checks.push('Native Chromium FontFace decode failure revokes the candidate Blob, emits fontError and explicitly falls back to system-ui');

  await evaluate(`__fontTrace.mode='unresolved';__fontTrace.accelerate='decode'`);
  const timeoutRequest=await fontSelect();
  const timeoutErrors=await fontEventCount('fontError');
  await fontSend(timeoutRequest);
  await wait(`__events.filter(e=>e.type==='fontError').length>${timeoutErrors}`);
  await fontDrain();
  const timeoutState=await fontState();
  assert.ok(timeoutState.timers.some(t=>t.requested===20000));
  assert.ok(timeoutState.revoked.includes(timeoutState.blobs.at(-1).url));
  assert.match(await evaluate(`__events.filter(e=>e.type==='fontError').at(-1).message`),/解码超时/);
  assert.equal((await fontStyle()).fontFamily,'system-ui');
  await evaluate(`__fontTrace.mode='native';__fontTrace.accelerate='transfer'`);
  const transferTimeout=await fontSelect();
  await wait(`__events.some(e=>e.type==='fontError'&&e.fontAssetId===${JSON.stringify(transferTimeout.fontAssetId)})`);
  await fontDrain();
  assert.ok((await fontState()).timers.some(t=>t.requested===60000));
  assert.equal((await fontStyle()).fontFamily,'system-ui');
  assert.equal(await fontReply(transferTimeout),'stale');
  await evaluate(`__fontTrace.accelerate=''`);
  checks.push('Accelerated watchdog injection verifies requested 20s decode/60s transfer deadlines, fallback, Blob cleanup and expired reply rejection');

  // Changing settings must abort IO without waiting behind its own queued load.
  const changedSelection=await fontSelect();
  const cancelledErrors=await fontEventCount('fontError');
  await command({type:'settings',settings:fontBaseSettings});
  await fontDrain();
  assert.equal(await fontReply(changedSelection),'stale');
  assert.equal(await fontEventCount('fontError'),cancelledErrors);
  assert.ok(!(await fontStyle()).css.includes('PaperBoatImportedFont'));
  checks.push('Switching to a generic/legacy font immediately cancels pending transfer without blocking the settings queue or emitting a false error');

  // Send both selections from one task before promise-queued settings can run.
  // A superseded closure must not start font IO after the newer command already
  // performed cancellation; otherwise A would hold the queue for its watchdog.
  const queuedFontA=randomUUID(),queuedFontB=randomUUID();
  const rapidRequests=await fontEventCount('fontRequest');
  const rapidErrors=await fontEventCount('fontError');
  const rapidSession=activeSession;
  const rapidCommands=[queuedFontA,queuedFontB].map(customFontId=>({
    type:'settings',sessionId:rapidSession,
    settings:{...fontBaseSettings,typography:{fontFamily:'book',customFontId}},
  }));
  assert.deepEqual(await evaluate(`(()=>${JSON.stringify(rapidCommands)}.map(message=>Reader.command(message)))()`),['accepted','accepted']);
  const rapidRequest=await wait(`__events.filter(e=>e.type==='fontRequest').length>${rapidRequests}&&__events.filter(e=>e.type==='fontRequest').at(-1)`);
  assert.equal(rapidRequest.fontAssetId,queuedFontB,'Only the latest same-task font selection may begin IO');
  assert.equal(rapidRequest.sessionId,rapidSession);
  await fontSend(rapidRequest);
  await fontDrain();
  assert.deepEqual(await evaluate(`__events.filter(e=>e.type==='fontRequest').slice(${rapidRequests}).map(e=>e.fontAssetId)`),[queuedFontB]);
  assert.equal(await fontEventCount('fontError'),rapidErrors);
  assert.equal(await evaluate(`__events.filter(e=>e.type==='fontApplied').at(-1).fontAssetId`),queuedFontB);
  assert.match((await fontStyle()).fontFamily,/PaperBoatImportedFont/);
  diagnostics.customFonts.cases.push({name:'same-task-selections',superseded:queuedFontA,selected:queuedFontB,request:rapidRequest});
  await command({type:'settings',settings:fontBaseSettings});
  await fontDrain();
  checks.push('Same-task settings A/B skip the superseded queued closure: only B requests font data, applies and completes without watchdog blockage');

  for(const action of ['close','begin']){
    const request=await fontSelect();
    await fontReply(request,{total:8,final:false});
    const errors=await fontEventCount('fontError'),applied=await fontEventCount('fontApplied');
    if(action==='close')await command({type:'close'});
    await fontOpen('font-after-transfer-'+action);
    await fontDrain();
    assert.equal(await fontReply(request,{offset:4,total:8}),'stale');
    assert.equal(await fontReply(request,{sessionId:activeSession,bookId:'font-after-transfer-'+action,offset:4,total:8}),'stale');
    assert.equal(await fontEventCount('fontError'),errors);
    assert.equal(await fontEventCount('fontApplied'),applied);
    assert.ok(!(await fontStyle()).css.includes('PaperBoatImportedFont'));
    diagnostics.customFonts.cases.push({name:'partial-transfer-'+action,oldSession:request.sessionId,newSession:activeSession});
    checks.push('Partial font transfer '+action+' clears its pending request; late replies cannot alter or report errors against the replacement session');
  }

  for(const action of ['close','begin']){
    await evaluate(`__fontTrace.mode='deferred'`);
    const request=await fontSelect();
    const before=await fontState();
    await fontSend(request);
    await wait(`__fontTrace.gates.length>${before.gates}`);
    const pending=await fontState();
    const errors=await fontEventCount('fontError'),applied=await fontEventCount('fontApplied');
    if(action==='close')await command({type:'close'});
    await fontOpen('font-after-decode-'+action);
    await fontDrain();
    const cancelled=await fontState();
    assert.ok(cancelled.revoked.includes(pending.blobs.at(-1).url));
    assert.equal(cancelled.added,before.added);
    await evaluate(`__fontTrace.mode='native';__fontTrace.gates[${before.gates}].reject(new Error('Late rejected font decoder'))`);
    await fontDrain();
    assert.equal(await fontEventCount('fontError'),errors);
    assert.equal(await fontEventCount('fontApplied'),applied);
    assert.equal((await fontState()).registered,0);
    assert.ok(!(await fontStyle()).css.includes('PaperBoatImportedFont'));
    diagnostics.customFonts.cases.push({name:'pending-decode-'+action,url:pending.blobs.at(-1).url,revoked:true});
    checks.push('Deferred FontFace '+action+' cancels immediately, releases the Blob and ignores a later decoder rejection without cross-session errors');
  }

  // Also interrupt the initial applySettings before a publication iframe exists.
  const initialFontId=randomUUID(),initialRequests=await fontEventCount('fontRequest');
  await command({...fontManifest,bookId:'font-initial-pending',settings:{...fontBaseSettings,typography:{customFontId:initialFontId}}});
  const initialSession=activeSession;
  const initialRequest=await wait(`__events.filter(e=>e.type==='fontRequest').length>${initialRequests}&&__events.filter(e=>e.type==='fontRequest').at(-1)`);
  const initialErrors=await fontEventCount('fontError');
  await fontOpen('font-after-initial');
  await fontDrain();
  assert.equal(await fontReply(initialRequest),'stale');
  assert.equal(await evaluate(`__events.filter(e=>e.type==='opened'&&e.sessionId===${JSON.stringify(initialSession)}).length`),0);
  assert.equal(await fontEventCount('fontError'),initialErrors);
  checks.push('Replacing a book during its initial font request abandons the old render before init/opened and cannot tag a font error onto the new book');

  await command({type:'close'});
  const finalFontState=await fontState();
  assert.equal(finalFontState.registered,0);
  assert.ok(finalFontState.blobs.every(blob=>finalFontState.revoked.includes(blob.url)),'Every custom font Blob is eventually revoked');
  diagnostics.customFonts.final=finalFontState;
  assert.equal(externalRequests.length,0);
  assert.equal(consoleErrors.length-normalConsoleErrorStart,0,'Font fault injection must not cause uncaught browser exceptions');
  assert.equal(interceptionErrors.length,0);
  checks.push('Custom font regressions finish with zero registered font faces, zero live custom font URLs, no uncaught exceptions and no external requests');
  const summary = { testedAt: new Date().toISOString(), testOnly, passed: checks.length, checks, browser: (await cdp('Browser.getVersion')).product, origin, transport: diagnostics.transport, arkwebDeviceTested: false, images: diagnostics.images, imagePreview: diagnostics.imagePreview, customFonts: diagnostics.customFonts, consoleErrors: consoleErrors.slice(normalConsoleErrorStart), expectedStartupFailures: startupFailures, externalRequests, localRequests: hits, fulfilledResources };
  await capturePage();
  await writeFile(path.join(output, 'diagnostics.json'), JSON.stringify(diagnostics, null, 2) + '\n');
  await writeFile(path.join(output, 'results.json'), JSON.stringify(summary, null, 2) + '\n');
  console.log(JSON.stringify(summary, null, 2));
} catch (error) {
  try { await capturePage(); } catch (captureError) { diagnostics.captureError = String(captureError); }
  diagnostics.error = error.stack || String(error);
  diagnostics.browserExit = browserExit;
  await writeFile(path.join(output, 'diagnostics.json'), JSON.stringify(diagnostics, null, 2) + '\n');
  await writeFile(path.join(output, 'failure.txt'), error.stack || String(error));
  console.error(JSON.stringify(diagnostics, null, 2));
  throw error;
} finally {
  socket?.close();
  if (browser.exitCode === null && browser.signalCode === null) {
    const exited = new Promise(resolve => browser.once('exit', resolve));
    browser.kill();
    await exited;
  }
}
