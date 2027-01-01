# 纸舟 · PaperBoat · 0.1.0

当前源码已同步至本次 [v0.1.0-reader.20270101 预发布](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-reader.20270101)：[未签名安装包](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-reader.20270101/PaperBoat-cover-font-insets-dock-20270101-unsigned.hap) · [冻结源码 ZIP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-reader.20270101/PaperBoat-cover-font-insets-dock-20270101-source.zip) · [附件校验值](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-reader.20270101/SHA256SUMS.txt)。安装前需配置匹配签名；新版本尚未通过真机验收。

最新本地批次新增“左右覆盖”翻页，将本地字体上限提高到单项 32 MiB / 当前引用合计 256 MiB，并用背景绘制扩展处理手机顶部、底部白带，Dock 改为满宽底座，按钮再下调 4vp。范围、脱敏基线和验证边界见[覆盖翻页、字体与系统边缘验证](<docs/cover-font-insets-verification-20270101.md>)。实际 Hvigor 34/34 任务通过；新 HAP 未签名、未安装，匹配签名与新版真机验收仍待完成。

此前[导航和手势批次](<docs/navigation-gesture-verification-20270101.md>)已将书架排序放进右上角二级菜单，优化 EPUB 开书流程并加入滑动与点击共存；[沉浸光感和翻页动画](<docs/immersive-effects-verification-20270101.md>)提供光感开关、强度、冷暖与翻页动画，修正正文工具栏位置并新增直接章节入口。

上一批[九区操作与界面](<docs/controls-ui-verification.md>)的五种预设、自定义点击与键盘、选文复制及书内搜索继续保留。历史[未签名HAP](<deliverables/PaperBoat-controls-ui-20261230-unsigned.hap>)和[验证记录](<tests/controls-ui-20261230/final-verification.json>)对应当时源码。

中文名称为“纸舟”，英文名称为“PaperBoat”；系统应用标签及书架品牌标题使用对应语言资源。

面向 HarmonyOS 手机的 ArkTS / ArkUI Stage 应用，正文使用 ArkWeb + foliate-js。书架与工具由原生页面实现，ArkWeb 负责正文解析、排版与定位；不采用 Flutter 运行时。

