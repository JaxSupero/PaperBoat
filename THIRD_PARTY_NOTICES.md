# 第三方来源与许可

本工程为原生 ArkTS / ArkUI 实现，不使用 Anx 的品牌标识或 Flutter 运行时。

| 组件 | 固定版本 / 来源 | 使用方式 | 许可 |
| --- | --- | --- | --- |
| foliate-js | commit `78914aef4466eb960965702401634c2cb348e9b1`，[上游](https://github.com/johnfactotum/foliate-js/tree/78914aef4466eb960965702401634c2cb348e9b1) | 8个ES模块；iframe去脚本权限，分页器增加关闭/替换生命周期防护；EPUB 搜索与排版共用 XHTML 回退并在搜索解析前限制章节大小和结构；资源查询串/片段与编码路径兼容，SVG2 href 重写及 SVG 内嵌位图自包含 | [MIT，Copyright (c) 2022 John Factotum](<entry/src/main/resources/rawfile/reader/vendor/foliate/LICENSE>) |
| fflate | 0.8.2，[上游](https://github.com/101arrowz/fflate) | 离线ZIP索引和单资源解压 | [MIT，Copyright (c) 2023 Arjun Barrett](<entry/src/main/resources/rawfile/reader/vendor/fflate-LICENSE>) |
| Anx Reader | commit `0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a`，[初始桥接参考](https://github.com/Anxcye/anx-reader/tree/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a)；当前产品基线 `v1.15.0-beta.3` / `ba108a33dc54b276f1e1689ca7a92260d6d4b394`，[固定基线](https://github.com/Anxcye/anx-reader/tree/ba108a33dc54b276f1e1689ca7a92260d6d4b394) | 初始Flutter桥接研究；固定基线的批注两类五色、Anx Notes JSON v1字段与日期、单书笔记排序/筛选、简化CFI比较和默认样式/自动标记语义由ArkTS适配；同CFI覆盖旧想法与菜单保存ID问题做本地数据保护修正，新增校验、事务、容量限制及按需列表数据源；参考Dart文件不进入HAP | [保留的MIT许可](<tools/vendor-reference/anx-LICENSE>) |
| Lora WOFF2 | fontsource Lora 5.2.6，拉丁400 normal | 仅用于浏览器集成fixture，不进入HAP | [SIL OFL，随测试资料保留](<tests/engine-output/Lora-OFL.txt>) |

全部依赖均随本地源码交付，阅读时无CDN请求。[provenance.json](<entry/src/main/resources/rawfile/reader/vendor/provenance.json>)记录准确URL、上游原文件及本地补丁文件的SHA-256；[引擎说明](<docs/engine.md>)说明桥接替换和本地补丁边界。第三方许可原文保留在相应文件及应用资源中。

SVG 图片补丁为本工程本地修改：Chromium 将 SVG 用作图片时无法继续读取嵌套 Blob 图片，现将 SVG 的 `image[href]` / `image[xlink:href]` 所指向的包内 PNG、JPEG、GIF、WebP、AVIF 按清单 MIME 编码为 data URL，保证独立 SVG 与内联 SVG 预览的位图内容能够实际绘出；外部资源仍受原有清理和离线限制。浏览器回归会对比原 PNG 与 SVG 的准确 RGBA，排除透明图片和缺图图标的假阳性。上游原文件的 SHA-256 保留不变，本地成品 SHA-256 另列于 [provenance.json](<entry/src/main/resources/rawfile/reader/vendor/provenance.json>)。

[初始下载脚本](<tools/vendor-engine.mjs>)是首次取回固定版本资源时留下的工具，它会拒绝覆盖已有资源，不能用来重新生成当前分页生命周期、EPUB 搜索及图片/SVG 补丁。应以交付的源码与来源哈希为准。
