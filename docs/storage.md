# 本地存储与 TXT 导入

数据层采用 API 12 已提供的能力，编译目标为本机 API 26。UIAbility 与页面共用 `readerRuntime` 单例及其 `ReaderStore`，页面初始化时调用 `await readerRuntime.init(context)`。系统文件选择器由 ArkUI 层调用，将返回的 URI 传给 `importUri`；不需要申请全盘存储权限。

## 文件与数据库

- 关系型数据库 `reader.db`（S1）v5 保存书架 `books`、有序目录 `chapters`、书签 `bookmarks`、独立阅读批次 `reading_activity`、分组 `shelf_groups`、成员 `shelf_book_groups` 和批注 `reading_annotations`。v4增批注表与索引，v5仅为books增file_md5列；不把书签转成批注，也不重建旧书籍数据。v5列迁移和版本更新用事务，旧书初值为空、首次JSON交换时按需核验。真实v1/v2旧库保留、v4→v5保留及版本更新失败回滚/重试已有宿主回归；完整v3和设备数据库行为仍待验。最近阅读时间、0–1 的进度和引擎原始 CFI 保存在书籍行中。
- 分组名称规范为 1–40 字符、归并空白、忽略 ASCII 大小写重名，最多 100 组。成员以 book_id 为主键，每书一组；移动与删组使用事务，失败回滚原成员。删除组保留书籍，删除书籍清理其关联，底层 SQL 错误不直接展示给读者。
- `reading_activity` 每批保存 `batch_id,session_id,local_date,duration_ms,last_read_at`；生成后批次不变，以唯一 `batch_id` 和 `INSERT OR IGNORE` 保证提交后回执失败的重试不重复计时。统计保留毫秒，展示聚合后取整秒；查询今日 / 累计 / 会话数，以及包含今天、缺日补零的最近七天。移除书籍不清除独立历史时长。
- `context.filesDir/books/<UUID>/original.txt|epub` 是导入后的书籍本体。外部 URI 只用于一次复制；后续阅读不依赖用户原文件的权限或位置。
- TXT 首次导入生成 `text/manifest.json` 和 `text/chapter-<index>.txt`，后者均为 UTF-8 纯文本。Web 只能取得请求章节的正文，不能指定私有路径。
- Preferences `reader_settings` 的 `reading` 键保存字号、行距、主题和阅读方式，独立 `shelf` 键保存排序、格式、阅读状态和 group（`all` / `ungrouped` / 组 UUID）；读写归一化未知值，旧偏好缺少 group 时回退 `all`，每次修改后 `flush()`。
- 书架视图由原记录派生，搜索书名 / 作者可与格式、状态组合；排序不修改原数组，分页每页 50 本。未读指无阅读时间、位置和进度，在读指已有阅读记录，`progress >= 0.999` 归为已读完。
- 只有当前会话正文 `opened` 后调用 `startReading(sessionId)`；重复 opened 不重复计次。`stopReading()` 封存区间，前后台回调暂停 / 恢复同一会话，跨设备本地午夜分段，30 秒检查点将静态阅读也定期落库。加载失败、重试和关闭均停止当前区间，迟到 opened 不得重启计时。
- RDB 读写使用实例内串行队列；书籍与章节的插入、目录替换和删除使用事务。SQL 使用绑定参数，书签对 `(book_id, location)` 去重。读取结果集在 `finally` 中关闭。
- `ReaderRuntime` 合并同一本书 300 ms 内的位置变化；后台、退出页面及退出应用时调用同一实例的 `flush()`。显式关闭和添加书签先请求排在引擎导航队列后的异步快照，再等待 RDB 写入；快照超时有提示，添加书签不使用未经确认的位置。系统突然终止进程仍可能丢失最后尚未落库的一小段进度，设备生命周期行为待真机验收。
- 导入失败递归清理新生成且 UUID 校验通过的私有目录，不会修改或删除选择器来源文件。移除书籍也先递归删除其私有目录，再删除数据库记录。

## 批注与 Anx Notes 交换

