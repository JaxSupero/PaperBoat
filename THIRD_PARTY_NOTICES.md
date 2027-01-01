# 第三方来源与许可

本工程为原生 ArkTS / ArkUI 实现，不使用 Anx 的品牌标识或 Flutter 运行时。

| 组件 | 固定版本 / 来源 | 使用方式 | 许可 |
| --- | --- | --- | --- |
| foliate-js | commit `78914aef4466eb960965702401634c2cb348e9b1`，[上游](https://github.com/johnfactotum/foliate-js/tree/78914aef4466eb960965702401634c2cb348e9b1) | 8个ES模块；iframe去脚本权限，分页器增加关闭/替换生命周期防护、独立上下留白、方向重排/内联布局还原、自动与固定分栏、图片内容视口修复；EPUB 搜索与排版共用 XHTML 回退并在搜索解析前限制章节大小和结构；资源查询串/片段与编码路径兼容，SVG2 href 重写及 SVG 内嵌位图自包含 | [MIT，Copyright (c) 2022 John Factotum](<entry/src/main/resources/rawfile/reader/vendor/foliate/LICENSE>) |
| fflate | 0.8.2，[上游](https://github.com/101arrowz/fflate) | 离线ZIP索引和单资源解压 | [MIT，Copyright (c) 2023 Arjun Barrett](<entry/src/main/resources/rawfile/reader/vendor/fflate-LICENSE>) |
| Anx Reader | commit `0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a`，[初始桥接参考](https://github.com/Anxcye/anx-reader/tree/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a)；当前产品基线 `v1.15.0-beta.3` / `ba108a33dc54b276f1e1689ca7a92260d6d4b394`，[固定基线](https://github.com/Anxcye/anx-reader/tree/ba108a33dc54b276f1e1689ca7a92260d6d4b394) | 初始Flutter桥接研究；固定基线的批注两类五色、Anx Notes JSON v1字段与日期、单书笔记排序/筛选、简化CFI比较、默认样式/自动标记、导航偏好以及13类仪表板注册/固定尺寸/默认顺序和数据口径由ArkTS适配；[仪表板来源与本地差异](<docs/dashboard-verification.md>)独立记录；同CFI覆盖旧想法与菜单保存ID问题做本地数据保护修正，新增校验、事务、容量限制及按需列表数据源；参考Dart文件不进入HAP | [保留的MIT许可](<tools/vendor-reference/anx-LICENSE>) |
| Lora WOFF2 | fontsource Lora 5.2.6，拉丁400 normal | 仅用于浏览器集成fixture，不进入HAP | [SIL OFL，随测试资料保留](<tests/engine-output/Lora-OFL.txt>) |

固定基线的独立多标签语义也由ArkTS适配：普通筛选AND/无标签互斥与临时选择、SQLite LOWER同名创建复用旧ID旧色、允许同名改名、颜色/关系即时保存、名称显式保存及全局两步确认删除。33份固定commit官方文件已逐项按Git blob SHA复核，见[上游研究](<tests/tags-detail-final-20261212/upstream-baseline.md>)、[来源回执](<tests/tags-detail-final-20261212/upstream-source-receipt.json>)及[本地标签验证](<docs/tags-verification.md>)。纸舟标签使用v8规范化独立表、UUID、六位HEX、外键和关系复合唯一键；v9另增本地书籍详情、半星评分和受控封面替换，均不构成Anx原版数据库兼容。标签列表仍为插入顺序、颜色必填，删除书籍为硬删清关系，与原版拼音排序、nullable/hashColor和软删保留关系存在差异。Anx的 `apply_book_tags` AI工具仍未接入，参考Dart文件不进入HAP。

2026-12-15文件夹批次另取得固定commit的两份书架组件，按Git blob SHA独立校验并保存在[研究来源回执](<tests/folders-final-20261215/upstream/source-receipt.json>)；与既有33份合计35份。ArkTS适配其拖书成组、加入、直接成员聚合、打开改名/移出/解散语义；纸舟使用事务、全部成员解散、分页及自己的UUID表结构，差异见[文件夹验证](<docs/folders-verification.md>)。参考Dart字节只作验证资料，不进入HAP；适用同一[Anx MIT许可](<tools/vendor-reference/anx-LICENSE>)。

同日排版批次核验固定commit的八份BookStyle、设置和阅读JS源码，见[逐文件Git blob/SHA-256回执](<tests/reading-style-20261215/upstream/source-receipt.json>)。本地适配数值范围、段距各半、标题倍率、书籍样式和自动/固定分栏语义，并新增词距UI；原版默认、字体导入/Custom CSS和外层分页几何的差异见[排版验证](<docs/reading-style-verification.md>)。保留上列MIT许可与原始依赖哈希；没有整体替换Anx分支或将Dart参考文件打入HAP。

全部依赖均随本地源码交付，阅读时无CDN请求。[provenance.json](<entry/src/main/resources/rawfile/reader/vendor/provenance.json>)记录准确URL、上游原文件及本地补丁文件的SHA-256；[引擎说明](<docs/engine.md>)说明桥接替换和本地补丁边界。第三方许可原文保留在相应文件及应用资源中。

SVG 图片补丁为本工程本地修改：Chromium 将 SVG 用作图片时无法继续读取嵌套 Blob 图片，现将 SVG 的 `image[href]` / `image[xlink:href]` 所指向的包内 PNG、JPEG、GIF、WebP、AVIF 按清单 MIME 编码为 data URL，保证独立 SVG 与内联 SVG 预览的位图内容能够实际绘出；外部资源仍受原有清理和离线限制。浏览器回归会对比原 PNG 与 SVG 的准确 RGBA，排除透明图片和缺图图标的假阳性。上游原文件的 SHA-256 保留不变，本地成品 SHA-256 另列于 [provenance.json](<entry/src/main/resources/rawfile/reader/vendor/provenance.json>)。

[初始下载脚本](<tools/vendor-engine.mjs>)是首次取回固定版本资源时留下的工具，它会拒绝覆盖已有资源，不能用来重新生成当前分页生命周期、EPUB 搜索及图片/SVG 补丁。应以交付的源码与来源哈希为准。

2026-12-30自定义CSS批次参考同一固定Anx commit的可达编辑器、开关/文本偏好和正文尾部样式语义；[五文件来源回执](<tests/custom-css-20261230/upstream/source-receipt.json>)核对Git blob与SHA-256。[本地实现](<docs/custom-css-verification.md>)由ArkTS/ArkWeb适配，增加显式草稿保存、容量和资源限制，不复用Flutter运行时；参考Dart不进入HAP，保留上述Anx MIT许可。

九区点击的五种预设及选文行为研究参考上述固定Anx版本；八份原版Dart文件已按Git blob SHA复核，见`tests/controls-ui-20261230/upstream/source-receipt.json`。原版Dart仅作研究和测试证据，不进入HAP；自定义动作、原生键盘仲裁与选文书内搜索为本地适配或扩展，详见`docs/controls-ui-verification.md`。
