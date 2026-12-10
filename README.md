# 纸舟 · PaperBoat · 0.1.0

中文名称为“纸舟”，英文名称为“PaperBoat”；系统应用标签及书架品牌标题使用对应语言资源。

仅面向 HarmonyOS 手机的本地阅读器首版，使用 ArkTS / ArkUI、Stage 模型和 ArkWeb + foliate-js。书架、导入、目录、设置和书签均由原生页面实现，Web 负责正文解析、排版与 CFI 位置。参考 Anx Reader 的阅读交互，没有引入 Flutter。

本轮继续补齐 Anx Reader 的本地阅读体验；**宿主和真实 Edge 回归已通过，未签名 HAP 实际构建后交付；尚未进行手机安装、启动或交互验收**。包名保持 `com.example.harmonyreader`。目前没有匹配该包名的调试 Profile，未签名 HAP 需配置合法签名后安装。

## 已实现

- 系统文件选择器批量导入 TXT / EPUB，每批最多 50 本；顺序导入，单本失败不阻断后续，可在当前书完成后停止剩余导入；显示成功、失败和未导入数量。
- 书架按书名或作者搜索，组合格式 / 未读 / 在读 / 已读完筛选；按最近阅读、导入时间、书名或进度排序，偏好重启保留，每页 50 本；移除书籍需确认。
- TXT / EPUB 正文全文搜索，按章节分批返回、显示扫描进度，可停止或点击结果跳到准确 CFI；最多 200 条、每页 20 条。EPUB 超限章节跳过后继续扫描，其余章节仍可命中，界面明确提示部分覆盖。
- 本机前台阅读统计：今日和累计时长、阅读次数、最近七天每日时长。正文打开后开始，加载失败、返回书架和后台时暂停；毫秒累计、跨本地午夜切分，每 30 秒检查点落库，幂等批次避免重试重复计数。
- TXT 使用 taskpool 工作线程流式检测 UTF-8、GB18030（覆盖常见 GBK）、UTF-16 LE/BE；识别中英文章节、统一换行，将长正文缓存为至多 32,768 个 UTF-16 字符的分段。Web 按章请求，不反复转码整本。
- EPUB 使用固定版本 foliate-js 真实解析 ZIP / OPF / spine / nav / NCX，支持图片、内嵌字体和安全文字脚注。阅读时不依赖本地 HTTP 服务或网络。
- 正文支持字号、行距、纸白 / 暖黄 / 夜间主题，以及分页 / 连续滚动；目录跳转、进度滑块、上一页和下一页。
- 目录分批跨桥，每批至多 32 项，原生每页显示 100 项；20,000 分段 TXT 的主机回归已通过。
- 书签添加、列表、跳转和删除；添加前等待导航后的异步快照，避免保存前一页。
- RDB 保存书架、目录、书签、CFI 和百分比；Preferences 保存阅读设置。显式返回书架等待快照和落库，重新打开传回已保存 CFI。
- 导入失败、格式不支持、空白或二进制 TXT、书籍 / 章节缓存丢失、损坏或受 DRM 保护 EPUB 均有错误处理。
- 阅读资源通过固定 HTTPS 源在 ArkWeb 内从 HAP 本地响应，补齐 ES 模块 MIME 和启动探测；桥延迟注入可以重新握手。每次打开与重试绑定独立文档会话，旧回调不能覆盖新会话的超时。
- 页面启动 15 秒、书籍打开或连续传输停滞 30 秒后显示可恢复错误，提供“重试”和“返回书架”，避免永久停在“正在打开书籍”。

## 交付入口

- [本轮 GitHub Release v0.1.0-alignment.20261210](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0-alignment.20261210)、[完整源码 ZIP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/PaperBoat-alignment-20261210-source.zip)、[附件校验值](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/SHA256SUMS.txt)

