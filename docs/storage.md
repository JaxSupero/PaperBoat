# 本地存储与 TXT 导入

2026-12-30新增自定义CSS可选偏好：`reading` JSON中的`customCss: { enabled, text }`，不改变v9数据库。旧四字段JSON原形保留；仅对象值进入归一，文本限32768个UTF-16代码单元、拒绝NUL/超限、归一换行、严格布尔开关。停用保留文本，保存前复制并沿用Preferences串行队列和flush；加载不重写磁盘。真实文件重开及与书籍进度/其它偏好的共存见[本批验证](<custom-css-verification.md>)。

数据层采用 API 12 已提供的能力，编译目标为本机 API 26。UIAbility 与页面共用 `readerRuntime` 单例及其 `ReaderStore`，页面初始化时调用 `await readerRuntime.init(context)`。系统文件选择器由 ArkUI 层调用，将返回的 URI 传给 `importUri`；不需要申请全盘存储权限。

## 文件与数据库

- 关系型数据库 `reader.db`（S1）当前为**纸舟v9**，保存书架 `books`、有序目录 `chapters`、书签 `bookmarks`、独立阅读批次 `reading_activity`、分组 `shelf_groups`、成员 `shelf_book_groups`、批注 `reading_annotations`、标签 `book_tags` / `book_tag_links`，以及书籍详情扩展表 `book_details`。v4增批注表与索引，v5为`books`增`file_md5`，v6为`bookmarks`增`note`与`updated_at`，v7为`reading_activity`增`book_id`默认空字符串及书籍/日期索引；旧书签更新时间由创建时间回填，旧阅读批次不猜测归属。v8只新增标签两表与索引；v9只新增`book_details(book_id,rating,cover_path,metadata_edited,updated_at)`，不改写书籍、标签、进度、笔记、阅读历史或偏好。迁移与版本号在同一事务，失败可回滚重试；当前构建拒绝高于v9的数据库，旧v8构建拒绝v9，**不得直接降级打开已升级库**。纸舟版本号不等于Anx的`database7.db` schema或兼容格式。旧书MD5初值为空，首次重复检查或Notes JSON交换时按需核验；最近阅读时间、0–1进度和原始CFI仍保存在书籍行中。
- 分组名称规范为 1–40 字符、归并空白、忽略 ASCII 大小写重名，最多 100 组。成员以 book_id 为主键，每书一组；移动与删组使用事务，失败回滚原成员。删除组保留书籍，删除书籍清理其关联，底层 SQL 错误不直接展示给读者。
- 拖放使用`dropBookOntoBook(sourceId,targetId)`：同一队列任务/事务复核两书；目标已有组时复用，无组时创建不重名的“未命名分组”并同时归入目标与源书。仅移动源书，不移动其旧组其他成员；同组直接提交且不触发成员写入。新增组受100上限限制，满额仍可加入已有组。该批不升级纸舟v9数据库。视图先过滤/排序后按直接成员聚合，解散却删除该组全部成员关系，包含被筛选隐藏的书；这一点避免固定上游可见成员数组遗漏隐藏成员的问题。
- `reading_activity` 每批保存 `batch_id,session_id,local_date,duration_ms,last_read_at,book_id`；生成后批次和书籍归属不变，以唯一 `batch_id` 和 `INSERT OR IGNORE` 保证回执失败重试不重复计时。统计保留毫秒，展示聚合后取整秒；旧设置概览仍查询今日/累计和七天，独立统计页按本地日/周一至周日/自然月/自然年补零汇总，并按书排行。周期会话数独立 `COUNT(DISTINCT session_id)`，不能把每日会话数相加。零时长打开标记计入会话/非空ID书籍数，阅读天数只计有正时长日期。`book_id`无外键，旧空ID显示“历史未关联”，移除书籍后的ID/时长/会话仍保留并可区分。
- `context.filesDir/books/<UUID>/original.txt|epub` 是导入后的书籍本体。外部 URI 只用于一次复制；后续阅读不依赖用户原文件的权限或位置。
- TXT 首次导入生成 `text/manifest.json` 和 `text/chapter-<index>.txt`，后者均为 UTF-8 纯文本。Web 只能取得请求章节的正文，不能指定私有路径。
- Preferences `reader_settings` 的 `reading` 键保存字号、行距、主题、阅读方式以及可选 `typography` 深度排版对象，独立 `shelf` 键保存排序、格式、阅读状态和 group（`all` / `ungrouped` / 组 UUID）；读写归一化未知值，旧偏好缺少 group 时回退 `all`，每次修改后 `flush()`。
- 书架视图由原记录派生，搜索书名 / 作者可与格式、状态组合；排序不修改原数组，分页每页 50 本。未读指无阅读时间、位置和进度，在读指已有阅读记录，`progress >= 0.999` 归为已读完。
- 只有当前会话正文 `opened` 后调用 `startReading(sessionId, bookId)`；重复 opened 不重复计次。`stopReading()` 封存区间，前后台回调暂停 / 恢复同一会话，跨设备本地午夜分段，30 秒检查点将静态阅读也定期落库。加载失败、重试和关闭均停止当前区间，迟到 opened 不得重启计时。
- RDB 读写使用实例内串行队列；书籍与章节的插入、目录替换、混合笔记导入和删除使用事务。SQL 使用绑定参数，书签对 `(book_id, location)` 去重。读取结果集在 `finally` 中关闭。书籍文件和 TXT 缓存的路径必须匹配受控的 flat `original.<format>` 或单层 `revisions/<id>/original.<format>` 布局；目录、文件和符号链接均在读取前检查。
- `ReaderRuntime` 合并同一本书 300 ms 内的位置变化；后台、退出页面及退出应用时调用同一实例的 `flush()`。显式关闭和添加书签先请求排在引擎导航队列后的异步快照，再等待 RDB 写入；快照超时有提示，添加书签不使用未经确认的位置。系统突然终止进程仍可能丢失最后尚未落库的一小段进度，设备生命周期行为待真机验收。
- 导入先把完整 picker 内容复制到应用私有 staging 目录，再计算完整原文件 MD5、解析正文/EPUB，并在串行队列内按内容指纹重新检查重复。默认 `skip` 不受文件名影响，返回既有书并回收 staging；`reimport` 保留既有书的 ID、元数据、阅读位置、书签、批注、分组和阅读统计，在受控 `revisions/<id>` 中准备并校验新本体及 TXT 缓存，数据库更新和目录替换提交成功后才 best-effort 清理旧 payload。失败时保留旧可读书籍并回收未提交 staging/revision；清理失败只留下待回收旧文件，不报告已提交重导入失败。删除书籍则先提交数据库事务删除书及其关联分组、章节、批注和书签，再 best-effort 回收私有目录；数据库失败时保留原文件，避免书籍记录变成无本体。移除书籍不清除独立阅读历史。

