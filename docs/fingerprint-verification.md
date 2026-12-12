# 原文件 MD5 与笔记交换验证

更新时间：2026-12-12。固定基线 Anx Reader `v1.15.0-beta.3` / `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批实现书籍原文件 MD5、纸舟数据库 v5 增量列、两处笔记 JSON 导出及导入确认的身份保护，并修复导出偏好的迟到失败。完整 Anx 往返、书签 JSON 导入、重复书处理和真机系统能力仍待完成。

## 行为与数据保留

- 新导入的 TXT / EPUB 在复制到应用私有目录后、TXT 解码之前计算完整原文件字节的 MD5。使用 API 9 已提供的 CoreFileKit `hash.hash(path, 'md5')` 异步接口，不把整本原文件装入 ArkTS 字符串，也不对章节缓存或规范化换行后的正文计算。系统返回值转为小写并检查 32 位十六进制格式。
- 纸舟数据库 v5 仅向原 `books` 增加 `file_md5 TEXT NOT NULL DEFAULT ''`。新增列与版本更新在同一事务；失败回滚并关闭本次连接，可重试。原有书籍、目录、阅读位置、批注、书签、分组、成员、统计和偏好保留。没有按 MD5 建唯一约束，也没有自动合并或删除旧书。
- 旧书启动时不全量读盘补算；首次 JSON 交换时在数据层串行队列中核验原文件并保存 MD5。已有 MD5 每次交换仍重算；原文件不存在、大小改变、核验期间大小/修改时间改变或与已保存摘要不同，会拒绝本次交换，保留原书与笔记。该检查不承诺抵抗有权限并发篡改私有文件的攻击。
- 全局单书笔记“所选导出 / 导出全部”的 JSON，以及阅读面板的批注 JSON 导出，均携带核验后的 `fileMd5`。Copy / Markdown / Text / CSV 不依赖书籍原文件摘要。筛选隐藏的选中项继续包含在选择集快照中。
- 导入文件 MD5 与本地完整原文件相等时显示精确匹配确认；导入文件没有 MD5 时，书名、作者相符才允许确认。双方有不同 MD5 时直接拒绝同名导入。确认提交前再次核验，不把迟到摘要、选择器或错误回执附到新阅读会话。
- 新导出路径设置 `autoCreateEmptyFile: false`；GBK 编码预检先于文件选择器，目标写入处理短写、零进度和关闭。导出偏好保留最近成功值，连续失败回滚到已保存值；离开原页面后不显示旧保存错误或回滚新书面板。

纸舟 v5 与 Anx 的数据库 v7 是不同 schema；本批不是数据库替换或整库互操作。旧纸舟 v4 构建会拒绝读取较新的 v5 数据库，历史 HAP 的保留不代表支持直接降级。

## 固定原版核对与明确差异

[原版 MD5 服务](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/md5_service.dart#L11-L24)读取整个文件字节计算摘要。普通 [TXT 导入](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/book.dart#L407-L417)在转换 EPUB 前计算源文件 MD5；后续补算与替换流程可能针对已转换文件计算，因此不能据“同一本书”或同名保证跨客户端字节相等。

[原版笔记指纹匹配](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/notes/notes_json.dart#L164-L189)只 trim MD5、区分大小写，且 MD5 不同仍允许同名同作者风险确认。本地将十六进制大小写视为等价，并保留先前更严格的冲突拒绝；每次重算和精确匹配仍需确认，也是纸舟的保护差异，不能称为复刻原版错误或弱校验。

[原版重复书保存](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/service/book.dart#L531-L550)会按 MD5 复用 ID；本批仅记录指纹，尚未接入重复书的默认跳过/替换界面。原版 [笔记 DAO](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/book_note.dart#L10-L45)按书籍+CFI覆盖高亮、下划线与书签；纸舟仍使用独立书签表和内容判重、整批事务来保护已有想法，没有改变为覆盖导入。

## 回归证据

[联合执行回执](<../tests/fingerprint-final-20261212/final/host-runs.json>)：宿主 **240/240**、阅读统计 **14/14**，命令及 ZIP 退出 0；执行期间源码和测试哈希保持一致。[完整差异](<../tests/fingerprint-final-20261212/source-review.diff>)对照本批修改前快照审查，6 个编译源文件有变化（含 1 个新增辅助模块），另有测试与回归入口更新。未使用 Git diff。

[真实文件与 SQLite 回归](<../tests/text-import.test.cjs>)覆盖完整字节摘要、BOM/CRLF/超过 64 KiB 的原文、重开保留、摘要失败导入清理、原文件缺失/变长/同长变化、v4 升级保留及版本更新失败后的列回滚和重试；既有 v1/v2 数据保留用例升级目标改为 v5。

[页面回归](<../tests/native-page.test.cjs>)覆盖相同 MD5 且元数据不同、相同元数据而 MD5 不同、确认前再次核验、摘要失败、切书迟到回执、所选 JSON 的摘要、保存选择器取消、短写/零写及导出偏好连续失败/跨书隔离。[编码专项](<../tests/notes-export-encoding.test.cjs>)执行真实编码保护模块，用固定 GBK 字节与 WHATWG 解码适配器检查编码选择、无损回解、emoji 替换拒绝、无效字节拒绝、UTF-8 和错误传播。

这些是宿主逻辑及真实 SQLite/文件证据，Kit 摘要和编码使用宿主适配器；不能替代 HarmonyOS 系统 hash/codec/剪贴板/DocumentViewPicker、ArkUI 手势或设备生命周期验收。当前 `hdc list targets` 返回 `[Empty]`，匹配调试签名和真机保持待验。

## 构建与后续

最终 Hvigor 构建成功，退出 **0**，**34 个任务全部执行**，耗时 **31 秒 800 毫秒**，构建前后核对 **61** 个输入。日志：[实际构建](<../tests/fingerprint-final-20261212/build-confirmed.log>)。保留可抛异常、`getContext` 弃用、模块 SemVer 和无 signingConfig 警告，不称零警告或已签名。

[最终未签名 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-fingerprint-20261212-unsigned.hap)：**1,514,910 字节**，SHA-256 `b910af144be3831fbda13daf673693f0f9e3c5dc403f59b88ba1bc5cb7a6f2d1`；[构建日志副本](<../deliverables/build-fingerprint-20261212.log>)。独立[包核验](<../tests/fingerprint-final-20261212/hap-verification.log>)退出 **0**：bundle `com.example.harmonyreader`、phone、目标 API `260001026`、最低 API `50000012`、ArkTS 字节码 **805,856**、阅读器资源 **20** 项、包条目 **28**、无 INTERNET 权限；签名状态为未签名、无匹配 debug profile。

[最终证据绑定](<../tests/fingerprint-final-20261212/final-verification.json>)重新检查当前源码、240+14 回归、原始日志哈希、编译输入和交付副本。20 个阅读器资源哈希与此前记录完全一致，本批未重跑 Edge；已有正文证据不用于证明新原生 UI。初次专项有 1 个失败（进度/元数据更新遗漏新字段），修复后完整回归通过；239 项及第一份成功构建在最后面板同步修复之前，只作中间证据，最终以 `final/host-runs.json` 和 `build-confirmed.log` 为准。

此前[笔记五格式导出 HAP](https://github.com/JaxSupero/PaperBoat/releases/download/v0.1.0-notes.20261212/PaperBoat-notes-20261212-source.zip)在本次修改前已按源码哈希和 SHA-256 重新核实，见[已有产物核验](<../tests/fingerprint-final-20261212/prior-export-verification.json>)；所有历史交付按原名保留。

下一步仍需书签 JSON 导入和混合批注/书签的本机往返、原版客户端真实往返、重复书处理，再按[完整矩阵](<anx-v1.15.0-beta.3-matrix.md>)继续导航、书架、六格式及服务能力。所有必验项有真实证据前不报告 100%。
