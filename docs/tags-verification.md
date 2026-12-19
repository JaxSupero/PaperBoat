# 独立多标签本地验证

> 本文保留2026-12-12纸舟v8标签批次的历史状态。其后已接入[书籍详情/评分/封面与路径修复](<book-details-verification.md>)及[文件夹拖放](<folders-verification.md>)，当前数据库v9；下文“尚未实现”和“下一步”指该历史交付时刻。

基线为 Anx Reader `v1.15.0-beta.3`、commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批在已验证的[全历史统计与仪表板版本](<dashboard-verification.md>)上增加独立多标签，数据库升级为**纸舟v8**。本文对应[冻结源码差异](<../tests/tags-detail-final-20261212/source-review.diff>)和[最终证据绑定](<../tests/tags-detail-final-20261212/final-verification.json>)，只证明本地实现、宿主逻辑/真实SQLite和Hvigor构建；书籍详情、半星评分、封面编辑尚未实现，原版数据互操作与鸿蒙设备验收仍待进行。

## 已接入的行为

- 书架新增“标签管理”，每书新增“标签”入口；书卡显示至多三个已挂接标签。单书可以有多个标签，同一标签可用于多本书，与每书一个单层分组独立，不在Book模型中增加标签字段。
- 普通标签多选取AND交集；“无标签”与普通选择互斥，“全部标签”清除选择。筛选与关键词、格式、阅读状态、分组共同生效，保留既有排序；标签选择仅在内存，不写Preferences。删除选中标签后从筛选中移除其ID。
- 新建名称trim后按SQLite `LOWER(name)`查重，已有同名标签返回旧ID和旧颜色，不重着色；重命名允许同名，不自动合并关系。这里不承诺完整Unicode casefold。
- 单书挂接/移除立即保存；已有标签选调色板颜色或显式“应用颜色”后立即保存；名称必须点“保存名称”。未保存改名与已提交颜色分开，关闭面板不撤销已经提交的颜色或关系。新标签的颜色随新建提交。
- 全局删除先进入确认态，再点“确认删除”；删除标签及其全部关联在一个事务中完成，保留书籍、笔记、进度、分组和阅读历史。添加同一关系幂等；删除精确书籍/标签关系幂等。
- `setBookTags`是数据层单书全量关系替换接口：入队前复制、校验和去重ID列表，在一个事务内先验证书籍及全部标签，再删除旧关系并写入新关系；任一步失败回滚。它不代表已经提供普通多书批量标签UI。
- 新建并挂接是先创建/复用全局标签、再添加关系两次提交。挂接失败时保留已准备好的全局标签，界面明确报告部分完成，重试复用原标签。
- 页面分别报告“未保存”与“已保存、列表刷新失败”，提供显式“刷新”。只有标签和关系都读取成功且仍属当前面板才一起发布；刷新失败保留旧列表，不谎报落库失败。旧列表上的重复关系点击会重复同方向的幂等操作，刷新后才能核对当前挂接状态。
- 模态面板遮罩拦截底层点击；写入期间阻止重复点击、关闭和导航，面板打开时阻止导入、删书、分组和阅读跳转。请求绑定面板ID、可见性和书架路由，页面释放后迟到回执不恢复面板、草稿或提示。

## 持久化、迁移与数据保护

[标签模型](<../entry/src/main/ets/model/BookTagModels.ets>)与[筛选/校验函数](<../entry/src/main/ets/data/BookTags.ets>)独立于Book和分组；读写通过[ReaderStore](<../entry/src/main/ets/data/ReaderStore.ets>)既有串行队列完成。

| 对象 | 纸舟v8结构与约束 |
|---|---|
| `book_tags` | `id TEXT PRIMARY KEY`、`name TEXT NOT NULL COLLATE NOCASE`、`color TEXT NOT NULL`、`created_at INTEGER NOT NULL`；ID为UUID，名称没有UNIQUE约束 |
| `book_tag_links` | `book_id,tag_id`复合主键；分别外键关联书籍和标签，均 `ON DELETE CASCADE` |
| `book_tag_links_tag` | 按 `tag_id` 建索引；列表的书籍数由关系行计算 |
| 列表顺序 | 按标签 `rowid`，即插入顺序；关系列表按book_id/tag_id读取 |

v8的两张表、关系索引和版本号更新在既有迁移事务中一起提交。升级不修改原书籍/目录、CFI和进度、MD5、书签、批注、分组、阅读历史或偏好；故障时回滚，随后可重试。v7旧未关联历史仍保留空book_id，不猜测归属。当前构建拒绝高于v8的库，旧v7构建拒绝v8；历史HAP保留不代表可以降级打开已升级数据库。

标签创建、改名、改色和关系变更不更新书籍元数据或最近阅读时间。纸舟硬删书籍时通过外键清理该书标签关系，保留全局标签及独立阅读历史。完整迁移与操作范围见[存储说明](<storage.md>)。

## 固定原版来源与本地差异

33份官方文件已按固定commit的Git blob SHA逐项复核；[完整研究](<../tests/tags-detail-final-20261212/upstream-baseline.md>)及[来源回执](<../tests/tags-detail-final-20261212/upstream-source-receipt.json>)记录DAO、provider、书架、详情、标签编辑和AI应用方案。研究包含详情/评分行为，并不表示本批已实现这些页面。