[批注模型](<../entry/src/main/ets/model/AnnotationModels.ets>)包含原始CFI、选文、章节、两类样式、六位原色、想法、创建/更新时间及进度。每书至多10,000条；选文20,000字符、想法10,000字符、章节512字符、CFI至多16,384字符。颜色小写存储；88/255透明度仅用于绘制。`getAnnotations(bookId='')`支持全局查询；`saveAnnotation`保留已有创建时间并在编辑时更新更新时间；`removeAnnotations`整批事务删除。

`importAnnotations(bookId,items)`先验证整个数组和所属书，再在串行队列内开启事务。原始有效时间不被编辑时间逻辑重写；按CFI、文本、章节、类型、颜色、想法判重，ID、进度和时间差不造成重复。新增数与现有容量一起检查，任一失败整批回滚，重复笔记不占额外名额。已有本地内容不被覆盖。

[Anx Notes解析与序列化](<../entry/src/main/ets/data/NoteTransfer.ets>)针对固定tag的Notes JSON v1，处理缺失/null版本、可空创建时间和Dart日期格式，导入/导出均按实际UTF-8 JSON限制10 MiB和10,000条。本实现只接受两类五色；不能把Notes v1字段映射称为Anx数据库v7、完整备份或WebDAV兼容。本地MD5已接入完整原文件计算；JSON导出携带摘要，导入精确匹配仍确认，无MD5才按书名/作者确认，双方MD5不同时拒绝。旧书按需核验并保留原数据，已知摘要与实际原文件不符时拒绝交换。该严格拒绝和十六进制大小写归一化属于纸舟保护差异。书签JSON导入尚未实现，详见[指纹验证](<fingerprint-verification.md>)。有效来源时间经数据库重开仍保留，缺失创建时间落库时回退导入时刻。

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

时长从本版开始记录，不会依据旧进度推算历史阅读时间。累计包含后来移除书籍时已记录的时长；次数按不同正文打开会话去重，后台再回前台不增加一次。时长按设备时钟区间计算；手动调时或时区改变可能影响区间与日期归属，目前未引入独立单调时钟。v5 是增量升级；只认识较早数据版本的旧构建会拒绝读取 v5 数据库，旧 HAP 的保留不代表可以无条件降级。

## API

```ts
import { ReaderStore } from './data/ReaderStore';
import { Book, Chapter, Bookmark, ReaderSettings, TxtManifest } from './model/ReaderModels';

const store = new ReaderStore();
await store.init(context); // common.UIAbilityContext
await store.importUri(uri, optionalDisplayName); // Promise<Book>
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
await store.saveReadingActivity(batch); // 幂等、不可变 ReadingActivityBatch
await store.loadReadingStats(); // Promise<ReadingStats>，最近七个本地日期
await store.flush(); // 等待此前发起的写入；显式退出时可使用
```

`Book` 字段为 `id,title,author,format,path,size,createdAt,lastReadAt,progress,location,chapterLabel,encoding,manifestPath,fileMd5`。`Chapter` 为 `id,bookId,index,title,href,path,charCount`。`Bookmark` 为 `id,bookId,location,label,excerpt,progress,createdAt`。

设置默认 `{fontSize:20,lineHeight:1.8,theme:'paper',flow:'paginated'}`；主题为 `paper|sepia|dark`，方式为 `paginated|scrolled`。读取或保存时校验字号 14–36、行距 1.2–2.4；无效主题回退 paper，无效方式回退 paginated。

## 与阅读引擎的协议

`TxtManifest` 含 `bookId,title,encoding,totalCharacters,chapters`。其中每一项为 `{id,index,title,href,charCount,size}`，`id='chapter-'+index`，`href='txt:'+index`，`size` 和 `charCount` 均指 JS UTF-16 字符数。原生将 `manifest.chapters` 交给引擎 `begin.chapters`。

Web 发出 `chapterRequest {bookId,index,requestId}` 后，原生调用 `readTxtChapter`，通过 `Reader.command({type:'chapter',bookId,index,requestId,text})` 返回。文本必须使用引擎的安全文本节点路径，不能当作不可信 HTML 插入。

