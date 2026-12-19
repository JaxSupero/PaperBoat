# PaperBoat 续接记录 · 2026-12-15

项目位于`F:\DSH\鸿蒙阅读工作区\anx-harmony-reader`。目标仍是完整对齐固定Anx Reader `v1.15.0-beta.3` / `ba108a33dc54b276f1e1689ca7a92260d6d4b394`，HarmonyOS手机API26/min12、纸舟品牌及`com.example.harmonyreader`不变。当前已完成详情收尾、POSIX封面路径修复、书架文件夹、15项深度排版及离线自定义字体本地批次；没有新增GitHub上传授权，所有新交付仍在本地。整体矩阵未完成。

## 已完成证据

- [详情历史最终回执](<../tests/book-details-final-20261212/final-verification.json>)已补齐：354/354、75/75、34任务/77输入；[Dec14历史HAP](<../deliverables/PaperBoat-details-20261214-unsigned.hap>)保留。
- [封面路径修复回执](<../tests/book-details-hardening-20261215/final-verification.json>)对应2,134,992字节HAP，SHA-256 `274589ada3f7e5b48f2fd2d005aa9dd8d062f98fae3ada75cbdb132df8cd3a4b`。该批84个源码/测试文件及runner已冻结为[文件夹前基线](<../tests/folders-final-20261215/before/entry/src/main/ets/pages/Index.ets>)，不要覆盖。
- 当前最终[文件夹HAP](<../deliverables/PaperBoat-folders-20261215-unsigned.hap>)为2,201,967字节，SHA-256 `631f538b4e885f34fec522a6ef2e25abee8cead6f60c2d4262a5e8424716a5bb`；[最终回执](<../tests/folders-final-20261215/final-verification.json>)绑定宿主372/372、统计75/75、命令/ZIP退出0，以及34/34任务、77输入、21资源、29项包内容和未签名状态。最终运行目录是[confirmed-view](<../tests/folders-final-20261215/confirmed-view/host-runs.json>)；候选/confirmed结果不是最新源码的最终依据。
- [分组研究与差异](<folders-verification.md>)更正了原矩阵的层级UI误判。两个新增固定源码的Git blob已核验，加此前33份为35份；上游书架仅直接groupId聚合，parent_id和子组DAO未接入已核UI，不能以字段存在推定嵌套入口。
- 文件夹数据API为`dropBookOntoBook(sourceId,targetId):Promise<ShelfGroup>`，单事务建组/移动/回滚，不升数据库（仍纸舟v9）。UI为先过滤后聚合、单书可拖、多书组卡、打开改名/移出/两步解散。解散处理隐藏成员。分页返回、提交后刷新失败、页面释放和异步筛选竞态均有用例。
- `feature-audit`复审发现的阅读返回和成员变更分页问题，以及刷新期间筛选竞态，都已修复并进入最终包。root已核查数据层和差异；[源码差异](<../tests/folders-final-20261215/source-review.diff>)与[测试差异](<../tests/folders-final-20261215/test-review.diff>)可供续审。
- 最新[排版HAP](<../deliverables/PaperBoat-reading-style-20261215-unsigned.hap>)为2,295,960字节，SHA-256 `7b755358f01cd5118d62e1d01395a6a0ef5c96caba23848d10bf42a019dc9245`；[最终回执](<../tests/reading-style-20261215/final-verification.json>)绑定宿主382/382、统计75/75、命令/ZIP退出0、Edge44/44、Hvigor34任务/77输入和21资源。最终运行目录为`confirmed-delivery`、`browser-final-02`，此前失败和中间通过目录不当作最新证据。
- 新`ReaderSettings.typography?`保留旧四字段JSON和历史CSS；15项设置只走Preferences，不升v9。UI“字体与深度排版”提供书籍样式、字体族、数值/方向/留白/列数，迟到保存不发新会话，最新序号抑制旧桥命令，失败明确提示。固定上游八份源码有Git blob/SHA回执；默认/范围/词距扩展及未完成字体导入/Custom CSS见[排版记录](<reading-style-verification.md>)。
- 本轮修复标题倍率1仍需覆写作者标题、段距上下各半、自动与固定双栏区分、方向切换清旧布局、图片重复扣边距/滚动上限。重排恢复旧可见CFI开始锚点所在页，不新增history；可见范围结束CFI随排版改变，不能再用整串CFI相等测试。Edge验证真实Range、批注SVG、横竖窗口、24/72px不对称边距及滚动大图；未进行人工截图视觉审查。
- 最新[字体HAP](<../deliverables/PaperBoat-font-custom-20261215-unsigned.hap>)为2,495,665字节，SHA-256 `c09877b9e241ab487a7a93949591a6103b9fee5fbc035996f0b218984c009887`；[本批回执](<../tests/font-custom-20261215/final-verification.json>)绑定最终联合回归、统计75/75、命令/ZIP退出0、Edge76/76、Hvigor34任务/80输入和21资源。最新宿主目录为`confirmed-release`，构建为`build-font-custom-20261215-release.log`；之前420项成功和`final.log`早于删除竞态修复，不能代替最终证据。
- [字体批次记录](<font-custom-verification.md>)核实固定上游确有可达添加/下载字体入口。纸舟现支持离线TTF/OTF、16项/单项8MiB/当前payload64MiB、SHA-256去重、私有UUID文件及generation目录记录、分块/FontFace回退释放；旧四字段偏好保留，typography新增customFontId，不升v9。真实Arial TTF只读验证且未分发，OTF仅生成结构fixture，没有真实OTF引擎证据。
- 字体删除无论当前内存是否已切离，都先等待替代偏好成功保存，补齐“generic保存pending时再删除旧字体”的竞态。generation不GC、目录fsync未做，不能承诺突然掉电一致性；真实Picker/ArkWeb、触控、设备生命周期及原版往返仍未验。字体结构检查不是完整解码器，线上字体下载和Custom CSS仍未实现。

