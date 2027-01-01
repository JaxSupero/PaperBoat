# 纸舟覆盖翻页、字体与系统边缘验证 · 2027-01-01

本批新增“左右覆盖”翻页，将本地字体限额从单项 8 MiB / 当前引用合计 64 MiB 提高到 32 MiB / 256 MiB，并处理手机顶部、底部系统区白带及 Dock 底座宽度。包名仍为 `com.example.harmonyreader`，数据库仍为 v9。本批没有迁移、重置或清库步骤，现有书籍、进度、批注、书签、偏好和统计保留。

## 手机白带基线与布局改动

已读取手机当前画面并对既有截图、UI 树作只读测量：屏幕为 1260×2720px，页面和光感范围为 `[0,124][1260,2629]`。截图左侧无文字位置 x=5 的纯白顶带高 123px，纯白底带高 91px；首个非白像素在 y=123，最后一个在 y=2628。UI 树的 `origBounds` 顶部为 123px，与可访问性 `bounds` 顶部相差 1px，不能把这点取整差异当作另一个布局问题。脱敏记录见 [JSON](<../tests/cover-font-insets-20270101/native-edge-baseline.json>) 和[测量说明](<../tests/cover-font-insets-20270101/native-edge-baseline.md>)。

根容器、独立背景和光感层使用 `expandSafeArea([SafeAreaType.SYSTEM], [SafeAreaEdge.TOP, SafeAreaEdge.BOTTOM])`；上下渐变分别延伸对应边缘。本机 SDK 声明明确该 API 扩展绘制区域、保持布局不变，且不自动传递给子组件，因此相关背景节点分别配置。此方案保留内容的安全区和正文 Web 视口，没有通过窗口全屏布局重新排布按钮。

Dock 改为满宽底座，内容行高 54vp、按钮高 44vp。接续用户“按钮可以适当下调”的要求，将内容行上下 padding 从 5vp / 5vp 调为 9vp / 1vp：按钮与标签一起下移 4vp，总行高和点击高度保持不变，仍在安全区内。改动前后仅此一处运行时代码变化，见 [差异回执](<../tests/cover-font-insets-20270101/dock-layout-change.json>)。底座背景延伸到底部系统区。系统状态栏、三键导航栏背景设透明，前景图标颜色随纸白、暖黄和夜间主题同步；读取已保存偏好、切换主题及保存失败回滚都会刷新栏样式。API 对三键导航栏颜色的设置不能作为底部手势小条颜色可控的证明。

阅读页通过 `pageBackdropColor()` 将系统边缘底色与 Web 三主题匹配：纸白 `#f8f6ef`、暖黄 `#eee1c6`、夜间 `#1c2420`。Web 光感仍为角落径向渐变，原生光感为上下渐变，形状、色值和强度系数并不完全相同；其边缘连续性、系统图标可读性和 Dock 新几何仍待新包真机视觉验收。修前测量、SDK API 核查和编译通过均不等于修后真机验收通过。

## 左右覆盖翻页

设置页与阅读设置的翻页动画新增 `cover`，显示为“左右覆盖”；默认值仍为 `slide`，已有平移、淡入和关闭选项继续保留。覆盖动画使用可读的前后页 DOM 层叠，时长 340ms：下一页将旧页移出并露出真实目标页，上一页将真实前一页移入旧页之上，保留方向阴影。左右方向随 RTL 阅读镜像，同章与跨章使用同一会话保护。

临时副本保留当前可见页的裁剪范围、出版物样式、图片、字体及标记覆盖层；fixed-layout 保留原文档尺寸，按原显示比例缩放副本，不重新排版打印页面。副本设为无交互、无焦点和对辅助技术隐藏，避免抢走现有选区或点击。完成、取消、关闭、换书、隐藏和会话失效时清理临时 DOM、动画及对象 URL，并恢复目标视图样式。副本失败时清理后回退普通导航；连续滚动、动画关闭和系统减弱动态时跳过覆盖层，导航继续工作。

真实桌面浏览器的定向用例检查双向覆盖、RTL、跨章、fixed-layout、原章节卸载后的样式/图片/字体、被动副本、会话清理、减弱动态及失败回退。它们证明浏览器 DOM 路径和资源生命周期，不代表手机 ArkWeb 动画流畅度、峰值内存或真机触摸已通过。

## 字体扩容

| 项目 | 原上限 | 当前上限 |
|---|---:|---:|
| 单字体文件 / 单次传输总量 | 8 MiB | 32 MiB |
| 当前目录引用的字体 payload 合计 | 64 MiB | 256 MiB |
| 字体项数 | 16 | 16 |
| 单块传输 | 256 KiB | 256 KiB |

