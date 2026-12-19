# 字体与深度排版 · 2026-12-15

本批完成 TXT / EPUB 重排正文的深度排版本地接入、偏好兼容、真实 Edge 回归和 Hvigor 构建。应用仍为纸舟 / PaperBoat，包名 `com.example.harmonyreader`，数据库仍为纸舟 v9；这不是完整 Anx 对齐或真机验收结论。

## 固定上游与范围

依据 Anx Reader `v1.15.0-beta.3` / commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394` 的 BookStyle、StyleWidget、StyleSettings、ReadingSettings、WebView 初始化及 book / paginator / view 三个 JS 文件。八份源码的 Git blob SHA-1 和 SHA-256 已复核，保存在[来源回执](<../tests/reading-style-20261215/upstream/source-receipt.json>)，不采用默认分支替代。

[阅读模型](<../entry/src/main/ets/model/ReaderModels.ets>)新增可选 `typography`，包含 15 项；原来的字号、行距、主题、阅读方式继续使用旧字段。[原生归一化](<../entry/src/main/ets/data/ReaderValidation.ets>)和[Web 归一化](<../entry/src/main/resources/rawfile/reader/reader.js>)独立限制有限数值和枚举，未知字符串不会进入 CSS。

| 新增设置 | 纸舟默认 / 范围 | 实际应用 |
|---|---|---|
| 书籍样式 | 关闭 / boolean | 开启时停用自定义字号、行距、字重、字距、词距、段距、缩进、对齐与标题覆盖；字体族、方向、留白和分栏仍可选 |
| 字体族 | 书内 / 书内、系统、衬线、无衬线 | 书内保留出版物字体；系统使用 system-ui；其余使用 CSS 通用字体族 |
| 段间距 | 0.65 / 0–5 em | 跟随固定上游，将值分别除以二设置段落开始、结束 margin |
| 字间距 / 词间距 | 各 0 / −3–7 px | 作用于文字根节点，书籍样式开启时不覆写 |
| 字重 | 400 / 100–900 | 按 100 步长归一化 |
| 标题倍率 | 1 / 0.5–2 | h1–h6 基准倍数乘倍率；倍率为 1 也覆盖作者固定标题字号和行高 |
| 段首缩进 | 0 / −0.5–8 em | 负值表示沿用书籍缩进，省略覆盖声明 |
| 对齐 | 两端 / 自动、左、中、右、两端 | 自动省略自定义对齐；其它明确作用于段落等块 |
| 左右留白 | 8 / 0–20% | 通过分页器 gap 控制外侧与栏间空间 |
| 上、下留白 | 各 24 / 各 0–200 px | 独立外层网格留白；连续滚动按对应开始、结束 padding 应用 |
| 列数 | 单栏 / 自动、单栏、双栏 | 自动最多两栏；手动双栏在窄窗口也保持双栏 |
| 自动分栏阈值 | 720 / 400–1200 px | 仅自动模式按可用尺寸判断一栏或两栏 |
| 文字方向 | 跟随书籍 / 自动、横排、竖排 | 更新真实分页轴，并清理前一方向的布局内联样式 |

入口为阅读设置中的“字体与深度排版”。[原生页面](<../entry/src/main/ets/pages/Index.ets>)包含可滚动弹层；书籍样式开启时，正文工具条、阅读设置以及设置页的快捷字号/行距均禁用。系统字号、大字布局、ArkUI 控件尺寸和真实触控仍须真机验证。

词间距虽然存在于上游 BookStyle 字段中，但在本次固定的可达排版 UI 中没有找到可操作的控件；纸舟将其作为本地扩展提供，不计作已核上游 UI 的完成证明。自定义字体文件导入/下载、字体资源管理、Custom CSS、背景图片和完整主题编辑均仍待实现；四个通用字体选项不等于字体导入能力。

## 数据、异步与兼容

Preferences 的 `reader_settings` / `reading` 仍保存 JSON，不迁移或改写 v9 数据库。旧 JSON 缺少 `typography` 时，读取和再次保存仍只保留原四字段；Web 也保留旧段落 CSS，避免因升级静默切换既有版式。第一次显式调整深度排版后才保存完整 `typography`。上游设置结构并未直接导入，不能称 Anx 偏好文件互通。

页面同步维护最新控件状态、按既有存储队列保存；保存回执只有在序号仍最新且书籍/会话一致时才发送排版命令。迟到回执不会作用于后来打开的书籍。保存失败显示“未能确认保存，请重试”，不将 flush 失败假称为确定回滚成功。当前滑块每次变化仍可触发偏好写入；最新序号抑制过期桥消息，设备快速拖动的性能仍待验收。

Web 设置命令与导航共用串行队列。重排前捕获旧可见范围的 CFI，通过解析后的 renderer 导航恢复其开始锚点所在页，不新增历史记录。分页范围的结束位置会随字号/列宽变化，不能要求整段可见范围 CFI 字符串不变。验证检查旧锚点是否仍落在真实可见 Range 内，并核对批注锚点和 SVG 仍有效。

图片页边距另有本地修复：外层网格已经预留上下空间，分页图片直接使用剩余内容视口，避免再次扣除留白；切到滚动时恢复出版物/CSS 对滚动轴的限制，避免保留前一分页像素上限或构造 NaNpx。方向变化先还原布局内联样式，再计算新轴，防止旧宽高限制污染后续排版。

## 默认值及明确差异

保留纸舟既有字号 20 px、范围 14–36 px、行距 1.8（范围 1.2–2.4）、纸白主题和分页。固定上游字号默认 1.4 em、控件 0.5–3 em，行距控件 0–3；纸舟没有宣称范围相同。新增默认段间距 0.65、左右 8%、上下各 24 px、单栏、书内字体；固定上游构造默认分别为 1、6%、90/50 px、自动、Arial。旧四字段样式沿用原 .65 em 段落 margin；显式启用深度排版后采用上游的段距各半语义。

本项目继续使用既有 foliate-js 固定 commit `78914aef4466eb960965702401634c2cb348e9b1` 加本地补丁，没有整体替换成 Anx 分支分页器。留白、通用字体可用性、自动对齐和默认外观存在已记录差异。双栏在手机窄屏的可读性与竖排中文标点/字体均待设备样书验证。

## 实际验证与构建

- [最终联合回归](<../tests/reading-style-20261215/confirmed-delivery/host-runs.json>)：宿主 382/382、统计 75/75；命令回归 PASS，ZIP 9/9，均退出 0。覆盖旧四字段重开、归一化、15 项持久化、快捷控件锁定、保存失败、快速变更和换书隔离；宿主使用真实临时文件/Node SQLite，Kit 与 ArkUI 为适配器。
- [真实 Edge 结果](<../tests/reading-style-20261215/browser-final-02/results.json>)：44/44，Edge 159.0.4402.55；[诊断](<../tests/reading-style-20261215/browser-final-02/diagnostics.json>)包含计算字号/行高/段距、作者固定标题、上下留白、大图尺寸、分栏几何、方向轴、批注与锚点。浏览器在固定 HTTPS 源通过 CDP 响应实际打包资源；正常流程外部 HTTP 请求为 0。
- [横向窗口截图](<../tests/reading-style-20261215/browser-final-02/typography-landscape.png>)、[纵向自动单栏](<../tests/reading-style-20261215/browser-final-02/typography-portrait.png>)和[纵向手动双栏](<../tests/reading-style-20261215/browser-final-02/typography-portrait-manual-two.png>)作为计算布局附证，不能替代 ArkUI 或 ArkWeb 设备截图。当前会话没有进行截图人工视觉审查。
- [实际 Hvigor 日志](<../deliverables/build-reading-style-20261215.log>)：77 项输入、34/34 任务执行，Debug HAP 构建成功。保留 API 弃用/可抛异常与未配置签名提示，不声称零警告。[包内容核验](<../tests/reading-style-20261215/hap-verification.json>)核对 21 项阅读资源、29 个包条目、编译字节码、包名、品牌、无 INTERNET 权限及全部输入哈希；SDK restool 读取实际中英品牌资源。
- [最终证据绑定](<../tests/reading-style-20261215/final-verification.json>)关联冻结基线、源码/测试差异、八份固定上游源码、回归、浏览器资源和 HAP。失败尝试保留在独立目录；最终目录是 `confirmed-delivery` 和 `browser-final-02`。

新[排版未签名 HAP](<../deliverables/PaperBoat-reading-style-20261215-unsigned.hap>)为 **2,295,960 字节**，SHA-256：

```text
7b755358f01cd5118d62e1d01395a6a0ef5c96caba23848d10bf42a019dc9245
```

此前[文件夹 HAP](<../deliverables/PaperBoat-folders-20261215-unsigned.hap>)及全部历史交付保持原字节。新包仍未签名，本轮没有新增 GitHub 发布。[实际 HDC 列表](<../tests/reading-style-20261215/hdc-targets.log>)仍为 `[Empty]`；没有设备安装、真机排版/触控、系统选图或 Anx 原版往返结论。

真机下一步应检查：旧偏好升级不变；15 项逐项调整和重启；书籍样式恢复作者标题；长 TXT/含内嵌字体、图片、批注的 EPUB 在分页/滚动、横竖排、单/双栏间切换后旧段落仍可见；返回再开保持位置；快速拖动、系统大字、键盘、后台/终止恢复。设备与原版互操作未通过前，READ-04/05/07 继续保留部分状态。