Web 的 `relocate {bookId,location,fraction,label,index,excerpt}` 对应 `saveProgress(bookId,location,fraction,label)`。CFI 不在原生层改写；空 location 不覆盖已保存位置。书签可使用同一事件的 location、label、fraction、excerpt。

EPUB 使用 `readBookBase64Chunk` 分块传输。该 API 返回 `{offset,length,total,base64,eof}`，默认每块 49152 字节。每块重新打开独立 FD，按绝对 offset 读取，避免与其他读取共享文件游标。完整的 EPUB 容器、章节、图片、脚注与字体解析由 foliate-js 完成，数据层仅检查 ZIP 起始标记。

## TXT 处理规则与边界

- `prepareTxtImport` 使用 `@Concurrent` + taskpool，在工作线程进行文件读取、编码探测、严格流式解码、章节识别与缓存写入。跨 taskpool 边界只传入字符串，返回结构化结果的 JSON 字符串。
- 支持 UTF-8（含 BOM）、GB18030（覆盖常见 GBK）、带 BOM 的 UTF-16 LE/BE。无 BOM 的 UTF-16 仅在交替零字节证据充分时推断。先完整流式校验 UTF-8，若失败则尝试 GB18030，避免 ASCII 长前缀误判；不保留整本字符串。
- CRLF 和 CR 统一为 LF，处理跨读块的 CR/LF；去除开头 BOM。严格解码失败、空白书、NUL 二进制内容和 UTF-32 都明确报错，不悄悄输出损坏正文。
- 识别中文「第…章/回/卷/节/部/篇」、常见前后言及英语 Chapter/Part/Book。超长章节或完全没有换行的文本按最多 32768 个 UTF-16 字符分段，避免切断 emoji 代理对；正文字符和顺序保留，续段生成稳定标题。
- 单本 TXT 导入上限 512 MiB，最多 20,000 个缓存分段；EPUB 上限 100 MiB。此为首版保护限制，尚未在手机上进行接近上限的内存、磁盘或耗时测试。
- 不提供手动选择编码、Big5/Shift-JIS 自动识别、重复书籍内容去重或缓存自动修复。编码推断无法消除所有无 BOM 文件的歧义；本体或缓存丢失会给出重新导入提示。

## 已运行的验证

在 Windows 本机使用 DevEco Node 24.14.1，运行实际数据层/worker 源文件的宿主测试：

```powershell
& 'D:\DevEcoStudio\tools\node\node.exe' --test --test-isolation=none tests\text-import.test.cjs
```

测试使用安装的 TypeScript 编译器转译同一份 `.ets` 文件，Kit 适配器连接真实临时文件、WHATWG TextDecoder 和 Node 内建 SQLite。[TXT / 数据层回归](<../tests/text-import.test.cjs>)覆盖编码与跨字节块、长文本、失败清理、SQLite 重开后的 CFI / 书签 / 设置恢复、书架偏好归一化和重启保留。

[阅读统计回归](<../tests/reading-stats.test.cjs>)执行同一份运行时、数据层和 Ability 源码，覆盖 v1 增量升级、重复 opened、毫秒累计、午夜拆分、最近七天、失败前 / 提交后重试、并发 flush、30 秒 checkpoint 和生命周期绑定。[页面逻辑回归](<../tests/native-page.test.cjs>)还验证关闭前停止计时、迟到 opened 不恢复、设置页先落库再读统计及错误提示、删除确认防重入与导航保护。全部本轮命令和计数见[验证记录](<verification.md>)。

`--test-isolation=none` 用于避免 Windows 沙箱禁止的 Node 子进程管道。测试会提示 Node SQLite 为 experimental；本应用设备侧使用鸿蒙关系型数据库，不依赖 Node SQLite。

宿主适配器没有模拟 ArkUI、真实 DocumentViewPicker、设备 taskpool 调度或鸿蒙数据库的线程/生命周期行为。ArkTS 编译以主工程实际 Hvigor 构建为准；真机导入、强制关闭与恢复仍需在获得设备连接后验证。
