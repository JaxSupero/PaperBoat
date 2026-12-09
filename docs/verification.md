# 启动加载修复验证记录

日期：2026-12-09，Asia/Shanghai。应用 `com.example.harmonyreader`，版本 0.1.0；ArkTS / ArkUI Stage 手机应用。

## 本轮结论

已完成“打开书籍一直停在加载中”的启动链路修复和恢复机制，并实际重新构建。尚无设备，不能确认用户手机上的原始故障已消失；以下分别列出源码、宿主、浏览器、编译及真机的实际证据。

| 验证层 | 实际结果 | 范围 |
| --- | --- | --- |
| Hvigor 编译与打包 | 成功，退出码 0 | `BUILD SUCCESSFUL in 20 s 741 ms`；34 项任务全部执行；SDK 26.0.1、Hvigor 6.26.22 |
| 页面 / 存储 / 资源 / bootstrap 宿主测试 | 46 / 46 通过 | 页面 16、数据 / TXT 9、本地资源 11、bootstrap 10；包括超时、重试及旧回调隔离 |
| 引擎命令回归 | 通过，退出码 0 | 延迟桥、文档会话、生命周期、异步导航快照、安全 CSS、分页器销毁回调 |
| ZIP 回归 | 9 / 9 通过 | 真实压缩文件、资源读取及畸形 / 超限输入 |
| Edge 实际排版与启动故障注入 | 20 / 20 通过 | Edge 158.0.4370.61；固定虚拟 HTTPS 源、本地字节响应；模块缺失、错误 MIME、晚桥和正常阅读 |
| HAP 内容核对 | 通过 | 19 个阅读器资源逐字节等于源码；依赖哈希、字节码、包名、无 INTERNET 权限 |
| 新包名签名 | 尚未配置 | 当前 HAP 未签名；没有使用旧工程 Profile |
| 手机安装 / 启动 / 交互 | 未执行 | 本轮 `hdc list targets` 返回 `[Empty]` |

## 产物

[未签名 HAP](<../deliverables/entry-default-unsigned.hap>)：632,584 字节。

```text
SHA-256 e479bb576719616ab75a94101882f49d03f19ae42a29d1cef1fe8e12e9447f47
```

[包核验报告](<../tests/engine-output/hap-verification.json>)记录 ArkTS 字节码 222,928 字节、27 个包条目、19 个阅读器资源。原生模块元数据确认设备类型 phone、包名正确、目标 SDK 26.0.1 和最低兼容声明 API 12；打包格式中的版本数字分别为 260001026 和 50000012。

[构建日志](<../deliverables/build-final.log>)保留本轮 Hvigor 输出与警告。任务名 `SignHap` 显示完成不等于已经签名，实际提示为 `No signingConfig found for product default`，产物为 unsigned。另有模块 SemVer、API 弃用和可抛异常提示，未宣称零警告。

[运行源码哈希清单](<../tests/engine-output/source-manifest.json>)绑定本轮 HAP 哈希及验证时的 AppScope、entry/src 源码。JS / rawfile 字节已与包逐一比较；ArkTS 源码编译由实际构建日志证明，哈希清单本身不宣称能从字节码反推源码等价。

## 修复内容与故障边界

1. 原先直接依赖本地 rawfile 页面的 ES 模块来源、MIME 和一次性 `ready`。现在由 [ReaderWebAssets](<../entry/src/main/ets/data/ReaderWebAssets.ets>)在 `onInterceptRequest` 内，以固定 `https://reader.local.invalid` 源对 HAP 中白名单资源返回精确 ArrayBuffer、HTML / CSS / JavaScript MIME、nosniff 和完整就绪响应。没有运行本地服务器、增加 INTERNET 权限或开放任意文件访问。
2. [经典 bootstrap](<../entry/src/main/resources/rawfile/reader/bootstrap.js>)先于模块图运行，捕获模块加载或初始化失败；[引擎适配器](<../entry/src/main/resources/rawfile/reader/reader.js>)在握手时重新连接桥，支持桥晚于模块注入。原生每 250 ms 探测，只有本次请求匹配的 `ready` 才开始传书，每个 session 只开始一次。
3. 每次打开或重试使用 `index.html?session=<UUID>`，bootstrap 固定捕获自身文档标识。旧页面不能回答新 session，即使新导航尚未提交或旧页面已有错误。重试仅调用一次 `loadUrl`，避免同时改变 Web src 引起重复导航。
4. 页面启动 15 秒、书籍打开或传输停滞 30 秒后显示可恢复错误，提供“重试 / 返回书架”。模块缺失、桥始终未注入、`runJavaScript` 挂起、TXT 读取停滞等都有原生超时；加载失败返回书架不等待无法回应的 Web 快照。
5. 旧 EPUB 块命令返回后再次验证 session，统一超时入口也先拒绝旧 session；旧回调不能清除重试的新超时或修改其状态。旧入口错误也按 URL 隔离，共享模块请求错误由当前文档探测和超时判断。
6. 保留此前的 32 项目录分批、100 项原生分页、异步快照书签、关闭防重入及行距设置；本轮复验了这些行为。