**当前目标：完整复刻 Anx Reader v1.15.0-beta.3**（上游 commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`）。此前实现的是本地阅读器基础，不等于完整对齐；页面、设置、数据互操作和各项服务必须按[固定版本逐项验收矩阵](<docs/anx-v1.15.0-beta.3-matrix.md>)逐项实现并取得对应测试证据。只有矩阵必验项全部完成后，才报告 100%。工程仍需先配置匹配 `com.example.harmonyreader` 的签名，真机验收尚待进行。

## 已实现

- 系统文件选择器批量导入 TXT / EPUB，每批最多 50 本；顺序导入，单本失败不阻断后续，可在当前书完成后停止剩余导入；显示成功、失败和未导入数量。
- 书架按书名或作者搜索，组合格式 / 未读 / 在读 / 已读完筛选；按最近阅读、导入时间、书名、作者或进度排序，支持升降序，偏好重启保留，每页 50 项；移除书籍需确认。
- 书架支持拖书到书创建文件夹、拖入已有文件夹；文件夹按筛选后的直接成员显示，只有一本匹配时恢复为普通书卡。打开后可改名、移出单书和确认解散；书架与成员各按50项分页，阅读/详情返回及改名/移出保留当前页并限制末页范围。右上角仍可管理单层分组，卡片可调整分组，每书一组，最多100组。解散处理全部成员并保留书籍、进度、笔记和历史；真机拖放及视觉仍待验。固定上游没有已证实的嵌套组界面，见[分组研究与验证](<docs/folders-verification.md>)。
- 独立多对多标签：书架“标签管理”与每书“标签”入口支持新建、改名、改色、立即挂接/移除和全局两步确认删除；普通标签筛选取AND交集，“无标签”与普通标签互斥，选择仅存内存，并与关键词、格式、阅读状态和分组组合。纸舟v8保存标签，v9增量加入独立书籍详情字段；书籍详情、半星评分、标签和封面编辑已在本地实现并回归，详见[标签记录](<docs/tags-verification.md>)与[书籍详情验证](<docs/book-details-verification.md>)。
- 书架、统计、笔记与设置之间切换；统计/笔记入口可在设置隐藏并重启保留，隐藏当前页回书架。手机使用满宽 Dock 底座，内容高 54vp、按钮高 44vp，上下内边距为 9vp / 1vp，按钮整体下移 4vp，背景绘制延伸至底部系统区，按钮保留安全区；宽度超过 600vp 时使用侧栏。新版真实布局仍待设备验收，AI/滚动自动隐藏与触觉反馈仍待接入。导入、删除确认、分组、标签及导航偏好写入期间防重复操作和误切换。
- EPUB 包内图片支持查询串 / 片段、中文 / 空格 / 百分号路径及 SVG2 / xlink 引用；SVG 嵌套位图内嵌为 data URL，实际浏览器逐像素回归。点图支持放大、缩小、适应和关闭，系统返回先关闭预览并保留阅读位置。
- TXT / EPUB 正文全文搜索，按章节分批返回、显示扫描进度，可停止或点击结果跳到准确 CFI；最多 200 条、每页 20 条。EPUB 超限章节跳过后继续扫描，其余章节仍可命中，界面明确提示部分覆盖。
- 本机前台阅读统计：独立日/周/月/年页面、补零日历热力、每日/12个月时长、选日逐书排行，年图点月下钻，点书阅读后返回统计；新会话记录书籍归属，v7增量迁移保留历史未关联时长和已移除书籍记录。周期会话跨日去重，前台正文打开后才计时，后台/失败暂停；毫秒累计、跨本地午夜切分、30秒检查点和幂等重试。新增全部历史汇总/排行、按年有界日历与历史年份直达；13类/默认9卡仪表板接真实阅读/笔记数据，含连续阅读、随机笔记CFI、近7/30累计趋势及当前排行书的独立近30日小图；卡片添加/移除/拖动/箭头排序，显式保存、取消和失败恢复。原版opacity/错落布局/翻转细节和设备仍待验。
- TXT 使用 taskpool 工作线程流式检测 UTF-8、GB18030（覆盖常见 GBK）、UTF-16 LE/BE；识别中英文章节、统一换行，将长正文缓存为至多 32,768 个 UTF-16 字符的分段。Web 按章请求，不反复转码整本。
- EPUB 使用固定版本 foliate-js 真实解析 ZIP / OPF / spine / nav / NCX，支持图片、内嵌字体和安全文字脚注。阅读时不依赖本地 HTTP 服务或网络。
- 正文支持字号、行距、纸白 / 暖黄 / 夜间主题，以及分页 / 连续滚动；目录跳转、进度滑块、上一页和下一页。正文顶部/底部工具栏默认隐藏，中区点击显隐、左右可见阅读区点击翻页；工具栏浮层滑入，不遮挡选文、链接、图片和笔记面板。
- 阅读设置新增“字体与深度排版”：书籍样式开关、四类字体族、字重/字距/词距/段距/缩进/标题/对齐、独立上下与左右留白、自动/单栏/双栏和横竖排，共15项。旧四字段偏好保持原形和旧CSS；重排恢复旧阅读锚点所在页、保留批注且不增加历史记录，图片不重复扣边距。默认/范围与上游的差异见[排版验证](<docs/reading-style-verification.md>)。
- 本地TTF/OTF字体导入、内部名称列表、选择与两步删除；单项32MiB、16项、当前引用payload总256MiB，单块最多256KiB，完整SHA-256去重。原生、SFNT结构检查和Web上限统一；UUID偏好及私有文件通过分块桥接应用，失效时明确回退通用字体；删除先确认替代偏好保存，切书/关面板后迟到导入不自动应用新会话。真实TTF导入/Edge解码与宿主回归已验，本批32MiB用例验证结构和传输，不代表真机大字体解码性能；真实OTF引擎、Picker和ArkWeb待真机。在线下载与自定义背景尚未实现，目录历史无GC，见[本批扩容验证](<docs/cover-font-insets-verification-20270101.md>)与[历史字体验证](<docs/font-custom-verification.md>)。
- 自定义 CSS：从“字体与深度排版”编辑、启用/停用、恢复示例、清空并显式保存；停用保留文本，关闭放弃未保存编辑。最多32768个UTF-16代码单元，仅作用于正文，按CSS优先级覆盖排版；资源加载被清理，旧四字段偏好兼容，无需升级v9数据库。保存失败、换书迟到回执及正文锚点/批注见[本批验证](<docs/custom-css-verification.md>)；真机编辑器、软键盘和ArkWeb仍待验。
- 目录分批跨桥，每批至多 32 项，原生每页显示 100 项；20,000 分段 TXT 的主机回归已通过。
- 书签添加、列表、跳转和删除；添加前等待导航后的异步快照，保存/删除/跳转迟到回执不影响后来打开的书籍。
- 正文真实Range生成CFI批注，支持高亮/下划线与原版五色、想法保存、点标记编辑、笔记列表跳转和确认删除。v4增量批注库保留旧数据；保存期间继续输入的草稿不会被旧回执清空。
- “选中即标注”可从设置和阅读设置齿轮开启，默认关闭；全局记忆批注类型/颜色。正文点样式立即保存并保留菜单，点颜色保存后关闭；写想法先建立标记。已有批注与列表编辑独立，列表编辑不更改全局默认；同CFI重选保留已有想法和创建时间。
- 单书笔记将批注和书签混排，支持创建时间 / CFI顺序及升降序、十种类型×颜色独立筛选、整行反选和书签开关。排序全局保留；刷新保留临时筛选，重开阅读恢复全开。长列表按需创建可见行，筛选不影响正文标记或整书导出。
- 单书笔记的多选管理已接入：长按进入/切换选择、普通点击切换、命名空间选择ID、可见行全选、隐藏选择保留、所选数量、两步确认逐条硬删除和部分失败保留；所选和整书支持 Copy/Markdown/Text/GBK CSV/JSON v1，导出排序独立保存，所选快照包含筛选后隐藏项；GBK 无法无损表示时在保存前报错。证据见[NOTE-07验证记录](<docs/notes-selection-verification.md>)。
- 全局笔记以书卡片展示批注与书签数量，进入后混排单书批注和书签；独立搜索可查书名、作者、批注文本/想法/章节及书签标签/摘录，笔记命中按书分组，点击书目按保存位置阅读、点击笔记/书签按精确CFI定位，返回保留搜索结果。软删除统计语义不同，设备UI与Anx往返待验证，见[本批记录](<docs/global-search-verification.md>)。
- Anx Notes JSON v1五色批注与书签混合导入/导出：书名作者确认、整批预校验与单一事务、批注内容去重、书签同CFI重复/冲突统计、有效原始时间（含epoch 0）保留、10 MiB UTF-8/10,000条限制；导出完整处理短写。新书计算完整原文件 MD5，旧书 JSON 交换时按需补算，已保存指纹不被变化后的原文件覆盖；同 MD5 可跨书名匹配、不同 MD5 拒绝同名导入。书架重复文件默认按内容跳过，可选择在保留原书 ID、进度、笔记和分组的受控 revision 中刷新。真实 Anx 原版往返、完整备份/WebDAV仍未完成。详见[书签导入验证记录](<docs/bookmark-import-verification.md>)和[指纹验证记录](<docs/fingerprint-verification.md>)。
- RDB 保存书架、目录、书签、CFI 和百分比；Preferences 保存阅读、书架和笔记排序偏好。显式关闭正文等待快照和落库，重新打开传回已保存 CFI。
- 导入失败、格式不支持、空白或二进制 TXT、书籍 / 章节缓存丢失、损坏或受 DRM 保护 EPUB 均有错误处理。
- 阅读资源通过固定 HTTPS 源在 ArkWeb 内从 HAP 本地响应，补齐 ES 模块 MIME 和启动探测；桥延迟注入可以重新握手。每次打开与重试绑定独立文档会话，旧回调不能覆盖新会话的超时。
- 页面启动 15 秒、书籍打开或连续传输停滞 30 秒后显示可恢复错误，提供“重试”和“返回书架”，避免永久停在“正在打开书籍”。

## 交付入口

- [最新覆盖翻页、字体与系统边缘未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-reader.20270101/PaperBoat-cover-font-insets-dock-20270101-unsigned.hap)、[本批验证](<docs/cover-font-insets-verification-20270101.md>)及[最终证据绑定](<tests/cover-font-insets-20270101/final-verification.json>)；新增左右覆盖、32 MiB 字体和满宽 Dock / 背景铺边，接续后将 Dock 按钮下调 4vp。宿主与构建已重跑，Web 用例按源码哈希复用既有结果。宿主483/483、统计75/75、Edge90/90、覆盖双页专项10/10、覆盖/平移手势各13/13，Hvigor34/34任务、80项输入、21个阅读器资源通过。HAP为2,719,398字节，SHA-256 `072b2a5614c37a5221cdd6b3b36fb6d5674070b13bcba68d7c1423ad966979b6`；未签名、未安装，现有profile包名不匹配，真机视觉、ArkWeb触摸与大字体性能待验。
- [上一批导航与触摸翻页未签名 HAP](<deliverables/PaperBoat-navigation-20270101-unsigned.hap>)、[范围与验证](<docs/navigation-gesture-verification-20270101.md>)及[最终证据绑定](<tests/navigation-gesture-20270101/final-verification.json>)；书架排序二级菜单、紧凑 Dock、192 KiB EPUB 传输、分层翻页与滑动/点击共存。该批未完成新版签名安装，真机布局和开书耗时待验。
- [历史自定义CSS未签名HAP](<deliverables/PaperBoat-custom-css-20261230-unsigned.hap>)、[范围与验证](<docs/custom-css-verification.md>)和[最终证据绑定](<tests/custom-css-20261230/final-verification.json>)；宿主428/428、统计75/75、Edge79/79、命令/ZIP退出0，Hvigor34/34任务和80输入。HAP为2,554,506字节，SHA-256 `1087dd056b4e1a3884f9aba0b2a890990b192d6e1caeb46e21a189c185e137e1`。保留12月20日已有主题和界面调整。该批仅本地交付，接续状态见[Dec30记录](<docs/continuation-20261230.md>)。
- [历史本地字体未签名HAP](<deliverables/PaperBoat-font-custom-20261215-unsigned.hap>)、[范围与验证](<docs/font-custom-verification.md>)、[实际构建日志](<deliverables/build-font-custom-20261215-release.log>)和[最终证据绑定](<tests/font-custom-20261215/final-verification.json>)；宿主421/421、统计75/75、Edge76/76、命令/ZIP退出0，Hvigor34/34任务、80项输入。HAP 2,495,665字节，SHA-256 `c09877b9e241ab487a7a93949591a6103b9fee5fbc035996f0b218984c009887`；未签名、设备和Anx往返待验。当前接续状态见[Dec15记录](<docs/continuation-20261215.md>)。
- [上一批深度排版未签名HAP](<deliverables/PaperBoat-reading-style-20261215-unsigned.hap>)、[默认差异与验证](<docs/reading-style-verification.md>)、[实际构建日志](<deliverables/build-reading-style-20261215.log>)和[最终证据绑定](<tests/reading-style-20261215/final-verification.json>)；宿主382/382、统计75/75、Edge44/44、命令/ZIP退出0，Hvigor34/34任务、77项输入。HAP 2,295,960字节，SHA-256 `7b755358f01cd5118d62e1d01395a6a0ef5c96caba23848d10bf42a019dc9245`；历史包保留。
- [上一批文件夹拖放未签名HAP](<deliverables/PaperBoat-folders-20261215-unsigned.hap>)、[验证与上游语义更正](<docs/folders-verification.md>)、[实际构建日志](<deliverables/build-folders-20261215.log>)和[最终证据绑定](<tests/folders-final-20261215/final-verification.json>)；宿主372/372、统计75/75、命令/ZIP退出0，Hvigor34/34任务、77项输入。HAP 2,201,967字节，SHA-256 `631f538b4e885f34fec522a6ef2e25abee8cead6f60c2d4262a5e8424716a5bb`；历史包保留。
- [书籍详情路径修复未签名HAP](<deliverables/PaperBoat-details-hardening-20261215-unsigned.hap>)、[详情验证记录](<docs/book-details-verification.md>)、[实际构建日志](<deliverables/build-details-hardening-20261215.log>)与[证据绑定](<tests/book-details-hardening-20261215/final-verification.json>)；宿主354/354、统计75/75、命令与ZIP通过；Hvigor34/34任务、77项输入。HAP 2,134,992字节，SHA-256 `274589ada3f7e5b48f2fd2d005aa9dd8d062f98fae3ada75cbdb132df8cd3a4b`。此前[Dec14详情包](<deliverables/PaperBoat-details-20261214-unsigned.hap>)和[证据](<tests/book-details-final-20261212/final-verification.json>)保留；系统选图、设备与Anx往返仍待验证。
- [历史独立多标签未签名HAP](<deliverables/PaperBoat-tags-20261212-unsigned.hap>)、[验证记录与本地差异](<docs/tags-verification.md>)、[构建日志](<deliverables/build-tags-20261212.log>)及[证据绑定](<tests/tags-detail-final-20261212/final-verification.json>)；该阶段宿主328/328、统计69/69、命令与ZIP退出0，真实Hvigor34/34任务全部执行、1分48秒710毫秒、73输入；HAP为1,959,060字节，SHA-256 `2378a298516d75a6ed940eb65189a76e605c7808504f67f5b8a41cad12ec837d`。该历史包数据库v8，当时尚未包含详情；当前源码为v9。
- [上一批仪表板与全部历史未签名HAP](<deliverables/PaperBoat-dashboard-20261212-unsigned.hap>)、[验证记录](<docs/dashboard-verification.md>)、[构建日志](<deliverables/build-dashboard-20261212.log>)及[最终证据绑定](<tests/dashboard-final-20261212/final-verification.json>)；宿主303/303、统计48/48、命令与ZIP通过，真实Hvigor34任务/71输入及HAP核验通过，设备待验。
- [上一批导航统计未签名HAP](<deliverables/PaperBoat-statistics-20261212-unsigned.hap>)、[验证记录](<docs/navigation-statistics-verification.md>)、[构建日志](<deliverables/build-statistics-20261212.log>)及[最终证据绑定](<tests/navigation-statistics-final-20261212/final-verification.json>)；宿主283/283、统计32/32、命令与ZIP通过，真实Hvigor34任务和HAP核验通过，设备待验。
- [上一批混合书签/重复书/点击阅读HAP](<deliverables/PaperBoat-bookmark-tap-20261212-unsigned.hap>)、[验证记录](<docs/bookmark-import-verification.md>)及[构建日志](<deliverables/build-bookmark-tap-20261212.log>)，宿主274/274、统计14/14、Edge42项；[更早MD5导出HAP](<deliverables/PaperBoat-fingerprint-20261212-unsigned.hap>)和[证据绑定](<tests/fingerprint-final-20261212/final-verification.json>)保留。
- [NOTE-07单书笔记多选未签名HAP](<deliverables/PaperBoat-notes-selection-20261211-unsigned.hap>)、[NOTE-07验证记录](<docs/notes-selection-verification.md>)、[构建日志](<deliverables/build-notes-selection-20261211.log>)；该包是多选阶段历史产物。五格式导出由[后续HAP](<deliverables/PaperBoat-notes-export-20261212-unsigned.hap>)接入，MD5更新另见最新验证记录。
- [历史全局笔记/搜索未签名HAP](<deliverables/PaperBoat-library-search-20261211-unsigned.hap>)及[NOTE-06验证记录](<docs/global-search-verification.md>)；[上一批自动标注HAP](<deliverables/PaperBoat-annotation-defaults-20261211-unsigned.hap>)和更早的单书笔记/批注HAP继续保留。
- [本批书签 JSON、混合导入、重复书与正文点击验证](<docs/bookmark-import-verification.md>)
- [本地功能对齐说明与后续差距](<docs/alignment.md>)
- [历史字体预发布](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-fonts.20261215)、[历史 MD5/笔记预发布](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-notes.20261212)、[更早 alignment](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-alignment.20261210)和 [v0.1.0](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0)保留；之后的本地进展已随本次同步上传。
- [历史版未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-unsigned.hap)、[历史版源码包](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-source.zip)、[历史版 Release 校验值](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/SHA256SUMS.txt)
- [NOTE-06 Hvigor构建日志](<deliverables/build-library-search-20261211.log>)、[本批回归与包核验回执](<tests/library-search-final-20261211/verification-result.json>)
- [测试和包内容验证记录](<docs/verification.md>)
- [HAP 内容、SHA-256 与权限校验](<tests/engine-output/hap-verification.json>)
- [真实 Edge 集成测试结果](<tests/engine-output/results.json>)
- [原生数据层说明](<docs/storage.md>)、[引擎选型与桥接协议](<docs/engine.md>)、[第三方来源与许可](<THIRD_PARTY_NOTICES.md>)

## 本机构建

已验证 DevEco Studio 26.0.1.450、SDK 26.0.1 / API 26、Node 24.14.1、Hvigor 6.26.22、Java 25.0.2。目标 HarmonyOS 26.0.1，最低兼容声明为 5.0.0 / API 12；声明不代表已验证所有设备兼容性。

在 DevEco Studio 中 Open 本工程目录，或在该目录运行：

```powershell
.\build.cmd
```

[构建脚本](<build.cmd>)默认使用 `D:\DevEcoStudio`，只设置当前进程环境；如 IDE 安装位置不同，可先设置 `DEVECO_HOME`。阅读引擎及解压库已经固定版本放入源码，日常构建不用重新下载。首次构建仍需要 IDE 的 OHPM / Hvigor 缓存初始化条件。

Hvigor 拒绝包含中文的真实工程路径。脚本会在最近一个支持的祖先目录下创建 `.paperboat-build`，当前位于 `F:\DSH` 下；将构建输入复制到独立英文目录并逐个校验 SHA-256（当前编译输入数以最新验证记录为准），在构建后重新核对源码，再将顶层产物回写当前工程。默认不迁移项目或修改 SDK，调试映射留在构建目录。也可用 `PAPERBOAT_BUILD_ROOT` 指定符合 SDK 规则的英文构建目录。[构建入口](<tools/build-project.mjs>)和[构建输入证明](<tests/engine-output/build-workspace.json>)随源码交付。

命令行产物位于 [entry-default-unsigned.hap](<entry/build/default/outputs/default/entry-default-unsigned.hap>)；当前文件大小、SHA-256、实际构建时长、任务数和签名状态见[自定义CSS验证记录](<docs/custom-css-verification.md>)及[当前HAP核验报告](<tests/engine-output/hap-verification.json>)。

## 主机回归

```powershell
node tools/run-regression.mjs
node tests/engine-browser.mjs
```

[联合回归入口](<tools/run-regression.mjs>)执行宿主、统计、命令和ZIP四套；真实Edge使用[浏览器回归入口](<tests/engine-browser.mjs>)单独执行。最新计数、源码哈希和日志见[本批验证记录](<docs/cover-font-insets-verification-20270101.md>)及其最终回执。历史字体批次Edge默认76项保留排版与旧功能回归，新增真实TTF分块/解码、异常回退和资源释放，不能用于宣称新增ArkUI界面或设备交互通过。宿主测试转译同一份ArkTS方法逻辑，使用真实临时文件/Node SQLite；Kit、计时器和Web传输使用测试适配器，不模拟ArkUI渲染、真实选择器或设备taskpool。Edge在固定HTTPS源用CDP响应实际资源，覆盖模块、桥注入、文档隔离、搜索/CFI和可信点击。可通过`READER_BROWSER`指定兼容Chromium路径；内嵌WOFF2测试字体/OFL许可保留，自定义字体使用宿主只读系统TTF，不随应用打包。

[回归入口](<tools/run-regression.mjs>)可用 `node tools/run-regression.mjs` 一次运行本地宿主、统计、命令及 ZIP 四套，并将原始 stdout / stderr、退出码和源码哈希记入 [执行证明](<tests/engine-output/host-runs.json>)；真实 Edge 回归仍用上列最后一条命令。

[包核验工具](<tools/verify-hap.mjs>)默认核验当前构建输出；未重新构建时可运行 `tools\verify-hap.mjs deliverables\entry-default-unsigned.hap` 来核对交付包。工具会比较全部阅读器资源与源码字节、所有编译输入与构建快照哈希、依赖来源哈希、ArkTS 字节码、包名及 INTERNET 权限，并输出[运行源码哈希清单](<tests/engine-output/source-manifest.json>)。资源计数见核验报告；[名称核验工具](<tools/verify-brand.mjs>)还通过本机 SDK `restool dump` 读取同一 HAP 的中文 / 英文编译资源。

在 DSH Windows 文件沙箱内，Hvigor / Chromium 的命名管道和子进程可能被阻止。已确认会出现 Hvigor 缓存文件不存在的误报和 Mojo 拒绝访问；不要删除正常 SDK 或缓存来规避。当前交付记录是在允许这些进程启动的环境下取得的真实结果。

## 手机上运行与验收

需要用户在本机 DevEco Studio 完成华为账号登录，为 **`com.example.harmonyreader`** 配置合法匹配的调试签名，并将手机连接、开启开发者模式和 USB 调试、在手机上允许调试。旧环境验证工程的 Profile 只绑定另一个包名，不能用于本工程，也不要改写旧 Profile 冒充匹配。

完成签名后在 DevEco Studio 选中手机 Run；也可以对生成的 signed HAP 运行：

```powershell
& 'D:\DevEcoStudio\sdk\default\openharmony\toolchains\hdc.exe' list targets
& 'D:\DevEcoStudio\sdk\default\openharmony\toolchains\hdc.exe' install -r '.\entry\build\default\outputs\default\entry-default-signed.hap'
& 'D:\DevEcoStudio\sdk\default\openharmony\toolchains\hdc.exe' shell aa start -a EntryAbility -b com.example.harmonyreader
```

上面是待执行方法，不是已经安装成功的记录。2026-12-15 的 `hdc list targets` 返回 `[Empty]`；见[字体批次设备记录](<tests/font-custom-20261215/hdc-targets.log>)，安装、选图、真实拖放、字体选择器/ArkWeb、语言切换和设备布局仍待验证。

真机逐步验收：

1. 打开应用，点击“导入书籍”，选择一本 UTF-8 / GBK TXT 或无 DRM EPUB，确认书架显示。
2. 点击“开始阅读”，调整字号和“⋯”内行距、主题及阅读方式。
3. 打开目录跳到另一章，点击“书签”再“添加当前页”，确认可跳回。
4. 返回书架，再次打开，确认恢复当前章和阅读位置；退出应用后重新启动复验。
5. 进入后台并结束进程后复验已落库位置；检查书签、设置是否保留。突发终止可能丢失尚未写入的最后一小段进度。
6. 用较长 TXT 和带图片 / 字体 / 脚注 EPUB 检查排版、滑动与内存；移除测试书确认私有副本清理。
7. 检查进入阅读页后能够显示正文；加载失败时应出现“重试 / 返回书架”。点重试后复验目录和进度，连续返回再打开同一本书检查旧消息不会干扰。
8. 一次选择多本，混入损坏 EPUB，确认后续仍导入；停止后仅完成当前本。组合书架关键词、格式和进度，重启检查排序 / 筛选偏好。
9. 在 TXT 和 EPUB 搜索正文，点击命中核对精确文本；超限 EPUB 首章应提示部分覆盖且能命中后章。搜索时翻页、取消、换面板、返回再打开检查旧结果不会恢复。
10. 前台静态阅读超过 30 秒，后台等待后回前台，再返回设置检查今日 / 累计 / 最近七天时长；后台区间不应累计。删除确认取消不影响书籍，确认期间不可重复点击或切换页面。
11. 从书架右上角新建和改名分组，将卡片移入 / 移出；与关键词、格式及状态共同筛选。重启检查分组和选择保留，删除组后原书、CFI、书签和统计仍保留。
12. 用底部 Dock 切换书架 / 设置，在手机小屏和键盘弹出时检查布局；导入、删除确认或分组写入过程中检查重复点击与切换受到保护。
13. 导入包含中文 / 空格 / 百分号资源名、查询串 / 片段、SVG2 / xlink 嵌套位图的 EPUB，确认正文图片内容可见；点图放大、缩小、适应和关闭。预览时按系统返回应先关闭预览并保留阅读位置，之后继续阅读和关闭重开。

14. 在单书笔记页切换时间 / 章节排序，检查每次点击均反向，包括换字段；确认按创建时间而非编辑时间排序。关闭重开及重启后排序保留。
15. 逐个关闭高亮红色与下划线红色，确认相互独立；混合行反选逐个翻转。十色全关仍显示书签，关闭书签后为空；重置恢复全部但不改排序。刷新保留筛选，新阅读会话恢复全开。
16. 隐藏某类批注后检查正文仍绘制，整书JSON导出仍包含隐藏记录；增改删和导入后可见列表与筛选一致。验证长列表滚动、系统大字和读屏的实际设备表现。

17. 从设置→更多设置→阅读→其他与阅读设置齿轮→其他切换“选中即标注”，重启检查开关与默认样式保留。默认关闭时选区不落库；开启后只新增一次并可编辑/删除返回ID。
18. 正文点样式应保存并保留菜单，点颜色成功后关闭；已有批注只打开不改默认。列表编辑改变样式和想法后，下一新选区仍使用正文全局默认。关闭未提交想法后标记仍在，想法不落库。
19. 对已有想法的同CFI再选，确认没有重复增加记录、原想法与创建时间保留；保存失败可重试，快速重选和切书不出现旧选区错误提示或遗留忙碌状态。

## 已知限制与下一步

- 设备侧虚拟 HTTPS 本地响应、桥注入时序、Blob CSP、手势和前后台生命周期尚待真机验证。已实现启动探测、15 秒启动超时、30 秒打开 / 传输停滞超时和重试恢复；Edge 与宿主回归通过不能代替设备结论。完全本地拦截且无 INTERNET 权限的设备行为也在待验收范围。
- TXT 上限 512 MiB、20,000 分段；EPUB 上限 100 MiB、单资源 32 MiB、总声明展开 512 MiB、10,000 项。接近上限的手机耗时、内存和磁盘压力未验证。EPUB 在 Web 中保留压缩字节，不能称为常量内存。
- EPUB2 / EPUB3 解析由引擎支持；本次浏览器 fixture 主要验证 EPUB3 重排书。复杂固定排版、SVG 章节、混淆字体及长篇压力需扩大设备样本。固定排版的字号 / 行距不保证生效。
- 不支持受 DRM 保护的书籍、Big5 等额外编码自动识别、手动选择编码、缓存自动修复、EPUB 封面缩略图提取。PDF/MOBI/AZW3/FB2 尚未接入。
- 编译有 API 弃用和可抛异常提示；签名配置为空有明确警告。未声称零警告或签名通过。
- 原版客户端真实混合笔记往返、真机签名验收、云同步、AI、在线书源、TTS、音频和商业发布仍未完成。当前源码与验证资料已同步至 [PaperBoat 仓库](https://github.com/JaxSupero/PaperBoat)，原始未签名 HAP、冻结源码包与校验值见 [v0.1.0-reader.20270101](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-reader.20270101)；尚未发布应用商店版本。

继续按完整矩阵补齐在线字体下载/Custom CSS/背景、剩余原版交互、其余格式、备份同步及服务。独立多标签、书签混合导入、重复文件处理、导航统计、全部历史/13类仪表板、书籍详情、单层文件夹拖放、15项深度排版及离线字体文件已完成本地接入；默认排版、标签插入序/颜色/硬删除、页面布局及ImageKit系统选图等差异与验证边界见对应记录。固定tag的parent_id只证明数据库字段，未证明嵌套组产品入口，不作为已完成上游能力。AI应用标签与普通多书批量标签UI尚未接入。原版客户端真实往返、匹配签名及真机验收继续待验，不以缺设备停止其它实现。
