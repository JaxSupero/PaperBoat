# 书架文件夹拖放验证 · 2026-12-15

固定目标为 Anx Reader `v1.15.0-beta.3`，commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批在纸舟v9详情与封面路径修复版本上接入单层文件夹交互；不迁移数据库，不更改纸舟品牌或包名。该记录证明本地逻辑、真实临时SQLite和实际Hvigor/HAP构建，设备交互和原版数据往返仍待验。

## 固定上游行为及矩阵更正

已核验的调用链是书架先按关键词/状态/标签过滤和排序，再按书籍的直接`groupId`聚合；同组过滤后仅剩一本时展示普通书卡，多本时展示文件夹。书卡可以拖动，文件夹被锁定不参与拖动；拖一本书到未分组书会创建组，拖到已有组会加入该组。打开组后可以改名、移出单书和解散。

依据为固定版本的 [book_folder.dart](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/bookshelf/book_folder.dart)、[book_opened_folder.dart](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/bookshelf/book_opened_folder.dart)，以及此前已核验的 [bookshelf_page.dart](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/home_page/bookshelf_page.dart)、[book_list.dart](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/book_list.dart)。新增两文件的字节与Git blob SHA已独立比对，保存在[来源回执](<../tests/folders-final-20261215/upstream/source-receipt.json>)和[源文件](<../tests/folders-final-20261215/upstream/source/lib/widgets/bookshelf/book_folder.dart>)、[打开组源文件](<../tests/folders-final-20261215/upstream/source/lib/widgets/bookshelf/book_opened_folder.dart>)；与既有33文件合计复核35份固定源码。

上游模型/DAO有`parent_id`、`getChildGroups`与`moveGroup`，但在已核书架调用链中未找到它们的UI调用，成员也不递归聚合。此前矩阵将“父子文件夹UI”当成已完成产品能力，证据不足；SHELF-04据此更正为实际可达的书架文件夹交互。Anx数据库兼容层仍须保留原库字段，不因UI更正而删除未知父子关系。

## 本地实现和差异

- 拖书到另一本书原子建组，拖到文件夹或已有单书组则复用目标组。仅移动源书，不移动它旧组的其他成员；同组拖放不重写成员。
- 默认名称为“未命名分组”，依次寻找未占用后缀；最多100组，满额仍可加入已有组。继续使用纸舟UUID、名称唯一及外键表，不冒充原版整数ID数据库。
- 书架先组合筛选和排序，再按直接成员聚合。文件夹展示至多四张封面预览，打开后显示当前匹配数与完整成员数；书架和成员各每页50项，刷新/改名/移出和阅读/详情返回保留页码并限制末页范围。改变筛选时回第一页，旧异步刷新不会套用旧页码。
- 打开后可改名、移出单书或两步确认解散。解散在数据库事务内清理全部直接成员关系，包括筛选隐藏的书；固定原版对传入的可见数组逐书解散，可能遗漏隐藏成员，纸舟不复制该缺陷。书籍、正文文件、进度、标签、笔记和独立阅读历史保留。
- 写入失败保留旧视图；写入已提交而刷新失败明确告知，可显式刷新恢复。组和成员两次查询全部成功后才一起发布；重复操作、操作中导航和外部拖放不会触发额外写入，页面释放后的回执不能恢复旧UI。
- 纸舟保留额外的组筛选、原生列表、分页与管理面板；尚未完全复刻上游封面网格、堆叠/2×2样式偏好、拖入悬浮反馈或弹窗尺寸。

代码位于[分组事务](<../entry/src/main/ets/data/ReaderStore.ets>)、[派生视图](<../entry/src/main/ets/data/ShelfLibrary.ets>)、[视图模型](<../entry/src/main/ets/model/ReaderModels.ets>)和[ArkUI页面](<../entry/src/main/ets/pages/Index.ets>)。四个运行文件、两个测试文件的最终差异分别见[源码差异](<../tests/folders-final-20261215/source-review.diff>)和[测试差异](<../tests/folders-final-20261215/test-review.diff>)，前批84项源码/测试及回归入口已冻结保留。

## 验证和交付

| 验证 | 最终结果 |
|---|---:|
| 宿主页面、导入、数据库与资源联合回归 | 372/372 通过 |
| 统计/迁移真实SQLite回归 | 75/75 通过 |
| 引擎命令回归 | 退出码0 |
| EPUB ZIP回归 | 退出码0 |
| Hvigor构建 | 34/34任务执行，27秒478毫秒 |
| 输入和HAP核验 | 77项编译输入，21项未变阅读器资源，ZIP CRC及字节码核验通过 |

最终运行使用DSH Node `v24.22.3`。新增六个真实SQLite用例覆盖八张表/正文文件不变、重开保留、四阶段触发器故障回滚、同组无写入、并发串行、100组边界和默认名称冲突。新增十二个页面/派生视图用例覆盖分组后分页、过滤单书卡、拖放保护、提交后刷新失败、过期回执、改名/移出/全部成员解散，以及阅读返回、末页边界和筛选竞态。页面方法转译同一ArkTS源码，Kit/Web传输/计时器使用适配器；不模拟真实ArkUI渲染或手势。

完整结果和源码哈希见[最终回执](<../tests/folders-final-20261215/final-verification.json>)、[实际四套运行](<../tests/folders-final-20261215/confirmed-view/host-runs.json>)和[原始构建日志](<../deliverables/build-folders-20261215.log>)。最终依据为`confirmed-view`与对应构建。21项正文资源未变，本批未重跑Edge；之前的Edge证据不能证明新增文件夹界面。

交付包：[PaperBoat-folders-20261215-unsigned.hap](<../deliverables/PaperBoat-folders-20261215-unsigned.hap>)，2,201,967字节，SHA-256 `631f538b4e885f34fec522a6ef2e25abee8cead6f60c2d4262a5e8424716a5bb`。编译ArkTS为1,279,948字节，包名`com.example.harmonyreader`，无INTERNET权限。构建存在既有SemVer/API异常处理和未配置签名警告；不声称零警告。

## 待验收

2026-12-15再次执行`hdc list targets`，结果为`[Empty]`，见[实际设备查询](<../tests/folders-final-20261215/hdc-targets.log>)。当前HAP未签名，真机长按/拖动落点、滚动冲突、小屏/大字/读屏、封面渲染、生命周期和原版数据往返均未通过验收。SHELF-04只能记为本地实现与回归/构建通过，整体Anx对齐仍未完成；深度排版、其余格式、备份/WebDAV、TTS/翻译/AI及其余平台交互继续按[完整矩阵](<anx-v1.15.0-beta.3-matrix.md>)推进。
