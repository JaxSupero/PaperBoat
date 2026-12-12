# 默认样式与选中即标注验证记录

更新时间：2026-12-11（Asia/Shanghai）。基线为 Anx Reader `v1.15.0-beta.3` / commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批实现NOTE-04本地行为；完整目标仍按[验收矩阵](<anx-v1.15.0-beta.3-matrix.md>)推进，未达到100%。此前[单书笔记排序筛选](<notes-view-verification.md>)和[批注基础](<verification.md>)证据保留。

## 实际行为

- 全局默认高亮、蓝色、自动关闭；记忆高亮/下划线和五色。新选区取当前默认；点已有批注读取自身样式和想法，仅打开不改变默认。
- “选中即标注”位于设置→更多设置→阅读→其他，以及阅读设置齿轮→其他。文案“开启后选择一段文本直接按上次的样式划线”；两个入口共享同一个持久开关。
- 正文点样式立即保存并绘制，同时更新默认类型，菜单保持打开；点颜色立即保存并绘制，同时更新默认颜色，成功后关闭菜单。写想法先保存基础批注，再展开输入，只更新默认颜色。关闭菜单保留已保存标记，丢弃未提交想法并请求正文焦点。
- 自动标注等待当前书首次批注恢复完毕，保存成功后将返回ID交给菜单。重复选区事件不重复写入；前次保存期间的新选区按顺序处理。关闭或换书取消后继待办，不撤销已开始的有效写入。
- 单书笔记列表的编辑只修改当前记录草稿，显式保存后提交，不修改全局默认。保存期间继续输入的草稿保留，返回的ID可以继续编辑或确认删除。
- 同CFI新选区使用当前已恢复批注中更新时间最新的ID，保留用户原想法、创建时间、原选文/CFI和章节，仅更新本次样式；不会删除同CFI其它导入记录。此行为是明确的数据保护修正。

[偏好模型](<../entry/src/main/ets/model/AnnotationPreferences.ets>)、[字段归一化](<../entry/src/main/ets/data/AnnotationDefaults.ets>)、[页面动作](<../entry/src/main/ets/pages/Index.ets>)及[存储说明](<storage.md>)是实际实现。

## 与固定原版的明确差异

固定原版先发起Prefs写入，没有await完成；随后保存批注。纸舟也先发起偏好写入，分别处理偏好与批注错误，批注成功不因偏好写入失败而丢失。失败不会自动回滚已生效的默认选择；保存错误释放操作锁，可显式重试。

固定原版[DAO save](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/book_note.dart#L20)在同book+CFI时全字段更新。新选区没有ID时，它可能清空旧想法并重置创建时间；纸舟保留这些数据。原版[删除动作](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/context_menu/excerpt_menu.dart#L163)仅检查初始widget.id，纸舟使用已经保存返回的ID，确保“先点样式再删除”确实删除记录。原版无可靠保存忙碌锁和部分错误处理，纸舟增加锁、会话/选区守卫及明确失败反馈；不复制这些缺陷。

其它源码基线：[菜单初始化](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/context_menu/excerpt_menu.dart#L63)、[样式和颜色动作](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/context_menu/excerpt_menu.dart#L181)、[自动标记](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/context_menu/context_menu.dart#L32)。源码核对不能代替原版手机运行观察。

## 验证结果

| 验证层 | 结果 | 证据与边界 |
|---|---|---|
| 宿主联合回归 | **186/186，退出0** | [日志](<../tests/annotation-defaults-final-20261211/host-regression.log>)、[输入前后哈希](<../tests/annotation-defaults-final-20261211/host-runs.json>)；含113项页面业务、26项数据/导入、5项默认值及既有解析/资源测试 |
| 阅读统计 | **14/14，退出0** | [日志](<../tests/annotation-defaults-final-20261211/reading-stats-regression.log>)；宿主合计200/200 |
| 偏好独立测试 | **31/31，退出0** | [日志](<../tests/annotation-defaults-final.log>)；是联合回归的26+5项子集，不重复累计 |
| 引擎命令 | **PASS，退出0** | [日志](<../tests/annotation-defaults-final-20261211/command-regression.log>) |
| ZIP | **9/9，退出0** | [日志](<../tests/annotation-defaults-final-20261211/zip-regression.log>) |
| Hvigor / ArkTS | **成功，退出0** | [最终日志](<../tests/annotation-defaults-final-20261211/build-final.log>)：22 s 275 ms，34项全部执行 |
| 包、源码与资源 | **通过** | [HAP核验](<../tests/annotation-defaults-final-20261211/hap-verification.json>)：54编译输入、20阅读器资源匹配，577,676字节ArkTS字节码 |
| 品牌和权限 | **通过** | [SDK资源](<../tests/annotation-defaults-final-20261211/brand-resources.json>)：“纸舟”/“PaperBoat”、phone，无INTERNET权限 |
| 既有Edge正文 | **40/40，沿用并核对哈希** | [原始回执](<../tests/annotation-browser-fixed-20261211/verification-receipt.json>)；全部20阅读器资源未变，不证明新增原生菜单、设置或焦点行为 |
| 签名、真机及原版往返 | **未执行** | 编译、宿主和Edge不能替代 |

联合回归在UTC `2026-12-11T06:19:21.169Z`—`2026-12-11T06:19:44.550Z`执行，Node `v24.21.0`；期间源码和测试输入未变。[最终绑定](<../tests/annotation-defaults-final-20261211/final-verification.json>)重新核对测试日志、当前源码、构建快照、既有浏览器证据和交付包。

集成者阅读了相对上一批单书笔记快照的[完整源码差异](<../tests/annotation-defaults-final-20261211/source-review.diff>)与[清单](<../tests/annotation-defaults-final-20261211/source-review.json>)。只读复核发现的旧选区A失败提示覆盖已成功保存B的问题已修复：成功/错误提示绑定启动选区；新选区也使旧偏好提示token失效。新增数据库、正文同步和偏好三种迟到失败组合均通过。历史首轮构建与中间日志不作为最终源码验收。

## 交付与边界

[最新未签名HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)：**1,196,207字节**。

```text
SHA-256 e5402251894105fdcb9371320bb6109fb1d19130ab449407dea5b87c837aba58
```

[独立构建日志](<../deliverables/build-annotation-defaults-20261211.log>)、[输入快照](<../tests/annotation-defaults-final-20261211/build-workspace.json>)保留；隔离构建目录 `F:\DSH\.paperboat-build\paperboat-iwjQ3y`。目标26.0.1/API26、最低兼容声明API12；有既有可抛异常、弃用、SemVer及无签名配置警告，不称零警告。

数据库仍是纸舟v4；三个全局偏好使用原版键名和编码，不代表Anx v7/备份已经互通。本批没有上传GitHub或发布。实际手机的选区拖柄、菜单位置、键盘避让、正文焦点恢复、读屏和前后台仍待验；大字和长列表也继续保留设备待办。

后续继续NOTE-07单书笔记多选、更多导出和其它[矩阵缺口](<anx-v1.15.0-beta.3-matrix.md>)；NOTE-06全局笔记与跨书搜索本地实现见[后续验收记录](<global-search-verification.md>)，其真机与Anx软删除/往返仍待验。完整导航、书架/标签/详情、六格式、备份/WebDAV、TTS、翻译、AI和系统集成均未因本批通过而记为完成。
