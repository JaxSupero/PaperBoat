# 自定义 CSS · 2026-12-30

本批继续固定 Anx Reader `v1.15.0-beta.3` / `ba108a33dc54b276f1e1689ca7a92260d6d4b394`，补齐 READ-05 的离线自定义 CSS。保持纸舟品牌、`com.example.harmonyreader`、API26/min12 和数据库 v9。

## 行为

- 阅读设置 → 字体与深度排版 → 自定义 CSS。可编辑、启用/停用、恢复示例、清空，再显式“保存并应用”。关闭或返回放弃未保存编辑；恢复示例和清空只改草稿。
- 样式为全局阅读偏好，适用于 TXT/EPUB 正文；停用保留文本，重启和换章后按保存值恢复。原生界面、阅读工具栏和图片弹层不接收该样式。
- CSS 在内置正文样式之后追加；选择器优先级和 `!important` 仍遵循 CSS 规则。无效语法由浏览器忽略，不使用简单括号/分号计数冒充完整语法解析器。
- 最多 32768 个 UTF-16 代码单元；拒绝 NUL 和超限内容，不截断保存；CRLF/CR 归一为 LF。开关只接受布尔 `true`。
- 自定义 CSS 的 `@import`、`url()`、`src()`、`local()` 与产生图片资源的函数会被清理，包括转义和 `image-set(var(...))` 间接资源。文本中的普通字符串保留。出版物自己的资源清理规则不变；CSP 和无 INTERNET 权限保持。

## 固定上游和本地差异

[来源回执](<../tests/custom-css-20261230/upstream/source-receipt.json>)绑定五份固定 commit 文件及 Git blob/SHA-256。新增取得的 `custom_css_editor.dart` 按 GitHub Contents API 的 blob SHA 核对；原有样式设置、初始化变量和 `book.js` 重新核验既有固定回执，Prefs 文件同样按 API blob 核验。

上游 `style_settings.dart` 有可达 `CustomCSSEditor`，Prefs 使用 `customCSS` / `customCSSEnabled`，默认空字符串 / false；`book.js` 在正文样式尾部按开关追加。编辑器明确保存文本、停用不删文本，默认示例为红色段落。

纸舟用现有 `reading` JSON 中可选的 `customCss: { enabled, text }`，不宣称兼容 Anx 原生偏好文件。旧四字段阅读偏好保持原形；只有已使用该功能时才增加字段，无需迁移数据库。纸舟将开关和文本一起显式保存，关闭不写入草稿；上游开关即时保存。纸舟新增容量/资源限制，不实现 CSS 外链或资源导入，也不复制上游不完整的语法检查启发式。示例仅在主动选择“恢复示例”时填入。

## 实现与回归范围

- `ReaderModels.ets` / `ReaderValidation.ets` 增加可选偏好与边界归一；`ReaderStore.saveSettings` 沿用保存前复制和串行落盘。
- `Index.ets` 保存成功后才发送当前会话设置；编辑器 ID、设置序号和书籍会话共同抑制旧回执，保存失败保留可重试草稿。退出编辑器不取消已经提交的全局保存。
- `reader.js` 对旧四字段命令清除此前的自定义样式；启停仍走原有重排和可见 CFI 起点恢复，不新增导航历史；正文样式通过 `style.textContent` 写入 iframe。
- 本批开始前将当前 89 个回归输入冻结在 `tests/custom-css-20261230/before/`。其中 `Index.ets` 和 `reader.css` 已有 12 月 20 日主题/界面改动，本批完整保留；不将历史字体 HAP 当作这些改动的测试依据。

最终构建、回归计数、源码哈希与包哈希以 [final-verification.json](<../tests/custom-css-20261230/final-verification.json>) 为准。

## 本批结果

| 验证 | 最终结果 | 范围 |
|---|---|---|
| 联合宿主 | 428/428 | 新增5项页面流程与2项真实偏好存储回归；全量旧功能保留 |
| 统计 | 75/75 | 真实SQLite、日期/时区、统计与仪表板回归 |
| 命令 / ZIP | 均退出0 | CSS规范化、资源清理、会话、正文命令与ZIP回归 |
| 桌面Edge | 79/79，Edg/159.0.4402.78 | 增加3项CSS综合检查；实际正文颜色/字距、锚点/批注、换章重开、宿主与HTML隔离；无外部HTTP请求、未捕获异常或拦截错误 |
| Hvigor | 34/34任务执行，80项输入，1分15秒499毫秒 | API26/min12实际ArkTS编译；警告保留，不代表零警告 |
| HAP核验 | 21个阅读资源、29项包内容与源码对应 | 纸舟品牌、包名、无INTERNET、未签名 |

交付 `deliverables/PaperBoat-custom-css-20261230-unsigned.hap`，2,554,506字节，SHA-256 `1087dd056b4e1a3884f9aba0b2a890990b192d6e1caeb46e21a189c185e137e1`。

最终运行目录为 `confirmed-final` 和 `browser-final-02`。浏览器JSON不自带runner哈希，但重叠执行的最终宿主回执捕获了稳定的runner字节；真实送达浏览器的reader.js/security.js/reader.css哈希另与本批源码核对。

首轮Edge失败是新增换章探针只等到章节index更新，未等iframe正文就绪，随后已增加同会话快照与正文节点屏障并全量重跑通过。首次联合入口的宿主断言通过，但因浏览器测试文件在运行中更新，被来源一致性检查拒绝；稳定后的最终四套全部通过，前后89项源码/测试哈希一致。失败/中间目录保留，不作为最终证据。

## 验收边界

本批只在本地交付。此前字体版本有 12 月 19 日上传记录，但这不代表本批新功能已发布。

HAP 未签名。当前 HDC 为 `[Empty]`；真实 ArkUI 编辑器、软键盘避让、大字/触控、ArkWeb 应用与设备生命周期未验，Anx 原版往返未验。宿主方法、真实文件/SQLite 和桌面 Edge 结果分别记录，不能代替设备验收。在线字体下载、背景、更多格式、完整备份/WebDAV、翻译/TTS/AI 和其他矩阵项继续待实现或待验。
