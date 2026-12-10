# 纸舟 · PaperBoat 本轮构建产物

本轮本地阅读功能对齐版发布到 [v0.1.0-alignment.20261210](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-alignment.20261210)；应用内版本仍为 0.1.0，包名保持 `com.example.harmonyreader`，本次使用独立预发布标签。

- [未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/PaperBoat-0.1.0-alignment-20261210-unsigned.hap)：781,473 字节；SHA-256 `444ca174b3faad36b0b55b264898321cb89fe224ed62f3abd9c4fe932bbb796f`。
- [完整交付源码 ZIP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/PaperBoat-alignment-20261210-source.zip)：562,102 字节，含源码、HAP、测试、构建日志与文件校验；SHA-256 `d7950820919fd21c7cc8d5de121f86a68feeaa4d1a1cbb725f73f3cc5923ff52`。
- [附件 SHA-256](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/SHA256SUMS.txt)、[成功构建日志](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/build-final.log)、[验证记录](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/verification.md)、[功能对齐说明](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/alignment.md)。

源码 ZIP 保留本地已核验的冻结快照。仓库 README 和文档仅调整了 GitHub 下载入口及本次同步说明；运行源码、测试与编译输入保持相同。原始快照文件校验在 [snapshot-SHA256SUMS.txt](<snapshot-SHA256SUMS.txt>)；仓库当前文件校验在 [SHA256SUMS.txt](<SHA256SUMS.txt>)，不包含该清单本身；附件校验另存 [RELEASE-SHA256SUMS.txt](<RELEASE-SHA256SUMS.txt>)。

主机与统计 111/111、Edge 27/27、ZIP 9/9、命令回归通过；实际 Hvigor 构建 34 项全执行、退出 0，20 个引擎资源及 47 个编译输入核验通过。**HAP 未签名，需配置匹配签名后安装；尚未完成真机验收。**

[历史 v0.1.0](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0)与其附件保留。HAP 和完整源码 ZIP 放在 Release，Git 分支保留工程、测试、资料和小型测试二进制。