## 独立多标签（纸舟v8）

[BookTagModels](<../entry/src/main/ets/model/BookTagModels.ets>)定义 `BookTag { id,name,color,bookCount }` 和 `BookTagLink { bookId,tagId }`；Book与分组模型不变。`book_tags`保存UUID主键、`name TEXT NOT NULL COLLATE NOCASE`、必填六位HEX颜色及创建时间；`book_tag_links`以 `(book_id,tag_id)` 为复合主键，两端外键均 `ON DELETE CASCADE`，并对tag_id建索引。名称不设UNIQUE，允许显式改名为已有同名。列表按rowid插入顺序，bookCount由实际关系计数。

名称trim后非空、最多40个UTF-16单位，禁止trim后仍含控制字符，不归并内部普通空白；最多200个全局标签。颜色须为 `#` 加六位十六进制，归一为小写；ID须为1–80个ASCII字母、数字、下划线或连字符，关系替换入参最多200项并稳定去重、复制快照。这些校验来自[BookTags](<../entry/src/main/ets/data/BookTags.ets>)，属于纸舟保护限制。原版UI按拼音排序、允许null颜色并按名称hashColor回退；纸舟采用插入序与必填调色板/HEX，尚未对齐这两项。

创建在事务内按SQLite `LOWER(name)`先查同名，命中复用旧ID旧色，之后才检查200上限。改名允许同名且不合并。页面分别使用 `renameBookTag` 只UPDATE名称、`recolorBookTag` 只UPDATE颜色，避免已提交写入但刷新失败后，另一字段的旧快照覆盖新值；`updateBookTag`是显式同时提交两字段的数据层接口。所有标签及关系操作不改书籍元数据、进度或最近阅读时间。

