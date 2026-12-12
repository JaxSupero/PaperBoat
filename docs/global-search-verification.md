# 全局笔记与跨书搜索验证记录

更新时间：2026-12-11（Asia/Shanghai）。固定基线为 Anx Reader `v1.15.0-beta.3` / commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批实现纸舟全局笔记卡片及独立跨书搜索的本地功能；不代表全量复刻或 NOTE-06 所需的所有互操作、设备验收已完成。总状态以[固定版本对齐矩阵](<anx-v1.15.0-beta.3-matrix.md>)为准。

## 实现范围

- 全局“笔记”页以书籍卡片展示计数；高亮、下划线、书签均计数，书评不计数；没有任何这类条目的书不出卡片。选中书籍后读取同一数据库快照中的书籍元数据、批注和书签，单书页混排三类记录。
- 书架的独立“搜索”入口匹配书名/作者，并匹配批注选文、想法、章节，以及书签摘录/标签；结果按书分组，分区呈现书籍和笔记命中。它不是书架当前标题过滤，也不是读书正文搜索。
- 输入有300ms防抖、显式提交、清空、错误重试和请求token；过期成功/失败不能覆盖新结果。文本先trim并限256个UTF-16单位，属于纸舟的资源保护差异；固定上游查询没有长度上限。
- 点击书籍命中直接以该书已保存进度打开正文，不进入详情页；点击批注或书签命中从当前结果快照取准确CFI，TXT与EPUB都直接定位。关闭阅读等待快照/书架刷新后返回搜索路由，保留原输入、查询和结果。
- SQL查询使用绑定参数，SQLite LIKE 的 `%`/`_`通配符不额外转义。纸舟数据库仍为v4，没有改表或替换既有数据。书籍排序在本地使用最近阅读时间、创建时间；Anx与纸舟模型不完全相同。

主要实现：[全局笔记模型](<../entry/src/main/ets/model/GlobalNotesModels.ets>)、[全局笔记数据源](<../entry/src/main/ets/data/GlobalNotesDataSource.ets>)、[搜索模型](<../entry/src/main/ets/model/LibrarySearchModels.ets>)、[ReaderStore查询](<../entry/src/main/ets/data/ReaderStore.ets>)、[原生页面与路由](<../entry/src/main/ets/pages/Index.ets>)。独立源码转译页面回归覆盖UI调用方法，但不模拟ArkUI渲染、软键盘、真实触控或屏幕布局。

## 固定上游差异

- Anx软删除书籍仍能影响全局笔记计数，而搜索排除软删除记录；纸舟目前硬删除书籍以及其笔记/书签，不存在相同的软删除计数状态。因此本地计数和搜索基于当前保留的书籍行，不能声明复现软删除行为。
- 对相同时间戳的笔记，上游未定义次级顺序；纸舟也不承诺稳定的次级顺序。书籍查询因为纸舟模型没有Anx的 `update_time`，采用本地 `last_read_at DESC, created_at DESC`。
- 本地把搜索文本限制为256个UTF-16单位；这是明确的本地资源保护限制，不是固定上游语义。
- Anx结果没有分页；本地同样没有分页。没有对未定义的平局顺序、软删除或分页行为虚构一致性。

## 验证证据

所有回归由会话Node `v24.21.0` 执行。

| 验证 | 结果 | 证据 |
|---|---|---|
| 搜索与全局笔记页面方法 | **126/126，退出0** | [单文件日志](<../tests/library-search-page-pass1.log>)；新增9组跨书搜索页面用例，包含输入防抖、迟到回执隔离、书籍返回、TXT/EPUB精确CFI跳转 |
| SQLite / 数据层 | **37/37，退出0** | [数据层日志](<../tests/library-search-data-pass1.log>)；含书卡计数、bookmark投影、LIKE通配、串行队列和v4只读语义 |
| 全量宿主联合回归 | **210/210，退出0** | [联合日志](<../tests/library-search-final-20261211/host-regression.log>)；[输入与源码哈希回执](<../tests/library-search-final-20261211/host-runs.json>)显示前后未变 |
| 统计回归 | **14/14，退出0** | [日志](<../tests/library-search-final-20261211/reading-stats-regression.log>)；和宿主计数相加为224项 |
| 引擎命令 / ZIP | **PASS / 9/9，均退出0** | [命令日志](<../tests/library-search-final-20261211/command-regression.log>)、[ZIP日志](<../tests/library-search-final-20261211/zip-regression.log>) |
| Hvigor / ArkTS | **成功，退出0** | [本批真实构建日志](<../deliverables/build-library-search-20261211.log>)；57个输入，经副本及前后哈希校验，34项构建任务执行，约23秒 |
| HAP包核验 | **通过** | [隔离核验回执](<../tests/library-search-final-20261211/hap-verification.json>)：28个包条目、734,020字节ArkTS字节码、20个阅读器资源与源码一致、API26目标/API12最低声明、品牌及包名通过、未声明INTERNET权限 |
| 固定Edge正文测试 | **未在本批重跑** | 仅以前一批20项阅读器资源未变和[历史40/40回执](<../tests/annotation-browser-fixed-20261211/verification-receipt.json>)作为正文引擎背景证据；不证明此批原生搜索UI |
| Git差异报告 | **不可用** | 环境无Git可执行文件；`spawnSync git ENOENT`见[预检日志](<../tests/library-search-final-20261211/git-diff.log>)，因此不声称已检查Git diff |
| 真机、签名、Anx数据往返 | **未执行** | 当前HAP未签名；没有设备运行、原版数据库导入或双端搜索往返记录 |

本轮HAP：[PaperBoat-library-search-20261211-unsigned.hap](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)，1,403,260字节，SHA-256 `432dfeed83507e19c5e673359d4f6658678d55c59bb93016131f747e90f09dc3`。实际打包输出来自隔离构建目录 `F:\DSH\.paperboat-build\note06-verification-hbGfpD`；旧交付包和历史 `engine-output` 未替换。[完整本批回执](<../tests/library-search-final-20261211/verification-result.json>)、[构建输入证明](<../tests/library-search-final-20261211/build-workspace.json>)与[构建执行记录](<../tests/library-search-final-20261211/build-execution.json>)保存精确环境和文件哈希。构建保留既有ArkTS可能抛异常、模块SemVer及未配置签名提示，不称零警告。

## 后续

NOTE-06本地功能已接入并完成宿主、数据库和ArkTS构建验证，但仍属于部分完成。接下来是单书 NOTE-07 多选管理及更多笔记交换格式；同时，NOTE-06的原版互操作、搜索界面真机体验与软删除语义差异仍按矩阵保留。其余导航、完整书架/标签/详情、六格式、备份/WebDAV、TTS、翻译、AI与系统集成也均未因本批通过而关闭。
