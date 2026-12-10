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
const output = path.join(root, 'tests/engine-output');
await mkdir(output, { recursive: true });
// Fixtures are retained in the project; this regression never downloads dependencies.
const font = await readFile(path.join(output, 'lora.woff2'));
assert.ok(font.length > 1000, 'Existing Lora font fixture is required');
assert.ok((await readFile(path.join(output, 'Lora-OFL.txt'), 'utf8')).includes('SIL OPEN FONT LICENSE'));
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const xhtml = (title, content) => `<?xml version="1.0" encoding="UTF-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>${title}</title><link rel="stylesheet" href="style.css"/></head><body>${content}</body></html>`;
const paras = Array.from({ length: 160 }, (_, i) => `<p id="p-${i}">Paragraph ${i}. A real offline book with enough text to turn pages and restore a precise position. 离线排版与进度恢复测试，图片和字体来自 EPUB 包内。</p>`).join('');
const hostileInline = '<style>@import "https://blocked.invalid/inline-import.css";#inline-css {background-image:url("https://blocked.invalid/style-element");color:inherit}</style><p id="inline-css" style="background-image:url(https://blocked.invalid/style-attribute);color:inherit">Sanitized inline styles</p>';
const files = {
  'mimetype': strToU8('application/epub+zip'),
  'META-INF/container.xml': strToU8('<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
  'OEBPS/book.opf': strToU8('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:reader-engine-test</dc:identifier><dc:title>Offline engine fixture</dc:title><dc:creator>Test Author</dc:creator><dc:language>en</dc:language><meta property="dcterms:modified">2026-12-08T00:00:00Z</meta></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="ch1.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="ch2.xhtml" media-type="application/xhtml+xml"/><item id="css" href="style.css" media-type="text/css"/><item id="image" href="pixel.png" media-type="image/png"/><item id="font" href="lora.woff2" media-type="font/woff2"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>'),
  'OEBPS/nav.xhtml': strToU8(xhtml('Contents', '<nav epub:type="toc"><ol><li><a href="ch1.xhtml">Chapter One</a></li><li><a href="ch2.xhtml#anchor">Chapter Two</a></li></ol></nav>')),
  'OEBPS/ch1.xhtml': strToU8(xhtml('One', '<h1>Chapter One</h1><img id="local-image" src="pixel.png"/><p><a id="noteref" epub:type="noteref" href="ch2.xhtml#note">Footnote</a> <a id="outside" href="https://blocked.invalid/">External</a></p><script>parent.NativeReader.postMessage("owned");parent.__compromised=true</script><img src="https://blocked.invalid/pixel" onerror="parent.__compromised=true"/>' + hostileInline + '<p id="search-target">Cross-node bridge <em>needle</em> result.</p>' + paras)),
  'OEBPS/ch2.xhtml': strToU8(xhtml('Two', '<h1 id="anchor">Chapter Two</h1><aside id="note" epub:type="footnote"><p>Offline footnote content.</p></aside><p>' + 'a'.repeat(16380) + 'cross-boundary-search-token z</p>' + paras)),
  'OEBPS/style.css': strToU8('@font-face {font-family: "Fixture Lora";src:url("lora.woff2") format("woff2")} body {font-family:"Fixture Lora",serif} p {background-image:url("https://blocked.invalid/leak")}'),
  'OEBPS/pixel.png': png,
  'OEBPS/lora.woff2': new Uint8Array(font),
};
const epub = zipSync(files, { level: 6 });
const hits = [];
const origin = 'https://reader.local.invalid';
const assetNames = [
  'index.html', 'bootstrap.js', 'reader.js', 'reader.css', 'security.js', 'text-book.js', 'zip-loader.js', 'search.js',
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
const diagnostics = { origin, transport: 'CDP Fetch fulfills packaged bytes; no application HTTP server', arkwebDeviceTested: false, checks, consoleErrors, consoleMessages, networkEvents, externalRequests, localRequests: hits, fulfilledResources, interceptionErrors, startupFailures };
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
    let mime = name.endsWith('.js') ? 'text/javascript' : name.endsWith('.css') ? 'text/css' : name.endsWith('.html') ? 'text/html' : 'text/plain';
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
  await cdp('Runtime.enable'); await cdp('Page.enable'); await cdp('Network.enable'); await cdp('Log.enable');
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
  const sendEPUB = async (location, bytes = epub) => {
    await command({ type: 'begin', bookId: 'epub-test', format: 'epub', title: 'Fixture', size: bytes.byteLength, location, settings: { fontSize: 20, lineHeight: 1.8, theme: 'paper', flow: 'paginated' } });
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
  assert.equal(await evaluate(`document.getElementById('local-image').complete && document.getElementById('local-image').naturalWidth`, context), 1);
  assert.equal(await evaluate(`document.fonts.ready.then(()=>document.fonts.check('20px "Fixture Lora"'))`, context), true);
  assert.ok((await evaluate(`Array.from(document.fonts).map(f=>({family:f.family,status:f.status}))`, context)).some(f => f.family.includes('Fixture Lora') && f.status === 'loaded'));
  checks.push('Packaged image and embedded WOFF2 font loaded');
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
  await command({ type: 'settings', settings: { fontSize: 28, lineHeight: 2.2, theme: 'dark', flow: 'scrolled' } });
  await new Promise(resolve => setTimeout(resolve, 250));
  const styles = await evaluate(`({font:getComputedStyle(document.body).fontSize,line:getComputedStyle(document.body).lineHeight,bg:getComputedStyle(document.body).backgroundColor})`, context);
  assert.equal(styles.font, '28px'); assert.equal(styles.bg, 'rgb(28, 36, 32)'); assert.ok(parseFloat(styles.line) > 60);
  checks.push('Font size, line height, dark theme and scroll layout applied');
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
  await command({ type: 'close' });
  await evaluate(`__events=[]`);
  await sendEPUB(saved.location);
  await wait(`__events.some(e=>e.type==='opened')`);
  const restored = await evaluate(`__events.filter(e=>e.type==='relocate').at(-1)`);
  assert.equal(restored.index, 1);
  assert.ok(restored.fraction > 0.3 && restored.fraction < 1);
  checks.push('Directory jump, page/scroll advance and CFI reopen restoration');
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
  const summary = { testedAt: new Date().toISOString(), passed: checks.length, checks, browser: (await cdp('Browser.getVersion')).product, origin, transport: diagnostics.transport, arkwebDeviceTested: false, consoleErrors: consoleErrors.slice(normalConsoleErrorStart), expectedStartupFailures: startupFailures, externalRequests, localRequests: hits, fulfilledResources };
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
