# PaperBoat 本地自定义字体验证 · 2026-12-15

本批完成离线 TTF / OTF 文件导入、字体列表与选择、两步确认删除、阅读页应用和失效回退。入口是阅读设置中的“字体与深度排版 → 本地字体”。包名仍为 `com.example.harmonyreader`，数据库仍为纸舟 v9；字体文件和目录记录独立存储，阅读偏好只增加可选排版对象中的 `customFontId`。

独立交付为 [PaperBoat 字体 HAP](<../deliverables/PaperBoat-font-custom-20261215-unsigned.hap>)，2,495,665 字节，SHA-256：

```text
c09877b9e241ab487a7a93949591a6103b9fee5fbc035996f0b218984c009887
```

它是未签名构建，没有匹配的安装 profile。[独立校验文件](<../deliverables/SHA256SUMS-font-custom-20261215.txt>)只对应本批HAP，历史校验文件保留。最终源码、测试、构建和包资源由[本批回执](<../tests/font-custom-20261215/final-verification.json>)绑定；旧[排版 HAP](<../deliverables/PaperBoat-reading-style-20261215-unsigned.hap>)保留，仍为 2,295,960 字节及 SHA-256 `7b755358f01cd5118d62e1d01395a6a0ef5c96caba23848d10bf42a019dc9245`。

## 固定上游与范围

