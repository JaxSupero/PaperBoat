# 2026-12-12 书签 JSON、混合导入、重复书与点击阅读验证

## 本批范围

固定目标为 Anx Reader `v1.15.0-beta.3`（commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`）。本批在 PaperBoat 保留原有数据层和品牌的前提下完成：

- Anx Notes JSON v1 的 `bookmark` 解析、进度和空摘录；书签 `readerNote` 映射为独立想法，创建/更新时间保留，`0` 时间有效。
- 批注与书签一次性预校验、一次 SQLite 事务提交；批注内容键重复跳过，书签按 `(book_id, location)` 判断重复/冲突；两张表允许相同 CFI 共存。
- 书架导出包含实际书签；页面混合导入在切书、迟到回执、无效后缀和写入失败时保持会话隔离与整批回滚。
- 完整原文件 MD5 默认跳过同内容重复书；可切换为在保留原书 ID、元数据、阅读位置、笔记、分组和统计的受控 revision 中重新导入。删除书籍改为先提交数据库、再尽力回收文件。
- 阅读页顶部/底部设置默认隐藏；正文中区点击显隐，左右可见阅读区点击上一页/下一页；工具栏以浮层滑入，不挤压正文。长按、选文、图片、链接、面板和标注点击不会误触翻页。

## 证据

- 页面、数据和解析集成：[`integration-first.log`](../tests/bookmark-import-final-20261212/integration-first.log) 232/232；最终联合宿主回归：[`final/host-runs.json`](../tests/bookmark-import-final-20261212/final/host-runs.json) 274/274，统计 14/14，命令与 ZIP 均退出 0。
- 混合 SQLite 的完整字段往返、epoch 0、重复/冲突、事务回滚和 v5→v6 迁移：[`text-import.test.cjs`](../tests/text-import.test.cjs)；重复书文件、revision、并发、路径/junction 和删除故障：[`book-dedup.test.cjs`](../tests/book-dedup.test.cjs)。
- 页面会话、重复计数、Back/取消及隐藏工具栏：[`native-page.test.cjs`](../tests/native-page.test.cjs)、[`reader-tap.test.cjs`](../tests/reader-tap.test.cjs)。
- 真实 Edge 158.0.4370.61：[`final-browser/results.json`](../tests/bookmark-import-final-20261212/final-browser/results.json)，42 项通过；包含 trusted 左/中/右点击、主机转发后真实 CFI 翻页、长按、文本拖选、分页触摸滑动、标注命中不翻页、图片/链接和 20,000 分段 TXT。
- 最终 Hvigor：[`build-final.log`](../tests/bookmark-import-final-20261212/build-final.log)，34 个任务全部执行，HAP 1,573,752 字节，SHA-256 `dd13d4a40aefe401ca58ef610f607e548557dc8798e0e15acc672202002c3150`；最终包核验见 [`hap-verification-final.log`](../tests/bookmark-import-final-20261212/hap-verification-final.log)。
- 修改前快照到本批源码的差异：[`source-review.diff`](../tests/bookmark-import-final-20261212/source-review.diff)，运行输入哈希和回归源码保持不变由最终 `host-runs.json` 记录。

## 上游/本地保护差异

- 固定 Anx 原版按其 DAO 语义处理同 CFI 记录；本地为避免想法和另一类型被覆盖，批注与书签分表、批注内容键去重、书签冲突保留旧项，并把无效/非有限/越界进度拒绝在数据库之前。
- 固定 Anx 原版导入和保存不是同一整批事务；PaperBoat 要求混合批次原子提交，失败不留下批注前缀。
- 同 MD5 重复书默认跳过；重新导入使用受控 revision 并保留本地阅读关联，不使用级联删除式替换。

## 尚未通过的证据

- 真实 Anx Windows 客户端没有生成可用 JSON：第四次固定版本运行在导入前崩溃，`flutter_windows.dll` 偏移 `0x1e220`、异常 `0xc0000005/0xc000041d`；完整记录在工作区外的 [runtime-attempt4.json](../../.paperboat-research/anx-baseline-ba108a33-20261212/runtime-attempt4.json)。因此不能声称 PaperBoat 与原版真实笔记往返通过。
- 没有 HarmonyOS 真机连接；`hdc list targets` 为空。ArkWeb 本地 HTTPS 拦截、系统选择器/剪贴板、触摸焦点、生命周期、签名安装仍是设备待验。
- 备份、Anx v7 数据库/WebDAV、统计完整仪表板、PDF/MOBI/AZW3/FB2、TTS、翻译、AI、系统分享和其他矩阵条目仍未完成，不因本批本地测试通过而报告整体 100%。