原生字体库、SFNT 结构解析、页面提示和 Web 接收总量采用一致边界；原有 UUID、内容去重、偏好保存屏障、连续偏移、book/session/request/asset 匹配、超时回退与资源释放继续保留。总量限制不包含历史目录、未知文件或失败遗留；字体目录仍无 GC，不将 256 MiB 当作全部磁盘占用上界。

本批生成的 32 MiB 字体结构与分块用例验证恰好上限、超限拒绝和传输重组，不代表完整字体引擎兼容性，也不代表真实 32 MiB TTF/OTF 的真机解码、耗时和内存性能。历史真实 TTF 解码记录仍只证明其实际样本，真实 OTF 引擎、DocumentViewPicker 和 ArkWeb 仍待设备验证。历史[字体批次](<font-custom-verification.md>)保留当时 8 MiB / 64 MiB 的记录；当前协议与存储见 [engine](<engine.md>) 和 [storage](<storage.md>)。

## 验证与交付边界

实际 Hvigor 构建已通过 34/34 任务，80 项输入和 21 个阅读器资源核验通过，见[构建日志](<../tests/cover-font-insets-20270101/dock-build-final.log>)。宿主 483/483、统计 75/75、命令/ZIP 退出0，默认 Edge 90/90、覆盖双页专项 10/10、覆盖手势 13/13、平移手势 13/13。按钮下调后，宿主、统计、命令/ZIP和 Hvigor 均重新运行；Web 源码和对应浏览器测试脚本未变，按实际加载资源及脚本哈希复用上轮结果，没有重新执行浏览器套件。原始构建日志 `build-final.log` 与宿主目录 `final-host` 保留；设备准备记录为上轮历史状态，本轮未重新连接或操作手机。源码哈希和交付包绑定见[本批最终回执](<../tests/cover-font-insets-20270101/final-verification.json>)。

首次默认 Edge 与两套手势用例并发运行时出现 CFI 配置断言失败，原[首轮日志](<../tests/cover-font-insets-20270101/browser.log>)保留；未改源码，单独重跑默认 Edge 90/90 通过，见[重跑日志](<../tests/cover-font-insets-20270101/browser-rerun.log>)。这里同时记录首轮失败和重跑结果，不把一次重跑通过解释成已证明所有并发测试环境或真机行为稳定。

| 层级 | 证据入口 | 可支持的结论 |
|---|---|---|
| 原生宿主 / 数据 | [最终宿主回执](<../tests/cover-font-insets-20270101/dock-final-host/host-runs.json>) | 页面方法、偏好回滚、字体边界及会话逻辑；Kit 与 ArkUI 控件仍使用宿主适配 |
| 默认桌面浏览器 | [浏览器结果](<../tests/cover-font-insets-20270101/browser/results.json>) | 真实 Web 排版、桥接、字体与旧功能回归 |
| 覆盖翻页定向 | [覆盖结果](<../tests/cover-font-insets-20270101/cover-browser/results.json>) | 真实前后页 DOM、跨章 / RTL / fixed-layout 与资源清理 |
| 触摸定向 | [平移手势](<../tests/cover-font-insets-20270101/gesture-slide-browser/results.json>)、[覆盖手势](<../tests/cover-font-insets-20270101/gesture-cover-browser/results.json>) | 桌面浏览器中的可信触摸与点击共存，不替代 ArkWeb 真机 |
| 手机修前基线 | [脱敏边缘测量](<../tests/cover-font-insets-20270101/native-edge-baseline.json>) | 已确认旧画面白带，修后状态待验 |
| SDK 编译 | [实际构建日志](<../tests/cover-font-insets-20270101/dock-build-final.log>) | ArkTS / ArkUI 编译与打包通过 |

[新增 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-reader.20270101/PaperBoat-cover-font-insets-dock-20270101-unsigned.hap)为 2,719,398 字节，SHA-256 为 `072b2a5614c37a5221cdd6b3b36fb6d5674070b13bcba68d7c1423ad966979b6`，未签名、未安装。现有本机签名 profile 的包名与纸舟不匹配，不能用于本包；本批没有卸载旧应用或覆盖设备数据。匹配签名安装后仍需检查新 Dock、状态/手势区、三主题切换和保存失败回滚、阅读页光感接缝、ArkWeb 双向/跨章覆盖、选区与长按、减弱动态，以及真实大字体的解码、前后台和内存表现。

本批只补充固定矩阵的本地进展。在线字体下载、自定义背景、其它格式、备份同步、服务、Anx 原版往返和完整真机验收继续按[逐项矩阵](<anx-v1.15.0-beta.3-matrix.md>)保留，整体对齐未完成。
