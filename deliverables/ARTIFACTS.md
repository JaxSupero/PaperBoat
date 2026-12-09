# 构建产物与验证资料

本目录提供鸿蒙阅读器 0.1.0 的已验证交付版本，构建日期为 2026-12-09。

| 文件 | 用途 | SHA-256 |
| --- | --- | --- |
| [entry-default-unsigned.hap](./entry-default-unsigned.hap) | 未签名调试 HAP，632,584 字节 | `e479bb576719616ab75a94101882f49d03f19ae42a29d1cef1fe8e12e9447f47` |
| [anx-harmony-reader-source.zip](./anx-harmony-reader-source.zip) | 原始完整交付源码包，包含 HAP、测试和验证记录 | `a032e14e725f453f6f09df628a93aeea21d249b425b7d11c2bf2388daf895275` |
| [build-final.log](./build-final.log) | 实际成功构建日志 | 见 [SHA256SUMS.txt](./SHA256SUMS.txt) |

HAP 需要为 `com.example.harmonyreader` 配置合法匹配的调试签名后安装。未完成真机安装、启动与交互验收，主机与浏览器验证不能代替设备结论。使用与验收步骤见 [README](../README.md)，具体测试结果和边界见 [验证记录](../docs/verification.md)。

[SHA256SUMS.txt](./SHA256SUMS.txt) 保留原始交付快照 74 项文件的校验值；源码压缩包另有 [独立校验文件](./anx-harmony-reader-source.zip.sha256)。仓库上传仅增加本页、压缩包及 Git 属性配置，原始源码、HAP 与验证文件均保持字节一致。