- [本轮未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-alignment.20261210/PaperBoat-0.1.0-alignment-20261210-unsigned.hap)、[本轮完整验证记录](<docs/verification.md>)
- [本地功能对齐说明与后续差距](<docs/alignment.md>)
- [已发布的历史 GitHub Release v0.1.0](https://github.com/JaxSupero/PaperBoat/releases/tag/v0.1.0)（本轮未覆盖该 Release）
- [历史版未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-unsigned.hap)、[历史版源码包](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/PaperBoat-0.1.0-source.zip)、[历史版 Release 校验值](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0/SHA256SUMS.txt)
- [最终构建日志](<deliverables/build-final.log>)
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

Hvigor 拒绝包含中文的真实工程路径。脚本会在最近一个支持的祖先目录下创建 `.paperboat-build`，当前位于 `F:\DSH` 下；将 47 个构建输入复制到独立英文目录并逐个校验 SHA-256，在构建后重新核对源码，再将顶层产物回写当前工程。默认不迁移项目或修改 SDK，调试映射留在构建目录。也可用 `PAPERBOAT_BUILD_ROOT` 指定符合 SDK 规则的英文构建目录。[构建入口](<tools/build-project.mjs>)和[构建输入证明](<tests/engine-output/build-workspace.json>)随源码交付。

命令行产物位于 `entry/build/default/outputs/default/entry-default-unsigned.hap`；当前文件大小、SHA-256、实际构建时长、任务数和签名状态见[验证记录](<docs/verification.md>)及[HAP 核验报告](<tests/engine-output/hap-verification.json>)。

## 主机回归

```powershell
& 'D:\DevEcoStudio\tools\node\node.exe' --test --test-isolation=none tests\native-page.test.cjs tests\text-import.test.cjs tests\web-assets.test.cjs tests\bootstrap.test.cjs tests\reading-stats.test.cjs
& 'D:\DevEcoStudio\tools\node\node.exe' tests\engine-commands.mjs
& 'D:\DevEcoStudio\tools\node\node.exe' tests\engine-zip.mjs
& 'D:\DevEcoStudio\tools\node\node.exe' tests\engine-browser.mjs
```

上述命令分别验证页面 / 数据层 / 本地资源 / bootstrap / 阅读统计逻辑、引擎命令与生命周期、真实 ZIP 和实际 Edge 排版。本轮重新执行宿主联合测试、命令、ZIP 和 Edge 回归；结果见[验证记录](<docs/verification.md>)。宿主测试转译同一份 ArkTS 业务代码并使用真实临时文件、Node SQLite，不模拟真实 ArkUI、DocumentViewPicker 或设备 taskpool。Edge 在固定 HTTPS 源用 CDP 本地响应原始资源，涵盖模块缺失、错误 MIME、晚桥、文档会话隔离、全文搜索和 CFI 精确命中。可通过 `READER_BROWSER` 指定兼容 Chromium 的路径；测试字体及 OFL 许可已随资料保留，字体仅供测试，不随应用打包。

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

上面是待执行方法，不是已经安装成功的记录。本轮 2026-12-10 的 `hdc list targets` 返回 `[Empty]`；见[设备状态记录](<tests/engine-output/device-status.json>)，安装和语言切换仍待验证。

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

## 已知限制与下一步

- 设备侧虚拟 HTTPS 本地响应、桥注入时序、Blob CSP、手势和前后台生命周期尚待真机验证。已实现启动探测、15 秒启动超时、30 秒打开 / 传输停滞超时和重试恢复；Edge 与宿主回归通过不能代替设备结论。完全本地拦截且无 INTERNET 权限的设备行为也在待验收范围。
- TXT 上限 512 MiB、20,000 分段；EPUB 上限 100 MiB、单资源 32 MiB、总声明展开 512 MiB、10,000 项。接近上限的手机耗时、内存和磁盘压力未验证。EPUB 在 Web 中保留压缩字节，不能称为常量内存。
- EPUB2 / EPUB3 解析由引擎支持；本次浏览器 fixture 主要验证 EPUB3 重排书。复杂固定排版、SVG 章节、混淆字体及长篇压力需扩大设备样本。固定排版的字号 / 行距不保证生效。
- 不支持受 DRM 保护的书籍、Big5 等额外编码自动识别、手动选择编码、重复书内容去重、缓存自动修复、EPUB 封面缩略图提取。
- 编译有 API 弃用和可抛异常提示；签名配置为空有明确警告。未声称零警告或签名通过。
- 未实现云同步、AI、在线书源、TTS、音频和商业发布。源码与构建产物已按用户授权上传 [PaperBoat 仓库](https://github.com/JaxSupero/PaperBoat)，未建立 fork 或发布应用商店版本。

下一步是配置新包名调试签名并完成上述真机验收，再按真实设备问题调整桥接时序、性能与交互。
