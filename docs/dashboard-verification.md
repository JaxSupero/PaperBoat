# 全历史统计与自定义仪表板本地验证

基线为 Anx Reader `v1.15.0-beta.3`、commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批在已完成的[导航统计版本](<navigation-statistics-verification.md>)上继续开发；数据库仍为纸舟 v7。本记录只证明实际代码、宿主逻辑/SQLite与本机构建，不代表原版客户端往返或鸿蒙设备验收。

## 已接入的行为

- 统计新增“全部”：总时长、会话数、非空书籍ID去重和默认逐书排行覆盖全部历史；日历每次只创建选中年份的365/366天，历史年份可直接选择，也可逐年前后移动。总量不被显示年份截断。选日只改变当天排行，期间摘要仍显示全范围；点月仍可下钻。
- 新增13类真实仪表板卡片，默认九张顺序与固定原版相同。卡片来自真实阅读批次、当前书籍、批注和书签，不按阅读进度补造过去时长。
- 编辑使用工作副本；添加、移除、拖动、上下箭头只改工作副本，至少保留一张；显式“保存”后才持久化。取消、系统返回或离开丢弃未保存调整。保存期间防重复提交和切页。未知/重复卡片ID被清理，全空恢复默认九张。
- 偏好使用原版键 `statisticsDashboardTiles`，在Harmony Preferences中存为JSON有序字符串数组。一次串行任务完成put+flush；失败恢复旧值并再次flush。恢复也失败时明确提示需重启核对，不能报告成功。
- 随机笔记从高亮、下划线、书签联合抽取，包括空摘录书签；显示真实书名与想法，支持按原CFI打开并返回统计。完成度列表和继续阅读也可打开实际书籍。
- 各阶段读取沿用同一请求标识校验，快速换范围、年份、选日、离页和页面释放不会用旧汇总或旧小图覆盖新状态。读统计前先flush未提交计时。

## 固定卡片口径

| ID | 数据范围与口径 | 原版固定列×行 |
|---|---|---|
| totalTime | 全历史毫秒合计，展示时再取整秒 | 2×1 |
| libraryTotals | 全历史阅读书籍数、记录日期数、当前笔记数 | 4×1 |
| periodSummary | 当前图表范围总时长 / 全历史总时长；选日不改变期间总量 | 2×1 |
| booksTotal | 阅读历史非空book_id去重，含后来移除的ID；旧未关联不猜书籍 | 1×1 |
| readingDaysTotal | 有记录的日期去重，含零秒opened标记 | 1×1 |
| notesTotal | 批注和书签两表实际总条数 | 1×1 |
| readingStreak | 有记录日期的当前与最长连续数；今天或昨天结束仍保留当前连续数 | 2×2 |
| randomHighlight | 实际高亮/下划线/书签随机一条，保留CFI与空摘录 | 2×2 |
| readingDurationLast7 | 截至现在最近7个本地日期，漏日补零；画逐日累计曲线，显示窗口总量 | 2×1 |
| readingDurationLast30 | 截至现在最近30个本地日期，漏日补零；画逐日累计曲线，显示窗口总量 | 2×1 |
| completionProgress | 进度 `0.6 <= progress < 0.93` 降序前五本，仅对这些书求平均，空=0 | 4×2 |
| topBook | 当前范围/选日排行中第一本可用书；小图独立为该书截至现在近30日每日时长 | 4×2 |
| continueReading | 最近有实际阅读记录的当前可用书；无记录时按本地最近阅读/创建时间回退 | 2×1 |

默认九张依次为 readingDaysTotal、booksTotal、periodSummary、topBook、readingStreak、randomHighlight、completionProgress、readingDurationLast7、readingDurationLast30。列数按 `max(4, floor(width/200)*2)`，单元高90、间距10；原版尺寸来自metadata，不存在逐卡尺寸偏好。纸舟用ArkUI Flex换行适配，编辑态增加操作高度；不能称已复现原版dense staggered排布与翻转详情。

固定源码见[注册表](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/statistic/dashboard_tiles/dashboard_tile_registry.dart)、[布局provider](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/dashboard_tiles_provider.dart)、[期间摘要](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/statistic/dashboard_tiles/tiles/period_summary_tile.dart)、[连续阅读](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/reading_streak_provider.dart)、[完成度](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/reading_completion_provider.dart)、[7/30天趋势](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/reading_duration_trend_provider.dart)。已核验的30份官方源码及Git blob SHA见[完整口径研究](<../tests/dashboard-final-20261212/upstream-baseline.md>)和[来源回执](<../tests/dashboard-final-20261212/upstream-source-receipt.json>)。

## 已运行的验证

使用本机 Node `v24.21.0`，执行当前ArkTS源文件并连接真实临时文件和Node SQLite；ArkUI、原生选择器、设备RDB和拖动手势没有在宿主模拟。

