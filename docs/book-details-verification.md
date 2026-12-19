# 书籍详情、评分与封面验证

固定目标为 Anx Reader `v1.15.0-beta.3`，commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批补齐 SHELF-06 的本地实现，并在纸舟数据库 v9 中增量保存详情字段。该记录只描述当前 ArkTS 实现、宿主/SQLite 回归和实际 HAP 构建；不代表 HarmonyOS 真机、原版客户端互操作或系统图片选择已通过。

## 实现范围

- 从书架封面或书名打开详情，保留书架分页；详情可按保存位置开始/继续阅读，阅读返回原详情会话并刷新最新进度。
- 手动编辑书名与作者，显式保存并设置 `metadata_edited`，阻止后续 EPUB 自动元数据更新覆盖用户值。书名必填，字段长度、控制字符和评分范围在数据层复核。
- 五星半星评分即时保存，支持清除。评分和封面操作不会覆盖未提交的书名/作者草稿。
- 单书标签管理复用独立标签表；显示格式、文件大小、导入日期、最近阅读日期、进度、累计时长、会话数、当前章节和逐日阅读时长。
- 逐日历史以真实 `reading_activity.book_id` 记录聚合，按日期倒序每页50条；不从总时长或最后阅读时间推算缺失的历史。
- 封面从系统文件选择器选入应用私有缓存，检查图片尺寸，将图片转为受限尺寸 PNG，验证完整编码后再以数据库事务切换路径。事务提交后才尽力删除旧缓存；失败时保留已提交旧封面。书架和详情分别解码缩略图/展示图，并在替换、页面释放和过期回调时释放 PixelMap。

实现位于 [ReaderStore](<../entry/src/main/ets/data/ReaderStore.ets>)、[BookDetails](<../entry/src/main/ets/data/BookDetails.ets>)、[BookCover](<../entry/src/main/ets/data/BookCover.ets>)、[详情模型](<../entry/src/main/ets/model/BookDetailModels.ets>)、[书架封面组件](<../entry/src/main/ets/components/ShelfCover.ets>) 和 [Index 页面](<../entry/src/main/ets/pages/Index.ets>)。

## 验证结果

最终联合作业于 2026-12-15 复核，使用 DSH Node `v24.22.3`：

| 验证 | 结果 |
|---|---:|
| 宿主页面、数据和资源用例 | 354/354 通过 |
| 统计与真实临时 SQLite 用例 | 75/75 通过 |
| 引擎命令回归 | 退出码 0 |
| EPUB ZIP 回归 | 退出码 0 |
| 同一 ArkTS 源码的 Hvigor 构建 | 34/34 任务执行；77 项输入经哈希核对 |
| 路径修复后 HAP ZIP 与内容核验 | 2,134,992 字节；21 项阅读器资源；无 INTERNET 权限；包内未签名 |

回归使用真实临时文件及 Node SQLite；ImageKit 与系统选择器由测试适配器模拟。未重跑 Edge，因为 21 项阅读器资源与详情批次之前的已验证源码一致；该结果不验证新增 ArkUI 页面。完整回执为 [final-verification.json](<../tests/book-details-final-20261212/final-verification.json>)，回归原始日志与源码哈希在 [confirmed](<../tests/book-details-final-20261212/confirmed/host-runs.json>)。Hvigor 日志为 [build-details-20261214.log](<../deliverables/build-details-20261214.log>)，交付包为 [PaperBoat-details-20261214-unsigned.hap](<../deliverables/PaperBoat-details-20261214-unsigned.hap>)。

Dec14历史HAP SHA-256：`ebfb096d671538215ad2f5dc09c5ece83e8ea5af305b44ca59465b040ae2d19e`。

2026-12-15另修复受控封面路径校验：HarmonyOS的POSIX目录不把反斜杠视作分隔符，因此拒绝含反斜杠的候选路径，避免校验时归一化而读取/删除时使用另一文件名。补两条无需`..`的路径别名断言，完整联合回归354/354与75/75再次通过，真实Hvigor34/34任务、77输入。修复包为[PaperBoat-details-hardening-20261215-unsigned.hap](<../deliverables/PaperBoat-details-hardening-20261215-unsigned.hap>)，2,134,992字节，SHA-256 `274589ada3f7e5b48f2fd2d005aa9dd8d062f98fae3ada75cbdb132df8cd3a4b`；[独立最终回执](<../tests/book-details-hardening-20261215/final-verification.json>)绑定[回归日志](<../tests/book-details-hardening-20261215/confirmed/host-runs.json>)与[原生构建日志](<../deliverables/build-details-hardening-20261215.log>)。先前的详情包和收据保留。后续文件夹工作及其最新HAP另见[文件夹验证](<folders-verification.md>)。

## 验收边界与剩余差异

- 当前 `hdc list targets` 返回 `[Empty]`。HAP 未签名；未完成安装、真机详情布局、焦点/键盘、文件选择授权、旋转或 ImageKit 解码渲染验收。
- 尚未使用 Anx 原版数据库或客户端往返验证评分/封面/元数据，也未证明其跨平台字段互操作。
- 上游详情页布局和书架菜单行为并未由本批完全复刻；封面缓存采用纸舟受控私有目录与事务流程。
- 页面测试和 ImageKit 适配器可以验证会话隔离、失败恢复和资源释放逻辑，但不能替代 HarmonyOS 生命周期与真机图片能力测试。

详情已从“待实现”更新为“本地实现及回归/构建通过”。整体Anx对齐仍未完成；文件夹实际入口已在[后续记录](<folders-verification.md>)核实并接入，嵌套组不能仅由parent_id字段推定。其余缺口继续按矩阵推进。