挂接/移除与已有标签改色即时保存，改名须显式保存；创建新标签的颜色随创建保存。全局删除需要两步确认，删除标签与全部links同一事务，失败回滚且不删书籍、笔记、分组或历史。添加关系先验证书与标签存在，`INSERT OR IGNORE`幂等；移除只删除精确pair。`setBookTags`入队前捕获去重快照，在事务内先验证书及全部标签，再清旧关系/写新关系；失败保留原集合。它是单书数据接口，当前无普通多书批量UI，也未实现AI `apply_book_tags`。

新建并挂接为两个独立事务，挂接失败保留全局标签，重试复用已有标签。页面区分“未保存”和“已保存、刷新失败”，提供显式刷新；标签与links均成功才一起发布列表，过期面板/页面释放回执不更新界面。普通标签筛选AND、无标签互斥，与搜索/格式/状态/分组组合；选择仅存内存，不增加偏好键。纸舟硬删书级联清理其links、保留全局标签与独立历史；原版软删书保留links，语义不同。

纸舟v8标签表并非Anx `tb_styles` sentinel结构；UUID/HEX/外键/复合唯一键不构成原版数据库、完整备份或WebDAV兼容。当前v9另外使用独立`book_details`存详情字段。v7→v8标签迁移与v8→v9详情迁移均有回滚/重试和旧数据保留回归；详情行为、封面文件生命周期及HAP见[书籍详情验证](<book-details-verification.md>)和[最终回执](<../tests/book-details-final-20261212/final-verification.json>)。真机、Anx数据互操作和系统ImageKit选图仍待验收。

## 批注与 Anx Notes 交换

[批注模型](<../entry/src/main/ets/model/AnnotationModels.ets>)包含原始CFI、选文、章节、两类样式、六位原色、想法、创建/更新时间及进度。每书至多10,000条；选文20,000字符、想法10,000字符、章节512字符、CFI至多16,384字符。颜色小写存储；88/255透明度仅用于绘制。`getAnnotations(bookId='')`支持全局查询；`saveAnnotation`保留已有创建时间并在编辑时更新更新时间；`removeAnnotations`整批事务删除。

`importNotes(bookId,annotations,bookmarks)`先验证整个混合批次和所属书，再在串行队列内开启单一事务；`importAnnotations` 只是空书签数组的兼容包装。批注按CFI、文本、章节、类型、颜色、想法判重，ID、进度和时间差不造成重复；书签按同书 CFI 判重并保留内容冲突的旧项。总批次上限为10,000，批注表和书签表各自最多10,000条；任一失败整批回滚，重复项不占额外名额，已有本地内容不被覆盖。

[Anx Notes解析与序列化](<../entry/src/main/ets/data/NoteTransfer.ets>)针对固定tag的Notes JSON v1，处理缺失/null版本、可空创建时间和Dart日期格式，导入/导出均按实际UTF-8 JSON限制10 MiB和10,000条。本实现只接受两类五色批注，并把 `bookmark` 单独写入书签表；书签 `color` 是有限 `0..1` 进度，`content` 是摘录，`readerNote` 是书签想法，创建时间和更新时间均保留，epoch `0` 有效。混合批次的总数上限为10,000；每张表仍各自最多10,000条，批注与书签分表，因此同一 CFI 的批注和书签可同时保留。导入在单一事务内先判批注内容键（CFI、文本、章节、类型、颜色、想法），再按书签 CFI 判重：完全相同的书签计为重复，已有同 CFI 但内容不同的书签不覆盖、保留旧项并计为冲突；任一后续失败会回滚此前两类写入。此为纸舟的本地保护差异，不能称为上游数据库行为。不能把Notes v1字段映射称为Anx数据库v7、完整备份或WebDAV兼容。本地MD5已接入完整原文件计算；JSON导出携带摘要，导入精确匹配仍确认，无MD5才按书名/作者确认，双方MD5不同时拒绝。旧书按需核验并保留原数据，已知摘要与实际原文件不符时拒绝交换。该严格拒绝和十六进制大小写归一化属于纸舟保护差异。混合书签导入已接入，详见[书签导入验证](<bookmark-import-verification.md>)；原版第四次运行在导入前崩溃，未产生可互操作 JSON，不能称原版往返通过。有效来源时间经数据库重开仍保留，缺失创建时间落库时回退导入时刻。

