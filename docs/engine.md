# ArkWeb + foliate-js 离线阅读引擎

## 采用版本及选择

2026-12-08 核对：

- [Anx develop](https://github.com/Anxcye/anx-reader/commit/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a)：`0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a`，v1.15.0-alpha.35。参考 `assets/foliate-js/src/book.js` 中 `callFlutter(name,data) -> window.flutter_inappwebview.callHandler`、`onRelocated` 的 CFI/percentage、`onSetToc` 和 `window.changeStyle`。本工程不复制其 Flutter 层，不依赖 Flutter WebView、localhost 书籍服务器或资源路径约定。
- [foliate-js main](https://github.com/johnfactotum/foliate-js/commit/78914aef4466eb960965702401634c2cb348e9b1)：`78914aef4466eb960965702401634c2cb348e9b1`。仅 vendor `view/epub/epubcfi/progress/overlayer/text-walker/paginator/fixed-layout` 8 模块；保留 MIT LICENSE。
- [fflate 0.8.2](https://github.com/101arrowz/fflate)：MIT，离线 ESM 89,198 bytes。ZIP 索引与单项解码由适配层使用，避免整包解压并复制到原生沙箱。依赖中未引入 PDF/MOBI/FB2、ZIP workers、CDN 运行请求。
- `vendor/provenance.json` 保留获取 URL、原文件 SHA-256 和应用补丁后 SHA-256。两个 renderer 的 iframe sandbox 去掉 `allow-scripts`；面向 Chromium/ArkWeb，不承担 WebKit 所需的历史兼容处理。

原生 ArkUI 负责书架/按钮/目录/设置/书签，本适配层仅负责正文解析、排版和位置。TXT 也转换为 foliate book 接口，CFI 与 EPUB 一致；按原生缓存章请求，浏览器最多保留 3 个纯文本章缓存，不进行主线程全本转码。

## 本地来源与启动

ArkWeb 入口为 `https://reader.local.invalid/reader/index.html?session=<UUID>`。固定源的 HTML / CSS / JS 请求在 `onInterceptRequest` 内从 HAP rawfile 白名单精确读取并返回 ArrayBuffer、MIME、nosniff 与就绪响应；不启动本地服务器，不增加 INTERNET 权限，不开放任意文件路径。所有受支持静态模块和分页 / 固定排版动态模块均在白名单。出版物使用受清理和 sandbox 约束的同源 Blob。

经典 bootstrap 先于模块图执行，固定捕获入口 UUID 并记录早期模块故障。原生每250ms执行 `ReaderBoot.probe(sessionId)`，可得 `loading / bridge-pending / ready / error / stale-document`。只有自身文档对应的 UUID 能触发握手，旧文档首先返回 stale-document；原生忽略未带本次 requestId 的初始ready。桥晚于模块注入时，握手重新绑定 `NativeReader.postMessage`。每次重试生成新UUID并仅调用一次loadUrl，旧传输或入口错误不影响新会话。

原生页面启动15秒、打开或传输停滞30秒后显示重试 / 返回书架。此机制也覆盖无返回的runJavaScript；加载失败返回书架不等待失效Web的快照。主机回归已经验证这些超时和竞态，设备ArkWeb拦截、无INTERNET权限的虚拟HTTPS及桥注入仍待真机确认。

## 桥接协议 v1

原生注册唯一 `NativeReader.postMessage(json: string)`；Web 顶层通过私有引用发送事件。原生使用 `runJavaScript('window.Reader.command(' + JSON.stringify(command) + ')')`，正文、路径、CFI 绝不拼接进手写 JS 字符串。必须等待本次文档会话的握手完成再开始。

### 原生到 Web

```ts
interface Settings {
  fontSize: number; // 12..40, 默认20
  lineHeight: number; // 1.2..2.6, 默认1.8
  theme: 'paper' | 'sepia' | 'dark';
  flow: 'paginated' | 'scrolled';
}
// 原生通过ReaderBoot.probe调用；requestId须等于入口文档UUID。
{ type: 'handshake', requestId: string } // 返回 ready / bridge-pending
// 每次打开生成新的非空 sessionId，包括重新打开同一本书。
// 后续每个命令必带相同 sessionId；bookId 若携带也必须匹配。
// EPUB：begin，然后依次await每个chunk调用，再end。
{ type: 'begin', bookId: string, sessionId: string, format: 'epub', title: string,
  size: number /*原始字节数*/, location?: string /*上次CFI*/, settings?: Settings }
{ type: 'chunk', sessionId: string,
  data: string /*base64，建议每块原始48KiB，不携带data:前缀*/ }
{ type: 'end', sessionId: string }

// TXT：无需end。直接使用 ReaderStore.getTxtManifest 的 chapters。
{ type: 'begin', bookId: string, sessionId: string, format: 'txt', title: string, location?: string,
  chapters: Array<{ id: string, index: number, title: string, href: string,
                    charCount: number, size: number }>, settings?: Settings }
// 接到chapterRequest后回复（二选一）；建议text片段<=16Ki UTF16字符。
{ type: 'chapter', bookId: string, sessionId: string, requestId: string, index: number, text: string }
{ type: 'chapterChunk', bookId: string, sessionId: string, requestId: string, index: number,
  text: string, final: boolean } // final=true的那一块也包含text
// 读取失败：同一个requestId回chapter，text:''，error:'可读错误说明'

{ type: 'settings', sessionId: string, settings: Partial<Settings> }
{ type: 'next', sessionId: string } | { type: 'prev', sessionId: string }
{ type: 'go', sessionId: string, target: string | number } // CFI / TOC href / 0基章节索引
{ type: 'fraction', sessionId: string, fraction: number } // 0..1
{ type: 'snapshot', bookId: string, sessionId: string, requestId: string }
// snapshot 同步返回最近位置 JSON（可为null）；requestId触发排在导航之后的异步确认。
{ type: 'close', sessionId: string } // 重发relocate并释放book/URL/待发请求
```

除 snapshot 返回位置 JSON 外，command 同步返回 `accepted / invalid / stale / not-open / unsupported / error`；实际打开及排版是异步，由事件确认。begin/close 递增 generation，丢弃旧队列，未完成的旧渲染、字体等待、脚注及 iframe 事件不影响新书。缺失或不符的 sessionId 返回 stale。TXT 请求20秒超时，单章总长1Mi字符上限（原生预处理通常32Ki），未知 requestId、bookId、index 回复忽略。

### Web 到原生

每个事件 `{version:1,type,...}`。ready 以外的书籍事件带 `bookId`、`sessionId`，原生必须同时匹配两者。未打开书籍时的 error 可无书籍标识。

```ts
{ type:'ready', engine:'foliate-js', protocol:1, requestId:string /*本次入口UUID*/ }
{ type:'opened', bookId, sessionId, metadata:{title,author,language},
  sectionCount:number, fixedLayout:boolean }
{ type:'toc', bookId, sessionId, toc:Array<{label:string,href:string,index:number,level:number}>,
  offset:number, total:number, final:boolean } // <=32项/批，opened先到；按offset连续累积
{ type:'relocate', bookId, sessionId, location:string /*CFI*/,
  fraction:number /*0..1*/, label:string, index:number, excerpt:string /*<=120字符*/ }
{ type:'snapshot', bookId, sessionId, requestId:string, location:string,
  fraction:number, label:string, excerpt:string, index:number }
{ type:'chapterRequest', bookId, sessionId, index:number, requestId:string }
{ type:'error', bookId?, sessionId?, code:string, message:string, recoverable:boolean }
{ type:'tapped', bookId, sessionId } // 短按正文，原生可切换工具栏
{ type:'externalBlocked', bookId, sessionId }
{ type:'footnote', bookId, sessionId, text:string } // 已展示安全文字脚注弹层
```

带 requestId 的 snapshot 只确认一次，等先前导航完成后再取位置。无书、过期会话或排队期间已关闭仍发送匹配 requestId/bookId/sessionId 的确认，此时 `location:''`、`index:-1`，其余位置字段为空/0；原生应保留已知有效位置。close 立即确认被取消的 snapshot，避免等待旧渲染卡住。

目录上限20,000项、层级64，标题至多512字符、href至多8192字符。`opened` 不携带完整目录，`toc` 每批至多32项，批间让出事件循环并校验session；原生完成连续重组后每页显示100项，避免超过1Mi字符桥消息上限和一次创建数万行。

书签保存当前 relocate.location、label、excerpt、fraction；点击书签 `go` 回传原CFI。关闭前发送带 requestId 的 snapshot，等待对应异步确认后 flush RDB 再 close；原生可设置约8秒上限并落库已知位置、提示未获最新确认。同步 snapshot 返回仅供兼容即时查询，不能替代异步确认。应用重新打开传 location，无需保存页码（页码会随字号变化）。目录层级 flatten 为 level，若书无nav则以spine fallback。

## EPUB 处理及安全边界

- 真实 ZIP/container/OPF/spine/nav/NCX 解析；资源 URL 由 foliate 转成本地 blob，图片、CSS 和内嵌字体可用；支持 IDPF/Adobe 字体混淆（取决于ArkWeb WebCrypto）但拒绝其他DRM算法。
- ZIP 文件最大100MiB，单资源最大32MiB，总展开最大512MiB，最多10,000资源；拒绝重复文件名、目录穿越、反斜杠路径和未知压缩算法。一次保存压缩字节，按章节资源解码；大 EPUB 仍占用 Web 内存，不能宣称常量内存。
- 书籍 iframe `sandbox=allow-same-origin`，没有 allow-scripts、弹窗、表单和导航权限。父容器需要访问其DOM实现排版；禁书籍脚本是保护桥的关键边界。资源进入 Blob 前清理 script、事件属性、iframe/object/embed、表单、meta-refresh、恶意scheme和远程src，注入 `script-src 'none'; connect-src 'none'` 等出版物 CSP。脚注只使用textContent输出。
- 顶层 CSP 禁联网，frame仅blob。原生必须**不申请 INTERNET 权限**、禁Web外部导航/弹窗、拦截非reader应用资源和外部请求。应用桥只能包含postMessage，切勿把任意文件读取/执行方法暴露给Web。
- 外链事件默认cancel；保留书内普通链接/脚注跳转。外链不打开系统浏览器。固定排版书可显示但字号/行距只对重排正文有效；字体适配、复杂排版与真机手势需要单独验证。

## 测试方式与当前证据

[真实浏览器回归](<../tests/engine-browser.mjs>)使用已安装Edge的CDP和Node原生WebSocket，无npm依赖。测试字体与OFL许可已保存在测试资料，回归不下载依赖。CDP Fetch 对固定 `https://reader.local.invalid` 源返回当前 rawfile 的原始字节、MIME 和nosniff，入口HTML不改写，不运行应用资源HTTP服务；该宿主传输不模拟设备ArkWeb原生资源拦截或权限检查。

2026-12-09（Asia/Shanghai）使用 Node v24.14.1 的最终结果：

- [ZIP回归](<../tests/engine-zip.mjs>)9项检查通过，覆盖deflate XML、图片二进制、长文本、缺失资源、非ZIP、缺少container、路径穿越、截断和声明资源过大。
- [命令回归](<../tests/engine-commands.mjs>)执行实际reader/bootstrap/security/paginator源码，覆盖晚桥、文档session、关闭/替换、导航后snapshot与单次确认、CSS资源清理、iframe/ResizeObserver/字体/RAF生命周期。退出码0，宿主不模拟排版。
- [Edge结果](<../tests/engine-output/results.json>)为20项通过、退出码0，Edge 158.0.4370.61，UTC `2026-12-09T14:29:28.886Z`。新增模块404、错误MIME的可见启动错误、晚桥握手、旧文档拒绝新session、模块字节和动态分页器MIME核对。保留EPUB/TXT、图片字体、脚注、外链、字号行距主题、目录、CFI恢复及20,000项目录检查。正常阅读未捕获异常0、外部请求0，预期故障日志单列。
- 原生页面、TXT/存储、资源和bootstrap联合宿主回归46/46通过；15秒启动与30秒打开超时、旧块回调不能覆盖新deadline、重试单次导航等由实际页面逻辑回归验证。详见[完整验证记录](<verification.md>)。

设备虚拟HTTPS本地响应、无INTERNET权限、桥注入、Blob CSP/字体解混淆、手势、关闭落库及进程结束后恢复仍需真机验证。固定排版、复杂字体/排版与大EPUB内存压力也需设备覆盖。
