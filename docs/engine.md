# ArkWeb + foliate-js 离线阅读引擎

2026-12-30新增自定义CSS：`settings.customCss`按原生同一边界归一，启用时经`sanitizeCustomCSS`后追加到正文`renderer.setStyles`末尾。自定义样式不允许资源引用/导入，出版物清理默认行为和CSP保留；旧客户端缺少该字段会清除之前启用的CSS。样式通过正文iframe的`style.textContent`写入，宿主DOM不接收；沿用CFI可见起点恢复与批注绘制。行为和固定上游差异见[本批验证](<custom-css-verification.md>)。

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
  fontSize: number; // 14..36 px, 默认20
  lineHeight: number; // 1.2..2.4, 默认1.8
  theme: 'paper' | 'sepia' | 'dark';
  flow: 'paginated' | 'scrolled';
  typography?: ReaderTypography; // 原15字段加customFontId，默认和边界见排版/字体验证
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
{ type: 'closeImagePreview', bookId: string, sessionId: string } // 同步关闭点图预览，保留正文与CFI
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
{ type:'imagePreview', bookId, sessionId, open:boolean } // 点图预览开闭；旧书/旧会话事件忽略
```

带 requestId 的 snapshot 只确认一次，等先前导航完成后再取位置。无书、过期会话或排队期间已关闭仍发送匹配 requestId/bookId/sessionId 的确认，此时 `location:''`、`index:-1`，其余位置字段为空/0；原生应保留已知有效位置。close 立即确认被取消的 snapshot，避免等待旧渲染卡住。

深度排版的`typography`见[模型](<../entry/src/main/ets/model/ReaderModels.ets>)和[验证/差异](<reading-style-verification.md>)。旧四字段payload使用历史CSS；有效新对象应用书籍样式开关、字体族、数值/枚举和分页器属性。段距按固定上游各半分配；列数0为自动（最多两栏），1/2明确固定。设置操作进入导航队列，重排后通过`resolveNavigation`及renderer恢复旧可见范围开始锚点，不调用会写history的view.goTo。分页可见Range随排版改变，字符串不保证相同；真实测试核对锚点仍在可见页、history不增加且批注保留。

分页器增加独立上下外边距、写入方向变化时清除旧布局内联宽高并重算分页轴。大图使用已扣外层留白的内容视口，不再次扣边距；滚动模式还原CSS上限，避免上轮分页像素值遗留。补丁原文件与当前文件哈希分别保留于[来源清单](<../entry/src/main/resources/rawfile/reader/vendor/provenance.json>)。本批[Edge44项](<../tests/reading-style-20261215/browser-final-02/results.json>)重新执行模块/搜索/批注/图片及新增排版验证，不能由后文历史31项替代。

后续[本地字体批次](<font-custom-verification.md>)增加UUID形式的`customFontId`：Web通过`fontRequest`索取所选资产，原生仅传该资产的已验证私有快照；当前`fontChunk`单块最多256KiB、总量最多32MiB，匹配request/book/session/asset并严格验证连续偏移和结束标志。原生、SFNT结构检查和Web上限已在[2027-01-01扩容批次](<cover-font-insets-verification-20270101.md>)统一，字体库仍最多16项、当前引用payload总256MiB；历史字体记录中的8MiB/64MiB为当时上限。完整Blob由FontFace解码，成功发送`fontApplied`，失败发送`fontError`并回退system-ui。超时、换字体、切书和关闭会取消旧任务并释放Blob/FontFace；同步排入的过期设置由revision跳过。字体资源没有放宽普通文件访问或出版物CSS清洗，线上下载仍未实现；受控Custom CSS见[后续实现记录](<custom-css-verification.md>)。32MiB结构与分块测试不能替代真机字体解码和内存性能验证。

字体批次[Edge76项](<../tests/font-custom-20261215/browser-final-02/results.json>)包括上述44项及新增32项，真实系统TTF完成分块重组、解码和出版物CSS应用。超时与迟到解码采用明确注入；生成OTF结构fixture不代表真实OTF引擎解码。原生删除保存屏障的后续修复只改ArkTS页面，最终Web资源哈希由[本批回执](<../tests/font-custom-20261215/final-verification.json>)绑定。

目录上限20,000项、层级64，标题至多512字符、href至多8192字符。`opened` 不携带完整目录，`toc` 每批至多32项，批间让出事件循环并校验session；原生完成连续重组后每页显示100项，避免超过1Mi字符桥消息上限和一次创建数万行。

书签保存当前 relocate.location、label、excerpt、fraction；点击书签 `go` 回传原CFI。关闭前发送带 requestId 的 snapshot，等待对应异步确认后 flush RDB 再 close；原生可设置约8秒上限并落库已知位置、提示未获最新确认。同步 snapshot 返回仅供兼容即时查询，不能替代异步确认。应用重新打开传 location，无需保存页码（页码会随字号变化）。目录层级 flatten 为 level，若书无nav则以spine fallback。

## 精确选文与批注

固定产品基线为[Anx v1.15.0-beta.3](https://github.com/Anxcye/anx-reader/tree/ba108a33dc54b276f1e1689ca7a92260d6d4b394)；顶部alpha版本条目保留为初始桥接研究来源。批注由现有foliate Overlayer绘制，新增协议没有改写出版物文本或给出版物脚本权限。

Web在真实document selectionchange后发送`selection {bookId,sessionId,selectionId,location,text,chapter,progress,bounds}`；bounds为正文iframe内0–1坐标，不能当作ArkUI页面绝对坐标。空selectionId表示Web Range已清除；原生编辑器取得焦点时保留已捕获草稿，避免焦点清Range造成数据丢失。`annotationTapped {bookId,sessionId,annotationId}`只在实际存在的批注命中后发送。

原生到Web的命令均带bookId/sessionId：`annotations {items,reset,final}`每批至多100条，首次reset、末次final，空集合也发送一次reset/final。所有记录先在暂存集合验证，final才替换可见集合；无效项不能半途清空或替换已显示集合。增改使用`annotationSet {annotation}`，删除使用`annotationRemove {annotationId}`，清除Web Range使用`clearSelection`。这些命令在本次opened前返回not-open。

记录是[ReaderAnnotation](<../entry/src/main/ets/model/AnnotationModels.ets>)；支持highlight/underline及固定五色。高亮呈现透明度88/255，下划线宽2。CFI必须属于当前章节，解析出的文本归一空白后与原选文一致才绘制；失效或畸形CFI独立跳过，保留其它笔记。翻章或字体排版重建overlayer时重新绘制当前章；开始、重试和关闭清理选区定时器、分批状态与旧批注集合。

[本批真实Edge证据](<../tests/annotation-browser-fixed-20261211/verification-receipt.json>)为40/40；[原生/数据回归](<../tests/annotation-final-20261211/host-runs.json>)验证分批恢复与跨会话状态；[最终归档](<../tests/annotation-final-20261211/final-verification.json>)重新绑定浏览器所用资源与已构建HAP。设备拖柄、键盘避让、ArkWeb焦点和Anx原生样本往返尚未验收。后文2026-12-10结果是历史批次，当前结论以本段和[完整验证记录](<verification.md>)为准。

## 正文搜索

原生发送 `{type:'search',bookId,sessionId,requestId,query}` 或 `{type:'searchCancel',bookId,sessionId,requestId}`。搜索词按字面量、不区分大小写，最多 100 个 UTF-16 字符。Web 在独立异步任务中逐章搜索，避免阻塞翻页和快照；TXT 请求只取消该搜索产生的读取，不取消渲染器的同章读取。

返回 `{type:'searchResults',bookId,sessionId,requestId,results,offset,scanned,total,done,truncated,error?}`；每批至多 20 条，累计至多 200 条，结果为 `{label,excerpt,cfi}`，offset 是已发送结果数而非批次数。原生校验会话、requestId、连续 offset、条数和字段；列表每页 20 条，点击发送原始 CFI。结束、取消、换书和旧请求的迟到结果不能覆盖新搜索。

全书扫描预算为 50 Mi UTF-16 字符，每章 DOM 搜索遍历最多 100,000 个节点；预算耗尽保留已命中结果并标记部分搜索。EPUB 搜索解压前检查章节资源 1 MiB 上限，解析前检查 1 Mi 字符 / 10,000 个标记上限；超限章跳过后继续扫描后章。`scanned` 只统计成功扫描的章节，跳章从首批开始标记 `truncated`，诊断只在唯一终态发送，避免原生过早停止。查询与排版共用 XHTML → HTML 回退，跨文本节点结果的 Range 和 CFI 保持一致；TXT 续分段也检查跨段命中。未扫描全部内容时不显示“全书无结果”。

原生按有效批次或心跳续期 30 秒停滞超时；适配器没有全书绝对墙钟时限。超时、停止和错误后的结果均保留为部分覆盖。复杂文档和接近上限的设备性能待真机确认。

## EPUB 处理及安全边界

- 真实 ZIP/container/OPF/spine/nav/NCX 解析；资源 URL 由 foliate 转成本地 blob，图片、CSS 和内嵌字体可用；支持 IDPF/Adobe 字体混淆（取决于ArkWeb WebCrypto）但拒绝其他DRM算法。
- 包内资源匹配前分离查询串 / 片段并解析编码路径，加载后保留片段；同时重写 SVG2 `href` 与 `xlink:href`。SVG 用作图片时的嵌套 PNG / JPEG 等位图按清单 MIME 内嵌为 data URL，避免嵌套 Blob 导致缺图。点图打开本地预览，可放大 / 缩小 / 适应；`closeImagePreview` 同步释放预览 URL 并发送一次关闭事件，不退出书籍。复杂 SVG CSS、嵌套 SVG 和所有格式解码仍需扩大样本。
- ZIP 文件最大100MiB，单资源最大32MiB，总展开最大512MiB，最多10,000资源；拒绝重复文件名、目录穿越、反斜杠路径和未知压缩算法。一次保存压缩字节，按章节资源解码；大 EPUB 仍占用 Web 内存，不能宣称常量内存。
- 书籍 iframe `sandbox=allow-same-origin`，没有 allow-scripts、弹窗、表单和导航权限。父容器需要访问其DOM实现排版；禁书籍脚本是保护桥的关键边界。资源进入 Blob 前清理 script、事件属性、iframe/object/embed、表单、meta-refresh、恶意scheme和远程src，注入 `script-src 'none'; connect-src 'none'` 等出版物 CSP。脚注只使用textContent输出。
- 顶层 CSP 禁联网，frame仅blob。原生必须**不申请 INTERNET 权限**、禁Web外部导航/弹窗、拦截非reader应用资源和外部请求。应用桥只能包含postMessage，切勿把任意文件读取/执行方法暴露给Web。
- 外链事件默认cancel；保留书内普通链接/脚注跳转。外链不打开系统浏览器。固定排版书可显示但字号/行距只对重排正文有效；字体适配、复杂排版与真机手势需要单独验证。

## 测试方式与当前证据

[真实浏览器回归](<../tests/engine-browser.mjs>)使用已安装Edge的CDP和Node原生WebSocket，无npm依赖。内嵌WOFF2测试字体与OFL许可保存在测试资料；自定义字体路径使用宿主只读系统TTF，不分发该字体字节，回归不下载依赖。CDP Fetch 对固定 `https://reader.local.invalid` 源返回当前 rawfile 的原始字节、MIME 和nosniff，入口HTML不改写，不运行应用资源HTTP服务；该宿主传输不模拟设备ArkWeb原生资源拦截或权限检查。

