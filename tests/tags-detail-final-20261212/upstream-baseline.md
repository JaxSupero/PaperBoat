# 固定 Anx v1.15.0-beta.3：独立标签、书籍详情与评分

核对日期：2026-12-12；官方固定 commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本任务只读研究，没有修改 PaperBoat 工程、启动原版客户端或 GUI，也不构成鸿蒙设备验收。33个官方源码文件缓存于本目录source/，source-receipt.json逐项记录固定commit URL、Git blob SHA、字节和行数，allFilesVerified=true。已有book DAO/model、reading_time、service/book、book_bottom_sheet及appearance缓存先核对SHA后复制；未重复下载这些未变文件。raw下载失败后使用官方Git Blob API（进程内DNS映射，未改系统DNS/TLS）恢复；5个短文件由已读GitHub工具原文落盘并核SHA，最终全部一致。

## 可直接实施的标签口径

- 标签是**独立多对多**，Book模型没有tags属性；文件夹用Book.groupId与tb_groups.parent_id，二者互不替代。普通标签多选为AND：书须包含每一个selectedTags；无标签虚拟ID=-1，与普通标签互斥。选择集初始为空Set，仅Riverpod内存，没有偏好持久化。[筛选](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/book_list.dart#L98-L136)、[选择状态](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/tags.dart#L115-L145)。
- UI新增/改名均trim，空名不提交，无maxLength或重命名重复检查。普通insert同名按SQLite LOWER比较复用已有ID，颜色保留旧值；改名直接UPDATE，能产生重名。中文/非ASCII大小写不能据此承诺完整Unicode casefold。[DAO](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/tag.dart#L28-L73)、[编辑弹窗](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/common/tag_chip.dart#L80-L147)。
- 详情中点标签立即挂接/移除，改色在颜色picker按OK后立即保存，改名需点Save；不等待详情的书籍Save。新建并挂接是insertTag和addRelation两个操作，各自事务，整步不是单一事务。[详情](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L502-L710)、[provider](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/tags.dart#L82-L112)。

## 1. 原版持久化结构、键和类型

原版数据库版本为7，复用tb_styles而非新建tags表。表无标签专用unique/FK约束；关系完整性主要由DAO事务代码维护。[schema L16、43–57](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/database.dart#L43-L57)。

| 对象/字段 | 真实存储 | 判定/解码 |
|---|---|---|
| Tag.id | tb_styles.id INTEGER PRIMARY KEY AUTOINCREMENT | Dart int |
| 标签sentinel | font_size REAL=1.0 | ABS(font_size-1.0)<0.0001 |
| 标签名 | font_family TEXT | Tag.name String；null读取为空，fetchAllTags还要求IS NOT NULL |
| 标签色 | line_height REAL，可null | 24bit RGB int转double；写入color & 0x00FFFFFF；读取加0xFF000000得到opaque Color |
| BookTag.id | tb_styles.id INTEGER | 每条关联自身独立ID |
| 关系sentinel | font_size REAL=2.0 | ABS(font_size-2.0)<0.0001 |
| 关系bookId | line_height REAL | CAST(... AS INTEGER)查询，model num.toInt |
| 关系tagId | letter_spacing REAL | CAST(... AS INTEGER)查询，model num.toInt |
| 无标签筛选ID | kNoTagFilterId=-1 | 虚拟内存选择，非数据库标签 |
| 文件夹归属 | tb_books.group_id INTEGER | Book.groupId缺省0；与多标签无关 |
| 文件夹层级 | tb_groups.id/name/parent_id/is_deleted/create_time/update_time | root id0，parent_id可null；name TEXT，时间TEXT |

证据：[tag DAO L4–6、9–17、94–181](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/tag.dart)、[tag model L3–49](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/models/tag.dart)、[Book字段](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/models/book.dart#L3-L32)、[group schema L88–98](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/database.dart#L88-L98)。

标签DAO原始列表按LOWER(font_family)升序，TagList/BookTagEditor随后转无音调拼音排序，Pinyin失败回原名。缺色TagChip按name的UTF-16 codeUnit计算32bit hash并提取低24bit RGB；名称变化会改变未显式设色标签的显示色，已有显式色不变。updateTag(color:null)省略字段，不能清除已有色；Tag.copyWith(color:null)同样保留旧色。[排序provider L13–38](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/tags.dart#L13-L38)、[hash](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/utils/color/hash_color.dart)、[RGB工具](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/utils/color/rgb.dart)。

## 2. 写入、删除、软删和事务

- insertTag事务内LOWER(name)查重，已存在直接返回其id，不改颜色；无trim/空名/长度验证（UI在调用前处理部分条件）。updateTag仅按id+tag sentinel改非null字段，不做同名检测、不改时间。
- addRelation事务内按bookId/tagId检查，存在则无操作；无book/tag存在检查。removeRelation按同样条件删除所有匹配行。查询关系不join书籍和标签，无已删书过滤；孤儿关联可能存在。
- deleteTag在**一个事务**中先删标签行，再删所有relation sentinel且tagId匹配的关联行，包括软删书籍的关系。没有删除任何书、笔记、阅读记录，也不更新书籍updateTime。[tag DAO L40–90、132–160](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/tag.dart#L40-L160)。
- 底部菜单软删书籍只重写Book(isDeleted=true)后删除本地原文件和封面，不删tag/link/note/time；因此软删仍保留标签关联。该重建Book遗漏groupId，默认回0，是上游缺陷，不能宣称完整保留分组。文件删除未await且缺异常恢复，不是DB/文件原子动作。[bottom sheet L39–61](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/bookshelf/book_bottom_sheet.dart#L39-L61)。

## 3. 界面入口、筛选和编辑

书架有标签图标菜单，显示全部标签，点击切换筛选，长按/鼠标次键打开TagChip编辑对话框。无标签选项仅在标签列表非空时显示；选中的标签chip显示在筛选栏，点击可取消。删除已选tag会从选择集中移除。[书架 L152–178、180–351](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/home_page/bookshelf_page.dart#L152-L351)。没有在这些设置路由发现独立标签管理页：home settings、more settings、appearance均已核；实际管理入口是书架长按和详情编辑，不把“未见独立设置入口”推断成整个仓库绝无其它调用。[设置路由](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/settings_page/more_settings_page.dart)。

BookList先未删书→query书名/作者→阅读状态→标签AND→排序→groupBooks；标签筛选先于文件夹组合，所以组内只显示匹配成员。无标签是关系map缺/空，未验证tag是否实际存在，因此有孤儿关联的书可能被排除在无标签之外；这与“未分组(groupId0)”不同。[筛选 L98–136](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/book_list.dart#L98-L136)。

详情未编辑态只显示已挂接标签；编辑态显示全部标签、点击切挂接、长按编辑全局name/color/delete，新建输入trim/非空并可选色，默认hashColor(name)。删除使用DeleteConfirm二次点确认。编辑对话框改色立即保存，名字另点Save，点遮罩关闭不会回滚已保存颜色。详情挂接和标签编辑不更新Book本体或updateTime。[详情 L502–710](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L502-L710)、[TagChip L80–147](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/common/tag_chip.dart#L80-L147)、[二步删除](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/delete_confirm.dart)。

## 4. 批量标签与AI确认

普通书架/详情所读实现无多书标签批量UI；实际批量入口是AI `apply_book_tags`。输入有books(bookId:int,bookTitle:String,tags:List<String>)、createTags(name:String,rgb:int?)、updateTags(id:int,name:String?,rgb:int?)。工具schema对rgb宣称string而request model为int?，存在协议不一致，不能只凭schema宣称任意hex字符串都可执行。

工具run只查数据生成plan：requiresConfirmation=true、books/finalTags、createTags/updateTags/mergeTags/bookChanges/conflicts；missing/deleted book报conflict，重命名碰撞计划merge。ApplyBookTagsStepTile显示方案和Apply，只有requiresConfirmation且非busy/applied可点；点后依次merge→update→create→每书add/remove，**整计划不是事务**。merge也是每书addRelation后deleteTag，非整并事务，失败可留下前缀。TagRepository.ensureTag同名且传色会更新已有色，与普通UI的insertTag同名不改色不同。[规划工具](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/ai/tools/apply_book_tags_tool.dart)、[确认执行 L127–142、209–294](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/ai/tool_tiles/apply_book_tags_step_tile.dart#L209-L294)、[repository L16–64](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/ai/tools/repository/tag_repository.dart#L16-L64)。

## 5. 评分与书籍详情

| 项目 | 固定原版行为 | 证据 |
|---|---|---|
| 评分类型/默认 | Book.rating double，DB rating REAL，fromDb `(num?)?.toDouble() ?? 0.0`；导入新书默认0.0；存储本身无0..5或半星校验 | [Book L120–126](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/models/book.dart#L120-L126)、[service L535–547](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/book.dart#L535-L547) |
| 评分UI | RatingBar initial=book.rating/min=0/itemCount=5/allowHalfRating=true，0..5半星；不受isEditing开关限制，变更即时保存；数值rating.toString()后显示` / 5` | [detail L255–277、395–425](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L255-L277) |
| 标题/作者 | 只有编辑态TextFormField可改；标题把换行`\n`换空格，其余无trim/非空/长度校验；作者原样赋值；onChanged直接修改同一Book对象，详情Save再写DB | [detail L290–317、330–371](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L290-L371) |
| 元数据/评分写入 | updateBookRating先改book.rating再bookDao.updateBook；DAO把updateTime改为now，book.toMap全字段UPDATE，不await的UI调用有失败反馈/并发限制缺口 | [service L486–489](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/book.dart#L486-L489)、[DAO L19–26](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/book.dart#L19-L26) |
| 封面 | 仅编辑态点封面，单选image；取消直接return，picker错误toast；先删旧图，再把所选原字节写到新时间戳.png路径，修改coverPath后立即updateBook并同步/刷新，无转码，也非原子替换 | [detail L173–233](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L173-L233) |
| 格式 | 从book.filePath取扩展名去点转大写，空则`-`，不是嗅探实际文件内容 | [detail L52–59](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L52-L59) |
| 导入/最近阅读日 | 导入日=createTime前10字符；“最近阅读日”实际updateTime前10字符，因此评分、标题、封面更新也会改变它，非独立真实lastReadAt | [detail L772–779](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L772-L779) |
| 阅读时长 | 总时长按book_id全历史SUM秒数，展示整小时/分钟；明细selectReadingTimeByBookId按datetime(date) DESC,id DESC逐行，显示dateOnly及convertSeconds，明细本身不再GROUP BY | [detail L433–465、718–752](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/book_detail.dart#L718-L752)、[DAO L219–226、287–294](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/reading_time.dart#L219-L226) |

Book.toMap持久字段为title/cover_path/file_path/last_read_position/reading_percentage/author/is_deleted(0/1)/description/rating/group_id/file_md5/create_time/update_time；时间为ISO8601 TEXT。标签完全不在该map；书籍更新全字段可能顺便保存编辑态未点Save的标题/作者（例如此时点击评分或换封面），本地若使用隔离草稿可避免这种上游行为。[Book.toMap L58–74](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/models/book.dart#L58-L74)。

## 6. 本地实现须明确的差异

本地规范化标签/关联独立表、string UUID、#RRGGBB、外键和唯一约束不等于原版tb_styles sentinel结构兼容。非空/长度上限、重命名重名拒绝、整批挂接事务、文件原子替换、真实最近阅读时间、书籍编辑隔离草稿、软删保留groupId均可作为保护，但须在矩阵记录本地改进；不能宣称原版本就有这些规则。无标签筛选与未分组不能混用，原版标签筛选不持久化，未来若增加偏好也应单列。本文只证明固定源码语义，没有验证真实Anx数据往返、系统picker/图库、半星触摸或Harmony真机。