实际SQLite回滚、容量、重复和时间保留证据见[独立日志](<../tests/annotation-sqlite-final.log>)与[最终联合回归](<../tests/annotation-final-20261211/host-runs.json>)。

## 单书笔记视图与偏好

[NotesLibrary](<../entry/src/main/ets/data/NotesLibrary.ets>)从完整批注和书签派生当前书的可见列表，原集合保留用于正文恢复和整书导出。十个类型/颜色组合独立OR匹配，类型行逐项反向，书签独立显示；重置恢复全部组合和书签，不改变排序。刷新保留筛选，新阅读会话恢复默认筛选。

全局排序使用Preferences的原版键 `notesViewSortField` / `notesViewSortDirection`，值为 `cfi|createdTime` / `asc|desc`。两个键在同一串行队列任务中依次put后flush；字段独立归一化，旧偏好缺失时为CFI升序，不改写reading、shelf或数据库版本。排序点击每次反向，切换字段也反向；筛选和书签开关不落盘。

CFI比较保留固定版本的简化行为：删除包装/逗号、按分隔段比较整数，首次不同段立即返回，无效整数按0处理，双冒号只比较第二段。它不是完整CFI解析器；超出JavaScript精确整数范围的非标准组件尚不保证Dart原生64位行为完全等价。正常实际正文位置使用小整数组件。[兼容用例](<../tests/notes-library.test.cjs>)与[真实偏好重开/串行测试](<../tests/text-import.test.cjs>)分别验证该边界和已有数据保留。

[按需列表数据源](<../entry/src/main/ets/data/NotesListDataSource.ets>)保存数据快照并通知ArkUI重载，重排保留未变行的key；内容改变则递增版本，即使updatedAt相同也重新创建行，避免按钮捕获旧内容。只有可见区域按需建行；实际手机内存、帧率、读屏和大字仍待设备验收。[本批记录](<notes-view-verification.md>)。

## 全局笔记与跨书搜索

[全局笔记数据模型](<../entry/src/main/ets/model/GlobalNotesModels.ets>)和[查询实现](<../entry/src/main/ets/data/ReaderStore.ets>)独立于本批 v5 指纹列，全局检索自身不增加表或字段。全局笔记页按书显示卡片；SQL 统计 `highlight`、`underline` 和 `bookmarks`，不含书评，只列出至少有一条记录的书，按数量降序。打开卡片时串行读取书籍元数据、批注和书签快照；原生单书列表可混排三类记录。

独立全局搜索入口检索书名/作者，以及批注的选文、想法、章节和书签的摘录/标签，并按命中更新时间倒序将记录分组到书。SQL 参数绑定，保留 SQLite `LIKE` 中 `%` / `_` 通配语义。输入在trim后限为256个UTF-16单位，属于纸舟资源保护差异；书籍行无上游 `update_time`，本地按最近阅读/创建时间排序。同时间记录不承诺额外次序。点击书籍结果按已保存位置打开；点击批注/书签结果以其精确 CFI 打开 TXT/EPUB，退出正文返回原搜索并保留查询与结果。过期请求及旧书/旧命中不覆盖当前状态。

纸舟目前硬删除书籍与其批注、书签，因此不能复现 Anx 的软删除书籍计数差异；搜索只关联当前书籍，也不会显示孤儿记录。宿主测试可验证 SQL、队列及页面方法，ArkUI渲染、输入法、真机返回和Anx原版往返仍须独立验收。

## 批注默认与自动标注