这些是代码中可验证的缺陷和修复。没有手机日志或设备重现，不能断言它们已证明用户手机故障的唯一根因。

## 测试证据

[宿主联合记录](<../tests/engine-output/host-regression.log>)：46 项通过，失败 0。测试直接转译实际页面、数据层和资源适配器；DOM / Web transport / timers / Kit 仅做宿主适配。覆盖迟到控制器和桥、单双 JSON 返回、ready 竞态、模块失败、挂起命令和读取、打开超时、重试新会话、旧 EPUB 块晚到、延迟导航、旧请求错误、快照顺序、书签、长目录及真实临时文件和 SQLite 重开。故障注入产生的预期错误会写入日志，不代表测试失败。

[文本与存储测试](<../tests/text-import.test.cjs>)覆盖 UTF-8 / GBK / UTF-16、跨读块编码与 CRLF、长无换行文本、章节识别、失败清理、书签去重、设置与 CFI 的数据库重开和进度合并。主机 taskpool 适配器直接执行函数，不验证设备线程行为。

[模块资源测试](<../tests/web-assets.test.cjs>)验证精确字节、MIME、就绪顺序、入口参数、导航及所有受支持静态 / 动态模块路径。[bootstrap 测试](<../tests/bootstrap.test.cjs>)执行实际经典脚本及桥连接代码，验证文档身份、错误捕获与晚桥握手；不模拟 ES 模块执行、CSP 或排版。

[命令回归](<../tests/engine-commands.mjs>)运行实际 reader / bootstrap / security / paginator 源码，覆盖延迟桥、session、关闭 / 替换、旧回调、导航后的异步确认、CSS URL / import / image-set / 内联样式和 iframe / ResizeObserver / 字体 / RAF 生命周期。它使用控件宿主，不执行真实排版。[ZIP 记录](<../tests/engine-output/zip-regression.log>)保存 9 项实际压缩文件检查。

[真实浏览器结果](<../tests/engine-output/results.json>)时间为 `2026-12-09T14:29:28.886Z`（北京时间 22:29:28）。Edge CDP Fetch 对固定 HTTPS 源返回原始 rawfile 字节和 MIME，入口 HTML 未改写，没有运行应用资源 HTTP 服务。模块缺失和错误 MIME 两种预期故障均被 ReaderBoot 捕获，晚桥注入可重新握手；新导航前旧文档拒绝新 session，新文档独立握手。原生延迟导航窗口则由宿主控制器回归构造，未将 CDP 导航当成 ArkWeb 时序证明。

20 项浏览器检查还包含真实 EPUB 的 ZIP / OPF / nav / 长章节 / PNG / WOFF2 / 跨章脚注、TXT 按需章、安全正文、目录、设置、CFI 重开和 20,000 项目录。正常阅读阶段未捕获异常 0、外部资源请求 0；模块故障的预期日志单独列于 `expectedStartupFailures`。字体 OFL 许可保留在测试资料，字体不进入应用包。[详细诊断](<../tests/engine-output/diagnostics.json>)记录响应、哈希及错误。

## 架构依据与待真机验收

OpenHarmony 官方[本地资源跨域说明](https://raw.githubusercontent.com/openharmony/docs/master/zh-cn/application-dev/web/web-cross-origin.md)给出使用自定义 HTTP / HTTPS 源配合本地请求拦截的方案；[自定义响应说明](https://raw.githubusercontent.com/openharmony/docs/master/zh-cn/application-dev/web/web-resource-interception-request-mgmt.md)描述响应由应用构造。本机 SDK 声明中的 loadUrl（API 9）、getRawFileContentSync（API 10）、响应 ArrayBuffer（API 11）均在最低声明 API 12 范围内；最终 ArkTS 编译已通过。

官方资料未明确保证完全本地拦截的虚拟 HTTPS 在无 INTERNET 权限时对所有目标 ArkWeb 都可用。本轮保持离线权限边界，此项仍需真机确认。Edge / 宿主结果不能替代 ArkWeb 的资源拦截、桥注入、Blob CSP、图片字体、字体解混淆、手势、DocumentViewPicker 授权、设备 taskpool / RDB、前后台和结束进程恢复，复杂 EPUB 和接近大小上限的内存 / 磁盘压力也待设备检查。

需要用户完成新包名签名、手机连接和物理调试授权；具体步骤及验收顺序见[使用说明](<../README.md>)。
