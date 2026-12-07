# shunliuzx_web

Personal website for shunliuzx.com.

Routes:

- `/`
- `/quotes/`
- `/schedule/`
- `/blog/`
- `/review/` admin only
- `/rings/` multiplayer text deduction game
- `/brick-breaker/` single-player Unity WebGL game

`/status/` is deprecated and hidden from navigation.

Cloud data setup:

1. Create a Cloudflare D1 database named `shunliuzx_site`.
2. Apply `schema.sql` to the database.
3. In the Pages project, bind the D1 database as `SITE_DB`.
4. Add environment variables:
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET`
5. Redeploy the Pages project.

If the database already exists, run the `review_subjects` and `review_days`
statements from `schema.sql` to enable the review planner.

## 环中推理（文字版）

入口：`/rings/`。沿用 Cloudflare Pages Functions 和已有的 `SITE_DB` 绑定。
首次创建房间时仅自动建立新的 `rings_rooms` 表，不修改现有网站的表。
不需要新的环境变量、付费服务或构建步骤；需确保 Pages 已绑定可用的 D1 数据库。

- 竞技模式 3–6 人：创建者是全知者，其他人为猜测者。
- 全知者抽取或编辑属性、英文词汇、情境三条规则，从 5 张开局牌中放置 3 张线索。
- 猜测者每人 5 张牌，选牌再选棋盘区域，全知者确认或纠正。
- 正确则继续，错误则摸 1 张并换人；清空手牌获胜，结束后揭晓规则。
- 内置 180 张自编英中双语物品牌和 36 条自编规则，没有官方插画或整套官方牌组。
- 英文牌名是词汇规则的判断依据，中文仅辅助理解。没有自动语义判定。
- 同一标签页保存身份令牌并可刷新恢复；服务器保存权威状态。新标签页可能复制原标签页的会话，测试不同角色时请从新窗口或独立浏览器加入。
- 每个房间创建后存续 24 小时。结束前成员不能退出或替换；关闭页面后可在原标签页恢复。全知者暂时离线时游戏等待其返回。
- 初版不支持双人合作、观战、图片导入、多人匹配。牌堆用尽时本局结束且没有获胜者。
- 房间码用于邀请，勿在公开渠道分享仍在准备阶段的房间码。

开发：`node scripts/rings-local.mjs`，访问输出的本地地址。
本地预览用单独的临时文件保存房间；生产只使用 D1。
检查：`node --test tests/rings.test.mjs`。

### 房间导入文字牌组

全知者在准备阶段使用“导入文字牌组”选择 JSON 文件。可先下载 `/rings/sample-pack.json` 作为格式示例。必填 `name`（最多 80 字符）和 `cards`（30–500 张），每张 `{ "en": "WINDOW", "zh": "窗户" }`；英文保留原牌拼写，中文可省略。不接受大小写相同的重复英文名称。

可选 `rules` 包含 `attribute`、`word`、`context` 三个数组，每条规则为 `{ "en": "...", "zh": "..." }`。提供时每类 1–100 条，文本各不超过 200 字符。随机抽规则、开始和下一局均使用本房间导入的牌组。未提供规则牌时，全知者可手动填写规则。文件最多 200 KB。

原版牌面图片已作为网站静态资源接入；文字牌组导入格式仍不包含图片。导入的文字会保存到本房间的服务器状态并发送给房间参与者，房间 24 小时过期，过期数据在下次创建房间时清理。网页的导入功能不等于素材使用授权。

棋盘直接显示已判定物品牌的英文和中文；待判定出牌以黄色标出，纠正后移动到实际区域。区域内可滚动查看多张牌，手机可横向滚动棋盘。

### 默认工坊文字牌组与抽取方式

默认物品牌为 270 张（含 Pop Culture Promo Pack），属性、词汇、情境规则各 24 张，共 72 张。`functions/_rings-workshop.js` 记录原牌编号、英文牌面和中文辅助翻译。转录来自 13 张本地牌面图，并对照全部 342 个原牌编号；没有缺项或重复物品名。多义词按插图核对，例如 BAT 为棒球棒、MARBLE 为弹珠，保留 I.D.、MJÖLNIR、CHOCOLATES、YOYO 等原牌拼写。英文标点采用可读的 Unicode 排版，未改变规则含义。

来源：[Things in Rings [Scripted]](https://steamcommunity.com/sharedfiles/filedetails/?id=3573400283)，工坊作者 Malixx；设计 Peter C. Hayward、美术 Snow Conrad、出版 Allplay。工坊页面明确说明为非官方模组、权利仍归原作，没有声明开源许可。可下载不等于开源授权。此处为工坊文字及图片牌面的接入，不声明原作素材为本项目原创或获得新的开源许可。中文仅辅助理解，真人全知者按英文和物品含义判定。

每房间维护三副规则牌堆。创建房间、重新抽取、准备下一局时各抽一条；每类抽完 24 条前不重复，抽完重新洗牌，避免新一轮首张等于上一轮末张。抽取进度保存于房间状态，刷新不会重置。导入牌组遵循相同规则，单条规则的类别只能重复。手动编辑规则不会消耗牌堆。已有游戏保留原牌与规则，新房间或恢复工坊牌组使用本版本。

物品牌每局洗牌后发牌和摸牌，同局不放回；新局重新洗牌，跨局可能出现相同物品。

### 原版图片牌面

`rings/card-faces/` 包含从已下载工坊图集中按原牌编号裁出的 342 张 WebP（270 张物品牌、72 张规则牌），英文牌名与裁图共用原牌编号。物品牌缩放至 320×488，规则保留约 254×386。手牌显示原版牌面；棋盘词语旁有可放大的缩略图，待判定牌和原版规则也能查看大图。自定义文字牌仍可正常使用；手动修改成非原版文本的规则不显示原牌图片。图片与原游戏权利仍归原作者、出版社，不声称开源授权。

### 音节辅助

卡面外的英文按参考音节分别加下划线，不修改图片、原英文名称或真人判定。`rings/syllables.js` 覆盖 270 个默认物品，音节数对照 [CMUdict](https://github.com/cmusphinx/cmudict)，展示用的字母分段人工整理，非严格音标或断词规则。保留 CMUdict 许可于 `rings/CMUDICT-LICENSE.txt`。多读法词显示差异提示，专有名称显示参考读法；如 CAMERA、TOWEL、TIRE 等由全知者统一本局读法。未知导入词不自动猜测音节。


## 行间 · 公开小说书架

入口 `/reader/`，首页导航有“小说书架”。任何人可阅读，仅现有网站管理员可上传、编辑简介、下架和恢复。点击“管理书架”使用原管理员口令登录。仅支持上传自己的 TXT / EPUB 文件，不接入小说采集源。每本最大 10 MiB，按文件哈希避免重复上传。

- 阅读：手机与桌面布局、TXT 自动识别章节（无章节时分节）、UTF-8 / GB18030 / UTF-16 编码识别与手动切换；EPUB 由 Epub.js 0.3.93 排版，支持目录、滚动/翻页和全文搜索。
- 进度：自动保存、继续阅读、滑条跳转、书签和带位置的笔记；所有访客记录保存在本浏览器 localStorage，尚无账号跨设备同步。设置内可导出/合并导入 JSON 阅读记录备份。
- 样式：字号、行距、字体、正文宽度、日间/暖纸/夜间；桌面支持全屏。示例为自编的本地试读，不会自动公开上传任何个人文件。
- 存储：沿用 `SITE_DB` D1，首次请求自动创建独立 `reader_books` / `reader_chunks` 表；书籍原文件按 128 KiB 分段并进行 base64 存储，单本事务写入，不修改其他业务表。不需要新增绑定。此方案适合个人规模书架，书籍较多或文件较大时应迁移到 R2 对象存储；base64 有约 1/3 容量开销。
- 下架是可恢复操作，游客无法读取已下架文件；管理员仍可查看并恢复，文件仍占数据库容量。公开阅读的书也可下载原文件。
- EPUB 内容经 DOMPurify 清理，禁用书内脚本并设置独立 CSP，阻止外部资源加载。依赖固定版本静态自托管，许可和版本见 `/reader/credits.html`，不依赖外部 CDN。只支持无 DRM 的 EPUB。

本地预览：`node scripts/reader-local.mjs`，本地管理员口令仅为 `reader-local-only`，只绑定 127.0.0.1；开发数据在临时目录的独立 SQLite 文件。此工具需 Python 3（仅开发测试使用，线上不需要）。验证：`node --test tests/reader.test.mjs tests/rings.test.mjs`，包括真实 SQLite 上传分片还原、权限、跨站拒绝、重复文件、大小限制、事务回滚和上下架。

### 分卷目录与翻页方式

TXT 的卷、章标题分别独占一行，例如 `第一卷 山间`、`第一章 出发`、`第二章 来信`、`第二卷 远方`。也支持 `卷一`、`第一部`、`Volume I` 等形式。卷标题是可折叠目录组，卷前有正文时保留为“卷首”；每卷可重新从第一章编号。未分卷的旧文件仍直接显示章节。示例文件：`/reader/example-volumes.txt`。EPUB 保留原有嵌套目录。

点击“目录”打开左侧栏，支持章节搜索和当前位置高亮。桌面侧栏可持续显示，手机以抽屉展开，选章后收起。四种阅读方式位于“Aa 设置 → 翻页方式”：连续滚动、横向翻页（无动画）、横向滑动、上下翻页。TXT 横向模式按实际可视区域使用 CSS 分栏，支持按钮、方向键、PageUp / PageDown、鼠标滚轮和触屏横滑；上下模式按一屏步进。EPUB 复用排版组件的分页和滚动。字体、窗口宽度变化后重新排版。旧 TXT 进度和书签按旧章节编号映射到新的分卷章节。

可选浏览器集成检查：运行本地预览后执行 `node scripts/reader-browser-check.mjs`，需要可用的 Playwright 与 Edge；`READER_PLAYWRIGHT_PATH` 可指向已有 Playwright 的 index.mjs，`READER_SCREENSHOT_DIR` 可指定截图目录。检查采用独立生成的 TXT / EPUB 响应，不上传、修改线上书籍。

### 连载创作与章节发布

入口：“管理书架 → 连载创作”。沿用原管理员登录。创建作品后，先在“管理卷”新增卷，再新增章节，填写标题、正文和顺序，选择“保存草稿”或“发布章节”。首个章节发布后作品才进入公开书架，草稿标题和正文不会发给游客。已发布章节保留独立快照，编辑后保存草稿不影响读者，点击发布才替换公开版本；也可撤回为草稿。卷名称和卷顺序的修改会立即同步到公开目录，界面有说明。

作品 ID / `/reader/?book=...` 链接固定；每章有持久 ID，读者进度、书签与笔记按章节 ID 恢复，追加和排序不会按新的列表位置误跳。连载阅读界面的“检查更新”加载最新已发布章节并恢复阅读位置；阅读记录仍在各读者自己的浏览器，不提供账号跨设备同步。公开作品可导出已发布 TXT，不包含未发布修订。

已导入 TXT 的管理员可点“转为连载”，明确确认后按现有卷章导入已发布内容，保留书籍 ID、原始分片文件及旧阅读位置映射。此操作不会自动应用于任何旧书。EPUB 仍作为整本文件阅读，暂不提供自动转连载；可另外创建连载。管理作品信息、下架与重新上架继续使用原书架功能。

存储增加独立的 `reader_serials`、`reader_volumes`、`reader_chapters` 表及索引，自动初始化，不改现有书籍或游戏表。正文以纯文本处理；单章最多 12 万字符，单作品最多 500 万字符（容量按工作稿统计）。所有管理写入检查管理员、来源、作品版本和章节修订号；事务内条件写入防止并发覆盖。编辑器在浏览器本机暂存未保存内容，重新打开同一章可以显式恢复；点击“保存草稿”后才存入云端。

测试：`node --test tests/reader.test.mjs tests/serials.test.mjs tests/rings.test.mjs`。本地作者与读者集成检查：`node scripts/serial-browser-check.mjs`，要求本地预览服务、Playwright 与 Edge，使用独立的本地测试作品；脚本拒绝连接线上站点。支持 `READER_BASE_URL`、`READER_PLAYWRIGHT_PATH`、`READER_SCREENSHOT_DIR` 参数。