固定原版的标签/关系借用 `tb_styles`：font_size约1.0的行表示标签，名称在font_family、可空RGB在line_height；font_size约2.0的行表示关系，book_id在line_height、tag_id在letter_spacing，ID均为整数。见[标签DAO](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/tag.dart)、[标签provider](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/tags.dart)、[书架筛选](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/book_list.dart)和[标签编辑](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/common/tag_chip.dart)。

| 边界 | 纸舟本批与固定原版的差异 |
|---|---|
| 数据格式 | 纸舟使用规范化独立表、UUID、`#RRGGBB`、外键及关系复合唯一键；不等于Anx v7 schema、备份或WebDAV兼容，也没有标签互操作转换器 |
| 名称与容量 | 名称trim后非空，至多40个UTF-16单位，禁止trim后仍含U+0000–U+001F或U+007F；保留内部普通空白，不按分组规则归并。最多200个全局标签；关系列表入参最多200项，ID只接受1–80个ASCII字母/数字/下划线/连字符。均为本地资源保护限制 |
| 顺序 | 纸舟按rowid插入序；原版UI按无音调拼音排序，未对齐 |
| 颜色 | 纸舟颜色必填，提供八色调色板及六位HEX，落库小写；原版允许null并按名称hashColor回退，不具备同样的本地HEX输入限制 |
| 删除书籍 | 纸舟硬删书清理该书links；原版软删书保留标签关系。删除全局标签则两端均移除该标签全部关系，保留书籍与笔记 |
| 界面入口 | 纸舟为书架管理面板和每书挂接按钮；原版主要为书架标签长按/次键与详情编辑。详情屏、半星评分、封面选择/替换尚未实现 |
| 批量与AI | 本批无 `apply_book_tags` AI方案预览/确认/执行，也无普通多书批量标签UI；单书 `setBookTags` 不能替代这些入口 |

## 已运行的验证

最终[联合回执](<../tests/tags-detail-final-20261212/confirmed/host-runs.json>)记录宿主 **328/328**、统计 **69/69**，命令与ZIP退出码均为0，测试与运行源码哈希前后一致。宿主转译实际ArkTS，连接真实临时文件和Node SQLite；没有模拟ArkUI渲染、设备RDB或系统选择器。

- [筛选/校验回归](<../tests/book-tags.test.cjs>)覆盖AND、无标签互斥、去重/不变性、与既有查询/格式/状态/分组组合，以及名称、颜色、ID和数量边界。
- [页面回归](<../tests/native-page.test.cjs>)覆盖模态导航保护、立即保存/显式改名、新建与挂接部分成功、重复点击、删除确认、提交后刷新失败与显式恢复、释放后的回执隔离。
- [统计与数据库回归](<../tests/reading-stats.test.cjs>)覆盖v7→v8旧关系/历史/偏好保留，两张表、索引及版本更新前后的八处迁移故障回滚与重试，CRUD、同名旧色/重命名同名、容量、多对多幂等、删除回滚、单书全量替换原子快照、删书级联与全局标签/历史保留。[TXT数据回归](<../tests/text-import.test.cjs>)另验证真实TXT及标签重开后payload、进度、笔记和分组不变。
- 独立只读复审发现的确定P2为“前次写入成功但刷新失败后，以旧UI快照全字段更新，覆盖已保存的另一字段”。页面现分别调用 `renameBookTag` 与 `recolorBookTag`，SQL只UPDATE相应字段；双向“改色→刷新失败→改名”和“改名→刷新失败→改色”回归通过，复核未发现其它确定P1/P2。完整[源码差异](<../tests/tags-detail-final-20261212/source-review.diff>)及[测试差异](<../tests/tags-detail-final-20261212/test-review.diff>)保留。
- [本批真实Hvigor日志](<../tests/tags-detail-final-20261212/build-first.log>)：**34/34任务全部执行、0项up-to-date，1分48秒710毫秒，73个编译输入**；构建前后源码哈希复核一致。最终证据对应本批首轮已成功的构建，不引用上一批构建替代。
- [HAP核验](<../tests/tags-detail-final-20261212/hap-verification.json>)：ArkTS **1,112,100字节**、**21份正文资源**、**29个包条目**，目标phone、API26/min12、未签名、无INTERNET权限。沿用的Edge42项仅覆盖哈希未变的21份正文资源，不证明新标签ArkUI、触摸或设备行为。

[最终证据绑定](<../tests/tags-detail-final-20261212/final-verification.json>)确认源码匹配最终回归，源码差异SHA-256为 `901aaa4e35c35706b0c83397852df38e3de391dca00ac16a96896c51ce83235d`。[设备列表](<../tests/tags-detail-final-20261212/hdc-targets.log>)仍为 `[Empty]`，没有签名安装或真机验收结论。

## 产物与下一步

- [标签批次未签名HAP](<../deliverables/PaperBoat-tags-20261212-unsigned.hap>)：**1,959,060字节**；SHA-256 `2378a298516d75a6ed940eb65189a76e605c7808504f67f5b8a41cad12ec837d`。
- [独立构建日志](<../deliverables/build-tags-20261212.log>)。之前的仪表板、导航统计和笔记产物保留；本批没有追加GitHub发布或改动历史Release。

下一步按[固定版本矩阵](<anx-v1.15.0-beta.3-matrix.md>)实现书籍详情、半星评分与封面编辑，继续补齐层级分组、统计剩余交互、其余格式、备份同步和服务。标签排序/颜色/软删除差异、真实设备小屏/大字/键盘/读屏与交互、原版数据库/备份往返均待独立验证，尚不满足整体100%完成条件。