- [最终联合回执](<../tests/dashboard-final-20261212/confirmed/host-runs.json>)：宿主 **303/303**、统计 **48/48**；命令和ZIP退出0；全部测试/运行源码哈希执行前后相同。
- [页面回归](<../tests/native-page.test.cjs>)覆盖工作副本、最后卡保护、首末拖动一次到位、显式预览返回值、保存时导航阻止、不可变提交、失败重试清提示、释放后回执、汇总/小图各阶段过期回执、全部年份/选日口径、原CFI跳转。
- [真实统计SQLite回归](<../tests/reading-stats.test.cjs>)覆盖多年份总量不截断、366天上限、选日只筛排行、旧未关联/移除历史、零秒日期与跨年连续、7/30漏日补零、三类唯一随机记录、完成度边界与前五、继续阅读回退、偏好重开、put/flush前后故障恢复、单书近30日隔离/跨年/未来行排除。上一批迁移和运行时用例保留。
- [布局模型回归](<../tests/dashboard-layout.test.cjs>)检查13类/默认9卡、去未知/去重、副本不串改、最后卡保护、排序边界和全部固定span。
- [最终Hvigor日志](<../tests/dashboard-final-20261212/build-confirmed.log>)：**34任务全部执行，29秒887毫秒**；**71**个编译输入复制及构建前后SHA-256核对一致。首轮因Polyline不支持viewPort失败，改为Shape容器后构建通过；随后拖放修正又重新构建，最终必须使用build-confirmed。
- [HAP核验](<../tests/dashboard-final-20261212/hap-verification.json>)：ArkTS字节码 **1,037,656字节**、21份正文资源、29包条目、phone、API26/min12、未签名、无INTERNET权限。全部正文资源与上一批一致，沿用的Edge42项仅覆盖未变正文，不证明新仪表板ArkUI显示或拖动。
- [完整源码差异](<../tests/dashboard-final-20261212/source-review.diff>)与[测试差异](<../tests/dashboard-final-20261212/test-review.diff>)由Python difflib对冻结已核验导航统计快照生成。本机没有使用Git diff。独立只读审查发现的末尾拖放问题已修复，并核对了SDK显式DragItemInfo预览契约；复核未发现其它确定P1/P2。

最终[证据绑定](<../tests/dashboard-final-20261212/final-verification.json>)记录测试、源码、构建、差异和产物哈希。最新[设备列表](<../tests/dashboard-final-20261212/hdc-targets.log>)仍为 `[Empty]`。

## 产物

- [仪表板与全部历史未签名HAP](<../deliverables/PaperBoat-dashboard-20261212-unsigned.hap>)：**1,852,529字节**，SHA-256 `5dfa4a3c322f350b4c1459a8d11b585a3199e5d1429911e1cf9a6fc6c0d34aa4`。
- [独立构建日志](<../deliverables/build-dashboard-20261212.log>)。旧导航统计及混合书签产物保留。本批没有重复此前GitHub上传或改动历史Release。

## 差异及未完成项

1. 全部历史总量/排行已经接入；日历按年有界显示，热力仍使用纸舟五档色，未声称复刻原版连续opacity或一次绘出所有年份。原版没有独立日模式，纸舟保留日模式；日期支持1900..9998，和原版2024..now选择器不同。
2. 仪表板阅读天数/连续阅读按有记录日期计算，零秒也计日；下方统计汇总的activeDays仍只计正时长日期。旧空book_id不计入已读书数，未关联时长照常保留。原版缺失/软删书的排行会被过滤，本地排行保留且标识ID；TopBook仅取可用项。
3. 纸舟书籍当前硬删除并级联删除其笔记/书签，因此笔记总数和随机笔记仅有当前存活数据；没有伪造原版软删笔记计数或未知书卡。随机项可抽到空书签，使用“空摘录书签”文案；按CFI打开为纸舟扩展。每次重载统计会重抽，未声称与原版provider缓存生命周期相同。
4. 继续阅读选择最近可用的有记录书，保留本地数据模型的最近阅读/创建回退，不复制原版“最新记录已删后直接取最近修改书、却仍带前一本时间”的错误归属。当前连续数忽略未来日期，本地日历逐日运算防DST重复；原版对未来没有额外保护。零分母比例显示0。无阅读数据时逐书近30日返回30个零，而原版可能为空series。
5. 卡片翻转详情、封面/章节/相对时间细节、累计起始日期偏好、曲线触点提示和原版错落网格仍未完全对齐。真实拖动预览/落点、窄屏卡片编辑按钮、嵌套滚动、大字与读屏、规模数据的耗时/内存都待真机/规模验证；编译通过不替代这些验收。
6. 原版统计排行删除/撤销、其它矩阵能力、完整Anx数据/备份/WebDAV互操作、真实服务和设备验收仍未完成。本批没有取得原版客户端生成数据，不能称原版往返或100%完成。