[AnnotationPreferences](<../entry/src/main/ets/model/AnnotationPreferences.ets>)独立于当前记录草稿。全局键为 `annotationType`（highlight/underline）、`annotationColor`（裸大写五色hex）、`autoMarkSelection`（原始boolean），默认highlight/66CCFF/false。内存颜色归一为#小写，各字段独立回退，只有primitive true开启自动标注。同一串行任务内三次put后flush，不修改旧reading、shelf、笔记排序或数据库schema。

新选区取全局默认；已有批注读自身字段，列表编辑只保存记录。自动保存等待首次恢复且串行处理当前有效选区；旧会话与旧选区回执不改变后来的菜单或提示。正文样式/颜色先发起偏好写入并独立处理失败，不因偏好错误丢弃已保存批注。

页面对同CFI复用已恢复批注中更新时间最新的ID，保留旧想法、创建时间和原选文锚点；不把同CFI其它导入记录或书签覆盖掉。它明确修正原版新选区全字段覆盖导致的旧想法清空；没有为整个数据库增加CFI唯一约束。[本批验证及差异](<annotation-defaults-verification.md>)记录实际范围和测试。

## 统计范围

时长从最初统计版本开始记录，不依据进度推算。纸舟v7只为新批次增加书籍归属，旧记录保持空ID；累计包含后来移除书籍的时长。会话次数按不同正文会话去重，后台返回不另加一次。底表没有独立的会话起止、暂停区间、时区或历史书名快照，不可补造精确会话时间线。计时仍按设备Date.now区间，手动调时/切时区影响尚未改用单调时钟。当前数据库为纸舟v9；只认识较早版本的旧构建会拒绝v9，保留旧HAP不代表可无条件降级。

独立统计接口`loadReadingStatistics(period,anchor,selectedDate='')`按本地日历补零；周一至周日、自然月/年包含两端，年份展示12个月汇总。选日只过滤排行，不改周期总量。纸舟新增日模式、历史未关联/移除书籍行与固定颜色分档；Anx原版热力为全历史opacity模式、缺失书籍跳过，未完全复刻。新增all模式，全历史汇总/排行不被anchor年截断，days仍限定该年365/366天，years为真实历史年份。已接入13类/默认9张仪表板，详见[验证与剩余差异](<dashboard-verification.md>)。

导航偏好保存原版键`bottomNavigatorShowStatistics`/`bottomNavigatorShowNote`（默认true），以稳定页面标识维护选中状态，隐藏当前页回书架；失败恢复旧值后再次flush，若恢复也失败则明确报告不确定状态。AI入口及自动隐藏仍待实现。

仪表板`loadDashboardSummary(anchor)`汇总全历史时长/非空书籍ID/记录日期、批注+书签数、含零marker的连续日、固定近7/30日补零序列、进度[0.6,.93)降序前五、随机原CFI笔记和可用继续书；`loadDashboardBookDays(bookId,anchor)`独立返回截至anchor近30日每日毫秒。所有查询在已有串行队列，内部不嵌套调用排队API。页面当前TopBook直接使用选中范围/日排行中的首个可用书。随机可包括空书签；硬删除笔记和原版软删不同。

布局偏好`statisticsDashboardTiles`保存JSON有序卡片ID数组；工作/确认副本独立，只有显式保存持久化，失败恢复旧值并flush，恢复失败明确报不确定。未知/重复项去除，全空回默认九卡；固定span不写用户尺寸偏好。仪表板批次未迁移数据库，当时为纸舟v7；之后标签批次升级至v8，书籍详情批次升级至v9。仪表板记录日期数含零marker，而下方activeDays只计正时长，口径分别保留。

## API

