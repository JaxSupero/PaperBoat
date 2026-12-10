# Anx Reader 本地功能对齐记录

日期：2026-12-10（Asia/Shanghai）。本轮以工程既有的 [Anx Reader 固定参考版本](https://github.com/Anxcye/anx-reader/tree/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a)为基线；本次重新核对该版本的[官方功能说明](https://raw.githubusercontent.com/Anxcye/anx-reader/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a/README.md)。这是有范围的功能对齐，并非完整复刻，也不把上游支持项当成 PaperBoat 已实现项。

## 本轮交付

| 能力 | PaperBoat 当前行为 | 本轮证据 |
| --- | --- | --- |
| 正文全文搜索 | TXT / EPUB 字面量、不区分大小写；分批结果、章节进度、停止、精确 CFI 跳转；200 条 / 每页 20 条 | [引擎实现](<../entry/src/main/resources/rawfile/reader/reader.js>)、[真实 Edge 搜索回归](<../tests/engine-browser.mjs>) |
| 搜索异常恢复 | 超限 EPUB 首章跳过后继续扫描；未访问 XHTML 与排版共用 HTML 回退；部分结果明确提示；过期请求隔离 | [命令回归](<../tests/engine-commands.mjs>)、[浏览器结果](<../tests/engine-output/results.json>) |
| 书架查找与整理 | 按书名 / 作者搜索；格式、未读 / 在读 / 已读完组合筛选；最近阅读 / 导入 / 书名 / 进度排序；偏好重启保留、50 本分页 | [书架逻辑](<../entry/src/main/ets/data/ShelfLibrary.ets>)、[页面测试](<../tests/native-page.test.cjs>)、[持久化测试](<../tests/text-import.test.cjs>) |
| 批量本地导入 | 文件选择器一次最多 50 本，顺序执行；单本失败继续；可在当前本完成后停止，显示精确计数 | [实际页面逻辑](<../entry/src/main/ets/pages/Index.ets>)及其[回归](<../tests/native-page.test.cjs>)；真实选择器交互待设备 |
| 删除确认 | 明确影响本机副本 / 进度 / 书签，保留原始文件；模态层拦截背景点击，移除中防重入和导航 | [页面实现](<../entry/src/main/ets/pages/Index.ets>)及[回归](<../tests/native-page.test.cjs>)；模态触控待设备 |
| 阅读统计 | 今日 / 累计前台时长、阅读次数、最近七天；opened 后计时，后台暂停，本地午夜拆分，30 秒检查点，幂等重试 | [运行时](<../entry/src/main/ets/data/ReaderRuntime.ets>)、[SQLite 统计回归](<../tests/reading-stats.test.cjs>) |
| 中文工作区构建 | 从迁移后的项目入口创建 F 盘英文构建快照，构建前后核对输入哈希并回写 HAP | [构建脚本](<../tools/build-project.mjs>)、[构建输入证明](<../tests/engine-output/build-workspace.json>) |

已有的 TXT / EPUB 离线导入、正文排版、主题 / 字号 / 行距、分页 / 滚动、目录、书签、CFI 恢复和启动超时重试保留。应用中文名称“纸舟”、英文名称“PaperBoat”、包名 `com.example.harmonyreader` 保持不变。旧 Release 与交付目录保留；本轮产物已同步到 [v0.1.0-alignment.20261210](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-alignment.20261210)，位置与校验值见[验证记录](<verification.md>)。

## 剩余差距

| 方向 | 上游固定版本声明 / 现状 | PaperBoat 剩余工作 |
| --- | --- | --- |
| 笔记与批注 | 多种高亮颜色和样式、过滤、导出及分享卡片 | 当前只有位置书签；划线、批注、全文笔记管理与导出尚未实现 |
| 深度排版定制 | 字体、字重、字间距、段间距、页边距和背景 | 当前只有字号、行距、主题和阅读方式；自定义字体 / 边距 / 背景仍待实现 |
| 阅读统计展示 | 日 / 周 / 月 / 年统计与热力图 | 当前提供今日、累计、次数和七天明细；月年聚合、热力图、按书分析仍待实现 |
| 更多格式 | EPUB / MOBI / AZW3 / FB2 / TXT / PDF | 当前仅 TXT 和 EPUB；新增解析器需独立评估设备内存与定位模型 |
| 同步、云端和 AI | WebDAV、云存储、AI 解释 / 翻译 / 摘要 | 当前完全本地离线，无网络权限；尚未实现 |
| 朗读与语言转换 | 多语音 TTS、睡眠计时、整书翻译、简繁转换 | 尚未实现；后续优先评估系统离线 TTS 的实际设备可用性 |
| OPDS | 上游在该版本标记为开发中 | 尚未实现 |
| 书架元数据 | 当前基础书架可查找、排序和筛选 | EPUB 封面缩略图、自定义分组、重复书去重、编辑元数据和缓存修复仍待实现 |

下一批适合继续推进的本地能力是封面 / 元数据与分组、批注和导出；真实设备验收仍优先于扩大承诺。详细验证层次和限制见[验证记录](<verification.md>)，不要用宿主或浏览器结果替代 ArkUI / ArkWeb 真机结论。