## 下一批

继续推进[完整矩阵](<anx-v1.15.0-beta.3-matrix.md>)。READ-05离线字体文件路径已完成本地实现，在线下载和Custom CSS仍未完成，后续网络能力须明确设计原生请求/权限/资源边界。其余主缺口包括背景、统计剩余交互、更多格式、完整备份/Anx schema/WebDAV、选区复制分享/翻译/TTS/AI、平台功能和剩余视觉交互。不要凭enum或未接入解析器文件声称功能完成。

尚无匹配签名和设备，最新[hdc实际记录](<../tests/reading-style-20261215/hdc-targets.log>)为`[Empty]`；系统选图/ImageKit、真实拖放、真机布局、服务、原版客户端往返都为false。不得将宿主/SQLite/Edge或编译通过写成真机结论。没有设备不阻止继续本地实现。

## 执行环境

DSH默认cwd在C盘profile，每个命令显式传项目workdir。DSH Node为`C:\Users\WINGS\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`，Python为同级`dependencies\python\python.exe`；Node/Git不在PATH，不假定有git worktree。构建入口为[build.cmd](<../build.cmd>)，由[构建器](<../tools/build-project.mjs>)复制当前80输入到`F:\DSH\.paperboat-build`下英文路径并校验前后哈希；不要直接在中文路径调用Hvigor。

测试用`PAPERBOAT_TEST_OUTPUT`指向新目录，再运行[联合回归入口](<../tools/run-regression.mjs>)。只有源变化或新疑点才重跑已通过验证；构建后运行[HAP核验工具](<../tools/verify-hap.mjs>)。通过后另存新HAP、日志和证据绑定，不覆盖历史包/冻结输入。当前归档脚本在项目外研究目录的`archive-folders-20261215.py`，它按真实日志BOM解码、校验84项基线/35个Git blob/源码与日志哈希及包CRC；该脚本重跑只允许字节完全一致的既有输出。工具文件操作不要设置`sandbox_permissions`；当前完整权限且批准弹窗被禁用。
