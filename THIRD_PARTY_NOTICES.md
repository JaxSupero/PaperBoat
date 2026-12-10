# 第三方来源与许可

本工程为原生 ArkTS / ArkUI 实现，不使用 Anx 的品牌标识或 Flutter 运行时。

| 组件 | 固定版本 / 来源 | 使用方式 | 许可 |
| --- | --- | --- | --- |
| foliate-js | commit `78914aef4466eb960965702401634c2cb348e9b1`，[上游](https://github.com/johnfactotum/foliate-js/tree/78914aef4466eb960965702401634c2cb348e9b1) | 8个ES模块；iframe去脚本权限，分页器增加关闭/替换生命周期防护；EPUB 搜索与排版共用 XHTML 回退并在搜索解析前限制章节大小和结构 | [MIT，Copyright (c) 2022 John Factotum](<entry/src/main/resources/rawfile/reader/vendor/foliate/LICENSE>) |
| fflate | 0.8.2，[上游](https://github.com/101arrowz/fflate) | 离线ZIP索引和单资源解压 | [MIT，Copyright (c) 2023 Arjun Barrett](<entry/src/main/resources/rawfile/reader/vendor/fflate-LICENSE>) |
| Anx Reader | commit `0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a`，[参考版本](https://github.com/Anxcye/anx-reader/tree/0c7fc1ad4551f7dbbeba6a6468f69d830957fa2a) | 阅读交互及Flutter JS桥协议研究；参考源码只保存在工程工具资料，未放入HAP | [保留的MIT许可](<tools/vendor-reference/anx-LICENSE>) |
| Lora WOFF2 | fontsource Lora 5.2.6，拉丁400 normal | 仅用于浏览器集成fixture，不进入HAP | [SIL OFL，随测试资料保留](<tests/engine-output/Lora-OFL.txt>) |

全部依赖均随本地源码交付，阅读时无CDN请求。[provenance.json](<entry/src/main/resources/rawfile/reader/vendor/provenance.json>)记录准确URL、上游原文件及本地补丁文件的SHA-256；[引擎说明](<docs/engine.md>)说明桥接替换和本地补丁边界。第三方许可原文保留在相应文件及应用资源中。

[初始下载脚本](<tools/vendor-engine.mjs>)是首次取回固定版本资源时留下的工具，它会拒绝覆盖已有资源，不能用来重新生成当前分页生命周期及 EPUB 搜索补丁。应以交付的源码与来源哈希为准。
