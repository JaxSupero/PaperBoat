# Anx Reader v1.15.0-beta.3 对齐验收矩阵

## 固定基线

- 上游仓库：[`Anxcye/anx-reader`](https://github.com/Anxcye/anx-reader)
- 版本：[`v1.15.0-beta.3`](https://github.com/Anxcye/anx-reader/tree/ba108a33dc54b276f1e1689ca7a92260d6d4b394)，commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`（已发布预览版，非稳定版）。
- OS 目标：当前纸舟只支持 HarmonyOS 手机；ArkTS / ArkUI Stage + ArkWeb，保留 PaperBoat 品牌。上游实际基准采用其 tag 的中文 README、lib/page 页面／设置路由、服务调用链和实际渲染器实现；README 的勾选仅作索引，必须由实际入口核实。
- 代码许可：Anx Reader MIT；复用源码时保留上游版权、MIT 许可和明确的本地改动记录。[许可原文](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/LICENSE)
- 当前成熟功能起点见[工程 README](../README.md)；本矩阵才是本项目完整目标和验收范围。

## 状态定义与完成规则

- `待实现`：项目入口 / 行为尚未实现，不代表上游缺少该功能。
- `待原版往返`：需要真实 Anx 生成的数据、数据库或隔离 WebDAV 双客户端验证。
- `待服务凭据`：代码存在但需要用户持有的 AI / 翻译 / TTS / WebDAV 服务账号和 Key 才能端到端验收。
- `待真机`：需真实 HarmonyOS 手机、系统能力、授权或设备交互证据；模拟器、宿主测试及桌面 Edge 不得替代。
- `排除（上游未完成）`：固定上游没有可验收的完整产品能力；不会仅因存在 JS 模块或 enum 就纳入 100% 分母。
- 状态在有新证据时逐项更新；“部分已实现”、按钮存在、fake/mock 测试、代码编译成功都不记为通过。
- **整体完成仅当所有“必验”条目实际实现，指定证据均通过，待服务凭据 / 原版互操作 / 真机状态清零。**不使用估算百分比。

> 证据约定：`源码`指同一固定tag的实际页面／服务，不是默认分支；`本地`指当前 ArkTS / ArkWeb实现与指定测试；`设备`指真机逐步记录；`互操作`指用原版生成的数据或隔离账户双客户端往返。

## 1. 导航、布局、引导与品牌

| ID | 验收项 | 原版基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| NAV-01 | 五项主导航及可见性开关 | 书架、统计、AI、笔记、设置；偏好可隐藏指定导航并正确保持选中页。 | 部分：书架/统计/笔记/设置可用；统计、笔记可见性以原版键持久化，隐藏当前页回书架；AI及其可见性仍待实现，真机待验 | [本批导航统计记录](<navigation-statistics-verification.md>) / [偏好重启](<../tests/reading-stats.test.cjs>) / [页面竞态](<../tests/native-page.test.cjs>) |
| NAV-02 | 手机底部浮动导航 | 浮动半透明效果、滚动隐藏和回显、触觉反馈、AI入口按基线弹层行为。 | 部分：半透明圆角浮动Dock已接入；滚动自动显隐、触觉与AI弹层待实现，真实布局待真机 | [本批导航统计记录](<navigation-statistics-verification.md>) / 设备截图与滚动手测 |
| NAV-03 | 宽窗口导航 | 宽窗口导航Rail；内容不被挤压且页面切换等价。 | 部分：>600vp切换侧栏，四个已实现页面共用相同操作与可见性；编译通过，窗口布局和大字待真机 | [本批导航统计记录](<navigation-statistics-verification.md>) / 设备或窗口截图 |
| NAV-04 | 系统栏、沉浸、阅读页显隐 | 阅读页系统栏/状态栏策略、底部阅读工具栏、阅读正文焦点恢复。 | 部分：上下阅读工具栏默认隐藏，中区点击浮层滑入/收起；左右点击翻页，长按/选文/图片/链接/批注/面板均抑制误触；Edge42项与宿主通过，系统栏/焦点仍待真机 | [本批点击阅读证据](<bookmark-import-verification.md>) / 真机返回与焦点测试 |
| NAV-05 | 新手引导、语言初始化 | 上游引导流程与系统语言回退；完成后重启不重复，未支持语言回退规则匹配。 | 待核基线 | 固定tag `onboarding_screen.dart` / 首启清数据真机 |
| NAV-06 | 关于、版本、更新日志及检查更新 | 入口、已知更新/无更新/失败状态符合固定tag；远端检查不可用时明确报错。 | 待实现 | 固定tag About/Changelog / 网络测试 |
| NAV-07 | PaperBoat品牌及第三方许可 | UI不复制Anx商标作为本应用品牌；复用文件保留MIT与源码来源。 | 进行中/全量复核 | `THIRD_PARTY_NOTICES.md` / HAP资源核验 |

## 2. 书架、分组、标签和书籍管理

| ID | 验收项 | 原版基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| SHELF-01 | 书架布局和书卡 | 封面、书名、作者、阅读状态及各显示/无封面状态；纸舟视觉按固定tag对照。 | 部分基础 | 固定tag `bookshelf_page.dart` / 同尺寸图片对照 |
| SHELF-02 | 搜索及组合筛选 | 书名/作者搜索、未开始/在读/已读、格式、标签组合；固定tag先过滤再按直接groupId聚合。纸舟额外保留组筛选。 | 本地组合过滤已实现，标签选择仅存内存；过滤后同组≥2本显示文件夹、仅1本显示书卡。完整原版UI、真机及互操作仍待验 | [标签组合筛选](<tags-verification.md>) / [文件夹调用链与差异](<folders-verification.md>) / [筛选回归](<../tests/book-tags.test.cjs>) |
| SHELF-03 | 排序与方向 | 书名、作者、最近阅读、进度、导入时间及升降序，排序重启保留且不篡改保存顺序。 | 本地五字段及升降序、旧偏好回退、组合过滤/重启与无原数组修改回归通过，Hvigor已构建；真机UI待验 | [详情/排序验证](<book-details-verification.md>) / [页面](<../tests/native-page.test.cjs>) / [偏好重启](<../tests/text-import.test.cjs>) |
| SHELF-04 | 书架文件夹交互 | 拖书到另一本书创建组、拖书到已有组加入；打开后改名、移出单书、解散。固定tag锁定文件夹拖拽，只按直接groupId聚合；parent_id/移动子组DAO未接入已核书架UI。 | 本地已接入拖放、文件夹预览/打开/改名/移出/两步解散、分页与阅读返回恢复；单事务数据及页面回归通过。真机拖放、视觉和原版数据往返待验；不把未证实的嵌套UI加入基线 | [固定源码研究、差异与验证](<folders-verification.md>) / [真实SQLite](<../tests/text-import.test.cjs>) / [页面](<../tests/native-page.test.cjs>) |
| SHELF-05 | 独立多标签 | 单书多个标签、标签列表、颜色、名称编辑/删除、无标签筛选；不与文件夹混为一类。 | 部分本地实现：独立多对多、全局/单书入口、颜色即时保存、名称显式保存、全局两步确认删除及事务/失败恢复已完成；同名创建复用旧ID旧色，改名允许同名；列表插入序/颜色/数据结构有明确差异，真机与Anx互操作待验，AI应用标签未接入 | [本批行为、差异及HAP](<tags-verification.md>) / [冻结源码差异](<../tests/tags-detail-final-20261212/source-review.diff>) / [最终证据绑定](<../tests/tags-detail-final-20261212/final-verification.json>) |
| SHELF-06 | 书籍详情 | 改封面/书名/作者、半星评分、标签、格式、导入日、最近阅读日、逐日阅读时长。 | 本地已实现并通过宿主回归及Hvigor构建：详情页、手动元数据保护、半星评分、封面受控替换、标签入口及50日分页阅读历史；系统选图/图片渲染、设备布局与Anx UI/数据往返仍待验 | [上游详情研究](<../tests/tags-detail-final-20261212/upstream-baseline.md>) / [实现与差异](<book-details-verification.md>) / [最终回归与HAP](<../tests/book-details-final-20261212/final-verification.json>) |
| SHELF-07 | 底部书籍菜单 | 分享原文件、确认替换（新旧大小与警告）、删除软删、释放本地文件、打开详情；每项有取消/失败状态。 | 部分：删除确认 | 固定tag书卡/底部菜单 / 文件及数据库回归 |
| SHELF-08 | 多文件导入 | DocumentPicker多选、最多项及格式限制核实、逐文件独立错误、重复MD5检查、导入计数和取消当前批次。 | 部分：TXT/EPUB批量 | 固定tag `service/book.dart` / 真选择器+fixture |
| SHELF-09 | 重复检查 | 按上游MD5/身份规则检测、用户可理解地保留或处理重复书，不能以同名替代内容去重。 | 部分：完整原文件MD5默认跳过重复；可选择保留原ID、元数据、进度、笔记、分组和统计的受控revision重新导入；宿主事务/并发/文件故障回归通过，真选择器与设备待验 | [本批书签/重复书证据](<bookmark-import-verification.md>) / [真实文件SQLite回归](<../tests/book-dedup.test.cjs>) |
| SHELF-10 | 文件分享接收 | 从系统分享文本/书籍到应用并执行合法导入，返回不丢初始路由。 | 待实现 | 固定tag receive_share / Harmony分享源真机 |
| SHELF-11 | PDF/MOBI/AZW3/FB2书籍管理 | 导入、元数据、详情、封面、替换与删除覆盖四种格式。 | 待实现 | 固定tag导入白名单 / 每格式独立样本 |

## 3. 阅读器、排版、搜索和选文

| ID | 验收项 | 原版基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| READ-01 | 阅读页启动和恢复 | 六格式阅读器按原位置/章节重开；加载、损坏、无权限有行动明确的错误与重试。 | 部分：TXT/EPUB | 各格式关闭重开/损坏fixture/真机 |
| READ-02 | 目录与跳转 | 分层目录、目录搜索/过滤实际选项、长标题、章节跳转后精确位置。 | 部分基础 | 固定tag TocWidget / 章节样本+CFI验证 |
| READ-03 | 正文导航 | 页码/进度、上一页下一页、进度滑块、翻页/滚动、触摸区域与按键准确。 | 部分基础 | 固定tag epub_player / 浏览器+真机手测 |
| READ-04 | 排版数值 | 字号、字重、行距、字距、段距、缩进、标题、左右/上下边距、对齐、列数；词距在模型中存在但已核可达UI未发现控件。 | 本地新增15项深度排版、旧四字段偏好兼容与独立留白、自动/手动分栏已实现；宿主/Edge计算样式及锚点批注/Hvigor通过。词距作为纸舟扩展；默认、字号/行距范围与自动对齐仍有差异，真机待验 | [八份固定源码与验证](<reading-style-verification.md>) / [最终证据](<../tests/reading-style-20261215/final-verification.json>) |
| READ-05 | 字体和书籍样式 | 导入/选择字体、样式启用开关、书籍CSS处理、字体缺失/无效回退与持久化，在线字体下载和Custom CSS。 | 部分：通用字体族、书籍样式开关、离线TTF/OTF及自定义CSS编辑/启停/显式保存已本地实现；CSS仅作用正文、限制资源加载，兼容旧偏好且不升v9。真实TTF、宿主/Edge与Hvigor有证据；在线下载、真实OTF引擎、CSS编辑器/软键盘及ArkWeb真机仍待实现或待验 | [CSS本批验证](<custom-css-verification.md>) / [字体](<font-custom-verification.md>) / [排版](<reading-style-verification.md>) |
| READ-06 | 主题和背景 | 原版主题、配色、背景图导入、模糊/透明度/cover或stretch设置、书内标题主题处理。 | 部分：三主题 | 固定tag theme/bgimg / 资源释放及视觉差分 |
| READ-07 | 阅读布局与屏幕 | 单/多栏、阈值、分页/滚动、全屏/屏幕常亮、状态栏隐藏、系统字体及屏幕旋转。 | 部分：自动/单/双栏、阈值、横竖排和分页/滚动本地已实现，真实Edge横竖窗口/图片/锚点通过；系统全屏/常亮/栏隐藏和设备旋转待实现或待验 | [排版与实际分栏几何](<reading-style-verification.md>) / 真机旋转、系统栏测试 |
| READ-08 | 页眉页脚阅读信息 | 区域配置左右/中/右项目、边距、字体大小、目录标题/时间/电量/进度等。 | 待实现 | 固定tag reading_info / 日期/电量假时钟接口与真机 |
| READ-09 | 九区手势和鼠标/键盘 | 完整命中区域配置及翻页/菜单/音量/键盘行为，输入焦点不误触。 | 部分：五种固定预设、九区逐格八动作和键盘开关本地已实现；草稿保存/菜单可达性、会话与原生弹层保护、输入焦点防误触有宿主/Edge/Hvigor证据。正文外留白/极端边距覆盖、音量键和设备交互未完成或待验 | [固定源码、差异与本批验证](<controls-ui-verification.md>) / [最终回执](<../tests/controls-ui-20261230/final-verification.json>) |
| READ-10 | 章节切分规则 | EPUB/TXT规则和预设导入、优先级、重开结果一致；长文不造成阻塞。 | 待基线核实 | 固定tag chapter split / 固定样书目录比对 |
| READ-11 | 书内全文搜索 | 搜索设置和结果、原文片段、进度、取消、跨节点位置、跳章精确CFI；六格式支持情况逐项核验。 | 部分：TXT/EPUB | Edge真实DOM/格式搜索fixture |
| READ-12 | 全局书籍/笔记搜索 | 独立全局检索；笔记结果按书分组/状态；点击跳转到对应CFI。 | 部分：TXT/EPUB全局搜索书名/作者及批注/书签本地已实现，结果按书分组；书目按已保存位置打开、笔记/书签按CFI跳转；软删差异、真机UI及原版往返待验 | 固定tag `search_page.dart` / [本批记录](<global-search-verification.md>) / 数据及页面回归 / 真机 |
| READ-13 | 选文坐标和上下文菜单 | 长按/拖动真实文本Range；菜单定位避开屏幕边缘和键盘，关闭后恢复正文焦点。 | 部分：Range/CFI桥接、原生编辑；避让/真机待验 | [Edge 40项回执](<../tests/annotation-browser-fixed-20261211/verification-receipt.json>)、[原生回归](<../tests/annotation-final-20261211/host-runs.json>) |
| READ-14 | 选文操作 | 复制、选区搜索的弹出/全屏/外部三模式、翻译、朗读、AI、分享、写想法、标记和删除。 | 部分：标记/想法/删除及本机剪贴板复制已实现；新增最多100字符的书内搜索为纸舟扩展，保护未保存想法。复制竞态与搜索流程通过宿主回归；系统剪贴板真机待验，原版网络搜索三模式、分享/翻译/朗读/AI仍待实现 | [选文行为与原版差异](<controls-ui-verification.md>) / [页面回归](<../tests/native-page.test.cjs>) |
| READ-15 | 选区书签和快照 | 原文range和CFI与后续标记一致；导航异步、换书/关闭/系统返回无旧位置写入。 | 部分：宿主/Edge已验，真机待验 | [书签和批注跨会话回归](<../tests/native-page.test.cjs>)、[真实Range/CFI](<../tests/annotation-browser-fixed-20261211/results.json>) |

## 4. 批注、想法和笔记管理

上游颜色来自固定tag `lib/constants/note_annotations.dart`：`#66CCFF`、`#FF0000`、`#00FF00`、`#EB3BFF`、`#FFD700`；类别为 `highlight`、`underline`。其颜色透明度只用于阅读器呈现，不写入六位原色hex。

| ID | 验收项 | 原版基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| NOTE-01 | 选区批注类型/颜色 | 高亮和下划线×5基线色，选项变化后渲染、存储、重开一致。 | 部分：原生/SQLite/Edge通过，真机待验 | [两类五色及保存回归](<../tests/native-page.test.cjs>)、[Edge 40项](<../tests/annotation-browser-fixed-20261211/results.json>) |
| NOTE-02 | 精确锚点渲染 | Anx CFI互通；跨节点、分页、字体变更、拆章后批注命中正确范围，不偏移选区。 | 部分：真实Range/跨章绘制，原版往返待验 | [Overlayer与CFI证据](<../tests/annotation-browser-fixed-20261211/diagnostics.json>)；无效CFI独立隔离 |
| NOTE-03 | 想法编辑和删除 | 增改想法不改原选文/CFI；二次确认删除、软删/不可恢复按原版实读行为。 | 部分：编辑/确认删除已实现；原版/真机待验 | [持久化及事务](<../tests/text-import.test.cjs>)、[同选区后续草稿/切书回归](<../tests/native-page.test.cjs>) |
| NOTE-04 | 自动标记和默认选择 | 自动选文高亮开关、默认类型/色记忆及已有标记点击/编辑。 | 部分：自动标注/默认记忆及入口隔离已实现，宿主与编译通过；真机待验 | [本批证据和保护差异](<annotation-defaults-verification.md>)、[默认/重开回归](<../tests/annotation-defaults.test.cjs>)、[菜单/异步语义](<../tests/native-page.test.cjs>)；同CFI旧想法及创建时间受保护 |
| NOTE-05 | 单书笔记页 | 时间/CFI排序与方向、按类型×颜色筛选、显示书签开关。 | 部分：排序/十组合/书签开关已实现，宿主和编译通过；真机待验 | [本批证据](<notes-view-verification.md>)、[语义回归](<../tests/notes-library.test.cjs>)、[页面和异步边界](<../tests/native-page.test.cjs>)；原版简化CFI比较，超大非标准组件边界仍保留 |
| NOTE-06 | 全局笔记页 | 按书分组、书籍信息/空态、搜索与点击跳转。 | 部分：按书卡片统计高亮/下划线/书签；独立跨书检索书名/作者及笔记/书签，点击按保存位置或精确CFI打开并返回搜索页；软删计数差异、真机与原版往返待验 | 固定tag `home notes` / [本批验证记录](<global-search-verification.md>) / [数据回归](<../tests/text-import.test.cjs>) / [页面回归](<../tests/native-page.test.cjs>) |
| NOTE-07 | 笔记多选管理 | 长按多选/全选、选择数、批量删除确认、批量导出；不是书架批量模式。 | 部分：单书长按/点击多选、命名空间ID、可见行全选、隐藏选择保留、两步确认逐条硬删除和部分失败保留已实现；选择集与整书 Copy/Markdown/Text/GBK CSV/JSON v1 已实现，JSON含核验MD5、独立导出排序和编码失败保护；真实长按/布局及系统剪贴板/选择器待真机 | [本批验证记录](<notes-selection-verification.md>) / [页面与选择回归](<../tests/native-page.test.cjs>) / [MD5与导出最终证据](<fingerprint-verification.md>) |
| NOTE-08 | 笔记导入/导出 | 复制、Markdown、TXT、CSV(编码按原版)、JSON v1；身份fingerprint校验、Anx原生格式往返。 | 部分：五格式导出与原文件MD5核验、JSON v1混合批注/书签导入及本地往返已实现；保留想法/创建更新时间/进度/空摘录，混合批次一次事务且书签冲突保留旧项；真实原版客户端崩溃未生成可用JSON，原版往返与系统能力仍待验 | [混合往返/迁移/事务证据](<bookmark-import-verification.md>) / [解析预算与日期](<../tests/notes-transfer.test.cjs>) / [实际SQLite](<../tests/text-import.test.cjs>) |
| NOTE-09 | 笔记分享卡片 | 分享模板、布局、封面/颜色/引文/书名参数及无分享目标失败态。 | 待核UI | 固定tag book_share / Harmony Share真机 |

## 5. 统计、数据、存储、备份与同步

| ID | 验收项 | 原版基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| STAT-01 | 统计口径 | 按书逐日时间与阅读会话，明确后台/暂停/午夜区间，允许操作按原版语义生效。 | 部分：前台逐书毫秒、跨本地午夜、幂等重试和distinct会话已实现；旧未关联时长与移除书籍历史保留；原版排行删除/撤销未实现，真机待验 | [本批证据与差异](<navigation-statistics-verification.md>) / [时钟与SQLite回归](<../tests/reading-stats.test.cjs>) |
| STAT-02 | 年/月/周/日统计 | 日历范围、总量、会话数、逐书排行/历史图表及筛选对照。 | 部分：独立日/周/月/年/全部页，全历史汇总/排行不被年历截断，按年365/366天有界日历/年份直达、12月汇总及点月下钻、选日排行/点书返回已实现；原版完整交互与设备待验 | [本批全部历史证据](<dashboard-verification.md>) / [前批导航统计](<navigation-statistics-verification.md>) / [合成SQLite账本](<../tests/reading-stats.test.cjs>) / [页面竞态](<../tests/native-page.test.cjs>) |
| STAT-03 | 阅读热力图 | 日期网格/颜色范围、时区和无记录日正确。 | 部分：全部历史可按年份查看补零网格，年历最多366天；五档颜色、闰年与DST通过；原版连续opacity/全部年份呈现未完全对齐，视觉待真机 | [本批全部历史与差异](<dashboard-verification.md>) / [前批日期网格证据](<navigation-statistics-verification.md>) |
| STAT-04 | 自定义仪表板 | 添加/移除/排序/尺寸和各数据tile，重启布局保留；随机高亮真实关联批注。 | 部分：13类/默认9卡真实数据、固定span、添加/移除/拖动/箭头排序、最后卡保护、显式保存/取消/失败恢复和重启已实现；近7/30累计曲线与TopBook独立近30日小图已接入；原版翻转细节/错落布局和设备待验 | [本批证据](<dashboard-verification.md>) / [布局回归](<../tests/dashboard-layout.test.cjs>) / [SQLite与页面回归](<../tests/dashboard-final-20261212/confirmed/host-runs.json>) |
| DATA-01 | 旧纸舟数据迁移 | v1-v3逐版升级书籍、目录、进度、书签、阅读记录、设置不丢；迁移失败保留可恢复旧库。 | 部分本地实现：现纸舟v9，不等于Anx schema；v7→v8增加独立标签表，v8→v9增加book_details，均在版本事务内增量升级；v8书籍/标签/关系/历史/偏好保留及详情迁移、回滚测试通过；既有v1/v2/v4/v5/v6回归保留，完整v3、真机及Anx互操作待验；旧v8构建拒绝v9，不得直接降级 | [标签迁移](<tags-verification.md>) / [详情迁移记录](<book-details-verification.md>) / [SQLite升级回归](<../tests/reading-stats.test.cjs>) / [最终证据绑定](<../tests/book-details-final-20261212/final-verification.json>) |
| DATA-02 | Anx v7 schema和兼容层 | 保留整数ID、路径、软删、MD5、未知字段、tag sentinel和层级分组；不是直把纸舟db替换。 | 待互操作设计 | 原版产生的v7库/SQLite字段diff |
| DATA-03 | Anx原版备份互通 | Anx备份导入；兼容导出可由原版恢复；资源、CFI、偏好和关系一致。 | 待原版往返 | 原版v3 zip/恢复截图/文件+DB diff |
| DATA-04 | 纸舟自身备份 | 快照一致性、包含需要的书籍/封面/字体/背景/笔记/偏好；原子恢复、限制路径遍历。 | 待实现 | 中断/损坏/空间不足/恶意zip测试 |
| SYNC-01 | WebDAV协议设置 | URL/账号/密码、安全存储、检测和配置反馈；WebDAV才是基线已实现协议。 | 待服务凭据 | 隔离DAV服务、各状态响应 |
| SYNC-02 | Anx数据库v7 WebDAV快照 | `anx/database7.db`按基线整库与版本/更新时间规则交换；不冒充记录级merge。 | 待原版往返 | 隔离DAV + 原版客户端双向同步 |
| SYNC-03 | Anx资源同步与释放空间 | `anx/data/file`,`cover`、删除行为、按需下载、release后重下及引用安全。 | 待原版往返 | 原版客户端及资源校验清单 |
| SYNC-04 | 冲突/中断恢复 | 空库拒传、版本差异、WAL快照、时间漂移、重定向、断网/部分传输可恢复，原有数据先备份。 | 待服务+故障注入 | 受控DAV代理和数据库哈希 |

## 6. 听书、翻译、AI与其他服务

| ID | 验收项 | 原版基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| TTS-01 | 四类TTS设置与协议 | System、Aliyun、Azure、OpenAI；所需endpoint/region/key/voice/语速音调和错误态。 | 待实现+凭据 | 本机Kit声明/云账号联调 |
| TTS-02 | 朗读正文联动 | 选文起读、按句高亮、位置同步、章节前后跳、顺序播放/预取/取消/重试。 | 待实现 | TXT/EPUB跨章fixture+真机 |
| TTS-03 | 后台音频和系统控件 | 锁屏继续、AVSession通知元信息/控件、焦点、耳机拔出、电话打断、暂停恢复、睡眠计时。 | 待实现+真机 | 30分钟后台/蓝牙/来电设备测试 |
| TR-01 | 选区翻译服务列表 | 固定tag可选Web和API provider；当前仍有效的后端、请求协议与限制逐个核对。 | 待核服务 | 原版翻译设置+可用credential |
| TR-02 | 可视段落全文翻译 | 按IntersectionObserver/当前段落懒翻译；原文/译文/双语模式；取消、缓存、换书隔离。 | 待实现 | 长章自动滚动/回跳与CFI测试 |
| TR-03 | 简繁转换 | 按tag字符映射变更正文节点并保持定位/批注。 | 待实现 | 原版映射回归+混合文字EPUB |
| AI-01 | 供应商配置中心 | OpenAI compatible/Claude/Gemini协议及内建供应商、自定义、模型选择、多key轮转、reasoning effort、连接流式预览、限流。 | 待实现+凭据 | 假SSE协议测试+真实provider |
| AI-02 | AI面板行为 | 自适应/分屏/弹窗、左/右/底部位置、拖动大小持久化、字体和模型切换、聊天历史/取消。 | 待实现 | Layout状态测试+真机 |
| AI-03 | 完整15项工具 | 计算器；当前时间；思维导图；正文搜索；书架查询/整理；笔记搜索；阅读历史；当前书元数据/目录/章节；按href章节；标签列表/书籍标签/应用标签。 | 待实现 | tool schema golden + 每工具一次调用 |
| AI-04 | Agent工具状态和写操作 | tool-call分片、三协议输入输出、异常/取消；整理书架/标签写操作须先显示方案并让用户确认。 | 待实现 | 15工具参数矩阵+误执行保护 |
| SRV-01 | HTTP代理和信任配置 | 代理的设置、连通测试和适用范围；证书信任行为需安全审视，不能以“安全”名义默认信任任意证书。 | 待实现/边界设计 | TLS fixture、代理/SSE/下载测试 |
| SRV-02 | 存储/字体/背景资源 | 占用量、释放、管理导入资源；删除前依赖检查，不能破坏阅读中资源。 | 部分：本地字体限额、内容去重、两步删除及替代偏好保存屏障已实现；旧目录记录无GC，全局占用量/背景/其它资源管理仍待实现，真机待验 | [字体存储及限制](<font-custom-verification.md>) / 文件系统与页面回归 |
| SRV-03 | 商店/IAP差异 | 上游购买凭据不可复用；只有明确要求且提供鸿蒙商品/沙盒配置后实现，不能虚构已接渠道。 | 待范围决策/独立依赖 | 商店沙盒和实际凭据 |

## 7. 平台行为、安全与数据完整性

| ID | 验收项 | 固定基线 / 通过条件 | 当前状态 | 证据 |
|---|---|---|---|---|
| SEC-01 | 出版物隔离 | 书籍脚本不可执行、受控CSS/资源、无凭据暴露、只允许所需能力；阅读云服务由原生代理。 | 已有基础，扩展时须复测 | CSP adversarial测试、ArkWeb请求清单 |
| SYS-01 | 系统分享/文件/剪贴板/图库 | import/export/分享/保存路径走鸿蒙系统能力，授权取消与拒绝显示状态。 | 部分：TXT/EPUB导入、笔记保存和复制已接入；系统分享/图库与真机待验 | Harmony系统文件选择器/分享目标 / [本批导出记录](<fingerprint-verification.md>) |
| SYS-02 | 无障碍与大字 | 读屏标签/顺序/操作名/对比度、系统大字时弹层与阅读可用。 | 待基线核查 | 真设备VoiceOver/TalkBack等效工具记录 |
| SYS-03 | 横竖屏/前后台/生命周期 | 旋转/中断后恢复阅读和声音；后台与页面释放边界正确。 | 部分生命周期逻辑 | 真机生命周期/进程恢复日志 |
| COMP-01 | 版本/构建矩阵 | 固定HarmonyOS API范围，Debug/Release构建与签名状态逐一记录。 | 开发机有既有构建 | Hvigor日志/包核验/设备 |

## 8. 不计入固定tag“100%”分母的上游未完成项

| 项 | 依据 | 处理方式 |
|---|---|---|
| OPDS书源 | 固定版本中文README仍标记开发中；模块文件存在不等于应用有完整路由。 | 除非用户另要求扩展，不把未实现OPDS当作Anx基线已完成。 |
| FTP/S3/Google Drive/OneDrive/Dropbox | SyncClientFactory只注册WebDAV，其他为未实现分支。 | 不建空入口冒充基线；有新范围时单独设计。 |
| 漫画(CBZ/FBZ) | 部分foliate分流代码存在，但基线产品导入白名单不含对应扩展名；无CBR/RAR完成证据。 | “上游解析代码存在/产品入口待核”，不能计为基线已支持。 |
| Wi-Fi传书 | 上游本地server只绑定127.0.0.1并提供阅读资源，不是LAN上传。 | 不写成原版功能；若做PaperBoat扩展，单列安全与配对验收。 |
| 回收站恢复 | `isDeleted`软删/统计页撤销不等于有持久可恢复书架回收站。 | 不宣传回收站；矩阵会依据全量源码路由/DAO再核实入口。 |
| PDF OCR | 基线PDF.js渲染/文本层非OCR；扫描PDF无可抽取文字时不能承诺搜索、TTS或翻译。 | 以原版可见PDF行为为准，OCR作为独立扩展。 |

## 9. 首批确定执行项和证据规则

第一批真实选文、两类五色批注、想法编辑/确认删除、v4增量批注库及Anx Notes JSON v1五色子集已完成本地实现。2026-12-11宿主157/157、Edge40/40、ZIP9/9、命令PASS、Hvigor34项构建及HAP资源核验通过；待真机、原版往返、默认偏好和其它笔记能力仍按各行保留。[本批验证与产物](<verification.md>)。

NOTE-05本地排序/筛选/书签开关已经接入，并使用原版全局排序键；刷新保留临时筛选，新阅读会话恢复全开。全量批注与可见列表分离，隐藏记录仍参与正文恢复和整书导出。实际构建和当前源码证据见[本批记录](<notes-view-verification.md>)。NOTE-04自动标记/默认偏好也已完成本地接入，[独立证据](<annotation-defaults-verification.md>)明确记录同CFI数据保护与原版错误行为的修正。NOTE-06全局笔记卡片与独立跨书搜索本地实现和构建通过，软删语义差异、原版往返与真机UI仍待验，见[本批记录](<global-search-verification.md>)。NOTE-07多选和五格式导出、MD5与导出修复的历史证据见[记录](<fingerprint-verification.md>)；混合书签JSON/事务本地往返、重复书MD5跳过/受控重导入与默认隐藏点击阅读已完成，见[后续记录](<bookmark-import-verification.md>)。导航统计完成四入口、统计/笔记可见性和侧栏、纸舟v7逐书归属、日/周/月/年及排行，见[该批记录](<navigation-statistics-verification.md>)。全部历史与13类/默认9卡仪表板已完成本地接入与构建，详见[证据和原版差异](<dashboard-verification.md>)。

独立多标签完成书架全局/单书管理、AND/无标签临时组合筛选及纸舟v8迁移；详情批次将本地数据库升级为v9，加入详情、半星评分和封面，之后修复POSIX封面路径别名。详情批次宿主354/354、统计75/75、命令/ZIP退出0，Hvigor34/34全执行、77项输入，HAP核验通过；[详情验证](<book-details-verification.md>)及[路径修复回执](<../tests/book-details-hardening-20261215/final-verification.json>)记录完整结果。文件夹批次基于新增两个固定Git blob重新核实SHELF-04，补齐单层拖放交互而不推定嵌套UI，见[文件夹证据](<folders-verification.md>)。本地标签结构、排序/颜色/硬删除及详情选图、页面布局差异继续保留，不把本地通过记为真机或Anx互操作通过。下一工作为深度排版、统计剩余交互及其余格式/备份同步/服务；AI应用标签、原版真实往返和设备验收继续待实现或待验。

排版批次完成15项本地设置、旧四字段偏好兼容、段距各半和自动/手动分栏映射、书籍样式与字体族选择、方向切换及不重复扣边距的大图布局；宿主382/382、统计75/75、Edge44/44及Hvigor34任务/77输入通过，详见[排版验证与默认差异](<reading-style-verification.md>)。后续[本地字体批次](<font-custom-verification.md>)加入TTF/OTF离线导入/管理/选择、UUID偏好、受控分块和字体失败回退，Edge默认全量76/76及Hvigor34任务/80输入通过。该字体批次的Custom CSS缺口已由下述12月30日批次补齐本地实现。在线字体下载、背景、其它格式、备份同步和服务继续推进，不把本地结果记为设备或Anx原版往返通过。

每个实现项的单元测试/真实数据库测试/Edge DOM测试/设备手测分别记录，不能互相冒充。关联的旧功能须回归。基于原版schema的单项数据交换不称完整Anx备份/WebDAV兼容；完整兼容状态只有双端往返成功才通过。

2026-12-30继续READ-05，补齐受控自定义CSS；保存、取消、停用保留、重开持久化、正文效果与CFI/批注恢复的本地证据见[本批记录](<custom-css-verification.md>)。本批保留此前未归档主题改动并重新构建；在线字体下载和背景仍待实现，整体验收未完成。

2026-12-30后续批次补齐READ-09的五种固定九区预设、逐格八动作、键盘开关与原生弹层裁决，以及READ-14的本机选文复制；新增书内选文搜索明确作为纸舟扩展，原版网络搜索三模式仍待实现。书卡次要操作收进更多菜单，原生页面/弹层与输入按钮统一主题；宿主439项、Edge85项及最终Hvigor构建的范围和真机边界见[本批记录](<controls-ui-verification.md>)与[最终回执](<../tests/controls-ui-20261230/final-verification.json>)。正文外留白/极端边距九区覆盖、音量键、设备剪贴板/触摸和原版往返未完成或待验，整体功能对齐仍未完成。

2027-01-01本地界面批次增加可调沉浸光感，启用分页动画，修正正文工具栏定位并增加直接章节入口。对应READ-02和READ-03的本地界面改进，光感为纸舟新增效果。构建与浏览器检查通过，新包签名及真机ArkUI验收待完成，详见[本批验证记录](<immersive-effects-verification-20270101.md>)。

2027-01-01后续本地批次将书架排序收进右上角二级菜单，统一 Dock 图标文字，减少底部边距；EPUB 改用 192 KiB 有界传输并减少打开后的查询。READ-02补齐单指横滑与点击共存、同章/跨章分层过渡和 RTL 手势，真实浏览器触摸与原生宿主裁决分别验证。详见[本批范围和证据](<navigation-gesture-verification-20270101.md>)；新版 ArkUI 几何与 ArkWeb 真机触摸仍待匹配签名安装后验收，不扩大整体验收结论。

2027-01-01覆盖/字体/系统边缘批次继续READ-02、READ-05与READ-07的本地进展：新增可选左右覆盖动画（默认仍为slide），以真实前后页DOM完成双向、RTL、跨章和fixed-layout过渡及临时资源清理；字体边界统一为单项32MiB、16项、当前引用合计256MiB、单块256KiB。已只读确认手机旧画面顶部123px、底部91px白带，本地改用expandSafeArea延伸背景绘制并保留内容安全区，Dock改为满宽54vp底座/44vp按钮，系统栏透明并随主题同步，阅读页底色匹配Web。本批实际Hvigor34/34任务通过；32MiB结构/传输测试不证明真机字体解码性能，原生与Web光感形状差异仍待真机视觉检查。新包未签名、未安装，现有profile包名不匹配；详见[本批验证与边界](<cover-font-insets-verification-20270101.md>)及[脱敏修前基线](<../tests/cover-font-insets-20270101/native-edge-baseline.json>)。系统全屏/栏隐藏、完整设备验收和其它矩阵项继续保留原状态，不据此扩大100%结论。

交接给后续会话时，更新目标阶段、具体文件/接口、真实测试命令和结果。不得使用此前验收过的旧HAP或历史GitHub Release宣称新功能已构建/发布。
