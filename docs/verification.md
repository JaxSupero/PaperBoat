# 纸舟 · PaperBoat 验证记录

更新时间：2026-12-11（Asia/Shanghai）。当前目标为固定 Anx Reader `v1.15.0-beta.3` / commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394` 的完整对齐。本记录保留上一批批注与笔记基础的验收；最新单书笔记见[NOTE-05验证记录](<notes-view-verification.md>)；自动标注与默认样式见[NOTE-04验证记录](<annotation-defaults-verification.md>)。整体尚未达到100%，各未完项见[完整矩阵](<anx-v1.15.0-beta.3-matrix.md>)。

## 本批实现

正文真实 Range 发送精确 CFI、文本与选区标识；原生菜单可保存两类五色标记和想法。点击已有标记进入编辑，保持原 ID、CFI、选文及创建时间；笔记列表支持跳转、编辑及确认删除。初次恢复在 `opened` 后分批提交，空集合也有 reset/final；同会话的旧查询、换书后的写入回执、重试会话及旧选区均不能改动新的编辑状态。

保存期间继续输入时保留未保存草稿，并复用已提交 ID 再次更新。数据库已经保存而正文绘制失败时明确区分结果，不误报数据丢失或重复新增。书签保存、删除、刷新和目录/笔记跳转也补齐异步切书守卫。

纸舟数据库增量到v4，仅新增批注表和索引，保留旧书籍、目录、进度、书签、统计、分组和偏好。Anx Notes JSON v1导入先完整验证再整批事务提交；内容重复跳过，有效原始时间保留，任一插入或容量检查失败整批回滚。支持原版两类五色子集，每文件10 MiB UTF-8预算、最多10,000条；单书累计最多10,000条。导出按实际UTF-8写入字节数循环完成，零进展报错且关闭文件。

## 实际验证

| 验证层 | 结果 | 原始证据与边界 |
|---|---|---|
| 宿主联合回归 | **143/143，退出0** | [日志](<../tests/annotation-final-20261211/host-regression.log>)、[执行前后源码哈希](<../tests/annotation-final-20261211/host-runs.json>)；含页面、实际SQLite、Notes解析、资源和bootstrap |
| 阅读统计 | **14/14，退出0** | [统计日志](<../tests/annotation-final-20261211/reading-stats-regression.log>)；宿主合计157/157 |
| SQLite独立复核 | **20/20，退出0** | [独立日志](<../tests/annotation-sqlite-final.log>)；属于联合回归的同一数据测试集，不额外累计用例数 |
| 引擎命令 | **PASS，退出0** | [命令日志](<../tests/annotation-final-20261211/command-regression.log>)；无独立用例总数 |
| ZIP | **9/9，退出0** | [ZIP日志](<../tests/annotation-final-20261211/zip-regression.log>) |
| Edge真实排版 | **40/40，退出0** | [结果](<../tests/annotation-browser-fixed-20261211/results.json>)、[详细诊断](<../tests/annotation-browser-fixed-20261211/diagnostics.json>)、[进程与资源回执](<../tests/annotation-browser-fixed-20261211/verification-receipt.json>) |
| Hvigor / ArkTS | **构建成功，退出0** | [日志](<../tests/annotation-final-20261211/build-final.log>)：32 s 116 ms，34项全部执行 |
| HAP、资源、编译输入 | **通过** | [包核验](<../tests/annotation-final-20261211/hap-verification.json>)：20个阅读器资源逐字节匹配，49个构建输入匹配，489,168字节ArkTS字节码，28个包条目 |
| 品牌 / 权限 | **通过** | [SDK编译资源](<../tests/annotation-final-20261211/brand-resources.json>)：“纸舟”/“PaperBoat”、phone，无INTERNET权限 |
| 签名、ArkWeb真机、原版Anx往返 | **未执行** | 不以宿主或Edge测试替代 |

宿主联合回归执行于UTC `2026-12-11T04:57:53.337Z`—`04:58:11.821Z`，Node `v24.21.0`。Edge `158.0.4370.61` 执行于UTC `2026-12-11T04:12:22.016Z`—`04:12:31.801Z`；其后未更改阅读器资源，最终归档重新核对相关源码、原始结果和诊断哈希。CDP Fetch直接履行当前打包资源字节，无应用HTTP服务。

[最终验证绑定](<../tests/annotation-final-20261211/final-verification.json>)重新比较当前已测试源码、构建输入、浏览器证据和交付HAP。集成代理审查了[相对历史冻结版本的差异](<../tests/annotation-final-20261211/source-review.diff>)；该差异也包含先前分组/Dock/图片修复，不把这些重复计为本批新增。

## 关键异常回归

- 205条批注按100/100/5传输，先reset、最后final；恢复途中打开笔记列表仍完整提交。初次metadata延迟、失败或读取延迟不会留下永久加载锁。
- 同选区内继续输入、换新选区、关闭、换书及同书重试，不会被旧数据库/Web回执清空草稿或改动面板；已保存内容和未保存草稿各自保留。
- SQLite第二条INSERT触发器失败后，独立连接见0条；撤掉触发器可整批重试。无效后项在任何数据库操作前被拒绝。9999+2失败回滚；已有/批内重复不消耗最后一个容量名额；满额仍可重复导入。
- 重导入时忽略生成ID及fallback时间差，以CFI、选文、章节、类型、颜色、想法判重，不覆盖本地已编辑想法。有效创建/更新时间经过数据库重开仍一致。
- 真实DOM覆盖跨文本节点、翻页和字体变更后的CFI标记及两类五色、点击、删除、恢复、畸形CFI隔离。进入另一章并确认文档/overlayer实际加载后，SVG标记组严格为0。正常流程未捕获异常、外部请求和拦截错误均为0。
- UTF-8短写使用7字节分段回归，含中文JSON保持完整；零写入明确失败。选文件期间切书后不打开或写入旧目标；API23+选择器设置不预建空文件，旧设备实际行为仍待验。

## 新产物

[本批未签名HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)：**1,064,720字节**。

```text
SHA-256 2c30fdff62a232af4c7d511fb2b82cbd052a460f723186d01636a6dbf7c23873
```

[构建输入快照](<../tests/annotation-final-20261211/build-workspace.json>)使用隔离英文目录 `F:\DSH\.paperboat-build\paperboat-8XUarw`，构建后重新校验并回写产物。目标SDK为26.0.1 / API26，最低兼容声明API12；声明不代替旧设备验收。保留可抛异常、getContext弃用、模块SemVer及无签名配置警告，不称零警告构建。[独立构建日志副本](<../deliverables/build-notes-20261211.log>)随新HAP保留。

[历史冻结交付](<../../PaperBoat-alignment-20261210/README.md>)及[已发布alignment预发布](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-alignment.20261210)不变。本批HAP与笔记功能没有上传GitHub；旧[默认交付HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)属于之前批次，使用新产物链接区分。

## 待验与下一批

本批未连接、安装或启动HarmonyOS手机；无匹配调试签名，HAP为unsigned。需在授权设备上验收真实长按/拖柄、键盘与选区菜单避让、滚动/分页、点击标记、二次确认、系统选择器取消/拒绝、关闭重开、前后台及结束进程后的恢复。异常时验证原书籍、分组、进度、书签与统计仍在。

当前不计算本地MD5；JSON导入仅匹配书名/作者后要求确认，导出fileMd5为null。五色之外拒绝整批，不宣称所有JSON v1实例均兼容。缺失或无效日期采用已记录的fallback策略，创建时间写入本地时回退导入时刻；无法重定位的CFI不画错位置，仍保留其它笔记。Anx原生生成文件的双端往返、v7数据库、完整备份及WebDAV仍待实现/验收。

本记录形成时，后续计划为单书笔记排序/筛选、自动标记、全局笔记及导出；现已分别在[NOTE-04](<annotation-defaults-verification.md>)、[NOTE-05](<notes-view-verification.md>)和[NOTE-06](<global-search-verification.md>)记录本地实现与验证。NOTE-07多选及更多导出仍待实现。五项导航、完整书架/标签/详情、六格式、TTS、翻译、AI及系统集成继续按矩阵推进，不能把本批通过记为整体完成。
