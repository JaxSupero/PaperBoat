# 2026-12-12 导航与阅读统计验证

固定目标是 Anx Reader `v1.15.0-beta.3`，commit `ba108a33dc54b276f1e1689ca7a92260d6d4b394`。本批继续使用 ArkTS/ArkUI + ArkWeb，保留纸舟品牌与已有书籍数据。

## 本批实现

- 独立统计页支持本地日、周一至周日、自然月和自然年；无记录日补零，年视图汇总12个月，点击月份进入对应月。点击日历或每日时长只筛选当天排行，周期总量不变，再点取消。
- 显示时长、去重会话数、阅读天数、书籍数、日期热力及逐书排行；排行每页20本，点击仍在书架的书籍打开阅读，关闭并确认位置后回到原统计范围。
- 纸舟SQLite升级至v7，为阅读批次添加`book_id`及书籍/日期索引。新会话将书籍ID与毫秒时长一同封存，切书、跨午夜、后台及失败重试不混淆归属。v6及更早记录保持空ID并明确显示“历史未关联”；移除书籍保留原ID与时长，列表显示短ID和完整ID以便区分。
- 书架/统计/笔记/设置入口共用稳定页面标识；统计和笔记可见性按原版键`bottomNavigatorShowStatistics`、`bottomNavigatorShowNote`保存，默认true。隐藏当前页后回书架，设置始终可访问。写入失败恢复旧值并再次刷盘；若恢复也失败则明确提示重启核对。
- 手机Dock改为圆角半透明浮动外观；宽度>600vp使用侧栏。统计请求等待阅读数据落库，并用请求ID隔离快速切日期、离页、页面释放后的迟到响应。
- 页面上下文改用`UIContext.getHostContext()`，本批最终编译日志不再出现旧`getContext`弃用提示。

## 最终证据

- [最终联合回归](<../tests/navigation-statistics-final-20261212/confirmed/host-runs.json>)：宿主 **283/283**、统计 **32/32**，引擎命令与ZIP退出0；源码哈希在整个执行前后保持一致。
- [真实SQLite和计时测试](<../tests/reading-stats.test.cjs>)：真实v6库保留全部关系/偏好、列/索引/版本四阶段故障回滚与重试、未来版本拒读、毫秒汇总、跨日distinct会话、零时长标记、历史未关联/已移除书籍、午夜多书切换、并发flush、写前/写后失败重试和导航偏好刷盘故障。
- [真实页面逻辑测试](<../tests/native-page.test.cjs>)：统计先flush再读、重叠响应与失败隔离、离页/释放、失败重试、月份下钻、导航偏好确认和隐藏、从排行打开并返回统计。宿主执行同一份页面方法，但不模拟真实ArkUI渲染。
- [最终Hvigor日志](<../tests/navigation-statistics-final-20261212/build-confirmed.log>)：**34个任务全部执行，1分54秒419毫秒**，68项编译输入前后哈希一致。
- [HAP核验](<../tests/navigation-statistics-final-20261212/hap-verification.json>)：**1,728,587字节**，SHA-256 **`eff4ef761b0541a0ece2bfb041341763429fdfc20a1618624679c9b0dd2ffe6c`**；ArkTS字节码951,684字节、21项阅读器资源、phone、目标API26/min12、无INTERNET权限。
- [最终证据绑定](<../tests/navigation-statistics-final-20261212/final-verification.json>)将回归、当前源码、68项编译输入及HAP哈希对应起来；[源码差异](<../tests/navigation-statistics-final-20261212/source-review.diff>)和[测试差异](<../tests/navigation-statistics-final-20261212/test-review.diff>)来自修改前快照，以Python difflib生成。本机无Git命令，不宣称git diff。
- [本批未签名HAP](<../deliverables/PaperBoat-statistics-20261212-unsigned.hap>)及[独立构建日志](<../deliverables/build-statistics-20261212.log>)已保留，不覆盖旧交付包。本批未上传GitHub。

首轮`build-first.log`和中间`build-final.log`不包含最后的两处复审修复，最终验证必须使用`build-confirmed.log`与`confirmed/host-runs.json`。阅读器21项资源与上一批全部相同，因此仅对未变的正文资源沿用[Edge42项证据](<../tests/bookmark-import-final-20261212/final-browser/results.json>)，不将其当作新统计页的视觉或设备验收。

## 与固定原版的区别和未完成项

固定源码已核对：[导航](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/page/home_page.dart)、[统计provider](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/providers/statistic_data.dart)、[统计DAO](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/dao/reading_time.dart)、[仪表板注册表](https://github.com/Anxcye/anx-reader/blob/ba108a33dc54b276f1e1689ca7a92260d6d4b394/lib/widgets/statistic/dashboard_tiles/dashboard_tile_registry.dart)。[详细基线笔记](<../../.paperboat-research/nav-stats-20261212/baseline.md>)保留在工作区。

- 原版顶部模式为周/月/年/全部，选日只过滤排行；纸舟另增加独立日模式，选日仍保留周期图。原版普通日期UI限制2024至现在，纸舟目前允许1900..9998的有效本地日期，方便查看真实历史和空白范围；不能声称这些新增规则是原版行为。
- 原版全历史热力数据按日汇总，组件使用opacity；纸舟本批显示所选范围日历，以0、少于15分钟、15–30分钟、30–60分钟、60分钟以上五档显示。原版全部历史热力模式仍待实现。
- 原版缺失书籍在排行中跳过，纸舟保留移除书籍与未关联数据，防止可见排行与总时长无提示不一致。原版可滑动撤销并最终删除该书全部阅读记录；此操作尚未实现。
- 零时长`opened`标记计入会话数及非空书籍ID数，阅读天数只计正时长日；不能把书籍数解释为完成书数，也不把逐日会话数相加。底表没有精确会话起止、暂停区间、时区或历史书名快照，不能补造旧时间线。设备手动调时/切时区仍可能影响Date.now计时。
- 自定义仪表板的13类卡片、默认9张、拖动/增删/尺寸及显式保存仍未实现；AI入口、滚动自动隐藏和触觉也仍未实现。
- `hdc list targets`本批仍为`[Empty]`。HAP未签名；原生窄屏/宽窗口、大字、读屏、触摸焦点、系统栏、系统选择器和生命周期需要真实Harmony设备验收。编译仍有可抛异常、SemVer和无签名配置警告。
- 真实Anx Windows客户端此前在导入前崩溃，没有生成可互操作JSON；本批不重启客户端，不把schema测试称为真实往返。六格式、备份/WebDAV、TTS、翻译、AI和系统集成的其它缺口继续见[完整矩阵](<anx-v1.15.0-beta.3-matrix.md>)。

纸舟v7只是本地数据版本，不代表Anx v7数据库兼容。整体必验项仍未全部通过，不能报告100%。
