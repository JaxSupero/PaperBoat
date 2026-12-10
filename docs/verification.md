# 纸舟 · PaperBoat 验证记录

更新时间：2026-12-10（Asia/Shanghai）。应用 `com.example.harmonyreader`，版本 0.1.0；ArkTS / ArkUI Stage 手机应用。

## 本轮结果

本轮完成正文搜索、书架查找 / 排序 / 筛选、批量导入、删除确认和本机阅读统计。中文“纸舟”、英文“PaperBoat”和包名保留；阅读桥 v1 保持兼容，新增搜索命令与事件。数据库 v1 → v2 仅新增统计表和索引，既有原书、目录、书签、设置与 CFI 保留。范围与剩余差距见[功能对齐记录](<alignment.md>)。

| 验证层 | 实际结果 | 证据与范围 |
| --- | --- | --- |
| 宿主与统计回归合计 | **111/111 通过**，两条命令均退出码 0 | [页面 / 数据层 / 资源 / bootstrap 97 项日志](<../tests/engine-output/host-regression.log>)、[统计 14 项日志](<../tests/engine-output/reading-stats-regression.log>)；运行实际 ArkTS 源码，真实临时文件和 SQLite |
| 引擎命令回归 | PASS，退出码 0 | [命令日志](<../tests/engine-output/command-regression.log>)；原脚本未输出用例总数；包括搜索跳章、预算、取消、offset 与单终态 |
| ZIP 回归 | **9/9 通过**，退出码 0 | [ZIP 日志](<../tests/engine-output/zip-regression.log>)；真实压缩与畸形 / 超限输入 |
| Edge 集成 | **27/27 通过**，退出码 0 | [结果](<../tests/engine-output/results.json>)、[日志](<../tests/engine-output/browser-regression.log>)；Edg/158.0.4370.61，真实排版、搜索准确 CFI、超限首章后的正常章命中 |
| Hvigor 编译 / 打包 | **成功，退出码 0** | [最终日志](<../deliverables/build-final.log>)：`BUILD SUCCESSFUL in 18 s 219 ms`；34 项任务全部执行 |
| HAP 核验 | 通过 | [报告](<../tests/engine-output/hap-verification.json>)；20 个阅读器资源与源码逐字节相同，313,824 字节 ArkTS 字节码，28 个包条目 |
| 编译输入 | 通过 | [构建证明](<../tests/engine-output/build-workspace.json>)；47 个输入在快照复制及构建后逐个核对 SHA-256；HAP 与当前源码绑定 |
| 品牌与权限 | 通过 | [SDK 资源转储](<../tests/engine-output/brand-resources.json>)绑定同一 HAP 哈希；默认“纸舟” / en“PaperBoat”、App / EntryAbility 标签、phone、无 INTERNET 权限 |
| 签名 / 手机验收 | 未执行 | [设备状态](<../tests/engine-output/device-status.json>)为 `[Empty]`；当前 HAP 未签名，没有匹配调试 Profile |

## 新功能与关键回归

- 书架搜索书名 / 作者，组合格式与阅读状态，四种排序、50 本分页；偏好重启保留，排序不修改源记录。一次选择最多 50 本，逐本失败隔离，停止仅影响后续书籍，错误计数与 loading 清理覆盖回归。
- 搜索结果最多 200 条、20 条一批，原生每页显示 20 条；校验连续 offset、会话 / requestId 和字段。取消、旧会话、超时、失败及换面板不恢复旧结果。搜索使用独立任务，不阻塞翻页和导航快照。
- EPUB 单章搜索在解压 / DOM 解析前限制大小和结构，跳过超限章后继续；只有终态报告跳过数量。实际浏览器核对跨节点、块边界、Unicode、未访问 XHTML 回退、TXT 续分段和 CFI 精确 Range。全书 50 Mi 字符预算、200 条上限或失败都明确显示部分覆盖。
- 阅读统计仅在有效 opened 后计时；重复 opened 去重、加载 / 关闭 / 后台暂停、静态 30 秒检查点、本地午夜切分、七天缺日补零。毫秒批次独立保存，失败前及提交后重试复用原 batchId，避免双算。
- 修复并发 flush 成功收尾时迟到的新进度可能滞留内存的窗口；最后一轮清空检查与锁释放连续执行，迟到 waiter 不能提前成功。统计写失败时仍保存最新 CFI，原统计批次留待后续重试；相应失败与微任务竞态已加入真实 SQLite 回归。
- 删除确认拦截背景点击；取消保持书籍，确认期间防重入并阻止打开 / 导入 / 设置和返回键提前关闭。主机回归验证逻辑顺序，真实触控仍待设备。