基线仍为 Anx Reader [`v1.15.0-beta.3`](<https://github.com/Anxcye/anx-reader/tree/ba108a33dc54b276f1e1689ca7a92260d6d4b394>)，commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。复用此前八份固定源码快照，[来源回执](<../tests/reading-style-20261215/upstream/source-receipt.json>)记录每份 Git blob SHA-1 和 SHA-256。

[上游排版入口](<../tests/reading-style-20261215/upstream/source/lib/widgets/reading_page/style_widget.dart>)中可以到达“添加新字体”和“下载字体”，并列出字体目录中的自定义项；下载项导航到字体设置页。上游通过本机 localhost 字体路由向阅读器提供文件，[初始变量](<../tests/reading-style-20261215/upstream/source/lib/utils/webView/webview_initial_variable.dart>)和[阅读器实现](<../tests/reading-style-20261215/upstream/source/assets/foliate-js/src/book.js>)参与应用字体。不能将上批未实现的纸舟入口描述为上游不存在。

纸舟本批只完成离线文件路径：系统 DocumentViewPicker → 应用私有副本 → 分块桥接 → Blob / FontFace / 出版物 CSS。在线字体下载和 Custom CSS 尚未实现；READ-05 仍是部分完成。没有新增 INTERNET 权限，通用 Web 文件访问仍关闭，出版物 CSS 清洗逻辑保留。

## 行为与实现

| 部分 | 当前行为 | 实现 |
|---|---|---|
| 字体导入 | 单选 `.ttf` / `.otf`，读取内部字体名；校验文件结构、完整复制及 SHA-256 后发布目录记录；相同内容复用已有项 | [字体库](<../entry/src/main/ets/data/ReaderFontLibrary.ets>)、[结构解析](<../entry/src/main/ets/data/OpenTypeFont.ets>) |
| 字体管理 | 最多 16 项、单文件最多 8 MiB、当前记录引用的字体 payload 合计最多 64 MiB；满额时仍可复用重复项 | [资产与分块模型](<../entry/src/main/ets/model/ReaderFontModels.ets>) |
| 设置兼容 | 字体 ID 只接受 UUID 并归一为小写；缺失时为空字符串；旧四字段阅读设置保留旧 JSON 形状，旧排版对象补空 ID | [阅读模型](<../entry/src/main/ets/model/ReaderModels.ets>)、[归一化](<../entry/src/main/ets/data/ReaderValidation.ets>) |
| 页面生命周期 | 取消选择不导入；关面板、切书、退出后迟到结果不自动应用到新会话；已提交导入仍刷新全局字体目录 | [原生页面](<../entry/src/main/ets/pages/Index.ets>) |
| 删除 | 两步确认；所有删除都先等待当前替代偏好成功保存，避免乐观内存状态掩盖尚未落盘的旧引用；无法确认保存时保留文件 | [原生页面](<../entry/src/main/ets/pages/Index.ets>) |
| 阅读应用 | 每块最多 256 KiB、总量最多 8 MiB；完整校验 offset / total / extension / final / Base64；字体 ID、request、book、session 全部匹配才接受 | [Web 阅读器](<../entry/src/main/resources/rawfile/reader/reader.js>) |
| 失败与释放 | 解码超时 20 秒，传输超时 60 秒；失败明确提示并回退 `system-ui`；重复选择复用，切字体、切书或关闭取消旧工作并释放 Blob / FontFace | [Web 阅读器](<../entry/src/main/resources/rawfile/reader/reader.js>) |

字体显示名和外部文件名不作为私有路径或 CSS 字体标识；私有文件使用 `reader-fonts/<UUID>/<UUID>.ttf|otf`。选通用字体会清除当前自定义 ID；自定义字体覆盖出版物字体族，书籍样式开关对其他排版规则的既有行为保留。字体不存在、内容损坏或解码失败时保留可管理的元数据项，便于用户删除或重新选择。

## 存储提交与已知限制

字体目录记录采用 `reader-fonts/catalog-<12位序号>-<UUID>/catalog.json`。每次独占创建新目录，写入 `catalog.tmp`、文件 fsync 并关闭，再 rename 到此前不存在的 `catalog.json`，随后复核目录和文件 inode、长度及临时文件消失；不依赖覆盖已有目标。最高已提交代数损坏时拒绝继续，不静默回退旧目录；仅有临时文件的未提交代数忽略并保留。进程内多个库实例共用串行队列。

旧代数没有自动 GC，因此历史目录和扫描成本会随操作增长。16 项 / 64 MiB 限制针对当前记录引用的字体 payload，不包含旧目录记录、失败中断遗留或未知文件。删除先提交移除记录，再尽力回收受控文件；原生 `rmdirSync` 可能递归，代码仅在列举确认为空后调用，未知文件保留。

已发布但复核失败的导入不会回收已被目录引用的新字体。传输使用一个最多 8 MiB 的已验证快照，首次请求完整核验；后续返回该快照，EOF / 删除 / 新传输清空，避免中途磁盘变化混入同次回复。源文件在导入期间变化、私有目录被替换或符号链接均会拒绝。

这些是应用层提交与恢复规则。SDK 的 rename 接口没有在本批证据中提供完整的覆盖原子性或突然掉电持久性合同；文件执行 fsync，目录项没有目录 fsync。突发断电、目标设备文件系统和多进程操作均未验，不能写成已证明的掉电一致性。当前页面只有同一进程的库实例队列。

结构解析器检查 SFNT 边界、表校验和、name / cmap / head / maxp / hhea / hmtx、TTF loca / glyf 和组合字形循环，以及 CFF1 INDEX / 字典 / charset / FDSelect 等结构；它不是完整字体解码器。CFF2、字体集合和部分旧 cmap 可能被拒绝，结构校验通过也不保证目标 ArkWeb 能解码。最终解码错误仍通过阅读器回退处理。

## 验证证据

| 验证 | 结果与证据 | 能证明的范围 |
|---|---|---|
| 最终联合宿主回归 | [运行回执](<../tests/font-custom-20261215/confirmed-release/host-runs.json>)及其日志；宿主421/421，全部 suite 退出 0，前后源码哈希一致 | 实际 ArkTS 方法转译后的页面、文件、SQLite、偏好和命令逻辑；不模拟 ArkUI 渲染或系统选择器 |
| 字体库专项 | [31 项结构与文件用例](<../tests/reader-fonts.test.cjs>)进入正式宿主集合 | 真实临时文件、Node crypto；适配器故意拒绝覆盖已有 rename 目标，并模拟递归 rmdir |
| 原生字体流程 | [页面回归](<../tests/native-page.test.cjs>)覆盖取消、迟到 picker、busy 释放、保存失败不删、失效项删除、分块过滤，并补齐通用字体写入 pending 时再删旧字体的竞态 | 真实页面方法和桥接调用；Kit / Picker / Web 控件由宿主适配 |
| Edge 默认全量 | [76/76 结果](<../tests/font-custom-20261215/browser-final-02/results.json>)、[诊断](<../tests/font-custom-20261215/browser-final-02/diagnostics.json>)；Edg/159.0.4402.55 | 包含此前 44 项和新增 32 项；真实 DOM / CFI / 批注 / 字体解码与 CSS 应用，无外部 HTTP 请求和未捕获异常，结束时自定义 FontFace 与活 Blob 均为 0 |
| Edge 字体定向 | [36/36 候选结果](<../tests/font-custom-20261215/browser-candidate-20261215-1939/results.json>) | 含 4 项共同启动检查；最终默认全量证据优先 |
| 统计、命令与 ZIP | 最终联合入口中统计 75/75、命令退出 0、ZIP 9 项通过 | 关联旧功能回归；最终日志哈希均由本批回执绑定 |
| Hvigor | [最终构建日志](<../deliverables/build-font-custom-20261215-release.log>)；34 个任务全部执行，80 个输入 | API 26 目标 / min12；ArkTS 实际编译通过；SemVer、可能抛出异常和缺签名配置警告保留 |
| HAP 内容 | [最终包核验](<../tests/font-custom-20261215/hap-verification.json>) | 29 项包内容、21 个阅读资源与源码一致；包名、纸舟品牌、无 INTERNET 权限、未签名状态及构建输入哈希 |

真实字体样本为宿主只读 Arial TTF，1,036,584 字节，SHA-256 `c9b76220a5be42ead4733611e417cd65c5fd8aeaa33eb56576ac378a37d130a1`。实际库完成导入、重开及四块重组字节一致；Edge 另外完成真实 FontFace 解码和出版物应用。字体字节没有复制到 HAP 或交付目录。OTF 用例使用生成的结构 fixture，仅证明结构 / 文件路径；没有把它当作真实 OTF 引擎解码成功。

超时测试明确加速注入 watchdog；迟到解码测试注入 deferred load。这些验证取消、回退和资源释放逻辑，不代表真实 ArkWeb 已经历 20 秒 / 60 秒超时。浏览器验证时间为 2026-12-15T11:52:02.002Z；其后只修原生删除屏障和宿主测试预期，Web 阅读资源没有变化，实际送达浏览器的资源哈希可与 HAP 交叉核对。浏览器 JSON 没有记录当次测试 runner 的源码哈希或独立退出码；最终宿主回执只绑定当前 runner，不能据此证明旧浏览器进程执行了相同 runner 字节。

失败尝试保留，不替换为最终成功：首轮 Hvigor 因四处 `throw error` 不满足 ArkTS 类型规则而失败；改为抛出 Error 后通过。宿主先后发现旧排版预期遗漏新增 `customFontId`，补齐后统一复跑。首次 Edge 默认全量在旧 SVG 预览像素断言处失败，后续完整 76 项通过；两次原始日志均保留。修复前的 420 项成功和旧构建日志只是中间证据；最终以带删除竞态回归的 `confirmed-release` 和 `release.log` 为准。

## 复跑与待验

使用新输出目录保留历史证据，示例：

```powershell
$env:READER_TYPESCRIPT = 'D:/DevEcoStudio/tools/hvigor/hvigor/node_modules/typescript/lib/typescript.js'
$env:PAPERBOAT_TEST_OUTPUT = 'tests/font-custom-20261215/review-' + (Get-Date -Format 'yyyyMMdd-HHmmss')
& 'C:\Users\WINGS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' tools/run-regression.mjs
```

构建仍通过 [build.cmd](<../build.cmd>)执行 ASCII 隔离输入快照；使用新日志名构建后运行 [verify-hap](<../tools/verify-hap.mjs>)。最终回执检查测试和构建输入哈希、旧包 / 基线未变、ZIP CRC、资源字节、上游 blob，并冻结 [源码差异](<../tests/font-custom-20261215/source-review.diff>)和[测试差异](<../tests/font-custom-20261215/test-review.diff>)。不要用固定构建输出或中间日志冒充独立交付。

尚未连接可用设备，也未配置匹配签名；DocumentViewPicker、ArkUI 大字与触控、实际 ArkWeb TTF / OTF 应用、前后台和进程重启、掉电恢复、接近容量上限的性能均待真机。Anx 原版数据往返没有通过，本批不建立完整备份或 WebDAV 兼容结论。在线字体下载、Custom CSS、背景及矩阵其他能力继续待实现或待验；本地通过不等于 READ-05 或整个对齐目标验收完成。
