// Isolated phone-size preview using original TXT and the exact packaged reader.
import assert from 'node:assert/strict';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { openSync, closeSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const output=path.resolve(process.env.READER_PREVIEW_OUTPUT||path.join(root,'tests/gesture-motion-20261231/gesture-browser'));
const pageAnimation=process.env.READER_GESTURE_ANIMATION||'slide';
assert.ok(['slide','cover'].includes(pageAnimation),'READER_GESTURE_ANIMATION must be slide or cover');
await mkdir(output,{recursive:true});
const raw=path.join(root,'entry/src/main/resources/rawfile/reader');
const adapter=await readFile(path.join(root,'entry/src/main/ets/data/ReaderWebAssets.ets'),'utf8');
const names=Array.from(adapter.match(/const ASSETS: string\[\] = \[([\s\S]+?)\];/)[1].matchAll(/'([^']+)'/g),m=>m[1]);
const assets=new Map(await Promise.all(names.map(async n=>[n,await readFile(path.join(raw,n))])));
const sourceHashes=Object.fromEntries(Array.from(assets,([name,bytes])=>[name,createHash('sha256').update(bytes).digest('hex')]));
sourceHashes['tests/reader-gesture-browser.mjs']=createHash('sha256').update(await readFile(fileURLToPath(import.meta.url))).digest('hex');
const origin='https://reader.local.invalid';
const originalChapters=[
  ['清晨的港湾','清晨，海湾还没有醒来，码头上的灯便一盏盏熄了。我推开窗，看见第一艘小船沿着银白的水纹缓缓归来。','阿澄把一封信放在桌边，说是从对岸带来的。信纸很薄，边角沾着一点盐，字迹却依然清楚。','我们沿着石阶走向海边。风吹动旧船上的绳结，也带来面包房刚开炉的香气，新的一天就这样开始了。','码头上有人整理渔网，有人给木板重新上漆。那只黑猫绕过水桶，安静地停在一块被阳光照暖的石头上。','我把眼前的景色写进蓝色册子，准备在下次见面时，讲给住在山里的朋友听。','午后的潮水慢慢升高，岸边的小路只剩下一条细线。我们约好等灯塔亮起，再把回信交给夜航的船。'].join('\n'),
  ['灯塔的回信','傍晚，我们顺着海堤走到灯塔下。天边最后一片云变成了淡金色，远处的船笛声在水面轻轻回荡。','阿澄打开信封，看了很久才笑起来。他说，对岸的小镇也下过一场雨，如今窗台上的花已经开了。','我们把回信折好，交给准备出发的船长。船身离开码头时，水里铺开了一条缓慢而明亮的路。','我在册子的最后写下日期，又留了一页空白。也许下一次来信的时候，海湾会换上另一种颜色。','灯塔的光转过来，短暂照亮每个人的脸。我们向远去的小船挥手，直到它融进深蓝色的夜里。'].join('\n')
];
const bridge=`window.__events=[];window.__chapters=${JSON.stringify(originalChapters)};window.NativeReader={postMessage(text){const e=JSON.parse(text);__events.push(e);if(e.type==='chapterRequest')queueMicrotask(()=>Reader.command({type:'chapterChunk',bookId:e.bookId,sessionId:e.sessionId,index:e.index,requestId:e.requestId,text:__chapters[e.index],final:true}));}};`;
const portServer=createServer();await new Promise(r=>portServer.listen(0,'127.0.0.1',r));const port=portServer.address().port;await new Promise(r=>portServer.close(r));
const fd=openSync(path.join(output,'browser-startup.log'),'w');
const browser=spawn(process.env.READER_BROWSER||'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',['--headless=new','--disable-gpu','--disable-extensions','--no-first-run',`--remote-debugging-port=${port}`,`--user-data-dir=${path.join(output,'profile')}`,'about:blank'],{stdio:['ignore',fd,fd]});closeSync(fd);
let socket;
const errors=[],externalRequests=[],checks=[];
const result={testedAt:new Date().toISOString(),sourceHashes,pageAnimation,viewport:{width:420,height:880,deviceScaleFactor:2,mobile:true},fixture:'Original two-chapter TXT, no publication CSS, default controls, fresh document',checks,errors,externalRequests,arkwebDeviceTested:false};
try {
  let target;
  for(let i=0;i<100;i++){try{target=(await(await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t=>t.type==='page');if(target)break}catch{}await new Promise(r=>setTimeout(r,100))}
  assert.ok(target);socket=new WebSocket(target.webSocketDebuggerUrl);await new Promise((r,j)=>{socket.addEventListener('open',r,{once:true});socket.addEventListener('error',j,{once:true})});
  const pending=new Map();let id=0;
  const cdp=(method,params={})=>new Promise((resolve,reject)=>{const key=++id;const timer=setTimeout(()=>{pending.delete(key);reject(new Error('CDP timeout '+method))},20000);pending.set(key,{resolve,reject,timer});socket.send(JSON.stringify({id:key,method,params}))});
  socket.addEventListener('message',event=>{const d=JSON.parse(event.data);if(d.id){const p=pending.get(d.id);if(!p)return;pending.delete(d.id);clearTimeout(p.timer);d.error?p.reject(new Error(JSON.stringify(d.error))):p.resolve(d.result)}else if(d.method==='Runtime.exceptionThrown')errors.push(d.params.exceptionDetails);else if(d.method==='Fetch.requestPaused')void(async()=>{const q=d.params;const u=new URL(q.request.url);const name=u.pathname.slice('/reader/'.length);const valid=u.origin===origin&&u.pathname.startsWith('/reader/')&&q.request.method==='GET';const bytes=valid?assets.get(name):null;if(u.origin!==origin)externalRequests.push(q.request.url);const mime=name.endsWith('.html')?'text/html':name.endsWith('.css')?'text/css':'text/javascript';await cdp('Fetch.fulfillRequest',{requestId:q.requestId,responseCode:bytes?200:403,responseHeaders:[{name:'Content-Type',value:(bytes?mime:'text/plain')+'; charset=utf-8'},{name:'Cache-Control',value:'no-store'},{name:'X-Content-Type-Options',value:'nosniff'}],body:(bytes||Buffer.from('Unavailable')).toString('base64')})})().catch(e=>errors.push(String(e)))});
  const evaluate=async expression=>{const r=await cdp('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
  const wait=async expression=>{for(let i=0;i<200;i++){const value=await evaluate(expression);if(value)return value;await new Promise(r=>setTimeout(r,50))}throw new Error('Timed out '+expression)};
  await cdp('Runtime.enable');await cdp('Page.enable');await cdp('Fetch.enable',{patterns:[{urlPattern:'http://*',requestStage:'Request'},{urlPattern:'https://*',requestStage:'Request'}]});
  await cdp('Emulation.setDeviceMetricsOverride',result.viewport);await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  await cdp('Page.addScriptToEvaluateOnNewDocument',{source:bridge});await cdp('Page.navigate',{url:origin+'/reader/index.html?session='+randomUUID()});await wait(`typeof Reader==='object'`);
  const sessionId=randomUUID(),bookId='original-light-preview';let request=0;
  const command=message=>evaluate(`Reader.command(${JSON.stringify({sessionId,bookId,...message})})`);
  const drain=async()=>{const requestId='preview-'+(++request);await command({type:'snapshot',requestId});await wait(`__events.some(e=>e.type==='snapshot'&&e.requestId===${JSON.stringify(requestId)})`)};
  const settings={fontSize:20,lineHeight:1.8,theme:'paper',flow:'paginated',customCss:{enabled:false,text:''},effects:{immersiveLight:false,lightIntensity:75,lightWarmth:80,pageAnimation}};
  await command({type:'begin',format:'txt',title:'纸舟 · 海湾来信',chapters:[{title:'第一章 清晨的港湾',charCount:originalChapters[0].length},{title:'第二章 灯塔的回信',charCount:originalChapters[1].length}],settings});
  await wait(`__events.some(e=>e.type==='opened'&&e.sessionId===${JSON.stringify(sessionId)})`);await drain();
  const probe=()=>evaluate(`(()=>{const v=document.getElementById('reader').firstChild;const c=v.renderer.getContents()[0];const d=c.doc;const f=d.defaultView.frameElement.getBoundingClientRect();const get=d.defaultView.getComputedStyle.bind(d.defaultView);return {viewport:{width:innerWidth,height:innerHeight},heading:d.querySelector('h2').textContent,index:c.index,fontSize:get(d.body).fontSize,lineHeight:get(d.body).lineHeight,writingMode:get(d.body).writingMode,bodyOpacity:get(d.body).opacity,viewOpacity:getComputedStyle(v).opacity,paragraphs:Array.from(d.querySelectorAll('p')).filter(p=>p.textContent.trim()).map(p=>{const r=p.getBoundingClientRect();return {text:p.textContent,top:r.top+f.top,bottom:r.bottom+f.top,left:r.left+f.left,right:r.right+f.left}}).filter(r=>r.top>=0&&r.bottom<=innerHeight&&r.left>=0&&r.right<=innerWidth),light:{opacity:getComputedStyle(document.body,'::after').opacity,pointerEvents:getComputedStyle(document.body,'::after').pointerEvents}}})()`);
  result.plain=await probe();assert.ok(result.plain.paragraphs.length>=3,'At least three complete original paragraphs must be visible');assert.equal(result.plain.fontSize,'20px');assert.equal(result.plain.writingMode,'horizontal-tb');assert.equal(result.plain.viewOpacity,'1');checks.push('Fresh phone-size original TXT shows at least three complete paragraphs with normal typography');
  const take=async name=>{const shot=await cdp('Page.captureScreenshot',{format:'png'});await writeFile(path.join(output,name),Buffer.from(shot.data,'base64'))};
  await take('paperboat-reading-plain.png');const before=await command({type:'snapshot'});
  await command({type:'settings',settings:{...settings,effects:{...settings.effects,immersiveLight:true}}});await drain();await wait(`Number(getComputedStyle(document.body,'::after').opacity)>.14`);
  result.light=await probe();assert.ok(result.light.paragraphs.length>=3);assert.equal(result.light.light.pointerEvents,'none');assert.equal(await command({type:'snapshot'}),before);assert.deepEqual(result.light.paragraphs,result.plain.paragraphs);checks.push('Enabled warm edge lighting preserves every visible text rectangle and exact CFI');
  await take('paperboat-reading-warm-light.png');
  await command({type:'go',target:'txt:1'});await drain();result.chapterTwo=await probe();assert.equal(result.chapterTwo.index,1);assert.ok(result.chapterTwo.paragraphs.length>=3);await take('paperboat-reading-chapter-two.png');checks.push('Second original chapter also renders at least three complete paragraphs');

  // Trusted CDP touch events exercise the real iframe and outer blank margins.
  await cdp('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  await command({type:'go',target:'txt:0'});await drain();
  const viewExpr="document.getElementById('reader').firstChild";
  const frameId=async()=>{const t=await cdp('Page.getFrameTree');return t.frameTree.childFrames.find(f=>f.frame.url.startsWith('blob:')).frame.id};
  let frameContext=(await cdp('Page.createIsolatedWorld',{frameId:await frameId(),worldName:'gesture-test'})).executionContextId;
  const inFrame=async expression=>{frameContext=(await cdp('Page.createIsolatedWorld',{frameId:await frameId(),worldName:'gesture-test'})).executionContextId;const r=await cdp('Runtime.evaluate',{expression,contextId:frameContext,returnByValue:true,awaitPromise:true});if(r.exceptionDetails)throw new Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value};
  await inFrame(`window.__trace=[];for(const name of ['touchstart','touchmove','touchend','pointerup','click'])window.addEventListener(name,e=>__trace.push({type:name,trusted:e.isTrusted}),{capture:true})`);
  const count=()=>evaluate(`__events.filter(e=>e.type==='tap').length`);
  const lastTap=()=>evaluate(`__events.filter(e=>e.type==='tap').at(-1)`);
  const location=async()=>JSON.parse(await command({type:'snapshot'})).location;
  const screenTouch=(x,y,id=1)=>({x,y,id,radiusX:2,radiusY:2,force:1});
  const gesture=async({x1=330,y1=440,x2=90,y2=440,hold=50,multiple=false,cancel=false}={})=>{
    const a=screenTouch(x1,y1);await cdp('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:multiple?[a,screenTouch(x1-40,y1+35,2)]:[a]});
    await new Promise(r=>setTimeout(r,hold));
    if(x1!==x2||y1!==y2)for(let k=1;k<=4;k++){const t=k/4;const p=screenTouch(x1+(x2-x1)*t,y1+(y2-y1)*t);await cdp('Input.dispatchTouchEvent',{type:'touchMove',touchPoints:multiple?[p,screenTouch(p.x-40,p.y+35,2)]:[p]});await new Promise(r=>setTimeout(r,18))}
    await cdp('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
    await new Promise(r=>setTimeout(r,50));
  };
  const sample=[];
  const beforeSwipe=await location(),beforeSwipeCount=await count();
  await gesture();assert.equal(await count(),beforeSwipeCount+1);assert.equal((await lastTap()).zone,'next');assert.equal(await location(),beforeSwipe,'Gesture waits for native forwarding');
  result.trustedEvents=await inFrame('window.__trace');assert.ok(result.trustedEvents.some(e=>e.type==='touchmove'&&e.trusted));
  await command({type:'next'});await new Promise(r=>setTimeout(r,90));result.layeredMidpoint=await evaluate(`({transform:getComputedStyle(${viewExpr}).transform,filter:getComputedStyle(${viewExpr}).filter,shadow:getComputedStyle(document.getElementById('reader'),'::before').opacity})`);await take('paperboat-swipe-midpoint.png');await drain();const afterSwipe=await location();assert.notEqual(afterSwipe,beforeSwipe);sample.push({name:'left-swipe',action:'next',count:1,nativeForwarded:true,changed:true});
  const beforeRight=await count();await gesture({x1:90,x2:330});assert.equal(await count(),beforeRight+1);assert.equal((await lastTap()).zone,'prev');await command({type:'prev'});await drain();assert.equal(await location(),beforeSwipe);sample.push({name:'right-swipe',action:'prev',count:1,restored:true});
  checks.push('Trusted horizontal swipes emit one native action and forwarded commands change and restore exact CFI');

  // Blank top margins receive the same tap and gesture policy as publication.
  await new Promise(r=>setTimeout(r,520));let prior=await count();await gesture({x1:210,x2:210,y1:10,y2:10,hold:35});assert.equal(await count(),prior+1);assert.equal((await lastTap()).zone,'toolbar');
  prior=await count();await gesture({x1:330,x2:90,y1:10,y2:10});assert.equal(await count(),prior+1);assert.equal((await lastTap()).zone,'next');sample.push({name:'outer-top-margin',tap:'toolbar',swipe:'next'});
  checks.push('Real top page margin supports center taps and single horizontal swipe without an iframe hit');

  for(const [name,options] of [['vertical',{x1:210,x2:215,y1:300,y2:570}],['short',{x1:210,x2:188}],['long-press-drag',{hold:510}],['two-finger',{multiple:true}],['cancel',{cancel:true}]]) {
    prior=await count();await gesture(options);assert.equal(await count(),prior,name+' must not page');sample.push({name,actions:0});
  }
  checks.push('Vertical, short, long-press, multi-touch and cancelled gestures never emit page actions');
  await inFrame(`(()=>{const p=document.getElementById('p-1'),r=document.createRange();r.selectNodeContents(p);const s=getSelection();s.removeAllRanges();s.addRange(r)})()`);
  prior=await count();await gesture();assert.equal(await count(),prior);await command({type:'clearSelection'});sample.push({name:'selected-text',actions:0});
  checks.push('Existing native text selection protects swipes and remains selectable');

  // Place genuine interactive DOM targets in the real publication document.
  for(const tag of ['a','img','input']) {
    await inFrame(`(()=>{const old=document.getElementById('gesture-guard');old?.remove();const el=document.createElement(${JSON.stringify(tag)});el.id='gesture-guard';el.style.cssText='position:fixed;left:0;top:0;width:100%;height:100%;z-index:2147483647';if(el.localName==='a'){el.href='#chapter-heading';el.textContent='interactive link'}if(el.localName==='input')el.value='editable input';if(el.localName==='img')el.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';document.body.append(el)})()`);
    prior=await count();await gesture();assert.equal(await count(),prior,tag+' interaction must not page');sample.push({name:tag,actions:0});
  }
  await inFrame(`document.getElementById('gesture-guard')?.remove();document.activeElement?.blur();getSelection()?.removeAllRanges()`);
  checks.push('Link, image and form controls retain their own touch interaction without page actions');

  await command({type:'settings',settings:{...settings,flow:'scrolled'}});await drain();prior=await count();await gesture();assert.equal(await count(),prior);sample.push({name:'scrolled-flow',actions:0});
  await command({type:'settings',settings:{...settings,flow:'paginated'}});await drain();await command({type:'go',target:'txt:0'});await drain();
  prior=await count();await gesture();await gesture({x1:90,x2:330});assert.equal(await count(),prior+2);sample.push({name:'back-to-back-swipes',actions:2});
  // A generated compatibility click cannot navigate a second time. A new
  // intentional pointer sequence remains usable without a half-second lockout.
  prior=await count();await inFrame(`document.body.dispatchEvent(new MouseEvent('click',{bubbles:true,cancelable:true}))`);assert.equal(await count(),prior);
  await cdp('Input.dispatchMouseEvent',{type:'mousePressed',x:350,y:440,button:'left',buttons:1,clickCount:1});await cdp('Input.dispatchMouseEvent',{type:'mouseReleased',x:350,y:440,button:'left',buttons:0,clickCount:1});assert.equal(await count(),prior+1);assert.equal((await lastTap()).zone,'next');
  checks.push('Back-to-back swipes each emit once, post-swipe compatibility click is suppressed and intentional new click remains available');

  await evaluate(`(()=>{window.__motion=[];const orig=Element.prototype.animate;Element.prototype.animate=function(frames,options){__motion.push({frames,options});return orig.call(this,frames,options)}})()`);
  await evaluate(`${viewExpr}.renderer.goTo({index:0,anchor:()=>1})`);await drain();await new Promise(r=>setTimeout(r,520));prior=await count();await gesture();assert.equal(await count(),prior+1);await command({type:'next'});await drain();assert.equal((await probe()).index,1);
  const entryDuration=pageAnimation==='cover'?340:220;assert.ok((await evaluate('__motion')).some(x=>x.options.duration===entryDuration));sample.push({name:'cross-chapter-swipe',targetChapter:1,entryDuration});checks.push('Forwarded swipe crosses chapter without the paginator blank spacer and runs the selected page animation');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});await new Promise(r=>setTimeout(r,80));const beforeMotion=await evaluate('__motion.length');await command({type:'prev'});await drain();assert.equal(await evaluate('__motion.length'),beforeMotion);assert.equal(await evaluate(`${viewExpr}.renderer.hasAttribute('animated')`),false);checks.push('Reduced-motion still navigates while skipping layered page animation');
  await cdp('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  result.gestures=sample;result.motion=await evaluate('__motion');

  // Real EPUB RTL progression changes the physical swipe direction.
  const {zipSync,strToU8}=await import(pathToFileURL(path.join(raw,'vendor/fflate.js')));
  const rtlParagraphs=Array.from({length:24},(_,i)=>`<p>RTL ${i+1}. ${originalChapters[0].split('\n')[1]} ${originalChapters[1].split('\n')[1]}</p>`).join('');
  const rtlEPUB=zipSync({
    'mimetype':strToU8('application/epub+zip'),
    'META-INF/container.xml':strToU8('<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'),
    'book.opf':strToU8('<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">original-rtl</dc:identifier><dc:title>Original RTL gesture fixture</dc:title><dc:language>zh-CN</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="c1" href="one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="two.xhtml" media-type="application/xhtml+xml"/></manifest><spine page-progression-direction="rtl"><itemref idref="c1"/><itemref idref="c2"/></spine></package>'),
    'nav.xhtml':strToU8('<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>TOC</title></head><body><nav epub:type="toc"><ol><li><a href="one.xhtml">One</a></li><li><a href="two.xhtml">Two</a></li></ol></nav></body></html>'),
    'one.xhtml':strToU8(`<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl"><head><title>One</title></head><body><h1>RTL 第一章</h1>${rtlParagraphs}</body></html>`),
    'two.xhtml':strToU8(`<html xmlns="http://www.w3.org/1999/xhtml" dir="rtl"><head><title>Two</title></head><body><h1>RTL 第二章</h1>${rtlParagraphs}</body></html>`),
  });
  const openedBefore=await evaluate(`__events.filter(e=>e.type==='opened').length`);
  await command({type:'begin',format:'epub',title:'Original RTL',size:rtlEPUB.length,settings});
  for(let offset=0;offset<rtlEPUB.length;offset+=49152)await command({type:'chunk',data:Buffer.from(rtlEPUB.subarray(offset,offset+49152)).toString('base64')});
  await command({type:'end'});await wait(`__events.filter(e=>e.type==='opened').length>${openedBefore}`);await drain();
  const rtlStart=await location();prior=await count();await gesture({x1:90,x2:330});assert.equal(await count(),prior+1);assert.equal((await lastTap()).zone,'next');await command({type:'next'});await drain();const rtlNext=await location();assert.notEqual(rtlNext,rtlStart);
  prior=await count();await gesture({x1:330,x2:90});assert.equal(await count(),prior+1);assert.equal((await lastTap()).zone,'prev');await command({type:'prev'});await drain();assert.equal(await location(),rtlStart);sample.push({name:'rtl-epub',rightSwipe:'next',leftSwipe:'prev',exactCfiRestored:true});
  checks.push('Real RTL EPUB maps right swipe to next and left swipe to previous and restores exact CFI');
  result.gestures=sample;


  result.browser=(await cdp('Browser.getVersion')).product;assert.equal(errors.length,0);assert.equal(externalRequests.length,0);checks.push('Zero uncaught exceptions and zero external requests');
  await command({type:'close'});await writeFile(path.join(output,'results.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({passed:checks.length,checks,output,paragraphs:result.plain.paragraphs.length,browser:result.browser},null,2));
}catch(error){result.error=error.stack||String(error);await writeFile(path.join(output,'failure.json'),JSON.stringify(result,null,2)+'\n');throw error}finally{socket?.close();if(browser.exitCode===null&&browser.signalCode===null){const exited=new Promise(r=>browser.once('exit',r));browser.kill();await exited}}

