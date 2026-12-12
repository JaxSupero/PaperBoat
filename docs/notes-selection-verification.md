# NOTE-07 单书笔记多选验证记录

更新时间：2026-12-12（Asia/Shanghai）。固定对齐 Anx Reader `v1.15.0-beta.3` / commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批交付单书笔记多选、批量删除与五种选择集导出；尚非 NOTE-07/NOTE-08 全量完成，也不代表 100% 复刻。

## 已接入行为

- 仅在单书笔记列表中长按进入/切换选择；选择态普通点击切换当前行。全局书卡片和跨书搜索没有多选。
- 批注与书签用 `annotation:` / `bookmark:` 命名空间，避免两个独立SQLite ID空间碰撞；工具栏显示所选数量。
- 全选仅作用于当前可见行，并保留固定版本的数量相等判断语义。筛选/排序不清除隐藏的选择；刷新仅移除数据源已不存在的条目。删除/导出选择集按当前书的未筛选源数据解析。
- 批量删除采用两次点击的行内确认，逐条硬删除；每条成功后立即更新列表和选择。某项失败会停止后续删除，保留尚未处理的选择，并报告成功前缀及错误。该流程不是跨记录原子事务。
- 系统返回先关闭删除确认，再清除选择，之后返回全局笔记。这是纸舟的可用性差异；原版固定流程未实现同样的独立返回层级。
- 所选导出打开时冻结未筛选的选中集合，因此筛选后隐藏的选中项仍会导出；整书“导出全部”也从当前书完整源集合生成，不把当前可见筛选误当导出范围。
- Copy 写入系统剪贴板；Markdown、Text、GBK CSV、JSON v1 通过 DocumentViewPicker 保存。Copy/Markdown/Text 可按独立导出排序合并相邻同名章节；CSV/JSON 不合并。导出排序与列表排序分开持久化，切换字段保留方向，重复点击当前字段才反向。
- CSV 使用 HarmonyOS 官方 `util.TextEncoder.create('gbk')`，写入前用 GBK `TextDecoder` 严格回解；无法无损表示时在打开/截断目标文件前失败，不静默写替换字符。其它格式使用 UTF-8。原版书签按普通导出记录写出，CSV color 为 `#` 加进度值、JSON color 为进度字符串。
- 文件写入保留短写循环、零进度拒绝、finally 关闭和 picker 取消/会话失效保护；复制仅在 `setData` 成功后提示。

实际页面逻辑在[原生页面](<../entry/src/main/ets/pages/Index.ets>)，命名ID、可见全选和刷新保留规则在[选择辅助模块](<../entry/src/main/ets/data/NotesSelection.ets>)。

## 回归与构建证据

- 导出纯逻辑专项回归：[tests/notes-export.test.cjs](<../tests/notes-export.test.cjs>)，覆盖 Copy/Markdown/Text 精确空白、相邻章节合并、CSV 引用/CRLF/无尾换行、JSON v1 字段顺序/书签进度色、独立排序与文件名。
- 本批联合回归目录：[tests/notes-export-final-20261211/](<../tests/notes-export-final-20261211/>)：宿主 **222/222**、阅读统计 **14/14**、命令 PASS、ZIP PASS；测试使用宿主转译与适配器，不模拟 ArkUI 手势、DocumentViewPicker、剪贴板系统服务或真机生命周期。
- Hvigor / ArkTS 构建：**成功，退出 0**；34 个任务全部执行、耗时 4 分 31 秒，隔离输入 **60** 项并在构建后重新核对源码哈希。日志见[tests 目录构建输出](<../tests/notes-export-final-20261211/build-final.log>)。构建仍保留可抛异常、`getContext` 弃用、模块 SemVer 和无 signingConfig 警告，不称零警告或已签名。
- HAP 静态核验：**通过，退出 0**；[核验日志](<../tests/notes-export-final-20261211/hap-verification.log>)：1,501,695 字节、SHA-256 `a576789d0e158c05debc57b93f8e9cc5daa821199bb3c9c5a0dd4e6fcec6bd7d`、bundle `com.example.harmonyreader`、phone、目标 API `260001026`、最低 API `50000012`、ArkTS 字节码 **798,124**、阅读器资源 20 项、包条目 28、无 INTERNET 权限；明确为**未签名**且无匹配 debug profile。

本批未签名 HAP：[PaperBoat-notes-export-20261212-unsigned.hap](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)；构建日志副本：[build-notes-export-20261212.log](<../deliverables/build-notes-export-20261212.log>)。上一批 HAP 与日志按历史保留，不覆盖。

## 尚未通过项

NOTE-07的选择集五格式导出已经实现；真实长按与点击仲裁、列表刷新/布局、剪贴板与系统文件选择器仍需真机验证。后续MD5和导出回执修复详见[最新指纹验证](<fingerprint-verification.md>)。NOTE-08的书签JSON导入、混合本机往返、完整Anx往返及Anx数据库/备份/WebDAV互操作仍按[验收矩阵](<anx-v1.15.0-beta.3-matrix.md>)待实现/待验。不可用按钮、宿主测试或未签名HAP代替这些证据。
