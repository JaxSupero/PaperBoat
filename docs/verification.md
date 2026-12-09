# 纸舟 · PaperBoat 验证记录

更新时间：2026-12-10，Asia/Shanghai。应用 `com.example.harmonyreader`，版本 0.1.0；ArkTS / ArkUI Stage 手机应用。

## 本轮更名与构建

中文正式名称为“纸舟”，英文名称为“PaperBoat”。AppScope 和 EntryAbility 增加默认中文与 `en` 英文资源；书架品牌标题使用同一 `app_name` 资源。包名、数据库和阅读桥协议保持不变。本轮只完成名称本地化，其余操作界面仍以中文为主。

| 验证层 | 实际结果 | 证据与范围 |
| --- | --- | --- |
| Hvigor 编译与打包 | 成功，退出码 0 | `BUILD SUCCESSFUL in 25 s 521 ms`；33 项任务，19 项执行、14 项缓存命中；实际执行了资源编译、ArkTS 编译和 HAP 打包 |
| SDK 编译资源转储 | 通过 | [资源表](../tests/engine-output/brand-resources.json)中的 `app_name` 和 `EntryAbility_label` 均为默认“纸舟”、`en`“PaperBoat”；由本机 SDK `restool dump` 直接读取新 HAP |
| HAP 内容核对 | 通过 | 19 个阅读器资源逐字节等于源码；依赖哈希、223,000 字节 ArkTS 字节码、包名、无 INTERNET 权限；27 个包条目 |
| 系统标签绑定 | 通过 | App 和 EntryAbility 都引用 `app_name`，编译后的标签 ID 相同；旧“鸿蒙阅读器”标签已从资源索引移除 |
| 签名 | 尚未配置 | 当前 HAP 未签名；未使用旧工程的不匹配 Profile |
| 手机安装、语言切换与交互 | 未执行 | 本轮未连接设备，不能以编译资源结果代替桌面、最近任务和实际界面的设备验收 |

[未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-unsigned.hap)：632,884 字节。

```text
SHA-256 2bfb6d54a1b6216460b707ed7663cf7f33864984391acf9fca94671480baaf2e
```

[包核验报告](../tests/engine-output/hap-verification.json)与[运行源码哈希清单](../tests/engine-output/source-manifest.json)绑定本轮 HAP 和源码。[构建日志](../deliverables/build-final.log)保留实际输出；`SignHap` 任务完成不表示已经签名，日志明确提示 `No signingConfig found for product default`。编译仍有 API 弃用和可抛异常提示。

原生模块元数据确认设备类型 phone、包名 `com.example.harmonyreader`、目标 SDK 26.0.1 和最低兼容声明 API 12；打包格式中的版本数字分别为 260001026 和 50000012。哈希清单不宣称能从 ArkTS 字节码反推源码等价。

## 既有功能回归记录

以下是 2026-12-09 启动修复后的已通过记录，作为功能基线保留。本轮仅修改应用名称、书架品牌资源和交付说明，没有重复执行这些功能测试，也没有把旧记录记作本轮新结果。

| 验证层 | 已记录结果 | 范围 |
| --- | --- | --- |
| 页面、存储、资源与 bootstrap 宿主测试 | 46 / 46 通过 | [宿主联合记录](../tests/engine-output/host-regression.log)；长目录、快照与书签顺序、启动超时、重试及旧回调隔离、真实临时文件和 SQLite 重开 |
| 引擎命令回归 | 通过 | [命令记录](../tests/engine-output/command-regression.log)；延迟桥、文档会话、异步导航快照、安全 CSS 和分页器生命周期 |
| ZIP 回归 | 9 / 9 通过 | [ZIP 记录](../tests/engine-output/zip-regression.log)；真实压缩文件、资源读取及畸形和超限输入 |
| Edge 实际排版与启动故障注入 | 20 / 20 通过 | [浏览器结果](../tests/engine-output/results.json)；Edge 158.0.4370.61，固定虚拟 HTTPS 源、原始字节响应、模块缺失、错误 MIME、晚桥和正常阅读 |

宿主测试转译实际页面和数据层，Kit、DOM、Web transport 与 timers 使用宿主适配，不验证 ArkUI、DocumentViewPicker 或设备 taskpool。浏览器结果时间为 `2026-12-09T14:29:28.886Z`（北京时间 22:29:28）；正常阅读阶段未捕获异常 0、外部请求 0，预期启动故障单独记录。图片、字体、脚注、CFI 重开和 20,000 项目录检查详见[诊断](../tests/engine-output/diagnostics.json)。字体 OFL 许可保留在测试资料，不进入应用包。

## 启动修复与真机边界

阅读资源由 [ReaderWebAssets](../entry/src/main/ets/data/ReaderWebAssets.ets)在 ArkWeb 内以固定 `https://reader.local.invalid` 源从 HAP 白名单本地响应，提供正确的 HTML、CSS 和 ES 模块 MIME。经典 bootstrap 先于模块图运行，捕获加载与初始化失败；桥晚注入后可以重新握手。

每次打开和重试绑定独立 UUID 文档会话；旧文档、迟到的 EPUB 块和过期回调不能覆盖新会话。页面启动 15 秒、书籍打开或传输停滞 30 秒后显示可恢复错误，提供“重试 / 返回书架”；失败返回不等待已经无法响应的 Web 快照。此前的分批目录、异步快照书签及关闭防重入仍保留。

这些是源码、主机和浏览器层面的证据。没有设备日志与复现，不能确认用户手机上原始加载故障已经消失，也不能断言已找到唯一根因。前次 2026-12-09 的 `hdc list targets` 记录为 `[Empty]`。

完全本地拦截虚拟 HTTPS 且无 INTERNET 权限的 ArkWeb 行为、桥注入时序、Blob CSP、图片字体、手势、文件选择授权、设备 taskpool / RDB、前后台与结束进程恢复仍待真机验收；复杂 EPUB 与接近大小上限的性能也未验证。官方[本地资源跨域说明](https://raw.githubusercontent.com/openharmony/docs/master/zh-cn/application-dev/web/web-cross-origin.md)和[请求拦截说明](https://raw.githubusercontent.com/openharmony/docs/master/zh-cn/application-dev/web/web-resource-interception-request-mgmt.md)是架构依据，不能替代本应用的设备结果。

## 交付位置

按用户要求，HAP、完整交付源码包、SHA-256 校验值和构建日志发布到 [GitHub Release v0.1.0](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0)，仓库保留工程源码、测试和验证资料。首次上传到 Git 的旧 HAP 和源码压缩包从当前分支移除，历史提交仍可追溯。

需要在 DevEco Studio 为 `com.example.harmonyreader` 配置合法匹配的调试签名，并连接、授权手机；安装及验收顺序见[使用说明](../README.md)。