```ts
import { ReaderStore } from './data/ReaderStore';
import { Book, Chapter, Bookmark, ReaderSettings, TxtManifest } from './model/ReaderModels';

const store = new ReaderStore();
await store.init(context); // common.UIAbilityContext
await store.importUri(uri, optionalDisplayName); // Promise<Book>，默认按完整 MD5 跳过内容重复书
await store.importBook(uri, optionalDisplayName, 'skip' | 'reimport'); // Promise<BookImportResult>，内容重复时跳过或保留书籍身份重导入
await store.listBooks(); // Promise<Book[]>，最近阅读优先
await store.getBook(bookId); // Promise<Book>，不存在则抛出可展示错误
await store.getBookWithFingerprint(bookId); // 重新核验原文件并按需回填MD5，冲突拒绝
await store.getChapters(bookId); // Promise<Chapter[]>
await store.getTxtManifest(bookId); // Promise<TxtManifest>
await store.readTxtChapter(bookId, index); // Promise<string>，UTF-8纯文本
await store.hasBookFile(bookId); // Promise<boolean>
await store.readBookBase64Chunk(bookId, byteOffset, optionalLength); // <=64 KiB
await store.updateMetadata(bookId, title, author);
await store.replaceChapters(bookId, flattenedEpubChapters); // TXT缓存目录不会被替换
await store.saveProgress(bookId, location, fraction, label);
await store.getBookmarks(bookId); // Promise<Bookmark[]>
await store.addBookmark(bookId, location, label, fraction, optionalExcerpt);
await store.removeBookmark(bookmarkId);
await store.removeBook(bookId);
await store.loadSettings(); // Promise<ReaderSettings>
await store.saveSettings(settings);
await store.loadShelfSettings(); // Promise<ShelfSettings>
await store.saveShelfSettings(shelfSettings);
await store.loadNotesViewPreferences(); // Promise<NotesViewPreferences>，全局cfi/asc默认
await store.saveNotesViewPreferences(notesViewPreferences); // 不包含控制器筛选
await store.loadAnnotationPreferences(); // Promise<AnnotationPreferences>，highlight/#66ccff/false
await store.saveAnnotationPreferences(annotationPreferences); // 三个独立全局原版键
await store.listShelfGroups(); // Promise<ShelfGroup[]>
await store.createShelfGroup(name); // Promise<ShelfGroup>
await store.renameShelfGroup(groupId, name);
await store.deleteShelfGroup(groupId); // 保留原书、进度、书签和统计
await store.setBookShelfGroup(bookId, groupId); // groupId='' 为移出分组
await store.dropBookOntoBook(bookId, targetBookId); // Promise<ShelfGroup>，原子建组/加入，只移动源书
await store.listBookTags(); // Promise<BookTag[]>，rowid顺序和真实bookCount
await store.listBookTagLinks(); // Promise<BookTagLink[]>
await store.createBookTag(name, '#315d53'); // 同LOWER名称复用旧ID/旧色
await store.renameBookTag(tagId, name); // 只更新name，允许同名
await store.recolorBookTag(tagId, '#112233'); // 只更新color，不覆盖name
await store.updateBookTag(tagId, name, '#112233'); // 显式同时更新两字段；页面独立编辑不用此接口
await store.deleteBookTag(tagId); // 单事务删除标签及其全部links，不删书籍
await store.addBookTag(bookId, tagId); // 校验两端，幂等添加
await store.removeBookTag(bookId, tagId); // 幂等精确pair删除
await store.setBookTags(bookId, [tagId]); // 单书全量替换，入队前快照，事务全成或全退；[]清空
await store.saveReadingActivity(batch); // 幂等、不可变 ReadingActivityBatch
await store.loadReadingStats(); // Promise<ReadingStats>，最近七个本地日期
await store.loadReadingStatistics('week', Date.now(), ''); // 周期汇总、补零日历及逐书排行；也支持day/month/year/all；all的days仍有界到anchor年
await store.loadDashboardSummary(Date.now()); // 全历史指标及固定近7/30日
await store.loadDashboardBookDays(bookId, Date.now()); // 单书固定近30日
await store.loadDashboardTiles(); // 规范化有序ID
await store.saveDashboardTiles(['readingDaysTotal', 'booksTotal']); // 显式提交
await store.loadHomeNavigationPreferences(); // 原版统计/笔记可见性键
await store.saveHomeNavigationPreferences({ showStatistics: true, showNotes: true });
await store.flush(); // 等待此前发起的写入；显式退出时可使用
```

`Book` 字段为 `id,title,author,format,path,size,createdAt,lastReadAt,progress,location,chapterLabel,encoding,manifestPath,fileMd5`。`Chapter` 为 `id,bookId,index,title,href,path,charCount`。`Bookmark` 为 `id,bookId,location,label,excerpt,note,progress,createdAt,updatedAt`。

