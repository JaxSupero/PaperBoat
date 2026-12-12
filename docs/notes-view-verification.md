# 单书笔记排序筛选验证记录

更新时间：2026-12-11（Asia/Shanghai）。基线为 Anx Reader `v1.15.0-beta.3` / commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批实现 NOTE-05 的本地行为；完整目标仍按[验收矩阵](<anx-v1.15.0-beta.3-matrix.md>)推进，未达到100%。[上一批批注验证](<verification.md>)保留。

## 本批行为

- 单书批注与书签混排，支持创建时间或CFI顺序及升降序，默认CFI升序。每次点击排序均反向，切换字段也反向；时间排序使用创建时间，不使用更新时间。
- 高亮/下划线×五色的十个组合独立匹配。点击类型逐项反转该行五色，混合状态也逐项翻转；书签绕过颜色筛选，有独立显示开关。
- 筛选立即生效，“查看N条笔记”仅关闭面板；重置恢复十组合和书签，不改变排序。系统返回先关闭筛选面板并保留笔记页。刷新/同阅读会话关闭重开面板保留筛选，新阅读会话恢复默认筛选。
- 排序以原版全局键 `notesViewSortField` / `notesViewSortDirection` 保存。两字段在同一串行任务内写入并flush；无效值独立回退。没有改变数据库v4、阅读/书架偏好、书籍、进度或书签数据。
- 可见列表与完整批注集合分离。筛掉的记录仍绘制在正文并包含在整书JSON导出中；保存、编辑、删除和导入后重算当前可见列表。迟到的查询及排序保存失败不影响后来打开的书或后续选择。
- 长列表改用稳定的按需数据源。未变内容重排保留行键，内容变化即更新版本；即使更新时间相同也重建行，避免操作按钮保留旧内容。颜色按钮读屏使用颜色名及显示状态。

[派生和固定CFI比较](<../entry/src/main/ets/data/NotesLibrary.ets>)、[按需数据源](<../entry/src/main/ets/data/NotesListDataSource.ets>)、[原生页面](<../entry/src/main/ets/pages/Index.ets>)及[存储说明](<storage.md>)为实际实现。固定上游的[列表控制器](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/book_notes.dart)是排序与筛选语义来源。

## 实际验证

| 验证层 | 结果 | 原始证据与范围 |
|---|---|---|
| 宿主联合回归 | **165/165，退出0** | [日志](<../tests/notes-view-final-20261211/host-regression.log>)、[源码前后哈希](<../tests/notes-view-final-20261211/host-runs.json>)；含100项页面业务、23项数据/导入、11项笔记派生，以及Notes解析、资源和bootstrap |
| 阅读统计 | **14/14，退出0** | [日志](<../tests/notes-view-final-20261211/reading-stats-regression.log>)；宿主合计179/179，不将子集重复累加 |
| 数据及派生独立复核 | **34/34，退出0** | [canonical最终日志](<../tests/notes-view-canonical-final.log>)；是联合回归的23+11项子集 |
| 引擎命令 | **PASS，退出0** | [命令日志](<../tests/notes-view-final-20261211/command-regression.log>) |
| ZIP | **9/9，退出0** | [ZIP日志](<../tests/notes-view-final-20261211/zip-regression.log>) |
| Hvigor / ArkTS | **成功，退出0** | [构建日志](<../tests/notes-view-final-20261211/build-final.log>)：20 s 387 ms，34项全部执行 |
| HAP、字节码、资源 | **通过** | [包核验](<../tests/notes-view-final-20261211/hap-verification.json>)：52个编译输入、20个阅读器资源匹配，535,276字节ArkTS字节码，28个包条目 |
| 品牌与权限 | **通过** | [SDK编译资源](<../tests/notes-view-final-20261211/brand-resources.json>)：“纸舟”/“PaperBoat”、phone、无INTERNET权限 |
| 既有Edge正文回归 | **40/40，沿用并核对哈希** | [原始回执](<../tests/annotation-browser-fixed-20261211/verification-receipt.json>)；本批全部20个阅读器资源未变，仅证明正文引擎，不证明新增原生筛选UI |
| 真机、原版Anx往返 | **未执行** | 不以宿主、编译或Edge结果替代 |

宿主联合回归在UTC `2026-12-11T05:41:31.743Z`—`05:41:51.316Z` 执行，Node `v24.21.0`；全过程运行源码与测试输入未变化。[最终绑定回执](<../tests/notes-view-final-20261211/final-verification.json>)重新核验当前源码、构建输入、测试日志、Edge旧证据及交付包哈希。

集成者已阅读[完整输入差异](<../tests/notes-view-final-20261211/source-review.diff>)。比较基线为已完成的上一批批注构建快照，本批只变更5个编译输入；[差异清单](<../tests/notes-view-final-20261211/source-review.json>)同时记录3个测试文件的哈希变化，不把哈希比较称为测试内容diff。只读复核没有发现新的可复现缺陷。未宣称执行过Git diff。

## 产物与构建

[本批未签名HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)：**1,135,514字节**。

```text
SHA-256 59ba694a737526e65eb5d93fedfe5231ccaf3ce164dabb618bd2e7a0354ea1b8
```

[构建输入证明](<../tests/notes-view-final-20261211/build-workspace.json>)采用隔离目录 `F:\DSH\.paperboat-build\paperboat-nqy8k9`；构建前后均校验源码并将产物回写工程。[独立日志副本](<../deliverables/build-notes-view-20261211.log>)随包保留。目标26.0.1/API26、最低兼容声明API12；旧设备行为未验证。构建仍有可抛异常、弃用、模块SemVer和签名配置警告，不称零警告。

[上一批批注HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)、[历史冻结交付](<../../PaperBoat-alignment-20261210/README.md>)及历史GitHub预发布均保留；本批没有上传或发布GitHub。

## 边界与后续

没有匹配调试签名和本批真机运行证据。按[README手测步骤](<../README.md>)继续验证真实长按、键盘、筛选弹层、系统返回、颜色读屏、大字、长列表滚动/内存、关闭重开及进程恢复。

CFI排序保留原版简化比较器，包括逗号删除、双冒号第二段比较、无效整数按0和首次不同段立即返回。它不等同于完整CFI语义排序；大于JavaScript精确整数范围的非标准组件尚未模拟Dart原生64位全部边界，不能宣称所有极端语料完全等价。正常真实正文CFI使用小整数组件。

本记录编写时 NOTE-04 与 NOTE-06 尚未实现；之后 NOTE-04 已完成本地接入，NOTE-06 的全局笔记卡片和跨书搜索现状见[后续记录](<global-search-verification.md>)。NOTE-07多选、其它导出、MD5和原版数据往返仍未完成。五项导航、完整书架/标签/详情、六格式、备份/WebDAV、TTS、翻译、AI和系统集成继续按矩阵推进。
