# Anx Reader 本地功能对齐记录

> 完整目标已由用户确认：复刻固定版本 v1.15.0-beta.3；本文件表格记录的是此前已完成的本地基础能力，不是完整功能范围。当前逐项目标及验收标准见[固定版本完整验收矩阵](<anx-v1.15.0-beta.3-matrix.md>)。

基线：[`Anx Reader v1.15.0-beta.3`](https://github.com/Anxcye/anx-reader/tree/ba108a33dc54b276f1e1689ca7a92260d6d4b394)，commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。上游功能以该固定版本页面、源码和实际调用链核验；不把默认分支、README勾选、空入口或解析器文件存在当成已交付证明。

## 本轮交付

| 能力 | PaperBoat 当前行为 | 本轮证据 |
| --- | --- | --- |
| 正文全文搜索 | TXT / EPUB 字面量、不区分大小写；分批结果、章节进度、停止、精确 CFI 跳转；200 条 / 每页 20 条 | [引擎实现](<../entry/src/main/resources/rawfile/reader/reader.js>)、[真实 Edge 搜索回归](<../tests/engine-browser.mjs>) |
| 搜索异常恢复 | 超限 EPUB 首章跳过后继续扫描；未访问 XHTML 与排版共用 HTML 回退；部分结果明确提示；过期请求隔离 | [命令回归](<../tests/engine-commands.mjs>)、[浏览器结果](<../tests/engine-output/results.json>) |
| 书架查找与整理 | 按书名 / 作者搜索；格式、状态、标签和分组组合筛选；最近阅读 / 导入 / 书名 / 作者 / 进度五字段升降序；偏好重启保留、50 项分页 | [书架逻辑](<../entry/src/main/ets/data/ShelfLibrary.ets>)、[页面测试](<../tests/native-page.test.cjs>)、[持久化测试](<../tests/text-import.test.cjs>) |
| 批量本地导入 | 文件选择器一次最多 50 本，顺序执行；单本失败继续；可在当前本完成后停止，显示精确计数 | [实际页面逻辑](<../entry/src/main/ets/pages/Index.ets>)及其[回归](<../tests/native-page.test.cjs>)；真实选择器交互待设备 |
| 删除确认 | 明确影响本机副本 / 进度 / 书签，保留原始文件；模态层拦截背景点击，移除中防重入和导航 | [页面实现](<../entry/src/main/ets/pages/Index.ets>)及[回归](<../tests/native-page.test.cjs>)；模态触控待设备 |
| 阅读统计 | 日/周/月/年/全部历史、逐书排行、补零热力及13类仪表板；前台opened后计时，后台暂停，本地午夜拆分，30秒检查点，幂等重试 | [运行时](<../entry/src/main/ets/data/ReaderRuntime.ets>)、[SQLite统计](<../tests/reading-stats.test.cjs>)、[仪表板验证](<dashboard-verification.md>) |
| 书架分组 | 拖书成组/加入、按筛选后直接成员显示文件夹，打开后改名/移出/两步解散；保留分组管理和额外筛选，每书一组、最多100组 | [本批验证与差异](<folders-verification.md>)、[页面](<../tests/native-page.test.cjs>)及[真实SQLite事务](<../tests/text-import.test.cjs>) |
| 底部 Dock | 书架/统计/笔记/设置切换、统计和笔记可隐藏，宽窗口侧栏，操作中导航保护；AI、自动隐藏、触觉待接入 | [导航验证](<navigation-statistics-verification.md>)、[原生页面](<../entry/src/main/ets/pages/Index.ets>)及[回归](<../tests/native-page.test.cjs>)；布局/真触控待设备 |
| EPUB 图片与预览 | 查询串 / 片段、中文 / 空格 / 百分号资源路径，SVG2 / xlink 嵌套位图修复；点图放大 / 适应 / 关闭，原生返回保留 CFI | [Edge 31 项](<../tests/engine-output/results.json>)含精确 RGBA 对照；[验证边界](<verification.md>) |
| 中文工作区构建 | 从迁移后的项目入口创建 F 盘英文构建快照，构建前后核对输入哈希并回写 HAP | [构建脚本](<../tools/build-project.mjs>)、[构建输入证明](<../tests/engine-output/build-workspace.json>) |
| 书籍详情、评分与封面 | 纸舟v9独立详情表；编辑书名/作者、半星评分、标签、封面、格式与导入/最近阅读信息、累计及逐日时长；封面写入校验后事务切换 | [最终验证与HAP](<../tests/book-details-final-20261212/final-verification.json>)、[详情验证记录](<book-details-verification.md>) |
| 深度排版 | 15项可选偏好、旧四字段兼容、书籍样式/通用字体族、段距各半、自动/固定分栏、横竖排、独立留白；重排锚点与批注保留，大图不重复扣边距 | [本批验证与差异](<reading-style-verification.md>)、[最终证据](<../tests/reading-style-20261215/final-verification.json>) |

已有的 TXT / EPUB 离线导入、正文排版、主题 / 字号 / 行距、分页 / 滚动、目录、书签、CFI 恢复和启动超时重试保留。应用中文名称“纸舟”、英文名称“PaperBoat”、包名 `com.example.harmonyreader` 保持不变。旧 Release 与交付目录保留；本轮产物另行保存，位置与校验值见[验证记录](<verification.md>)。

## 剩余差距

| 方向 | 上游固定版本声明 / 现状 | PaperBoat 剩余工作 |
| --- | --- | --- |
| 笔记与批注 | 两类五色、想法、混合书签列表、多选、五格式导出及分享卡片 | 本地批注、混合笔记、多选、五格式与JSON交换已实现；分享卡片、软删差异、原版往返和设备仍待完成 |
| 深度排版定制 | 字体、字重、字间距、段间距、页边距和背景 | 15项排版本地实现/Edge/Hvigor已通过；默认/字号行距范围/自动对齐有差异，自定义字体导入/下载/管理、Custom CSS、背景和真机仍待完成 |
| 阅读统计展示 | 日 / 周 / 月 / 年、全历史、热力图和仪表板 | 已接入周期/全部历史、逐书排行、按年补零热力和13类仪表板；原版opacity、错落布局、翻转及设备待验 |
| 更多格式 | EPUB / MOBI / AZW3 / FB2 / TXT / PDF | 当前仅 TXT 和 EPUB；新增解析器需独立评估设备内存与定位模型 |
| 同步、云端和 AI | WebDAV、云存储、AI 解释 / 翻译 / 摘要 | 当前完全本地离线，无网络权限；尚未实现 |
| 朗读与语言转换 | 多语音 TTS、睡眠计时、整书翻译、简繁转换 | 尚未实现；后续优先评估系统离线 TTS 的实际设备可用性 |
| OPDS | 上游在该版本标记为开发中 | 尚未实现 |
| 书架元数据 | 搜索、组合筛选、排序、重复书身份保护、详情、评分、封面及直接成员文件夹 | 拖书成组、加入、打开、改名、移出及解散已接入；底部菜单分享/释放本地副本、完整列表样式与真机视觉待验。固定tag未找到嵌套组UI调用链，parent_id字段不作为产品入口证据 |

历史本地功能对齐的第一批已见效；后续施工不再依据下表收窄目标，而按完整[验收矩阵](<anx-v1.15.0-beta.3-matrix.md>)逐项推进。操作 / 构建 / 真机证据仍分开记录，不能以宿主或浏览器测试代替设备验收。