设置默认 `{fontSize:20,lineHeight:1.8,theme:'paper',flow:'paginated'}`；主题为 `paper|sepia|dark`，方式为 `paginated|scrolled`。读取或保存时校验字号 14–36、行距 1.2–2.4；无效主题回退 paper，无效方式回退 paginated。

`typography` 在原15字段之外增加 `customFontId`，现为可选的16字段对象。缺失/null/数组等非法整体不写入设置，旧四字段偏好重开或再次保存仍保持旧形状；有效对象逐项补默认、限制有限数字及枚举，不接受CSS字符串。字体ID只接受UUID并归一小写，缺失/非法时为空。字段、默认和边界详见[排版验证](<reading-style-verification.md>)、[字体验证](<font-custom-verification.md>)与[归一化实现](<../entry/src/main/ets/data/ReaderValidation.ets>)；设置依旧只在Preferences中，不升级数据库v9，也不直接导入Anx的BookStyle JSON。

页面先更新内存状态，再通过现有队列保存。回执只有在变更序号最新且仍属于原book/session时才发Web设置；失败恢复该次旧内存值并提示“未能确认保存”，不假设失败flush已经回滚磁盘。删除任何字体都先重新保存当前替代字体偏好，等待成功及当前序号/会话确认，避免较早pending的通用字体选择失败后引用已删资产。Web将设置与导航放在同一队列中，重排恢复旧CFI开始锚点所在页且不新增history，带requestId的snapshot等待这项操作。旧可见范围的结束CFI随分页改变，不要求整段字符串不变。快速拖动仍可能产生多次Preferences flush，设备性能待验。

## 本地字体文件

[ReaderFontLibrary](<../entry/src/main/ets/data/ReaderFontLibrary.ets>)独立管理 `filesDir/reader-fonts/<UUID>/<UUID>.ttf|otf`，单项32MiB、16项、当前引用payload总256MiB，按完整SHA-256复用重复内容；原生、SFNT结构检查和Web接收上限统一，单块最多256KiB。该限额不包含历史目录和遗留文件。内部名称来自[SFNT结构解析](<../entry/src/main/ets/data/OpenTypeFont.ets>)，不作为路径。元数据更新在独占创建的 `catalog-<12位序号>-<UUID>` 目录写临时文件、fsync/关闭、rename到此前不存在的catalog.json；旧代数保留，最高已提交代数损坏即拒绝，未提交目录忽略且保留。当前没有GC，历史目录与扫描成本增长；文件fsync不等于目录项掉电持久性。上限从8/64MiB调整至32/256MiB的本地证据见[本批验证](<cover-font-insets-verification-20270101.md>)；历史字体批次记录保留当时限额。

`init(context)`、`list()`、`importUri(uri,displayName='')`、`readBase64Chunk(id,offset,length=262144)` 和 `remove(id)` 共享进程内串行队列。每次分块重读元数据，首次完整核验并捕获最多32MiB快照，后续返回该快照，EOF/新传输/移除时清空。失效资产仍可列出及删除；删除先提交新目录记录再尽力回收受控文件，未知文件不递归清理。UUID、目录inode、文件类型/大小与摘要限制私有资源访问；这不是跨进程锁或完整字体引擎，真机语义、32MiB字体的解码与内存性能和异常掉电仍待验。详见[历史提交规则和证据](<font-custom-verification.md>)及[本批扩容验证](<cover-font-insets-verification-20270101.md>)。

## 与阅读引擎的协议

`TxtManifest` 含 `bookId,title,encoding,totalCharacters,chapters`。其中每一项为 `{id,index,title,href,charCount,size}`，`id='chapter-'+index`，`href='txt:'+index`，`size` 和 `charCount` 均指 JS UTF-16 字符数。原生将 `manifest.chapters` 交给引擎 `begin.chapters`。

Web 发出 `chapterRequest {bookId,index,requestId}` 后，原生调用 `readTxtChapter`，通过 `Reader.command({type:'chapter',bookId,index,requestId,text})` 返回。文本必须使用引擎的安全文本节点路径，不能当作不可信 HTML 插入。

