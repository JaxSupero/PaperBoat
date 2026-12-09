# 纸舟 · PaperBoat 构建产物

构建产物直接发布到 [GitHub Release v0.1.0](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0)：

- [PaperBoat-0.1.0-unsigned.hap](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-unsigned.hap)：未签名调试 HAP，中文名称“纸舟”，英文名称“PaperBoat”。
- [PaperBoat-0.1.0-source.zip](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-source.zip)：完整交付快照，包含源码、测试、HAP 和验证资料，压缩包根目录为 `PaperBoat/`。
- [SHA256SUMS.txt](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/SHA256SUMS.txt)：Release 资产校验值。
- [build-final.log](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/build-final.log)：2026-12-10 实际成功构建记录。
- [verification.md](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/verification.md)：名称、资源、构建与真机验证边界。

HAP 为 632,884 字节，SHA-256 为 `2bfb6d54a1b6216460b707ed7663cf7f33864984391acf9fca94671480baaf2e`。安装前需要为 `com.example.harmonyreader` 配置合法匹配的调试签名；未完成真机安装、语言切换或交互验收。

仓库保留工程源码、测试及验证资料。原先进入 Git 的旧 HAP 与源码压缩包从当前分支移除，历史提交仍可追溯。[仓库内 SHA256SUMS.txt](./SHA256SUMS.txt)记录完整交付快照的文件哈希；其中 HAP 在 Release 或完整交付源码包中获取。