2026-12-10（Asia/Shanghai）使用 Node v24.14.1 实际重跑：

- [ZIP 回归](<../tests/engine-zip.mjs>)9/9 通过，覆盖 deflate XML、图片二进制、长文本、缺失资源、非 ZIP、缺少 container、路径穿越、截断和声明资源过大。
- [命令回归](<../tests/engine-commands.mjs>)整套 PASS、退出码 0；没有单独输出用例总数。覆盖晚桥、文档 session、关闭 / 替换、导航后 snapshot、安全 CSS、分页器生命周期，以及 SEARCH_BUDGET 后继续命中两章、连续 offset 和唯一终态、全书字符预算结束。
- [Edge 结果](<../tests/engine-output/results.json>)31/31 通过、退出码 0，Edge 158.0.4370.61，UTC `2026-12-10T15:31:03.810Z`。覆盖跨节点 / 块边界 / Unicode / 字面量搜索、未访问的无命名空间或畸形 XHTML、超限首章后继续命中后章并用 Range 精确核对 CFI；保留模块故障、晚桥、字体、脚注、设置、目录和恢复回归。新增 PNG / JPEG / SVG 编码路径、查询串 / 片段、SVG2 / xlink 嵌套位图的准确 RGBA 对照，以及点图预览与原生关闭的会话隔离。正常流程未捕获异常 0、外部 HTTP 请求 0、拦截错误 0；预期启动失败与 CSP 阻止恶意处理器单列。
- 本轮浏览器[回执](<../tests/engine-output/browser-regression-receipt.json>)是已收回作业结果的显式记录，不是原始 stdout；结果与诊断各有 SHA-256。宿主、统计、命令和 ZIP 的命令、退出码、日志哈希及执行前后源码哈希见[执行证明](<../tests/engine-output/host-runs.json>)。构建与设备边界见[完整验证记录](<verification.md>)。

设备虚拟HTTPS本地响应、无INTERNET权限、桥注入、Blob CSP/字体解混淆、手势、关闭落库及进程结束后恢复仍需真机验证。固定排版、复杂字体/排版与大EPUB内存压力也需设备覆盖。