Web 的 `relocate {bookId,location,fraction,label,index,excerpt}` 对应 `saveProgress(bookId,location,fraction,label)`。CFI 不在原生层改写；空 location 不覆盖已保存位置。书签可使用同一事件的 location、label、fraction、excerpt。

EPUB 使用 `readBookBase64Chunk` 分块传输。该 API 返回 `{offset,length,total,base64,eof}`，默认每块 196608 字节（192KiB）。每块重新打开独立 FD，按绝对 offset 读取，避免与其他读取共享文件游标。完整的 EPUB 容器、章节、图片、脚注与字体解析由 foliate-js 完成，数据层仅检查 ZIP 起始标记。

## TXT 处理规则与边界

- `prepareTxtImport` 使用 `@Concurrent` + taskpool，在工作线程进行文件读取、编码探测、严格流式解码、章节识别与缓存写入。跨 taskpool 边界只传入字符串，返回结构化结果的 JSON 字符串。
- 支持 UTF-8（含 BOM）、GB18030（覆盖常见 GBK）、带 BOM 的 UTF-16 LE/BE。无 BOM 的 UTF-16 仅在交替零字节证据充分时推断。先完整流式校验 UTF-8，若失败则尝试 GB18030，避免 ASCII 长前缀误判；不保留整本字符串。
- CRLF 和 CR 统一为 LF，处理跨读块的 CR/LF；去除开头 BOM。严格解码失败、空白书、NUL 二进制内容和 UTF-32 都明确报错，不悄悄输出损坏正文。
- 识别中文「第…章/回/卷/节/部/篇」、常见前后言及英语 Chapter/Part/Book。超长章节或完全没有换行的文本按最多 32768 个 UTF-16 字符分段，避免切断 emoji 代理对；正文字符和顺序保留，续段生成稳定标题。
- 单本 TXT 导入上限 512 MiB，最多 20,000 个缓存分段；EPUB 上限 100 MiB。此为首版保护限制，尚未在手机上进行接近上限的内存、磁盘或耗时测试。
- 不提供手动选择编码、Big5/Shift-JIS 自动识别或缓存自动修复。编码推断无法消除所有无 BOM 文件的歧义；本体或缓存丢失会给出重新导入提示。

## 已运行的验证

在 Windows 本机使用 DevEco Node 24.14.1，运行实际数据层/worker 源文件的宿主测试：

```powershell
& 'D:\DevEcoStudio\tools\node\node.exe' --test --test-isolation=none tests\text-import.test.cjs
```

测试使用安装的 TypeScript 编译器转译同一份 `.ets` 文件，Kit 适配器连接真实临时文件、WHATWG TextDecoder 和 Node 内建 SQLite。[TXT / 数据层回归](<../tests/text-import.test.cjs>)覆盖编码与跨字节块、长文本、失败清理、SQLite 重开后的 CFI / 书签 / 设置恢复、书架偏好归一化和重启保留。

[阅读统计回归](<../tests/reading-stats.test.cjs>)执行同一份运行时、数据层和 Ability 源码，覆盖 v1 增量升级、重复 opened、毫秒累计、午夜拆分、最近七天、失败前 / 提交后重试、并发 flush、30 秒 checkpoint 和生命周期绑定。[页面逻辑回归](<../tests/native-page.test.cjs>)还验证关闭前停止计时、迟到 opened 不恢复、设置页先落库再读统计及错误提示、删除确认防重入与导航保护。全部本轮命令和计数见[验证记录](<verification.md>)。

`--test-isolation=none` 用于避免 Windows 沙箱禁止的 Node 子进程管道。测试会提示 Node SQLite 为 experimental；本应用设备侧使用鸿蒙关系型数据库，不依赖 Node SQLite。

宿主适配器没有模拟 ArkUI、真实 DocumentViewPicker、设备 taskpool 调度或鸿蒙数据库的线程/生命周期行为。ArkTS 编译以主工程实际 Hvigor 构建为准；真机导入、强制关闭与恢复仍需在获得设备连接后验证。
