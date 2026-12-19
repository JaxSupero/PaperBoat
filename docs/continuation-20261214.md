# PaperBoat 本地接续记录 · 2026-12-14

以 F 盘本地工程为准。固定 Anx Reader v1.15.0-beta.3 `ba108a33dc54b276f1e1689ca7a92260d6d4b394`，不重复上传或重发历史产物。API 26 / min 12，保持离线和纸舟品牌。禁止设置 sandbox_permissions。请按每 10 轮保存阶段证据和未决风险。

- v8 的 79 个冻结输入在 `tests/book-details-final-20261212/before/`，已核对与上一批回执一致，勿覆盖。新版本在 `entry/src`，已完成 v9 文件、详情路由、手动编辑保护、半星评分、逐日记录、标签、图片替换与缩略图，以及 SHELF-03 五种排序、方向与兼容旧偏好。上游 33 个缓存文件 Git blob 已复核。
- 数据库与统计 75/75。文本导入 / 封面 59/59，书架助手 17/17。`tests/native-page.test.cjs` 的补充测试正在完成中，以后续回执为准。`tools/run-regression.mjs` 已纳入新封面套件。应用代码变动后要重建再核验。
- 两次真实 Hvigor 通过。最新含排序版 `tests/book-details-final-20261212/build-20261214-sort.log`，34/34 全执行、77 输入、21 阅读器资源。`tools/verify-hap.mjs` 及 `../.paperboat-research/verify-details-20261214.py review` 成功，2,134,722 字节，SHA-256 `ebfb096d671538215ad2f5dc09c5ece83e8ea5af305b44ca59465b040ae2d19e`。退出码 0 不表示没有警告。HDC `[Empty]`，无签名，不能算真机、系统选图、服务或原版往返验收。
- 先查 `tests/book-details-final-20261212/final-verification.json` 是否已生成。若没有，核对页面测试和变更，待测试源稳定后在项目根目录设 `PAPERBOAT_TEST_OUTPUT=tests/book-details-final-20261212/confirmed`，用 DSH 自带 Node 24 跑 `tools/run-regression.mjs`。若已存在通过的回执先检查其源哈希，不复跑已完成步骤。完整通过后用 DSH Python 运行 `../.paperboat-research/verify-details-20261214.py finish`。脚本会拒绝修改历史文件。源码再改需用 `build.cmd` 写入新构建日志、用 Node 运行 `tools/verify-hap.mjs` 并给 finish 附加新日志文件名。同步 README、storage、矩阵及详情证据文档，再继续层级分组等项目。