## 产物和可复验性

[本轮未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/PaperBoat-0.1.0-alignment-20261210-unsigned.hap)：**781,473 字节**。

```text
SHA-256 444ca174b3faad36b0b55b264898321cb89fe224ed62f3abd9c4fe932bbb796f
```

[运行源码清单](<../tests/engine-output/source-manifest.json>)记录本轮 HAP 与运行源码哈希；[包核验工具](<../tools/verify-hap.mjs>)同时核对实际编译输入、资源、依赖补丁来源和元数据。哈希报告不宣称能由 ArkTS 字节码反推出源码。目标 SDK 26.0.1 / API 26，最低兼容声明 API 12（50000012），不表示已覆盖所有旧设备。

Hvigor 拒绝中文真实路径；目录联接仍会被 SDK 还原。因此[构建入口](<../tools/build-project.mjs>)把已核验输入复制到 F 盘 DSH 下的英文隔离目录，构建后再次核对源码才回写产物。它不修改 SDK，也不迁移项目；调试映射保留在构建目录。新增封装曾暴露正常 mapping 子目录的处理问题，已修复，以上最终命令完整返回 0。

独立导出工程与源码包保存在工作区同级的新交付位置；包括 HAP、成功构建日志、测试、来源记录与校验清单，排除构建缓存、浏览器配置和签名凭据。历史更名版工程及其压缩包保留。[已发布的历史 Release v0.1.0](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0)保留，本轮已同步到独立的 [v0.1.0-alignment.20261210](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-alignment.20261210)，历史 Release 保留。冻结源码 ZIP、HAP 和附件校验见[产物入口](<../deliverables/ARTIFACTS.md>)；仓库文档为下载入口做了调整，未改动已验证的运行源码。

## 验证边界

宿主测试转译实际 ArkTS 业务代码，以 Kit / timer / Web 适配器连接临时文件和 Node SQLite；不会模拟 ArkUI 布局、DocumentViewPicker、设备 taskpool 或鸿蒙 RDB 的生命周期。SQLite 的 experimental 提示是宿主 Node 提示，设备应用不依赖 Node SQLite。

Edge 在固定 `https://reader.local.invalid` 源通过 CDP 返回实际资源字节，未运行应用 HTTP 服务器。浏览器结果时间为 `2026-12-10T05:52:41.235Z`；正常流程未捕获异常 0、外部 HTTP 请求 0、拦截错误 0，两个预期模块启动故障和 CSP 拒绝恶意事件处理器单列。执行与完整性证明见[摘要](<../tests/engine-output/execution-summary.json>)、[复核](<../tests/engine-output/regression-review.json>)、[源码完整性](<../tests/engine-output/run-integrity.json>)；浏览器运行后仅更新了 vendor 元数据来源说明，未更改被测引擎代码。

当前无手机连接，未安装、未运行真机交互。固定 HTTPS 本地拦截、桥注入、Blob CSP、手势、前后台计时、结束进程恢复、模态触控与文件选择器仍待设备。编译保留 API 弃用 / 可抛异常和缺少签名的警告；`SignHap` 完成不表示已签名。需要为当前包名配置合法匹配调试签名后，按[设备验收步骤](<../README.md>)安装验证。

统计从本版开始记录，不重建此前历史时长；手动调时或时区改变可能影响区间归属。只认识 v1 的旧构建无法读取新 v2 数据库。大书、复杂固定排版、混淆字体及接近大小上限的设备性能仍待覆盖。全文搜索有资源预算和停滞超时，没有全书绝对墙钟时限；部分搜索结果不会被表述为全书无命中。
