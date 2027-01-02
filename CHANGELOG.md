[![Official Website](https://img.shields.io/badge/Official%20Website-ugooto.cn-blue?style=flat-square)](https://www.ugooto.cn/)
[![AI Models](https://img.shields.io/badge/AI%20Models-300%2B-orange?style=flat-square)](https://api.ugooto-ai.com)
[![Release](https://img.shields.io/github/v/release/UGooTo/UGAEO?style=flat-square)](https://github.com/UGooTo/UGAEO/releases)
[![Last Commit](https://img.shields.io/github/last-commit/UGooTo/UGAEO?style=flat-square)](https://github.com/UGooTo/UGAEO/commits/main)
[![Issues](https://img.shields.io/github/issues/UGooTo/UGAEO?style=flat-square)](https://github.com/UGooTo/UGAEO/issues)

## Unreleased

### v2.21.0 控制台/弹窗 UI 细节修复：控制台入口强化、下拉框错位、更多热点、Markdown 工具栏、品牌与文案（2027-01-03）
- **弹窗「控制台」入口**：从和小图标并排的普通按钮改为浅蓝描边胶囊（图标 + 加粗「控制台」+ 小箭头，`bg-primary/10` / `border-primary/35` / `hover:bg-primary/15`），明显但不突兀；其余导航保持轻量
- **下拉框文字错位**：`styles.css` 新增 `select.uga-input.h-7 / .h-8 { padding-top: 0; padding-bottom: 0; line-height: 1.25 }`，修复效果数据回填「选择平台」、线索「来源平台 / 自动判断归属」等固定高度下拉文字被上下内边距压扁裁切
- **今日热点「更多热点」**：总控台今日热点卡片右下角新增「更多热点 →」，跳转 `/workspace?tab=topics`（热点雷达）
- **文章编辑器 Markdown 快捷工具栏（`ArticleStudio`）**：编辑区上方新增工具栏——加粗 / 斜体 / 删除线 / H1–H3 / 引用 / 无序列表 / 有序列表 / 分割线 / 链接 / 图片 / 代码（行内或代码块）/ 表格；对选中文字或当前行生效，完成后恢复焦点并选中可替换内容；走既有 `onChange` → 工作台自动暂存，不改动已有内容
- **文案与品牌**：去创作底部说明改为「生成只引用你选择的知识库资料（最相关 3–6 段）；没有资料也能直接写。保存后自动进入知识库「生成内容资产」。」；侧边栏品牌改为「UG·AEO鱼骨器 / 多平台创作分发递归增长链」
- **测试**：core 430 不变；extension 487（+5：`console-ui-polish.test.ts` 下拉样式、弹窗入口、更多热点、Markdown 工具栏动作覆盖、文案与品牌守卫）；typecheck、bundle、crx 通过

### v2.20.2 修复一键更新下载失败 Failed to fetch（改走 GitHub API 资产通道 + 多来源回退）（2027-01-03）
- **根因**：`github.com/releases/download/...` 直链在部分网络下会 Failed to fetch（实测该域名连接被重置 / 504）；而 `api.github.com/repos/.../releases/assets/{id}` 配合 `Accept: application/octet-stream` 可 302 到 `release-assets.githubusercontent.com` 正常下载（实测未登录即可下载完整 1,451,376 B）
- **更新检查（`update-service.ts`）**：`ReleaseAsset` 新增 `apiUrl`（按 asset id 生成 API 资产地址），zip / crx 资产都带
- **下载器（`lib/updater.ts`）**：`downloadReleaseZip` 支持多来源按顺序回退（`DownloadSource[]`，可带请求头）；`applyInPlaceUpdate` 改收 `sources`；全部失败时给出中文汇总原因
- **版本更新页（`UpdatePanel`）**：一键更新优先走 API 资产地址（带 `Accept: application/octet-stream`），失败自动退回直链
- **测试**：extension 482（+3：API 通道优先、回退与中文报错、apiUrl 接线守卫）；core 430 不变；typecheck、bundle、crx 通过

### v2.20.1 修复更新检查停在旧 Release（补发 Release 流程 + 版本更新提示）（2027-01-03）
- **根因**：v2.13–v2.20 只 push 了 commit / 未创建 GitHub Release，`releases/latest` 仍指向 v2.12.0；本机 v2.19.0 对比 v2.12.0 判定「已是最新」，因此看不到一键更新按钮。
- **发版脚本 `scripts/release-gh.mjs`（`pnpm release`）**：读取 manifest 版本号与 `CHANGELOG.md` 对应段落，自动创建 / 更新 `vX.Y.Z` Release，并上传 `ugaeo-vX.Y.Z.zip` / `.crx`（同名资产已存在则跳过）；Token 取 `GITHUB_TOKEN` 或本机 git 凭据
- **版本更新页提示**：当本机版本高于 GitHub 最新 Release 时不再显示「已是最新」，改为「本机版本高于 GitHub 最新 Release，可能该版本尚未发布 Release」（`isNewerVersion(current, latest)`）
- **文档**：`docs/自动更新-方案.md` §六 明确「必须创建 Release 并上传资产 + pnpm release」；`docs/安装与使用.md` 补发版方注意
- **测试**：extension 479（+1 守卫）；core 430 不变；typecheck、bundle、crx 通过

### v2.20.0 修复爆款文章生成「只输出思考、正文为空」（DeepSeek v4 默认关闭思考 + 预算上限提高到 16384）（2027-01-03）
- **根因（实测）**：`deepseek-v4-pro` 在爆款文章 prompt 下把 8192 输出预算全部花在 reasoning 上（reasoning 16184 字符、completion=8192、finish=stop、content 为空）；由于 8192 已是客户端自动加码上限，重试没有提高预算，直接报「模型只输出了思考内容」。
- **修复（`core/ai/client.ts`）**：对 `deepseek-v4 / r1` 系模型默认发送 `thinking: { type: 'disabled' }`（`ChatOptions.thinking` 可显式 `'enabled'` 关闭该行为）；个别网关不认识该字段返回 400 时自动去掉并重试；正文仍为空时的自动加码重试上限从 8192 提高到 16384，并把重试超时放宽到 240s；`ChatOptions` 新增 `thinking?: 'disabled' | 'enabled'`
- **超时保护（`core/ai/processor.ts`）**：`generateIllustrated` / `generateDraft` / `generateImageText` 显式给 180s 超时（不增加正常耗时，避免长 JSON 半路被 90s 默认超时掐断）
- **实测（鱼骨 API，本机 Key，不输出 Key）**：`deepseek-v4-pro` 原文 max_tokens=8192 → 41.6s 正文 0 / reasoning 16184；加 `thinking: disabled` → 35.3s 返回 2815 字符合法 JSON；`deepseek-v4.1-flash` 短请求 8.8s→4.9s（思考关闭）；`gpt-6.3-astra` 不受影响（46.3s 返回 3060 字符合法 JSON）
- **测试**：core 430（+4：DeepSeek 带 thinking、GPT 不带、400 自动回退、8192→16384 重试）；extension 478 不变；typecheck、bundle、crx 通过

### v2.19.0 一键原地更新：GitHub Release 下载 → 校验 → 覆盖扩展目录 → 自动重载（解压安装 / 数据全保留）（2027-01-03）
- **原地更新引擎（`lib/updater.ts`）**：File System Access API 目录授权（校验目录 `manifest.json` 的 `key` 与当前扩展一致）、句柄存 IndexedDB（`ugaeo-updater`）；`downloadReleaseZip`（流式下载 + 进度）、`extractUpdateZip`（JSZip，拒绝路径穿越）、`inspectUpdatePackage`（根目录 manifest、key 一致、版本必须等于 Release 标注）、`writeEntriesToDirectory`（保序覆盖 + 进度）、`applyInPlaceUpdate` 串起全流程；`ensureWritePermission` 区分交互 / 静默授权
- **设置 → 版本更新（`UpdatePanel`）**：当前版本 / 检查更新 / 更新说明折叠；首次「选择扩展安装目录」授权一次，显示已授权目录与目录内版本，可重新授权 / 更换 / 清除；「一键更新到 vX」完成后 `chrome.runtime.reload()` 自动重载；「有新版本时自动原地更新」开关（默认关，进入本页且权限仍有效时自动执行）；保留 zip / crx 手动更新与「不要点移除」提示
- **其他接入**：设置页新增「版本更新」标签（`?tab=update`）；更新弹窗新增主按钮「一键更新（前往版本更新）」并更新安装说明；`UpdateSettings` 新增 `autoUpdate`（`UPDATE_SETTINGS_SET` 类型同步）
- **数据保留与边界**：安装目录不变、`manifest.key` 固定扩展 ID → `chrome.storage.local` / IndexedDB / 操作暂存 / 密钥保险箱全部保留；仅适用于「加载已解压的扩展程序」，crx / 商店安装仍走手动或商店自动更新（文档已写明）
- **测试**：core 426 不变；extension 478（+9：`updater.test.ts` 包解析 / key 与版本校验 / 缺 manifest / 路径穿越 / 目录校验 / 嵌套覆盖写入 / 面板接线守卫）；typecheck、bundle、crx 通过
- **文档**：`docs/自动更新-方案.md` 增补方案 A+ 与落地状态、`docs/安装与使用.md` §7 更新步骤改为「一键原地更新」为主、`docs/功能清单.md` 设置与版本更新条目同步

### v2.18.0 操作暂存：草稿、未完成的输入与已消耗算力的 AI 结果全量保留（切页 / 刷新不丢）+ 省算力重复保护（2027-01-02）
- **统一操作暂存（`lib/operation-drafts.ts`）**：所有未完成的操作状态落 `chrome.storage.local` 的 `opDraft:*`（索引 `opDraftIndex` 记录 label 与更新时间），读取 / 写入 / 删除 / 列表 / 清空；配套 hooks `console/lib/drafts.ts`（`usePersistentState`、`useDraftSnapshot`、`persistDraftNow`），读取完成前不回写、输入防抖 200~250ms、`visibilitychange` / `pagehide` / 组件卸载立即落盘
- **去创作（`Workspace`）**：写作表单（形态 / 主题 / 热点 / 关联选题 / 读者 / 目标 / 平台 / 篇幅 / 模板 / 知识库范围）暂存并在返回时恢复；从总控台带 `?mode=` / `?topic=` 进入时以 URL 为准；相同设置 10 分钟内重复生成先询问是否直接打开上次结果（`workspace:lastGenerated`）
- **找选题（`FindTopics` / `TopicList`）**：AI 推荐结果（`ideas + signature + at + collapsed`）与输入框草稿、当前热榜平台、筛选状态全部暂存；AI 返回后立即 `persistDraftNow`（等待中切页也不丢）；相同依据 30 分钟内再点沿用上次结果不重复消耗算力，结果面板新增「换一批」强制重算、「收起」只折叠保留（「查看上次推荐（N）」展开）；推荐输入框已填内容作为 `topicSeed`
- **文章工作台（`ArticleStudio`）**：编辑面板状态（改写模式 / 指令 / 出稿提示词 / 配图提示词 / 出稿档位 / 移动端视图）与 AI 标题候选、大纲按项目持久化（`article:<id>:ui`），切页或刷新不用重新生成
- **图文工作台（`ImageTextStudio`）**：主题 / 页数 / 读者 / 高级折叠 / 视图 / 轮播页码按项目持久化（`imagetext:<id>:ui`）；相同设置重复点生成直接复用现有页面，不同设置覆盖前先确认；生成记录 `imagetext:<id>:lastGenerated`
- **项目工作台（`ProjectWorkbench`）**：编辑自动暂存——任意字段（标题 / 摘要 / 标签 / 正文 / 配图 / 图文卡片 / 自检）改动后 0.6s 写库（串行保存队列 + 过期签名保护，避免旧快照覆盖新结果），`pagehide` 与卸载前立即落盘，顶栏显示「已自动暂存」；AI 评审与预演结果按项目暂存（`workbench:<id>:aeo`），正文修订后同步清理过期结果；效果回填草稿暂存（`workbench:<id>:backfill`）；两个 Studio 加 `key={project.id}` 按项目隔离
- **其他页面**：知识库新增资料草稿（`knowledge:docDraft`）、品牌档案编辑自动存库 + AI 整理结果立即落库；线索收件箱粘贴草稿（`leads:inputDraft`）；增长页当前标签 / 趋势指标 / 效果回填草稿（`growth:backfill`）
- **手动清理入口**：设置 → 数据与备份 新增「操作暂存」区，展示暂存项与更新时间，可一键「清空操作暂存」（不影响已保存的项目 / 选题 / 知识库 / 线索）
- **测试**：core 426 不变；extension 469（+7：`operation-drafts.test.ts` 读写 / 索引 / 单删 / 清空 4 条 + 各页暂存接线静态守卫 3 条）；typecheck、bundle、crx 通过

### v2.17.0 去配置 AI 直达 AI 设置 + 分功能模型（覆盖全部 AI 功能）+ 找选题前置提示与思考模型自动加码（2027-01-02）
- **总控台去配置 AI 直达**：总控台头部「去配置 AI」与快捷入口「配模型」改为 `/settings?tab=ai`；`Settings.tsx` 用 `useSearchParams` 读取 `tab`（切 tab 回写地址），点击直接落到「设置 → AI 设置」；「已登录账号」卡直达平台账号 tab
- **分功能模型（core + extension）**：新增 `core/ai/functions.ts` 的 `AI_FUNCTIONS / aiFunctionOfTask / aiFunctionModel`，把全部 AI 任务归为 8 组（找选题、文章创作、图文卡片、标题/摘要/标签/发布计划、复盘/评分/审改、AI 对话、AI 配图、知识库向量）；`AISettings.taskModels` 保存每组的模型，`ai-service.configFrom` 按「任务显式 model > 分功能模型 > 全局手动模型/生图模型 > 档位默认」解析；`AIModelSettings` 高级区新增「分功能模型（覆盖 UGAEO 全部 AI 功能）」：每组与【AI逻辑/文本】【生图/成片】同款的下拉 + 「拉取模型」按钮，留「自动」跟随全局与档位
- **找选题前置提示与错误分级**：`FindTopics.recommend(seed)` 在没有任何热点/品牌/资料缺口/线索/高表现信号且未输入方向时直接提示先收藏热点或在输入框写下方向，不再发请求；`TopicList` 把输入框里未提交的内容作为 `topicSeed` 传给 `viralTopics`（`ViralTopicsInput.topicSeed` + 提示词新增「用户指定的选题方向 / 关键词」段）；模型报错时提示去「设置 → AI 设置 → 分功能模型」给「找选题」单独换模型，缺 Key 提示去「设置 → AI 设置」；`ensureReady` 文案同步为「设置 → AI 设置」
- **思考模型自动加码重试**：`client.chatWithUsage` 在正文为空且 `finish_reason=length`/存在 reasoning 时，把 `max_tokens` 自动加到 3 倍（≥2048，封顶 8192）重试一次；`generateViralTopics` 预算由 1400 提到 3000；仍为空时错误信息明确引导去「分功能模型」换非思考模型；实测鱼骨 API 三档文本模型输出选题 JSON 正常（deepseek-v4-pro 26.7s / deepseek-v4.1-flash 3.6s / gpt-6.3-astra 8.4s）
- **测试**：core 426（+5：`functions.test.ts` 功能覆盖、任务归组、空值处理、自动加码重试与最终报错）；extension 462（+15：分功能路由优先级与 topicSeed 透传、总控台直达/设置 tab/前置提示/分功能 UI 守卫）；typecheck、bundle、crx 通过

### 文档：媒体宣发通稿与 60 期内容选题蓝本（2027-01-02，仅文档）
- 新增 `docs/媒体宣发通稿-产品原始资料-v1.md`：基于 v2.16.0 的定位、功能、安装教程、README、CHANGELOG 与 v3/v4/v5 产品方案整理，含标准通稿（约 1100 字 + 300/100 字短版 + 5 个媒体版本 + 20 个标题）、品牌事实底座（定位 / 愿景 / 使命 / 产品原则 / 立项目标 / 5 阶段演进 / 目标用户与 JTBD / 关键数字 / 品牌视觉）、13 个功能模块说明与演示看点、0→1 教程与 10 分钟演示脚本及排障表、P0–P6 阶段宣发地图（含 24 周排期与渠道矩阵）、8 大系列 60 期选题库（含 30 期精简启动包与单期 SOP）、分平台改编模板与完整示例脚本、金句库、20 条媒体 QA、合规与口径红线、素材包清单、合作与联系、51 平台全表、术语表与 24 周排期模板
- README 同步至 v2.16.0 口径（当前版本、v2.13–v2.16 变化、AI 接入步骤、导航「去创作」、上手指南 7 步与位置、平台账号改版）并新增「媒体与宣发资料」入口；`docs/安装与使用.md` 同步版本号与 AI 配置步骤；`docs/功能清单.md` 文档索引补该通稿

### v2.16.0 总控台动态宇宙主视觉 + 平台账号卡片改版（排序 / 图标 / 定位 / 状态）+ 上手指南长条按钮（2027-01-02）
- **上手指南按钮**：侧边栏《一分钟上手操作指南》改成单行长条按钮（只写标题 + 右侧「点击展开」胶囊，`whitespace-nowrap` 不换行、去掉「7 步跑通…」副标题），仍位于 AI 能力卡下方、登录状态上方
- **主视觉动态宇宙**：新增 `console/components/CosmicHeroBackground.tsx`（纯 Canvas 2D，无第三方库）——蓝色系星云呼吸漂移 + 百余颗景深星点闪烁 + 偶尔流星；鼠标移入/移动时星点视差、邻近星点被吸向光标并连成星座线、光标泛柔光，移出回落常态；`prefers-reduced-motion` 只绘静态帧；DPR + ResizeObserver 自适应；`.uga-hero` 层级调整（画布 z0、光晕 z1、内容 z2），保留原蓝色渐变与时令问候/快捷入口
- **平台目录展示口径（core `accounts/catalog.ts`）**：新增 `PLATFORM_INTRO / getPlatformIntro`（51 个平台约 10 字定位说明，如知乎=中文问答原创内容平台、小红书=生活方式种草图文社区）、`PLATFORM_DISPLAY_ORDER / platformDisplayOrder`（热门主流 → 主流资讯/垂直社区 → 行业专属 → 长尾 → 视频平台）
- **设置 → 平台账号改版（`pages/Settings.tsx`）**：标题旁显示「共 N 个平台」与已登录/待检测/未登录/无需登录统计；卡片间距与内边距加大（`gap-3` / `rounded-2xl px-4 py-3.5`）；加 `PlatformIcon` 站点图标、名称后「（定位说明）」；状态胶囊（绿已登录 / 橙待检测 / 灰未登录 / 蓝无需登录）；已登录与无需登录整卡可点/回车进入站点并显示「进入站点」，未登录与待检测显示加粗蓝色「去登录」；去掉 `slice(0, 60)` 截断
- **测试**：core 421（+2：定位说明覆盖率/长度、展示顺序覆盖全部平台与冷热先后）；extension 457（+10：`console-ui-cosmos-platforms.test.ts` 守卫 + 上手指南按钮断言更新）；typecheck、bundle、crx 通过

### v2.15.0 AI 设置收敛（填 Key 即启用、测试连接变绿）+ 测试空内容修复 + 导航「去创作」与上手指南升级（2027-01-02）
- **AI 设置收敛**：去掉「官方鱼骨API」卡里的「启用 AI 能力」勾选；API Key 区块提上来并加说明「填入你的 API Key 即可使用 AI 全部能力」；`saveAISettings` 收到非空 `apiKey` 且未显式传 `enabled` 时自动启用 AI；`AISettingsDialog` 点「完成」自动写 `enabled: true`；测试连接通过也顺手打开开关；成功时按钮变绿（CheckCircle2 + emerald）；「高级（模型档位与模型选择）」默认展开；弹窗设置（`SettingsDrawer`）同步去掉启用开关、加取 Key 入口与绿色测试按钮
- **侧边栏 AI 卡同步**：`Layout` 的 `AIStatusCard` 改用 `describeRouting(档位, null, { chat: models, image: imageModels })` + `manualModel / imageModel` 覆盖，显示实际生效的文本与生图模型（不再出现「生图 · 未选」或改档位后不刷新）
- **修复「模型返回了空内容」**：`core/ai/client.ts` 的 `test()` 原先 `max_tokens: 16`，思考模型（deepseek-v4.1-flash 等）把配额全用在 reasoning 上、正文为空且 finish_reason=length → 误报；现给 512 tokens、新增 `ChatOptions.allowEmptyContent`（仅连通测试使用），正常生成任务仍对空正文报错并区分「只输出了思考内容」；实测鱼骨 API 三个档位文本模型（deepseek-v4.1-flash / deepseek-v4-pro / gpt-6.3-astra）均返回 200 与「正常」
- **导航与上手指南**：一级导航「创作」改名「去创作」；《一分钟上手操作指南》改为侧边栏卡片同款样式（`uga-sidebar-card`，与上方卡片对齐）、带「点击展开」提示、移到「登录状态」上方，扩为 7 步详细版（配 AI / 找选题 / 创作 / 知识库 / 发布 / 复盘 / 升级不丢数据）
- **测试**：core 419（+3：test() 思考模型、正常回复、生成任务空内容报错）；extension 447（+10：填 Key 自动启用 4 条 + 设置收敛/默认展开/侧边栏同步/指南守卫 6 条；导航与位置守卫同步更新）；typecheck、bundle、crx 通过

### v2.14.0 三档默认模型按档位指定 + 设置页模型改下拉（拉取模型） （2027-01-02）
- **三档默认模型（core `ai/router.ts`）**：不再只按任务复杂度升降，改为每档整包指定——**省算力** `deepseek-v4.1-flash` + 豆包 Seedream 5.5（`doubao-seedream-5-5-261028`）；**均衡（默认）** `deepseek-v4-pro` + 豆包 Seedream 5.5；**高质量** GPT 最新旗舰（`gpt-6.3-astra`）+ GPT 最新生图（`gpt-image-2.6-sunburst`）。新增 `TIER_MODEL_DEFAULTS / pickTierModel / describeTier`，有拉取到的模型库时按档位口径挑在架最新款（GPT 生图跳过 `-c` 分组变体、GPT 文本按版本×旗舰后缀排序），模型库过期或缺失时回退核定 ID（不把高质量悄悄降级）；`resolveModel / describeRouting` 支持 `catalog`，老远程 `aiDefaults` 仍可覆盖；`DEFAULT_AI_MODEL = deepseek-v4-pro`；价格表补三档文本模型估算价
- **模型库缓存（extension `background/ai-service.ts`）**：`AI_LIST_MODEL_LIBRARY` 成功后把分类结果写 `chrome.storage.local.modelLibraryCache`，`runAITask / runEmbed` 读取并传给路由，档位默认自动用上在架最新模型
- **设置页高级区（`AIModelSettings`）**：删掉「手动指定文本模型（留空自动）」「手动指定生图模型（留空用默认 gpt-image-1）」两个手输框，改为下拉：**【AI逻辑/文本】** 与 **【生图/成片】**，各自右上角「拉取模型」按钮（一次拉取、按 `chat / image` 分类回填，写回 `aiSettings.models / imageModels`）；留「自动」按档位；已有 Key 且没拉过模型时打开设置自动拉一次；档位按钮带默认模型提示，路由行改为「当前档位默认：AI逻辑/文本 · 生图/成片 · 向量」；测试连接默认用当前档位文本模型
- **弹窗设置（`SettingsDrawer`）**：文本/生图两栏同步改为「AI逻辑/文本」「生图/成片」下拉，留「自动」按档位（不再出现「未选择（AI 配图不可用）」），拉取模型只回填列表、不动已选手动模型
- **测试**：core 416（+2：三档默认、模型库挑最新/回退、describeRouting/describeTier）；extension 437（+9：`ai-model-tiers.test.ts` 7 条守卫 + ai-usage 增档位路由与模型库路由 2 条）；typecheck、bundle、crx 通过
- **文档**：`docs/安装与使用.md` §4.1 配置 AI 更新为三档默认 + 拉取模型说明；`docs/功能清单.md` AI 设置行同步

### v2.13.0 API Key 密钥保险箱（重装 / 换机不用再重填 Key）（2027-01-02）
- **密钥保险箱**：新增 `packages/extension/src/lib/key-vault.ts`——用户设置 ≥6 位口令，PBKDF2-SHA256（310,000 次）派生密钥 + AES-256-GCM 加密 API Key，把密文信封（`iterations / salt / iv / cipher / preview`，AAD 绑定版本）写入 `chrome.storage.sync`；口令不落盘、不上传，密文里不含明文 Key，口令错误统一报「口令不正确」；解锁后口令只暂存 `chrome.storage.session`（内存，关浏览器失效），同会话改 Key 由 `saveAISettings` 防抖触发 `syncVaultIfUnlocked` 静默重加密（锁定状态不覆盖旧密文）
- **恢复与备份**：`unlockVault / restoreVaultKey / getVaultStatus / removeVault / importVaultEnvelope`；导出 / 导入 `ugaeo-key-vault.json`（仅密文，文件不含口令）；`components/key-vault-panel.tsx` 挂到「设置 → AI 设置」与扩展弹窗「设置 → AI 模型」的 API Key 下方（开启 / 解锁恢复 / 导出 / 导入 / 关闭二次确认）；`console/components/KeyVaultRecoveryBanner.tsx` 在「本机无 Key 且存在保险箱」时于控制台顶部出现「立即恢复」引导条
- **与更新机制融合**：`UpdateNotice` 安装步骤补充「不要点移除」与保险箱恢复提示；`docs/安装与使用.md` 新增 §7.1 与升级注意事项；`docs/自动更新-方案.md` 新增 §八「升级时哪些数据会保留」（覆盖 / 重新加载与重新登录与移除的数据边界）；`docs/功能清单.md` 记入密钥保险箱
- **测试**：extension 428（+13：`__tests__/key-vault.test.ts` 覆盖加解密与错误口令、创建 / 解锁 / 关闭、模拟重装（清 local+session 保留 sync）恢复、覆盖升级零操作、解锁态改 Key 同步密文 / 锁定态不覆盖、`saveAISettings` 防抖同步、备份文件导出导入、`manifest.key` 推导扩展 ID 固定守卫）；core 414 不变；typecheck、bundle、crx 通过

### V5-3B 轮播预览与增量渲染提示 + V5-3C 图文兜底发布（2027-01-02）
- **V5-3B 轮播预览**：`ImageTextStudio` 成品区新增「网格 / 轮播」视图切换——轮播大图（3:4）+ 左右箭头 + 方向键翻页 + 页码点 + 当前页信息与配文预览（与 caption.txt 一致）；点击网格缩略图进入对应页轮播；`card-render` 新增 `listStalePageIds`（按 hash 找出没有卡片图或内容 / 版式 / 风格 / 品牌变动的页）与 `collectCardImages`（按页序收集 dataURL）
- **V5-3B 增量提示**：待重绘页显示「待重绘」角标，工具栏与底部提示显示「待重绘 N 页 / 重绘待更新（N）」，点击只重合成变化页（hash 未变跳过）；成品区新增「复制文案」（标题 + 文案 + 话题）
- **V5-3C 兜底发布**：`core/publish/preflight.ts` 新增 `PreflightManualFallback` 与 `manualFallback`（不支持图文一键发布的平台进入兜底清单，提示语明确「导出 PNG 图片包 + 复制文案手动上传」）；`PublishPreflightDrawer` 新增「图文兜底发布（手动上传）」区：平台清单 +「复制文案与话题」+「导出 PNG 图片包」；图片包页序与轮播预览一致；新增 `docs/V5-3C-图文发布验收清单.md`（真机步骤、判定标准、记录表、实现位置）
- **测试**：core 414（+2：预检 `manualFallback`）；extension 415（+4：轮播 / 待重绘 / 复制文案 / 兜底抽屉守卫、待重绘列表与页序导出单测）；typecheck、bundle、crx 通过（安装包 1.33MB）
- **文档**：`docs/补充开发方案-v5` 标记 V5-3B 已实现、V5-3C 兜底已实现（真机待做）；`docs/功能清单.md` 增加轮播预览 / 增量重绘 / 兜底发布与验收清单条目

### WEB-UI 重塑（海洋蓝 × 天空深蓝）+ V5-3A 爆款图文工作台 + 扩展弹窗修复（2027-01-02）
- **UI 设计系统**：重写 `console/styles.css`（`--ocean` / `--sky-deep` / `--navy` 色阶、浅色 + 深色双套令牌、`uga-hero` 渐变主视觉、`uga-card` / `uga-card-hover` / `uga-panel` / `uga-btn*` 渐变主按钮 / `uga-input` 焦点环 / `uga-chip` / `uga-badge` / `uga-seg` 分段标签 / `uga-pill` 筛选胶囊 / `uga-icon-tile` / `uga-table` / `uga-empty` / `uga-banner` / `uga-sidebar` / `uga-topbar`），扩展 `tailwind.config.ts`（ocean / skydeep / navy / success / warning 与阴影），保留并扩展字号抬升规则
- **导航与页面**：`Layout` 重做（深蓝渐变侧边栏 + 激活指示条 + 玻璃顶栏 + 悬浮提示条；AI 卡 / 登录状态卡 / 上手指南入口适配深色侧边栏）；总控台改为渐变主视觉问候区 + 6 个快捷入口 + KPI 卡 + 三栏面板 + 底部数据区；创作页（分段 Tab、形态选择卡、模板区、双栏体检）、工作台（置顶操作条、卡片、图文工作台）、知识库 / 发布 / 增长 / 设置（统一页头、分段标签、胶囊筛选、KPI、表格、空态）、模板选择器 / 潜力自检 / 热点雷达同步改版
- **扩展弹窗修复**：`OPEN_SYNC_PAGE` 改为读取 manifest 的 `action.default_popup`（兼容开发态 CRXJS 改写，修复硬编码 `src/popup/index.html` 在开发态 ERR_FILE_NOT_FOUND）；`windows.create` 失败自动退到 `chrome.tabs.create`；控制台按钮 `openExtensionPopup` 增加兜底；`manifest.json` 的 `web_accessible_resources` 补 `src/popup/index.html`
- **V5-3A 图文数据层**：`core/compose/image-text/presets.ts`（6 套风格 tokens：清爽白底 / 暖色手账 / 深色杂志 / 简约图表 / 薄荷便签 / 科技蓝，含背景、主色、文字色、徽标、进度点、装饰、字体栈）；`ImageTextPage` 增加 `type / layout / subtitle / bullets`，`ImageTextDraft` 增加 `titles / subtitle / stylePresetId`；新增 `normalizeImageTextDraft`（旧草稿按位置推断页型版式）、`resolvePageShape`、`inferPageType`、`inferPageLayout`；`imageTextPrompt` 升级为 3~9 页（含封面与总结）、`titles` / `subtitle` / 页型版式 / bullets 要求；`parseImageText` 解析新字段并归一化；`checkImageText` 新增封面 / 总结 / 清单条数与长度 / 观点重复检查（共 13 项）
- **V5-3A 卡片合成**：`card-render.ts` 重写为 4 版式分派（`drawCoverHero` / `drawPoints` / `drawList` / `drawSummary`），使用风格 tokens 绘制背景（纯色或渐变）+ 装饰（圆环 / 网格 / 点阵）+ 品牌与进度点；支持 AI 插画叠加遮罩；`cardInputHash` 纳入页型 / 版式 / 预设 / 副标题 / bullets / 品牌；`renderImageTextCards` 先归一化草稿，hash 不变跳过
- **V5-3A 工作台**：新增 `ImageTextStudio`（生成 / 内容与页面 / 风格 / 成品 四段单页）：标题候选点选、逐页页型与版式切换、上移下移 / 删除 / 设为封面 / 加一页、清单要点编辑、6 套风格点选即时重合成、单页重绘 / 下载、全部重合成、导出 PNG 图片包、图文体检条；`ProjectWorkbench` 图文分支接入、置顶操作条固定；创作页图文生成写入 v5.3 结构；`ai-service` 的 `imagetext` 任务透传新提示词
- **测试**：core 414（+12：`imagetext-v53.test.ts` 风格预设 / 旧草稿归一化 / 提示词与解析 / 体检升级）；extension 411（+10：`imagetext-studio.test.ts` 工作台与接入守卫、卡片 hash、UI 重塑守卫、扩展弹窗修复守卫）；typecheck、bundle、crx 通过（安装包 1.33MB）
- **文档**：`docs/补充开发方案-v5` 标记 V5-3A 已实现、V5-3B 收窄为轮播预览与增量提示；`docs/功能清单.md` 增加爆款图文工作台 / 卡片合成 / 界面风格说明；新增零基础 `docs/Cloudflare部署教程-热榜Worker.md` 已在上一轮同步

### V5-2 完成（编辑 v1）+ 热榜自定义域 hot.ugooto-ai.com 上线（2027-01-01）
- **热榜 Worker**：`hot.ugooto-ai.com` 自定义域已绑定并验证（`wrangler.toml` 顶层 `routes` + `custom_domain = true`，deploy 输出含 `hot.ugooto-ai.com (custom domain)`；`https://hot.ugooto-ai.com/health` 返回 `ok:true / kv:true / edgeCache:true / forceIntervalSec:60`）；`workers.dev` 保留双入口；B 站确认采用「扩展直连补位」（Worker 端默认空，`BILI_SOURCE_URL` 保留可选）；个人免费账号，不追加付费加固
- **V5-2 编辑 v1（方案 §5.5 全部）· core**：新增 `ContentAsset` / `ArticleRevision` 类型与 `master.assets`；`content/assets.ts`（`assetUrl` / `resolveAssets` / `extractAssetIds`）；`ai/outline.ts`（`articleOutlinePrompt` / `parseArticleOutline`）+ `processor.generateArticleOutline`；`illustrated` 支持 `outline`（按大纲重写）；router `articleOutline: standard`；后台新增 `articleOutline` 任务并透传 `outline`
- **V5-2 编辑 v1 · extension**：`lib/article/revisions.ts`（`pushRevision` 文本快照 ≤10、`undoLastRevision` 恢复并标 undone、忽略非法数据）；`lib/article/assets.ts`（`addAsset` / `removeAsset` / `setCoverAsset` / `appendAssetToMarkdown` / `coverAssetOf` / `fileToDataUrl` 压缩至 1280）；`article-builder` 发布 / 导出前 `resolveAssets` 把 `ugaeo-asset://id` 解析成 dataURL 并带出封面资产
- **`ArticleStudio`**（`console/components/article/ArticleStudio.tsx`）：工具栏（改写润色 / 扩写 / 精简 + 自定义指令走 `chat`、AI 出稿短 / 中 / 长三档、换一批标题复用 `title` 任务 ≤5 候选 + 标题力分、AI 摘要、AI 标签、AI 配图 + 本地上传、先看大纲 → 可编辑大纲（改标题 / 要点、增删节、CTA）→ 按大纲重写、撤销 AI 操作）；≥1280px 双栏编辑 + 预览（窄屏「编辑 / 预览」Tab，预览用 `renderMarkdown` + `resolveAssets`）、字数与未撤销快照数；配图资产区（插入 / 设为封面 / 删除）；每次 AI 操作前 push 快照并写偏好样本（撤销记 `accepted:false`）；工作台文章分支接入 `ArticleStudio`，外层放宽 `max-w-[1360px]`
- **命名**：创作页形态改名「爆款文章 / 爆款图文」，生成按钮「生成爆款文章 / 生成爆款图文」，最近内容类型标签「文章 / 图文」
- **文档**：`docs/补充开发方案-v5` V5-2 标 ✅、新增 §6.0「V5-3 执行顺序」（V5-3A 图文工作台骨架 → V5-3B 增量与体检 → V5-3C 发布验收；从 `imagetext` 数据结构 + `presets` + `card-render` 版式分派开始）与「v6 候选计划」（含 `viralPredict` 触发条件：自检满 2 周、样本 ≥30、ρ ≥0.2 再评估）；功能清单 / 教程 / README 同步
- **测试**：core 402（+12：配图资产解析、大纲提示词与解析、`illustrated` outline）、extension 401（+14：revisions 上限 / 撤销 / 非法数据、配图资产操作、发布前解析、`ArticleStudio` 与命名守卫）全过；typecheck、bundle、crx 通过（安装包 1.31MB）

### 热榜 Worker 上线 + B 站源适配 + 60s v3 迁移（2027-01-01）
- **部署**：`workers/hotlist` 已部署到维护者 Cloudflare 账号（Worker 名 `ugaeo-hotlist`，地址 `https://ugaeo-hotlist.jayibidi.workers.dev`，KV `HOT_KV` 已绑定）并线上验证：`/health` 返回 `{ ok:true, kv:true, edgeCache:true, forceIntervalSec:60 }`；`/hot` 的 weibo / douyin / zhihu / baidu / toutiao 五平台各 15 条正常；边缘缓存命中与 60 秒 `force` 节流生效
- **B 站线上实测**：Cloudflare 出口访问 `api.bilibili.com`（search/square、popular、ranking）与 `app.bilibili.com` 均被 B 站风控 **HTTP 412**；60s 公共实例 `/v3/bili` 对 Worker 出口 **HTTP 403**。Worker 端默认 `boards.bilibili` 返回空并在 `error` 中列出每个源的失败原因（`bilibili-app-trending:HTTP 412 | bilibili-60s-v3:HTTP 403 | bilibili-popular:HTTP 412 | bilibili-ranking:HTTP 412`）
- **B 站方案**：Worker 新增可选变量 `BILI_SOURCE_URL`（自部署 60s 或自有代理，返回 60s v3 数组，见 `wrangler.toml` 注释示例）；不配置时扩展 `HotService` 在 Worker 返回空平台时自动改走本机直连补位（直连新增 B 站备用源 popular / App 热搜 / 60s v3），用户侧六平台仍可用
- **60s 迁移**：`core/hot/parse` 新增 `parse60sV3List`（v3 数组，兼容 `hotValue` / `hot_value_desc`）、`parseBilibiliAppTrending`（`data.list`，跳过商业条与重复标题）、`parseBilibiliVideos`（popular / ranking 视频榜）；扩展直连与 Worker 的 60s 备用源由 v2（2027-07-01 停服）全部迁到 v3（`/v3/weibo|douyin|zhihu|bili`）
- **体验**：创作页「最近内容」状态由英文 status 改为中文（草稿 / 已定稿 / 排队中 / 发布中 / 已发布 / 部分成功 / 失败 / 已复盘）
- **文档**：`docs/Cloudflare部署教程-热榜Worker.md` 更新验证预期与 §7.1「B 站数据源说明与可选配置」、§11 排查表；`workers/hotlist/README.md`、`docs/补充开发方案-v5` §3.5/§3.6、`docs/功能清单.md` 同步
- **测试**：core 390 例、extension 387 例（+2：60s v3 解析、B 站 App 热搜解析）全过；typecheck、bundle、crx 通过（安装包 1.30 MB）

### 定位纠偏（v5.2.1）：开源多租户口径 + 热榜服务运行时配置 + Worker 公共实例加固
- **定位口径**：明确本工具开源、面向个人 / 企业 / 公司、开源后使用人数不确定；删除「免费额度够个人使用」「0 元」「所有用户共用一份缓存」等不成立的假设，文档统一按三种角色（普通使用者 / 自部署者 / 公共实例）与四档规模（个人试用 / 小团队与公司内部 / 中型企业与社区 / 全网公共实例）说明请求量、KV 写入、付费建议与账号级额度共享
- **扩展运行时地址**：新增 `lib/hotlist/worker-origin.ts`——地址规整（只收 `https://`，仅本机调试允许 `http://localhost` / `127.0.0.1`，去结尾斜杠，拒绝带账号密码）、本机设置（`chrome.storage.local` 键 `ugaeo_hotlist_worker_origin`）优先于构建默认 `HOTLIST_WORKER_ORIGIN`、清除回退默认、`probeWorkerOrigin` 校验 `/health` 的 `service=ugaeo-hotlist`；`HotService` 每次抓取动态解析地址（开源默认空 = 直连 + 本机缓存，不写死任何个人地址）；新增「设置 → 平台维护 → 热榜服务（可选）」组件 `HotServiceSettings`：当前生效地址与来源、测试连接（显示平台数 / 边缘缓存 / KV）、保存、恢复默认
- **Worker 公共实例加固**（`workers/hotlist`）：fresh 榜单缓存迁到 Cache API 边缘缓存 600s（不占 KV 写入），KV 只存 last-good 且每平台每小时最多写一次（6 平台 ≤144 次写/天；原实现每次抓取写 2 次约 1728 次/天会超免费 KV 写入），无 Cache API 时才退回 KV fresh；`force=1` 每平台 60 秒节流；`platforms` 去重；失败依次回未过期边缘缓存、KV last-good；`/health` 新增 `edgeCache` 与 `forceIntervalSec`；本地 `wrangler dev` 实测 `/health` 返回 `edgeCache:true`、二次普通请求命中缓存、60 秒内重复 force 被节流
- **文档**：重写 `docs/Cloudflare部署教程-热榜Worker.md` 为开源多租户版（三种角色、成本与容量四档、账号级额度提醒、运行时接入设置页、企业定制默认值、公共实例 WAF 限流 / 费用告警 / 域名 / 回滚清单、常见问题）；更新 `workers/hotlist/README.md`、`docs/补充开发方案-v5` §3 与 §12、`docs/功能清单.md`
- **测试**：core 390 例不变、extension 384 例（+16，新增 `hotlist-worker-origin.test.ts`：地址规整、本机设置优先与回退、测试连接、HotService 运行时抓取 / 无地址走直连、Worker 加固与设置页守卫）全过；typecheck、bundle、crx 通过（安装包 1.30MB）

### V5-2 第一阶段：爆款文章模板 + 潜力自检 + 校准 + 标题候选
- `core/viral` 新增 `rules`（内容平台写作画像 `VIRAL_PLATFORM_PROFILES`：标题长度区间、偏好词、AI 调性提示；`WRITE_PLATFORMS`；`TEMPLATE_KIND_LABEL`；标题党 / CTA / 案例 / FAQ 词表；`ARTICLE_LENGTH_OPTIONS` 三档篇幅）、`potential`（`checkPotential` 五维规则：热点势能 25 / 平台契合 20 / 标题力 20 / 内容结构 20 / 账号历史 15；等级 ≥80 高、≥60 中、其余低；理由按维度轮流取 ≤4 条、改法 ≤3 条；分数与五维明细折叠展示；`scoreTitleStrength` 输出 0–100 标题力；`levelOfScore`）、`calibrate`（`readPotentialCheck`、`buildCalibrationSamples`、`spearmanCorrelation`、`evaluateCalibration`：样本 ≥10 才出分组结论、ρ<0.2 提示分数仅作改稿参考；`computeTemplateStats` 按 `meta.templateId` 回算已用次数 / 平均阅读 / 平均线索）
- 生成升级 `ai/illustrated`：`ArticlePipelineInput` 新增 `template`（标题公式 / 结构骨架 / 开头钩子 / 结尾引导分别给出写作要求）、`hotContext`（平台名 + 排名 + 禁止硬蹭）、`platform`（平台调性与标题长度）、`length`（短 800–1200 / 中 1500–2200 / 长 2500–3500，默认中；小节数随篇幅 3/4/5，显式 `sections` 优先）、`titles`（要求 3 个候选标题）；`parseArticlePipeline` 解析 `titles`（去引号、去重、过滤主标题 / 空串 / 超长）；不传新字段时提示词与返回形状保持旧版；后台 `illustrated` 任务透传新字段
- 写作页（创作 → 写作）：新增目标平台（9 个常用内容平台）、篇幅三档、`TemplatePicker`（8 个内置模板 + 我的模板，按类型筛选、复制公式、显示「本账号实测：已用 N 次 · 平均阅读 X」或「暂无实测」）、生成前 `PotentialCheckCard`（实时按主题 / 平台 / 模板 / 热点 / 历史体检，改法可定位标题输入、平台下拉、模板区或跳找选题借热点）；生成时写入 `meta.platform / length / templateId / templateSnapshot / candidateTitles / potentialCheck` 并回写选题 `potential`
- 工作台（文章）：右侧栏实时潜力自检 +「保存本次自检（用于发布后校准）」（写 `meta.potentialCheck`）；标题下方显示已套用模板与 `TitleCandidates` 标题候选（带标题力分，点选替换标题）；改法「去改标题」聚焦标题输入；新增 `lib/viral/{history,templates}`（账号历史数据源、模板目录 + 实测合并）
- 增长页：「潜力自检校准」从占位卡换成真实数据——样本 n / 10、等级 vs 阅读 Spearman ρ、高 / 中 / 低组平均阅读 / 互动 / 线索与结论文案
- 文档：新增 `docs/Cloudflare部署教程-热榜Worker.md`（零基础注册 Cloudflare、Wrangler 登录与 Token 备用方案、创建 KV、本地试跑、`deploy`、验证六平台、绑定 `hot.ugooto-ai.com`、接入扩展、常见问题排查表、额度与安全）；`docs/功能清单.md`、`docs/补充开发方案-v5` 状态同步；`vitest.setup.ts` mock 补齐新 core 导出
- 测试：core 390 例（+11：提示词注入 / 篇幅 / 标题候选解析）、extension 368 例（+40：潜力自检五维与边界、校准 / Spearman / 模板实测 / 历史数据源、模板目录与页面接入守卫）全过；typecheck、bundle、crx 通过（安装包 1.30MB，扩展 ID 不变）

### V5-1 找选题：热点雷达 + 选题库 + 知识引用选择器 + 热榜 Worker
- 热榜数据层：新增 `core/hot`（六平台 `HOT_PLATFORMS` / `HotItem` / `HotBoard` / `HotContext` + 六平台解析 `parseWeibo/parseDouyin/parseZhihu/parseBilibili/parseBaidu/parseToutiao/parse60s` 与 `formatHeat`）；新增 `workers/hotlist` Cloudflare Worker（`/hot` 六平台聚合，KV `HOT_KV` fresh 600s + last-good 24h、多源回退、并发合并、CORS GET；本地 `wrangler dev` 实测六平台各返回 15 条，`wrangler deploy --temporary` 可上传；正式部署到自有账号待 Cloudflare 授权）
- 扩展 `lib/hotlist/{config,adapters,service}`：三层 HotService——Worker 优先（4s 超时、失败熔断 5 分钟）→ 扩展直连（8s 超时、多源顺序尝试，weibo/douyin 用会话级 DNR 补 Referer）→ IndexedDB 缓存（10 分钟新鲜、失败回 24h 内旧缓存并标 stale）；force 刷新 60s 节流；`HOTLIST_WORKER_ORIGIN` 为空时自动走直连
- IndexedDB v2：新增 `topicIdeas` / `hotSnapshots` / `viralTemplates` 三表与幂等升级；新增仓库 `lib/db/{topic-ideas,hot-snapshots,viral-templates}`；清理旧 `hotlistCache:*`；`.ugaeo` 备份新增 `topics` section（选题 + 我的模板）并接入导出 / 预览 / 合并 / 覆盖 / 快照 / 撤销；BackupPanel 增加勾选与计数
- 找选题 UI：创作页顶部 Tab「写作 / 找选题」；`FindTopics`（左 `HotBoardGrid` 热点雷达：六平台 Tab / 全部网格、刷新与更新时间、缓存标、失败重试、星标收藏、点击带入写作；右 `TopicList` 选题库：待做 / 写作中 / 已完成、手动新增、状态流转、删除、AI 推荐选题 `viralTopics`（热点 + 品牌档案 + 知识库缺口 + 线索问题 + 历史高表现）、拆解我的内容 `viralExtract` 存「我的模板」）；总控台今日热点切新服务、选题库真实数据与待做计数、热点点击带 `?tab=write&topic=&hot=`；增长页「潜力自检校准」占位卡
- 知识引用：`KnowledgeScope`（all / none / selected + includeProfile）贯穿 core retrieve `docIds` 过滤、后台 ai-service 任务注入、`KnowledgeScopePicker` 组件；项目 meta 记录 knowledgeScope 与所选文档；工作台「引用资料」对未命中的已选资料给出提示
- AI：`viralTopics` / `viralExtract` 新任务（OpenAIProcessor `generateViralTopics` / `generateViralExtract`、提示词与 JSON 解析、router 归入 standard）
- 测试：core 379 例、extension 328 例全过；typecheck、bundle 与 crx 通过（安装包 1.29MB）
- 待办：Worker 部署到自有 Cloudflare 账号并绑定 `hot.ugooto-ai.com` 后，把 `HOTLIST_WORKER_ORIGIN` 改为该域名并重打包即可切到「Worker 优先」（届时在本地验证六平台经 Worker 返回）

### 补充开发方案 v5.1（收敛版）重写（2027-01-01，仅文档）
- 按评审意见收敛：一条主线「找选题 → 爆款文章 → 发布与回填」+ 图文文字卡片线后置；拆成 V5-1 找选题 / V5-2 爆款文章 / V5-3 图文文字卡片 3 个可独立上线波次，并列出 v5 非目标清单
- 热点数据源定稿：扩展 `HotService` 三层「Cloudflare 热榜聚合 Worker（可选，优先，10 分钟 KV 缓存 + last-good 24h）→ 扩展直连六平台 → IndexedDB 缓存」；Worker 为独立无状态云函数（`workers/hotlist`），与已清理的账号服务无关；不部署 Worker 也能用（3 家已验证源直连，其余标待接入）
- 爆款预测改「潜力自检」：主界面只给 高 / 中 / 低 + 理由 + 改法，分数与五维折叠；新增发布后回填校准（增长页校准卡，n<10 不展示分数，相关<0.2 连续两周下线分数）；AI 打分调整暂缓
- 知识引用简化为 all / none / selected + includeProfile（去掉 topK UI，未命中文档回显）；文章工作台放宽 1360px、v1 只做预览 + 全文级 AI 操作（选区浮条 / 格式化归 v6）；配图入 `master.assets` 资产表、revisions 仅文本最多 10 份；图文改为单页分区工作台（6 风格 + 4 版式 + 结构化 bullets）；模板 v1 = 8 内置 + 「拆解我的高表现内容」我的模板
- 新增 DB v2 三张表（topicIdeas / hotSnapshots / viralTemplates）与 .ugaeo 备份 sections 同步要求；补充北极星与过程指标、校准方法与风险降级表

### 账号服务与旧 Casdoor 清理（2027-01-01）
- 决定：不再部署自研账号服务、不保留旧 Casdoor；后续需要用户管理时再单独立项做接口
- 删除整个 `services/account` 服务（OIDC / Passkey / 邮箱验证码 / 遥测 / 管理统计）、`services/*` workspace 与根脚本 `@ugaeo/account` 过滤；lockfile 自动清理（-75 个依赖）
- 扩展端清理：删除 `lib/account`（auth / config / install / telemetry）、`AccountPanel` 与设置页「账号」Tab、`feature-flags` 的 `ENABLE_CASDOOR` / `ACCOUNT_ENABLED`、后台 `TELEMETRY_FLUSH` 与 `ugaeo_telemetry_flush` 闹钟、各页 `trackEvent` 调用、`core/endpoints` 的 `ACCOUNT_ORIGIN`、manifest 的 `identity` 权限
- 文档：删除 `账号服务-自研部署.md`、`账号服务-API.md`、`用户系统-方案.md`、`鱼骨账户中心-配置.md`；更新 `功能清单.md`、`Chrome上架-操作手册.md`、`补充开发方案-v5`
- 测试：core 378 例、extension 299 例全过；typecheck 与打包通过（提交 `346a956`）

### v5 阶段一：总控台、一分钟上手指南、功能清单与仓库清理
- 新增「总控台」页（`/`，导航置顶，创作移至 `/workspace`）：问候语与 AI 就绪提示、6 个快捷入口、4 张统计卡（待做选题 / 待发排期 / 内容项目 / 已登录账号）、今日热点（微博 / 抖音 / 知乎公开热榜，10 分钟缓存，失败回缓存并给重试，点击热词带入创作主题）、选题库·待做（空态占位）、近期排期（读取本地定时任务）、最近产物（最近 4 个项目 + 体量）、创作数据（按平台 Tab 展示阅读 / 互动 / 发布、近 7 日环比、最新发布；右上刷新本机数据）
- 新增聚合纯函数 `console/lib/dashboard.ts`（`buildPlatformData` / `greetingOf`，口径与 `buildGrowthReport` 一致：每项目×平台取最新快照、互动 = 赞评藏转）与热榜抓取 `console/lib/hotlist.ts`（`fetchHotBoards` / `parseHotItems` / `formatHeat`）
- 侧边栏「登录状态」下方新增《一分钟上手操作指南》入口（`QuickStartGuide`）：5 步上手清单（配 AI → 创作 → 知识库 → 发布 → 增长复盘），Esc / 点遮罩关闭，不跳页
- 创作页支持 query 预填：`?mode=imagetext` 直达图文卡片，`?topic=` 带入主题；工作台 / 发布页的「返回创作」统一指向 `/workspace`
- 文档：新增 `docs/功能清单.md`（现有全部功能总览，含总控台、创作、工作台、知识库、发布、增长、设置、账号服务、底层能力与数据口径）
- 清理：删除根目录历史安装包 / 安装说明（保留最新 `ugaeo-v2.12.0.zip/.crx` 与安装说明）、解包目录 `ugaeo-v2.12.0/`、`packages/*/dist`；移除已无路由的旧版控制台页面与组件（Accounts / AiChat / Compose / Diagnostics / Failures / History / Insights / Overview / Placeholder / PlatformPicker / PublishSettings / PlatformBadge / SyncResults / TitleRulePreview / EditArticleModal / AiComposePanel / ArticlePipelinePanel / ImageTextEditor / MarkdownEditor 及 pages/accounts、insights-store、image、ai-article-store、imagetext-store、aws4）与 6 个只覆盖旧页面的过时测试；ui-labels 守卫改盯总控台位置与指南挂载点
- 测试：core 378 例、extension 315 例（新增 dashboard 9 例 + 导航/指南/参数守卫 3 例）、account 17 例全过；typecheck 与构建通过

### P1 补齐：`.ugaeo` 备份迁移包、docx/pdf 导入、图文 PNG 图片包（完成）
- `.ugaeo` 包（方案 §10）：`core/package` 新增 `buildPackage / inspectPackage / computeChecksum`，zip 容器含 `manifest.json` + `data/{playbook,knowledge,presets,projects,leads}.json`；schema/版本校验、sha256 checksum 校验、可选口令加密（PBKDF2-SHA256 15 万次 + AES-GCM 256，manifest 记 kdf）；敏感字段（apiKey/accountSession/cookies/attributionToken）永不进包
- 扩展侧 `lib/package/{io,apply}`：从 IndexedDB 收集勾选 section 导出（知识库只含 brand 资料 + 品牌档案，generated 不重复导出）、文件名 `ugaeo-backup-YYYYMMDD-HHmm.ugaeo`；导入预览（新增/更新/跳过/冲突）、合并（同 id 取较新；项目同 id 冲突保留本地并把导入另存 `id-imported-*` 且重映射 jobs/snapshots；知识文档更新由 rawText 重建切片；prefs 合并收纳并集）或覆盖（清空对应 store）、导入前快照（保留 5 份/7 天）与「撤销本次导入」整表恢复
- 设置页新增「数据与备份」Tab（`BackupPanel`）：导出勾选范围与可选密码、导入解析/口令/预览/冲突列表/模式选择/二次确认、快照列表与撤销
- 文档导入 P1：`core/knowledge/importers`（docx 用 JSZip 读 `word/document.xml` 保留段落/制表符/实体，html 去脚本样式）；`lib/knowledge/{file-import,pdf}` 统一支持 `.md/.txt/.html/.docx/.pdf`（pdfjs-dist 动态加载、扫描件/加密 PDF 给可读提示、旧版 `.doc` 提示另存 docx、单文件上限 10MB）；知识库页文件选择器已支持 docx/pdf
- 图文兜底：`core/compose/image-pack` 把卡片图打 zip（`01.png… + caption.txt + 说明.txt`）；工作台新增「导出图片包」按钮；预检抽屉对「不支持图文卡片」的平台给出「导出 PNG 图片包 + 文案（手动上传）」兜底
- 测试：core 新增 importers / image-pack / package archive 单测（共 378 例）；extension 新增 package-io（导出/清库/导入/冲突重映射/加密/覆盖/撤销）与 file-import 单测（共 336 例）；account 17 例；typecheck 与构建通过（pdfjs 独立分包 507KB，按需加载不占首屏）
- 注：小红书/抖音图文的真实账号选择器验收需在有登录态的真机执行（本环境无账号），未接入一键图文的平台已由预检降级到导出图片包 + 手动上传

### M7 自研 UG 通行证（完成）
- 账号服务 `services/account` 升级为自研轻账号：OIDC 发现与 JWKS、授权码 + PKCE(S256)（`/oauth/auth` → `/login` → `/oauth/auth/continue` → `/oauth/token` → `/userinfo` / `/revoke`）、refresh token 30 天且每次旋转、access token 15 分钟 HS256
- 登录方式：邮箱 6 位验证码（10 分钟有效、加盐哈希入库、5 次/小时/邮箱 + IP 限流、错误 5 次锁定、`DEV_OTP_PRINT` 开发直出 devCode、SMTP 发信）、Passkey（`@simplewebauthn/server` 注册/登录 options/verify，challenge 内存一次性、counter 写回）
- 用户 API：`GET/PATCH /api/me`、`GET /api/me/usage`、`GET /api/me/export`、`DELETE /api/me`（软删除 + 吊销全部会话）、`GET /api/me/apps`、`GET /api/me/sessions`、`DELETE /api/me/sessions/:id`（越权返回 404）；遥测携带 Bearer 时自动把 `installId → user_id` 关联
- 扩展端：`lib/account/auth.ts`（PKCE 生成、`chrome.identity.launchWebAuthFlow`、换 token、拉资料、存 `accountSession`、过期前自动续期、401 续期重试一次、登出吊销）；设置新增「账号」Tab（`AccountPanel`：未登录说明与登录按钮、邮箱/昵称修改、账号本月用量、设备会话下线、退出登录、注销账号）；遥测上报已登录时带 Bearer；`ACCOUNT_ENABLED=true`
- 下线旧 Casdoor：删除 `casdoor.ts` / `oidc.ts` / `credential-vault.ts` / `UserMenu.tsx` / `Profile.tsx` / `VipRechargeModal.tsx`，重写账号守卫测试（无旧文件、无 secret、PKCE 流程）
- 部署：新增 `docs/账号服务-自研部署.md`（环境变量、schema、Docker、Nginx、接口清单、安全说明），更新 `.env.example` 与旧 Casdoor 配置文档迁移提示
- 测试：`services/account` 17 例（OTP 校验/过期/限流/锁定、OIDC PKCE 换 token、授权码一次性、refresh 旋转与 revoke、Passkey 注册/登录 mock、/api/me 越权与注销、遥测关联账号）；extension 新增/重写账号客户端测试 11 例；**core 368 例、extension 326 例、account 17 例全过**；typecheck 与构建通过

### M6 官方 API 封装 + 算力账本 + RSI + AEO 深化（完成）
- 模型路由：新增 `core/ai/router.ts`（light/standard/deep/image/embedding 任务分级 + economy/balanced/quality 档位调节 + 手动模型覆盖）、`pricing.ts`（内置元/百万 token 价格表 + 前缀匹配 + 远程覆盖）、`usage.ts`（UsageRecord / summarizeUsage / isBudgetExceeded）；`describeRouting` 供设置页展示
- 客户端用量：`OpenAICompatibleClient.chatWithUsage`（解析 prompt/completion/total tokens，缺失标 estimated）、`chat()` 委托保持零改动；`embed` 与 `generateImage` 也回调 usage；`AIConfig.onUsage` 回调接入后台
- 后台：`ai-service` 全部任务走 `resolveModel`（远程 `aiDefaults` 可覆盖；高级手动模型/生图模型优先），每个 AI 任务成功后写一条 `usageLedger`（含 taskType/model/tokens/估算费用/projectId），`finally` 等待记账落库；`publish-brief` / `title-strategy` 透传 projectId
- 本地账本与官方接口：`lib/usage/ledger.ts`（recordUsage 估算费用、attachRecentUsageToProject 生成后挂项目、getUsageSummary）、`lib/usage/official.ts`（`GET /ugaeo/usage` 契约、24h 缓存、404/失败静默退回「本机统计」）
- 设置页：`AIModelSettings` 重做为只填 Key + 测试连接 + 高级折叠（档位/手动模型/自动修订开关），界面不展示接口地址；新增「算力账本」Tab（`UsageMeter`：本月 tokens/估算费用/调用次数、按任务 Top5、最近 20 条、官方用量接口状态、预算提醒线、省钱机制说明）与「经验库」Tab（`PlaybookPanel`：候选/启用/停用、策略晋级/启用/回滚、关闭注入、重置、用已启用经验生成候选策略）；工作台侧栏显示本项目算力
- AEO 深化：`core/aeo/simulate.ts`（AI 预演回答：3~5 个真实问题是否可引用 + 缺口 + 建议）、`core/aeo/judge.ts`（AI 评审 5 维 + ≤3 条问题 + 修订提示词 + `mergeAeoJudgement` 合并规则与 AI 判定）；`OpenAIProcessor.simulateAeo / judgeAeo / reviseContent`；后台任务 `aeoSimulate` / `judge` / `revise`；工作台采信分面板新增「AI 评审」「预演 AI 回答」与每条问题一键「补摘要 / AI 修复」（修复写入 `preferenceSamples`）；生成后自动修订开关（默认关闭，最多 1 轮）
- RSI（受控自我改进）：`core/rsi`（types / reward 奖励函数与护栏 / policy 晋级门槛 `decidePromotion`、规则拼装与 active 合并 / digest 复用）；扩展 `lib/rsi/{service,preferences}`：周复盘发现写入候选经验与候选策略（不直接注入）、`getInjectionRules` 只注入 active 经验与策略规则（可整体关闭）、`activatePolicy` 同范围旧版自动退休可回滚、偏好样本上限 500 清理最旧；知识检索 `search.ts` 已合并 active 经验与策略规则
- 测试：新增 core `router-pricing` / `simulate-judge` / `rsi` 单测；extension `usage` / `rsi-service` / `ai-usage` 集成测试；**core 368 例、extension 324 例、account 5 例全过**；typecheck 与扩展构建通过；控制台源码不再出现接口域名原文

### M5 归因 v2 + 增长页（完成）
- 数据模型：`PublishJob` / `MetricSnapshotRecord` / `TouchRecord` / `Lead` / `Review`（core insights/types）；新增仓库 `lib/db/{jobs,metrics,leads,reviews}`
- 归因（纯函数、零 AI）：`resolveLeadAttribution`（归因码精确 → 人工 → 平台+14 天时间窗+关键词推断 → 未知）、`keywordSet` / `jaccardSimilarity`
- 增长聚合：`buildGrowthReport`（每项目×平台取最新快照、KPI、平台成功率、14 天趋势、来源计数）、`buildKnowledgeRoi`（资料引用 → 有效询盘/成交 + 资料缺口）；200 项目/2000 快照/500 线索性能测试 <150ms
- 复盘：`buildReviewDigest`（确定性 digest + hash，数据没变不重复调 AI）；`leadExtract` / `weeklyReview` AI 任务（提示词 + JSON 白名单校验，动作类型仅 create_next / adjust_presets / experiment_title / add_knowledge / fix_platform / text）；`background/review-service` 落 `reviews` 并支持缓存
- 采集三层：A 层 `lib/attribution/{fetchers,collector}`（从 `publishJobs` 取已发布目标，CSDN / 掘金 / 知乎写 `source:'api'`，20h 内不重复）；B 层 `lib/attribution/probes`（后台页面读数配置全部 `enabled:false`，真机验收后再开；含 `parseMetricText` / `matchProbeMetrics` 纯函数与串行 runner）；C 层工作台与增长页手动回填（`source:'manual'`）
- 线索箱：`lib/attribution/lead-ai`（粘贴 → 归因码识别 → AI 抽取 → 联系方式规范化与去重 hash → 归属判定 → 落库；无 Key 降级保存原文）、`patchLead` 改状态/金额/人工改归属；线索箱含状态流转、归属修改、两条本地回复草稿（可复制、绝不自动发）
- 后台：新增消息 `METRICS_SYNC_V2` / `REVIEW_GENERATE`，定时任务 `ugaeo_metrics_v2`（每日）、`ugaeo_weekly_review`（每周）
- 增长页 `/growth`（替代旧 Insights 路由）：总览（KPI / 趋势切换 / 内容效果表 / 回填）、线索、复盘（执行动作：出一版 / 调平台分组 / 补资料 / 换标题角度）、资料回报（引用→询盘→成交 + 资料缺口）
- 测试：新增 core 预检 / 归因 / 增长聚合 / digest / 线索复盘解析单测；extension 发布服务 / 线索 / 指标采集 / 复盘服务单测；**core 343 例、extension 308 例、account 5 例全过**；扩展构建通过

### M4 完成：统一发布页 + 发布预检 + 项目级发布服务
- `core/publish/preflight`（纯函数）：可发 / 需登录 / 无能力 / 不支持图文 / 未知平台 + 内容侧警告（AI 未配置、缺卡片图、标题为空或超长）
- `lib/content/{article-builder,publish-service,preflight-service}`：项目 → Article（图文走 `contentType:'imagetext'` + 卡片图），发布模式先 AI 补齐平台标题/摘要/标签写入 variants（主稿 hash 未变复用），调 `SYNC_ARTICLE` 后落 `PublishJob`、推导项目状态（草稿成功=ready、仅草稿=ready、混合=partial）、登记归因码 `touches`
- 工作台重构：右上「发布」打开 `PublishPreflightDrawer`（只存草稿 / AI 一键发布）、发布记录时间线（成功/失败/草稿、错误原因、打开链接）、效果数据手动回填
- 新发布页 `/publish`：筛选（全部/待发/草稿/发布中/已发布/失败）、待处理与可继续发布计数、平台结果 pill、草稿完成后「发布这 N 篇草稿」、失败重试入口；删除旧 `Sync.tsx` 与 `PublishSources.tsx`（旧三来源入口彻底移除）
- 路由：`/growth` → `GrowthPage`，`/publish` → `PublishPage`；`m0-baseline` 守卫测试改为盯新发布页
- 余留到下一里程碑 / P1：卡片导出 PNG 包、小红书/抖音图文真机验收选择器、飞书/docx/pdf 专用导入器、图文发布更多平台配置（未实测平台一律由预检降级）

### M4 阶段进展：平台分组、设置页与通用图文发布（第一阶段）
- 新增平台分组仓库 `lib/db/presets`（内置长文主力 / 图文卡片 / 全部已登录，支持自定义成员、默认推荐组、收纳平台）+ 单测
- 新增控制台「设置」页：平台账号状态与去登录、平台分组管理、AI 与算力说明（内嵌官方鱼骨API 配置）、平台维护占位
- 通用图集发布：`PagePublishConfig.imageText` + 注入负载字段（入口步骤 / 图片选择器 / 上传等待）；`publish()` 按 `Article.contentType='imagetext'` 走图集链路并强制卡片图；小红书、抖音图文补首批配置
- 图文卡片合成：`core/compose/card-layout` 纯排版 + 扩展 `card-render` Canvas 1080×1440 合成 PNG（渐变遮罩/自适应字号/页码/品牌名）；工作台新增「生成卡片图」、预览与图文发布交接
- 工作台新增发布平台组 chips（按内容形态自动选组）与选平台数提示；「去发布」图文自动合成卡片后带图进入发布流程
- 测试：新增卡片排版（core 316 例）与平台分组（extension 286 例）单测；account 5 例，全过
- M4 后续：统一发布页（待处理/队列/草稿即发布）、发布前预检抽屉、卡片导出 PNG 包、图文平台真机验证与更多平台配置

### M3 阶段进展：创作首页与内容工作台（第一阶段）
- 新「创作」首页 `/`：一句话输入 + 长文/图文卡片切换 + 目标/受众/知识库开关 → 生成后保存为 `ContentProject` 并进入工作台；最近内容列表可打开/删除
- 新内容工作台 `/project/:id`：标题/摘要/标签/正文（图文卡片逐页编辑）、规则版 **AI 采信分**（5 维 + 最多 3 条建议）、引用资料 chips、「保存」「基于此出新版」「去发布」（转成现有发布链路）；保存自动入知识库生成资产
- 路由切换：`/` → Workspace、新增 `/project/:id`、`/knowledge` → Knowledge；旧 `/compose` 等继续重定向
- 测试：新增 AI 采信评分单测（core 313 例；extension 283 例、account 5 例全过）
- M3 后续：富文本/表单编辑器替换为受控组件、自动保存 debounce、AI 预演回答（M6）、发布引擎接管（M4）

### M2 阶段进展：本地知识库与 RAG 检索底座
- `core/knowledge` 上线：结构感知切片（标题路径 / 表格 / 长文按句）、中文 bigram BM25、可选向量余弦 + RRF 融合、token 预算裁剪、K1..Kn 引用块、品牌档案压缩、防提示词注入上下文与 `usedRefIds` 解析
- 扩展侧：IndexedDB 知识库仓库、品牌资料导入（hash 去重 / 自动切片）、内容项目保存自动入 `generated` 资产（仅作范例检索）、`retrieveForQuery` 检索桥接
- 控制台「知识库」页上线：品牌档案编辑、资料粘贴入库、资料列表与生成内容资产
- 生成注入：文章流水线 / 图文策划 / 一键成稿三个任务的提示词接入知识上下文并返回 `meta.knowledgeRefs`（无资料时不注入）
- 测试：core 311 例、extension 283 例、account 5 例全过；扩展构建通过
- M2 阶段二：新增品牌档案 AI 整理任务（`brandProfile` 提示词 / 处理器 / 后台路由 / 知识库页按钮，生成草稿需用户确认保存）；知识库页支持 `.md/.txt/.html` 文件上传、当前页面提取导入（飞书提取可先进入待同步文章后导入）；补品牌档案解析单测（core 311 例）
- M2 阶段三：新增 `client.embed` 与后台 `AI_EMBED`、知识库向量批量入库与查询向量自动融合（接口不可用静默退回 BM25，生成内容范例不建向量省成本）；标题 / 摘要 / 标签 / 改写 / 适配 / 发布计划全部接入知识上下文并回传 `meta.knowledgeRefs`
- 余留到对应里程碑：飞书 / docx / pdf 专用导入器（P1）、工作台引用资料展示（M3）与知识 ROI（M5）

### M1 数据底座与匿名统计服务
- 新增 `@ugaeo/core` 内容项目模型：`ContentProject` / 状态机（`PROJECT_TRANSITIONS`、`canTransition`、`deriveStatusFromJob`）/ 工厂（`createProject`、`createNextVersion`、`projectContentHash`）与知识库类型
- 新增 IndexedDB 封装 `lib/db`（`ugaeo-db` v1，18 个对象仓库与全部索引一次建好）与 `projects` 仓库、`lib/content/project-service`
- 新增 v3 → v4 迁移 `ensureMigrated()`：旧 `pendingArticle` / `aiArticleDraft` / `imageTextDraft` / `syncHistory` / `articleSnapshots` / `contentPerf` / `inquiries` / `reviewRounds` 全部并入统一项目、发布任务、指标快照、线索与复盘；幂等、保留旧键、失败重试
- 新增匿名安装标识 `installId` 与事件队列 `account/telemetry`（白名单 props、失败保留重试、可关闭），控制台启动与后台安装/启动/定时上报接入
- 新增 `services/account` 轻服务（Fastify + PostgreSQL）：遥测采集接口、管理统计接口、完整 SQL schema、Dockerfile 与 README；根脚本 `typecheck/test` 纳入该包
- 测试：core 294 例、extension 280 例、account 5 例全过（新增迁移、项目服务、遥测、内容模型测试）

### M0 基线收口（v4 产品重构）
- 新增特征开关（旧登录/Casdoor 与账号默认关闭，知识库与采信分默认预留）
- 控制台导航收敛为 5 项：创作 / 知识库 / 发布 / 增长 / 设置；移除头像登录菜单、AI 对话与个人中心路由；
  旧地址（`/ai-chat`、`/me`、`/accounts`、`/diagnostics`、`/history`、`/failures`、`/sync`、`/compose`、`/insights`）全部重定向；
  同步页移除「让 AI 定选题」入口
- AI 设置固定走官方鱼骨 API：读取/保存时强制 `baseUrl` 为官方地址，界面不再展示域名，统一显示「官方鱼骨API」
- 测试：新增 `m0-baseline.test.ts`、`ai-settings` 固定地址用例，更新导航守卫（extension 266 例、core 286 例全过）

### M1 数据底座与匿名统计服务
- 新增 `@ugaeo/core` 内容项目模型：`ContentProject` / 状态机（`PROJECT_TRANSITIONS`、`canTransition`、`deriveStatusFromJob`）/ 工厂（`createProject`、`createNextVersion`、`projectContentHash`）与知识库类型
- 新增 IndexedDB 封装 `lib/db`（`ugaeo-db` v1，18 个对象仓库与全部索引一次建好）与 `projects` 仓库、`lib/content/project-service`
- 新增 v3 → v4 迁移 `ensureMigrated()`：旧 `pendingArticle` / `aiArticleDraft` / `imageTextDraft` / `syncHistory` / `articleSnapshots` / `contentPerf` / `inquiries` / `reviewRounds` 全部并入统一项目、发布任务、指标快照、线索与复盘；幂等、保留旧键、失败重试
- 新增匿名安装标识 `installId` 与事件队列 `account/telemetry`（白名单 props、失败保留重试、可关闭），控制台启动与后台安装/启动/定时上报接入
- 新增 `services/account` 轻服务（Fastify + PostgreSQL）：遥测采集接口、管理统计接口、完整 SQL schema、Dockerfile 与 README；根脚本 `typecheck/test` 纳入该包
- 测试：core 294 例、extension 280 例、account 5 例全过（新增迁移、项目服务、遥测、内容模型测试）

## v2.12.0 (2026-12-06)

这一版把「创作」和「发布」真正接成一条线：AI 创作拆成文章与图文两种模式，发布页改成三条并行来源，
并补上 GitHub 更新检查。内容形态筛选也从下拉变成三个按钮，选平台不再靠猜。

### AI 创作：文章 / 图文双模式
- 顶部两个微立体按钮切换：**创作文章**（长文 + 插图）与 **创作图文**（图片 + 文案）
- 文章模式接「带插图的文章流水线」：一次出标题 / 摘要 / 标签 / 正文 + 配图提示词，
  图逐张生成并插回对应小节；提示词锁 950~1300 汉字、短段 2~3 行、首段不剧透、禁编造数据
- 新增 9 项质检（标题字数 / 正文长度 / 段落 / 小节 / 配图 / alt 重复 / AI 套话 / 首段剧透 / 标签）并给分
- 图文模式是卡片编辑器：封面 + 要点页，每页「一句结论 + 一句解释」，可逐页重生图、增删前后移；
  右侧实时体检（标题 20 字、每页 34 字、页数、话题数），指出具体第几页超标
- 两种模式草稿分开存，互不覆盖；保存后自动跳到「发布」页

### 发布页：三条并行来源
- 「本次发布」拆成三张卡：**网页 / 飞书提取**、**AI 文章**、**AI 图文**，各自独立存储与选用
- 每张卡右下角是「编辑 + 导出」：导出支持 Markdown、HTML、以及**复制 HTML 直接粘到公众号**
  （公众号不认 class，全部用行内样式；粘贴走 ClipboardItem，保留段落与图片）
- 「待同步文章」从创作页移到发布页，创作页只做创作

### 平台与发布设置
- 目标平台加内容形态筛选：**综合 / 图文 / 资讯** 三个按钮，选中浅绿
- 批量勾选前移到最左，选项按覆盖面排序：全部（存草稿，默认）→ 接口可直发 → AI 自动发布
- 存为草稿改为「最大公约数」集合：排掉词条平台（没有草稿箱）与本地工具，切模式时自动清理幽灵勾选
- 右栏「上次同步 / 让 AI 定选题」随滚动收起，只留吸顶的发布设置

### 平台接入
- 新增一点号 / 大鱼号 / 快传号 / 得物四家页面驱动适配器（登录态走后台实测，不猜 Cookie 名）
- 皮皮虾没有可用网页后台，归到视频形态做登记与跳转；台账变为 **35 已适配 + 12 仅登记**（仍 47 个主体）
- 视频发布栏目移到页面最下面，卡片右侧换成浅绿跳转按钮

### 更新检查
- 内置 GitHub Release 更新检查：**每 48 小时**一次，结果缓存，限流时回退上次结论
- 有新版本时扩展图标挂 ↑、控制台顶栏出现「vX.Y.Z 可用」，弹窗里可看说明与下载
- 设置里新增「关于与更新」：当前版本、检查更新、下载 zip / crx、自动检查开关
- 需要说明：浏览器不允许扩展自己替换文件，安装仍需下载后到 `chrome://extensions` 点「重新加载」；
  真·静默更新需要上架商店或配自托管 `update_url`（见 `docs/自动更新-方案.md`）

## v2.11.0 (2026-12-01)

这一版补上了链路最后一段：**发布之后到底有没有用**。新增「效果」一级菜单，把分发出去的每一条内容
按平台记阅读、互动、询盘，配一条短链做归因，再用 AI 复盘下一轮该改什么。
同时把 AI 设置页的三处体验打磨了一遍。

### 新：控制台「效果」——发布之后发生了什么

原来只能答「发出去了没」，现在能答「发出去有没有用」。菜单顺序：概览 → AI 对话 → AI 创作 → 同步 → 账号 → 记录 → **效果** → 失败处理 → 自检。

- **KPI 四卡**：分发内容、总阅读、询盘、成交。草稿和编辑器地址不计入效果分母，
  只有真正发布上线、拿到文章页链接的目标才算「分发成功」。
- **14 天趋势**：阅读 / 互动 / 询盘三条线可切换，鼠标悬停出当天数值。
- **平台排行**：按阅读排，条形图直观看出哪个渠道值得加码。
- **转化漏斗**：阅读 → 互动 → 询盘 → 成交，逐层给转化率。
  这里刻意没放「分发成功」——它是次数，和阅读量不同量纲，混在一起会出现「阅读 2200、分发 8」的倒挂。
- **内容表**：文章 × 平台的明细，带迷你趋势线；抓不到数据的平台可以手填，填完立刻进曲线。
- **询盘登记**：关联到具体内容、渠道、阶段与金额，按渠道统计来源。
- **AI 复盘**：把 KPI、分平台数据、渠道分布发给模型，产出「结论 / 问题 / 下一轮动作」，
  末尾抽出下一轮选题，可一键复制回 AI 创作。
- **概览页**加了「分发效果」摘要卡（4 项数字 + 趋势图），不进二级页也能看到整体。
- 图表全部自绘 SVG（`TrendChart` / `BarList` / `FunnelBars` / `Sparkline`），没引第三方图表库，包体只涨约 14 KB。

### 新：自动取数与发布即入账

- 发布成功后自动建内容档案：按 `syncId` 生成 `contentId`，逐平台记链接、平台名、发布时间。
- 每日 alarm 抓公开数据补齐阅读与互动，首批支持 **CSDN / 掘金 / 知乎**（公开接口，不需要登录态）；
  其余平台标「手填」，界面不装作有数据。
- 数据存在本机 `chrome.storage.local`（`contentPerf` / `inquiries` / `reviewRounds` 三张表，串行队列防并发覆盖），
  支持导出 JSON。

### 新：询盘归因短链

每篇内容 × 每个平台生成一个 6 位归因码，`https://go.ugooto-ai.com/l/<code>` 跳转到落地页并计数。

- 发布后自动把 `code → 落地页` 登记到短链服务；登记失败只丢点击统计，**不阻断发布**。
- 效果页「归因设置」填站点与令牌，带「测试连接」探活；令牌只存本机，不进仓库、不随扩展分发。
- 内容表的平台标签可点，一点就复制该平台短链，直接贴进正文 CTA。
- 没配令牌时自动降级成带 UTM 的普通链接，功能不中断。
- 服务端是一份 Cloudflare Worker（`docs/attribution-worker.js`），与上游网关同账号，故障隔离。
  v2 安全模型：**落地页白名单**（令牌泄露也做不成开放重定向）、多令牌一人一码便于单独吊销、
  每令牌 60 次/分钟限流、`/stats` 需鉴权、`/purge` 可删单个码及其计数。

### 新：落地页埋点

官网在阿里云，不走 Cloudflare，所以采用**引一行脚本**而不是服务端注入：
`<script src="https://go.ugooto-ai.com/t.js" defer></script>`。脚本自动做四件事：

- 从 `?code=` / `utm_campaign` 取码，存进 30 天 Cookie（`path=/`，内页也带着）
- 每会话回传一次 `view`（`sessionStorage` 去重，刷新不重复计）
- 原生 `<form>` 提交时自动补 `attr_code` 隐藏字段
- 落在感谢页 / 成功页（路径含 `thank`、`success`）自动记 `inquiry`

统计脚本加载或上报失败一律静默，不影响官网可用性。

### 改：AI 设置页三处体验

- **开关改成微 3D 实体按键**：渐变轨道 + 内凹阴影 + 带投影与顶部高光的旋钮 + 按下回弹。
  原来是纯色胶囊，看不出「能按」。一处实现（`Switch3D`），控制台设置弹窗、侧边栏、扩展弹窗三处统一。
- **官方站点引导卡**：写明「先注册、再创建 Key、填到下方」，整卡可点直接去 `api.ugooto-ai.com`；
  不再把网址当文字摆出来。
- **开启 AI 且还没填 Key 时**，自动新标签打开官方取 Key 页（`/console/token`）；已配置则不打扰。
- **API 地址默认锁定**：输入框只读、右侧一枚锁，确需更换要点锁输入验证码才解锁。
  这是防手滑的确认动作，不是安全边界——代码在扩展包里，翻源码就能看到。

### 改：控制台标题

左上角改为 **UG·AEO鱼骨 / 多平台运维控制台**。

### 修：空数据时点「归因设置」没反应

效果页在「还没有效果数据」时走的是提前 `return` 的空态分支，那个分支只渲染了页头，
三个弹窗组件都没挂上去 —— 点按钮状态变了、界面上什么都没发生。
把弹窗提到两个分支共用，并给配置读取加 600 ms 兜底，保证点了一定开窗。

### 文档

- `docs/归因短链-Worker部署.md`：六步部署、v2 升级、PowerShell / cmd 两套验收命令与排错表
- `docs/落地页埋点-部署.md`：阿里云加脚本、验收三步、五种失败现象对照
- `docs/归因服务-安全与多用户.md`：令牌分层、一人一码、吊销与轮换、未来 `/claim` 自助领码
- `docs/效果追踪-后端对接.md`：接口契约与字段说明，供自建后端参考

### 验证

- core 223 例 / extension 227 例全过；typecheck 通过；`version:check` 全仓 2.11.0
- 短链服务线上实测五项：登记 `{"ok":true}`、跳转 302 且带 `utm_source`/`utm_campaign`、
  点击数递增、错误令牌 401、未注册码 302 回官网（不是 404 白屏）
- Worker 逻辑用 KV 桩跑 26 项断言（鉴权、白名单、限流、多令牌、`/purge`、来源校验、`/t.js`）
- `/track` 实测：`view` 与 `inquiry` 各回传一次后 `views` / `inquiries` 正确累加，`OPTIONS` 预检 204
- 视觉核对：无头 Chrome 渲染真实页面截图，逐个修掉漏斗条形溢出、平台名缺失、X 轴首标签裁切

## v2.10.0 (2026-11-29)

控制台从「发布工具」往「写作 → 发布」的工作台挪了一步：新增 **AI 对话**、**AI 创作** 两个一级菜单，
待同步文章从同步页独立出来；顺手修掉模型库把视频模型塞进「生图模型」下拉的问题。

### 新：控制台「AI 对话」

菜单顺序：概览 → **AI 对话** → AI 创作 → 同步 → 账号 → 记录 → 失败处理 → 自检。

- 空态是问候语 + 四张建议卡（选题、大纲、标题、配图），点一张就把提示词填进输入框并切到对应模式。
- 两种模式共用一个输入框：**对话**引用设置里的文本模型，**生图**引用生图模型，
  顶部切换时会显示当前实际在用的模型名。
- 回复用内置 `markdown-lite` 渲染（标题 / 列表 / 代码块 / 引用 / 表格 / 行内代码），
  可一键复制；生成中显示已用秒数，长回答不会让人以为卡住。
- 生图结果直接在气泡里出图，可另存；「清空对话」清掉当前会话。
- 没配好时不让人白试：顶部直接写缺的是 Key、开关还是模型，并给一个能点的「去设置」。

### 新：控制台「AI 创作」

- **待同步文章**从同步页整块上移为一级菜单，位置在同步上面 —— 「写作」和「选平台发布」是两件事，
  混在一页里每次都要往下滚。
- 「手动新建文章」从弹窗改为页面内常驻编辑器：`EditArticleModal` 新增 `inline` 模式，
  写完直接保存留在本页；`resetKey` 随当前文章变化，切换文章或刷新后编辑器不会停在空白。
- 单列 `max-w-[1040px]` 布局，同步页只保留「本次发布」摘要条。

### 改：AI 模型配置收敛到两处

同一套模型配置原来在设置弹窗、「AI 创作」页右栏、侧边栏三处各渲染一份，改了一处以为全改了。

- 抽出可复用表单 `AIModelSettings`，设置弹窗与侧边栏共用；「AI 创作」页右栏那份删掉。
- 现在只在「设置 → 发布与智能 → AI 模型」和控制台左下角出现。
- 左下角未配置时改成**大号实心「去配置 AI」按钮**（原来是一行灰色小字，既看不清也点不准）。
- 侧边栏加 AI 总开关：不用进设置就能看到当前状态、一键开关；缺 Key 或模型时直接写清还差什么。

### 修：视频模型混进「生图模型」下拉

真机拉 317 个模型时发现，网关把 `kling-video`、`pixverse-video`、`viduq3-pro`、`veo_3_1-fast`、
`aigc-image-kling` 也声明成 `image-generation`，按声明分类就会进下拉，选中一调用就是 400。

- 判定顺序改为：**视频类排除 → 图生图/编辑类排除 → 网关声明 → 名称关键词 → other**。
  声明再权威也不能覆盖「它根本不是画图模型」这个事实。
- 顺带修掉 `mj_upload`、`flux-kontext` 因「先 return 声明结果」而漏过编辑类排除的问题。
- `IMAGE_PREFERENCES` 补 `seedream-5` / `seedream-4`，默认可选项不再落到冷门模型上。

### 修：内置 Markdown 渲染的引用块永远不生效

`renderMarkdownLite` 先把整段 HTML 转义再跑 `^>` 正则，`>` 已经被转成 `&gt;`，引用块一次都匹配不上。
改成按行处理、最后统一转义。

### 变更：仓库迁到组织

仓库由 `jayibidi/UGAEO` 迁到 **`UGooTo/UGAEO`**，旧地址 301 跳转。仓库内 25 处引用已同步
（`package.json` 的 repository/homepage/bugs、README 徽章、`packages/cli` 的三个 URL 常量、
`endpoints.ts` 的 `REPO_URL` 及其派生的 `RELEASES_URL` / `ISSUES_URL`、NOTICE、issue 模板等）。
`CHANGELOG.md` 中的历史地址保持原样。

### 验证

- core 206 例 / extension 191 例全过；typecheck 通过；`version:check` 全仓 2.10.0
- 真机（CDP 加载未打包扩展）：两个新菜单正常渲染，切换文章后编辑器不倒空，侧边栏开关立即生效
- 真实网关（317 个模型）：分类结果 文本 208 / 生图 39 / 其他 70，视频类全部落在 other；
  对话生文约 11 秒、生图约 35 秒均成功返回

## v2.9.0 (2026-11-25)

这一版加了两块：编辑器里的 AI（写稿 + 配图），以及一套更安静的登录态检测。
另外修掉三个「看起来正常、其实一直错」的判定问题。

### 新：编辑器里的 AI 文案

「手动新建文章」的正文框上方多了一个 AI 对话区，两个模式切换：

- **文案**：输入标题或一句提示词，**一次调用同时产出标题 / 摘要 / 标签 / Markdown 正文**并回填。
  篇幅可选短 / 中 / 长。已有正文时会提示「会覆盖当前正文」，并在标题栏给出
  **撤销 AI 生成**，点一下退回生成前的快照。
- **配图**：描述画面 → 生图模型出图 → 可「插入正文」（先压成 JPEG 0.82 再内联 dataURL，
  不依赖图床）或「设为封面」。
- **没配好时不让人白试**：直接显示缺的是 Key / 开关 / 模型，并带一个能点的「去设置」，
  打开控制台内的 AI 设置弹窗（此前要退出控制台、点扩展图标、翻三层菜单才找得到）。

### 新：文本模型与生图模型分开配置

生图模型和对话模型在中转站上不通用，混用一个下拉会让人选到必然报 400 的模型。

- 「设置 → 发布与智能 → AI 模型」：「模型」改为 **文本模型（排版 / 文案 / 识图）**，
  其下新增 **生图模型（AI 配图）**。
- 拉取模型库一次分好组：网关给了 `supported_endpoint_types` 就按声明分类，
  没给就按名称规则兜底，并在提示里说明用的是哪种依据。
  图生图编辑类（`flux-kontext` / `*-inpaint` / `upscale`）与 embedding / 语音 / 视频类
  不会混进这两个下拉。
- 生图走 `/images/generations`，`b64_json` 与 `url` 两种返回都接；
  网关不认 `response_format` 时去掉该参数重试一次。

### 修：打开控制台会自己弹一堆平台标签页

现象：一进控制台，八方资源网、腾讯内容开放平台、简书等页面会闪一下再关掉。

只有配了 `authProbe` 的平台（八方、黄页88、简书、企鹅号、快懂百科，共 5 个）需要开页实测，
但它们被三条路径一起触发了：Service Worker 每次唤醒都跑全平台预检、`CHECK_ALL_AUTH`
不区分被动刷新、控制台启动时 `boot()` 与 focus 监听还各跑一遍。

- `checkAuth` 新增 `options.probe`：关掉时**绝不开标签页**，这类平台返回 `needsProbe`（待检测），
  而不是谎报「未登录」（也不能退到 Cookie 兜底，那会误判成已登录）。
- `checkAllPlatformsAuth` 默认 `probe: false`；只有三处放行实测：账号页单平台「重新检测」、
  自检页点检测、MCP 显式检测。
- 界面：「待检测」独立配色与文案，账号页新增「实测 N 个待检测」（显式点击、逐个开页、用完关闭）；
  待检测平台照常进发布列表，否则企鹅号 / 简书会凭空消失。
- `refreshPlatforms` 加在途去重，启动时不再跑两遍全量检测。

### 修：公众号 / 百度知道被误判成「已登录」

全新 profile 一进来显示「2 / 31 个平台可用」，两个都是假的：

- **公众号**：只匹配 `t:` 就判登录，而未登录首页里也有 `t: "https://res.wx.qq.com/..."` 资源地址
  → 改为要求「t 是真 token（非 URL）+ `user_name` 非空」。
- **百度知道**：游客 Cookie `BAIDUID_BFESS` 是 httpOnly，被会话兜底当成登录凭证
  → 把 `BAIDUID` / `BAIDUID_BFESS` / `BIDUPSID` / `tt_webid` 加进非登录凭证黑名单。

### 修：`saveAISettings` 并发覆盖

它是「读 → 合并 → 写」，改地址 / 填 Key / 回填模型列表几乎同时发生时后写的会盖掉先写的。
表现是**地址明明填了，请求却打到默认中转站**（401）。改为串行队列。

### 修：首次安装 / 升级的落地页指向远端

原先打开远端 `https://api.ugooto-ai.com/console`，实测会 302 到登录页，用户装完先看到一张
登录页，以为要注册才能用。改为打开扩展内自带控制台。

### 验证

- core 194 例 / extension 171 例全过；typecheck 通过
- 真机 CDP（全新 profile）：打开控制台 12 秒内零额外标签页；账号页 31 个平台正常渲染、
  5 个待检测、0/31 可用
- 本地假 OpenAI 兼容中转站端到端：拉模型库分 3 / 2 组 → 文案回填标题/摘要/标签/正文 →
  配图下载转 dataURL 插入正文，全程无 JS 异常

## v2.8.7 (2026-11-24)

接 v2.8.6 的三层分层，补一个会静默降级的缺口。

### 修：AI 发布计划的上限还停在 12

`extension/src/lib/publish-brief.ts` 里 `AI_CALL_LIMIT = 12`：一次发布最多问 12 个平台的
标题 / 摘要 / 标签，超出的直接用规则标题。以前发布模式最多只有 11 个平台可选，这个上限永远碰不到；
v2.8.6 把可选平台放开到 25 个之后，勾选全部平台时后 13 个会**悄悄没有 AI 文案**，
界面却仍显示「AI 自动发布」。

上限改为 25（等于发布模式的最大可选数），并发仍是 3、单平台 9 秒超时不变，
最坏情况下只是同步变慢，不会再出现「一半平台有 AI、一半没有」的半成品。

### 验证

- core 161 例 / extension 158 例通过；typecheck 通过

## v2.8.6 (2026-11-24)

这一版把「平台分层」从两层改成三层，并让「立即发布」真正覆盖到 AI 能代点的平台：
**可选 AI 发布的平台从 11 个变成 25 个**，剩下的 6 个单独列成第三层，不再和它们混在一起。

### 改：三层模型（可直发 / AI 自动发布 / 词条平台）

以前只分「可直发 / 仅草稿」，第二层把两类完全不同的平台混在一起：

- 有文章编辑器、只是没有直发接口的（微博、B 站、百家号…）—— 其实 AI 填表 + 点发布是能发的
- 连文章编辑器都没有的（词条 / 问答 / 投稿说明页 / B2B 属性表单）—— AI 再强也没有按钮可点

现在由适配器声明推导（`capabilities` 是否含 `publish` + 新增的 `meta.noEditor`）：

| 层 | 数量 | 判断依据 | 行为 |
|---|---|---|---|
| 第一层 · 可直发 | 11 | 含 `publish` | 脚本直接点发布 |
| 第二层 · AI 自动发布 | 14 | 有编辑器、无 `publish` | AI 改标题 / 摘要 / 标签 → 填表 → 点发布，点不到退回草稿 |
| 第三层 · 词条平台 | 6 | `meta.noEditor` | 只打开入口页 + 说明人工要填什么，一次注入都不发 |

### 改：「立即发布」的可选平台从 11 → 25

`splitPlatformsByMode` 在发布模式下不再只认 `publish`：已登录 + 能自动发布（第一层 + 第二层）
都可以选，只有第三层锁住。同步链路同步修改：

- `runSync` 只剔掉第三层，第二层照常跑（`draftOnly=false`，注入脚本会尝试点发布）
- `syncOne` 不再把「没有 publish 能力」一律改写成草稿：页面驱动真的点到了发布
  （`draftOnly === false`）就保留「已发布」，避免「发了却显示只存了草稿」
- 发布设置面板显示拆分口径：`共 25 个 · 可直发 11 / AI 14`，未配置 AI 时的提示也按第二层数量给

### 改：界面口径统一

- 账号页：三层分组，标题下写清「这一层扩展能做什么」；卡片标签由「可直发 / 仅草稿」
  换成「可直发 / AI 自动发布 / 词条平台」
- 同步页：目标平台标题下标注「可直发 11 · AI 自动发布 14」，锁定分组改名「词条平台 · 只能存草稿」
- 手动新建文章弹窗：`（可自动发布：直发 + AI）25 个`，并提示「另有 6 个词条平台（没有文章编辑器）只能存草稿」
- 概览页统计卡改成「可自动发布的平台」，自检页结论新增「AI 自动发布」「词条平台（需人工）」
- 弹窗快捷同步的平台排序同步改成三层顺序

### 修：本地导出工具被算成一个平台

发布设置面板的统计没排除 `zip-download`，首次显示 `共 26 个 · AI 15`。
它是本地 Markdown 导出工具，不是平台，已按账号页 / 自检页同一口径排除。

### 防回归

- 新增一致性守卫：`noEditor` 必须与适配器 `manualOnly` 完全对应；
  第三层声明 `publish` 直接判红（否则界面会谎报「可直发」）
- `platform-profiles` 单测覆盖三层推导与排序；`publish-flow` 单测锁死
  「发布模式 25 可选 / 6 锁住」

### 验证

- core 161 例、extension 158 例全过；typecheck 通过
- 真机（CDP 加载扩展 + 预置登录缓存）实测：账号页 31 张卡片按 11 / 14 / 6 分三层、
  第二层含微博 / 豆瓣 / 百家号、第三层含 6 个词条平台；发布页「可自动发布的平台 25 个」，
  `可直发 11 · AI 自动发布 14`，锁定分组「词条平台 · 只能存草稿 6」；手动新建弹窗
  `25 个` + 「另有 6 个词条平台」；控制台零报错
- 剩余风险：第二层 14 个平台仍没有真实账号验证「AI 填表 + 点发布」的最终按钮；
  这一层失败时会明确写出停在哪一页，并把内容留在草稿

## v2.8.5 (2026-11-24)

这一版解决三件事：**明明登录了却被判定登录失效**（简书、企鹅号）、**小红书点了发布其实没发出去**、
以及把「立即发布」真正改成 **AI 自动发布**。虎嗅按用户要求整平台移除。

### 修：登录态误判（简书 / 企鹅号「已登录却提示登录失效」）

两个独立原因叠在一起：

1. **注入脚本一进来就判登录页**。SPA 打开后那一两秒什么都没渲染，只要页面上有个隐藏的
   登录弹窗（后台普遍预置在 DOM 里）就被判成「被重定向到登录页」。
   现在改成 **先等编辑器（4 秒），等不到才判登录页** —— 顺序反了就会把正常后台判成登录页。
2. **隐藏弹窗的判据太松**。`isUsable` 只查元素自身样式，而登录弹窗通常靠**父级** `opacity: 0`
   或平移到屏幕外隐藏：子元素的 `computed opacity` 仍是 1、尺寸也正常，于是被当成「可见的密码框」。
   现在向上检查 10 层祖先（`display / visibility / opacity / hidden / aria-hidden`）。
   另外登录页判定要求「可见密码框 **且** 页面出现登录字样」，只有密码框不算。

企鹅号补上了 `authProbe`：打开内容管理页看会不会被 302 到 `userAuth`，
「Cookie 还在但会话已过期」只有实测才能发现。

**同步时发现登录失效，会顺手把缓存里的「已登录」改掉**（`SyncResult.authExpired`），
界面立刻显示未登录 + 去登录，不再出现「显示已登录、每次同步都失败」的割裂。

### 修：小红书点完「一键排版 → 下一步」就交白卷

长文发布是四段式：编辑器 → 一键排版 → 下一步 → **发布页（另一套表单）** → 发布笔记。
以前只填了第一屏，点「下一步」后新表单是空的，后面的「发布笔记」自然也点不到 ——
用户看到的就是「已提交，但平台上什么都没有」。

- `prepareSteps` 补全三段（一键排版 / 自动排版 / 智能排版 → 下一步 / 预览 → 发布笔记）
- 新增 **6b 补填**：整理步骤之后重新检查标题 / 正文 / 摘要 / 标签，被清空就再填一遍
- 找不到发布按钮时先看页面有没有「发布成功」字样，避免把已经发出去的结果报成「没找到按钮」
- 标签走 `#话题` 追加到正文末尾（长文没有独立标签框）

### 新增：立即发布 = AI 自动发布

选了「立即发布」就会调用 AI，一次生成该平台要用的**标题 / 摘要 / 标签**，再填进发布页并点发布：

| 环节 | 实现 |
|---|---|
| 生成 | `core/src/ai/publish-brief.ts` 一个提示词问全三样；带上平台标题上限、标签数量、平台调性 |
| 编排 | `extension/src/lib/publish-brief.ts` 单平台 9 秒超时、3 并发、最多 12 个平台；任一失败只影响自己 |
| 填表 | 注入脚本新增摘要（摘要/简介/导语/描述）与标签（标签/话题 + 回车确认）填充 |
| 降级 | AI 未配置 / 超时 / 解析失败 → 规则标题 + 不填标签，发布照常进行；界面直说「本次只用规则标题」 |

为什么合并成一次调用：分开问三次要等三个来回，同步一轮明显变慢；而且标题和标签分开生成
经常互相打架（标题说 A、标签全是 B）。点按钮仍然由脚本做 —— 让模型读 DOM 点按钮是另一个数量级的成本。

### 改：移除虎嗅

后台所有深链都是 nginx 404，根域对无头请求回 403，实测无法稳定确认「已登录 + 能发稿」，
按用户要求整平台移除。平台数 32 → 31，可直发 12 → 11（仅草稿仍是 20）。
顺手清掉适配器、注册、分类档案、标题规则、图标与文档里的全部引用。

### 验证

- core 156 例（新增 11 例发布计划提示词/解析）、extension 157 例（新增 6 例发布计划编排）全部通过；typecheck 通过
- 真浏览器（打包后的注入脚本）验证 7 组场景全通过：父级 `opacity:0` 的隐藏登录弹窗不再误判、
  只有隐藏密码框也不报登录页、真登录页仍报 `needs_login`、摘要与标签真实填入（含 chip 回调）、
  标签追加正文、**「下一步」后表单重挂载能补填**、语义找标题回归
- 剩余风险：没有真实账号，小红书「发布页」与企鹅号新入口的 DOM 仍未在登录态下验证；
  这一版靠「补填 + 成功文案 + 明确报错」把它们变成可诊断，下一次失败会直接指出停在哪一页

## v2.8.4 (2026-11-21)

这一版修的是「草稿同步逐个报失败」：10 个平台里，一半是**入口地址早就失效**，
另一半是**只认死选择器**，页面一改版就找不到标题框。

### 修：4 个编辑器地址全是 404

用真实浏览器逐个访问确认（HTTP 状态码为实测值）：

| 平台 | 旧地址（v2.8.3） | 实测 | 新地址 |
|---|---|---|---|
| 网易号 | `mp.163.com/article/edit.html` | 302 → `temp.163.com/.../ntes_404/` | `mp.163.com/#/article-publish` |
| 企鹅号 | `om.qq.com/article/articleEdit` | 404 | `om.qq.com/article/articlePublish` |
| 虎嗅 | `mp.huxiu.com/article/publish` | 404（nginx） | `mp.huxiu.com/`（后台首页 → 点发布入口） |
| 什么值得买 | `post.smzdm.com/publish/` | 404 | `post.smzdm.com/tougao/` |

网易号那个 404 就是用户看到的「页面发布失败：Frame with ID 0 is showing error page」——
注入到一个错误页，`executeScript` 直接抛异常。

### 修：不再靠「写死选择器」找标题框

新增三层兜底，任一层命中就能继续：

1. **语义发现**：`placeholder` / `data-placeholder` / `aria-label` / `name` / `id` / `class`
   里带「标题 / 题目 / title」的就是标题框，排除站内搜索框。选择器列表追不上改版，
   但「标题」这个词平台不会改。
2. **同源 iframe**：老式后台（UEditor / ASP.NET 框架页）把表单放在 iframe 里。
   以前 `el instanceof HTMLElement` 对 iframe 内的元素一律 false，等于把这类后台挡在门外。
3. **入口点击**：后台首页没有标题框时，按 `entryTexts`（发布图文 / 写文章 / 发布…）
   把编辑器点出来，最多三轮（有的后台是「发布 → 图文」两级菜单）。

正文同理：选择器落空时取「页面上最大的那块可编辑区域」。

### 新增：多入口候选 + 跳转自愈

- `editorUrls`：主地址打不开或没有标题框，就换备用入口再试一次；备用入口只等 8 秒，
  避免一次同步卡到分钟级。全部失败时报「已尝试 N 个入口地址」。
- 点「写文章」后页面整页跳走会让注入上下文被销毁（`Execution context was destroyed`）。
  这其实是成功的一半：等加载完再注入一次即可，不再当失败上报。
- 只关自己开的标签页；复用的用户标签页不动。

### 修：报错终于能定位

失败信息里带上真实地址与页面标题，例如
`编辑器地址已失效（打开的是错误页），该平台很可能改版了；当前页面：「404 Not Found」https://…`。
以前只有一句「等待 12000ms 仍没找到标题输入框」，用户和开发者都无从下手。

### 修：博客园 403

博客园的写接口是 ASP.NET Core antiforgery **双要素**校验：请求头的串来自
`GET /api/xsrf` 的 `request` 字段（连 `headerName` 一起下发），配套的
`.AspNetCore.Antiforgery.*` Cookie 由同一响应下发。旧代码只拿 `XSRF-TOKEN` Cookie
去拼 `x-xsrf-token`，服务端对不上就 403 —— 于是报成「未登录或登录已过期」。
现在先要 `/api/xsrf`，取不到才退回 Cookie（并 `decodeURIComponent`）。

### 修：简书把游客 Cookie 当登录凭证

`read_mode`（阅读模式偏好）游客也有，旧代码把它列入会话 Cookie，于是未登录也显示
已登录，同步时才被 `sign_in` 拦下。现在只认 `remember_user_token` / `_m7e_session_core`，
并加一次页面实测（访客打开 `/writer` 会被 302 到 `/sign_in`）。

### 改：八方资源网 / 黄页88 改为「只打开发布页」

这两家发的不是文章，而是 B2B 供应/求购信息：黄页88 的发布页
（`fabuxinxi.huangye88.com`）第一步必须选四级分类，选完才出标题与详细说明表单；
八方的发布入口在会员中心菜单里，同样是选分类 → 填属性（价格、规格、有效期）。
以前把会员中心首页当编辑器注入，结果永远是「找不到标题输入框」。

现在 `manualOnly`：只打开发布页并说明要人工选分类，不注入内容 ——
硬把文章标题打进属性表单，只会产出一条审核不过的垃圾信息。
两家因此从「可直发」降到「仅草稿」，可直发 **14 → 12**、仅草稿 **18 → 20**。

### 验证

- core 147 例（新增 12 例：多入口候选 / 跳转重注入 / 404 文案 / 网易号等地址回归 /
  博客园双要素 / 简书 read_mode）、extension 151 例全部通过；typecheck 通过
- 真浏览器（Playwright + 打包后的注入脚本）验证三条兜底路径：选择器全不匹配时按
  `placeholder="请填写题目"` 找到标题、iframe 内的标题与正文、点「写文章」后编辑器
  才挂载的场景，三条都能填进去；404 页与空白后台页的报错文案符合预期
- 剩余风险：没有真实账号，企鹅号 / 虎嗅 / 网易号 / 界面 / 什么值得买的编辑器 DOM 仍
  未经登录态验证；这一版靠语义兜底 + 多入口 + 详细报错把它们变成「可诊断」，
  下一次失败会直接告诉我们停在哪一页

## v2.8.3 (2026-11-21)

### 移除顺企网

顺企网（`shunqi`，11467.com）整平台下线：

- 删除适配器、注册表、平台画像、标题规则、图标与文档引用，平台数 **33 → 32**
  （可直发 **14** / 仅草稿 18）
- 原因：登录体系在 `shunqi.com`、内容站在 `11467.com`，两套账号互不相干；
  会员中心 `my.11467.com` 已返回 410、`member/` 是 404，无法稳定确认「已登录」
  与「能发稿」，留着只会让用户在账号页反复看到错误的「未登录」

顺带的清理：

- 测试里原本用顺企网做「会话 Cookie 兜底」「过期 Cookie」等用例，改用八方资源网
  （同样走 ASP.NET Session，覆盖面不变）
- 「登录页与后台不同子域」的用例改为验证八方 `mw.b2b168.com` / `m.b2b168.com`
- `pnpm version:bump` 锁步到 2.8.3；core 135 例 / extension 151 例全部通过

## v2.8.2 (2026-11-21)

这一版把「登录态检测」从**猜 Cookie** 换成**看页面**，并修正三个平台的接入事实。

### 修：顺企网 / 八方资源网 登录了仍显示未登录

两个平台的共同点是**身份存在服务端 Session 里**，浏览器只留下游客也有的
`ASP.NET_SessionId`。这种 Cookie 既不能当凭证（游客也有），又确实是唯一的线索——
「按名字猜」这条路从一开始就走不通。

新增 `authProbe`：打开一个后台标签页（`active: false`），等加载完成后读最终地址与正文——

- 顺企网：登录体系在 `shunqi.com`，内容站在 `11467.com`，两个域名互不相干。
  现在把 `shunqi.com` 一并纳入 Cookie 查询（`authHosts`），并实测门户页是否出现「退出」。
- 八方资源网：会员中心是 `mw.b2b168.com/Index.aspx`（旧代码写的 `member.b2b168.com`
  是 404，入口本身就是错的）。访客会被 301 到 `Index.aspx?pg=login`，据此判定。
- 黄页88：访客访问 `my.huangye88.com` 会被 302 到 `/login.html`。

实测的工程细节：

- 用标签页而不是 `fetch`：跨站 fetch 受 SameSite 限制，`ASP.NET_SessionId` 这类没有
  SameSite 标记的 Cookie 根本不会带上，会稳定地测出「未登录」，比不测更坑。
- 「开页 → 读页 → 关页」全程占并发位（同时最多 2 个），账号页并行检查 8 个平台时
  不会弹出一堆标签页；测完立刻关闭。
- 等加载上限 8 秒（低于认证检查的 10 秒总超时），超时就退回 Cookie 判定，
  不会变成「检测超时」这种更糟的结论。

### 修：虎嗅「去登录」跳错地方

`mp.huxiu.com` 是创作者后台，未登录进去只有一片空白，根本没有登录按钮。
改为送到门户 `https://www.huxiu.com`（错误提示同步改）。

### 修：IT之家 / 快懂百科 谎报「无需登录」

- **IT之家**：官方没有网页发文编辑器，只有「App 内投稿」和「金山文档写好 → 客户端
  一键导入」两条路（指南 `img.ithome.com/app/tips/kdocs.html`）。以前标成公开投稿表单，
  用户登录了却看到「无需登录」。现在改为需要登录、能力只有 `draft`（人工投递），
  入口仍指向 `dyn.ithome.com/tougao/` 并附上导入指南。
- **快懂百科**：它没有文章形态——既没有草稿箱，也没有「发布文章」，只有
  「创建 / 编辑词条 → 提交审核」。未登录访问 `/create` 会被 302 到 `/login`，
  以前却返回「无需登录」+「连接成功」。现在改为需要登录，按实际跳转实测，
  说明里写清入口（创建页、用户中心的「我的词条」）。

### 其它

- `authHosts`：账号体系与内容站不同域名时，显式列出登录 Cookie 可能所在的域。
- `getDiagnostics()` 暴露 `authProbeUrl`，自检页能看出这个平台是靠实测还是靠 Cookie。
- 一致性测试新增守卫：`requiresAuth` 的平台必须给出 Cookie 名或实测页面，
  两者都没有就要显式登记原因（目前只有 IT之家，靠会话 Cookie 兜底）。
- core 135 例 / extension 151 例全部通过，`pnpm typecheck` 通过。

## v2.8.1 (2026-11-20)

这一版只改「平台接入信息」和「登录态检测」，不动同步链路。

### 修：明明登录了，扩展一直显示未登录

企鹅号、虎嗅、界面新闻、顺企网都报这个。原因不是 Cookie 没带，而是**判定的目标错了**：

- 登录 Cookie 常常写在门户主域或另一台主机上，创作者后台的域上根本没有。
  界面新闻登录在 `www.jiemian.com`，投稿后台在 `a.jiemian.com`；只查后台域永远是空。
- 平台的登录 Cookie 名会随版本改（企鹅号 QQ 登录写 `p_uin` / `p_skey`，微信登录写
  `wxuin` / `wxsid`，老版本才是 `uin` / `skey`），靠白名单猜永远滞后一拍。

检测改成三级，从严到宽：

1. 平台声明的登录 Cookie 名精确命中；
2. 再按站点主域查一次（登录态写在 `.example.com` 这类父域上）；
3. 兜底：站点下存在 httpOnly 会话 Cookie，且不在「统计 / 反爬 / 通用会话 ID」名单里。

第 3 级专门接「真的登录了但名字对不上」的情况。统计与风控 Cookie（`_ga`、`Hm_lvt_*`、
`__jsluid_h`、`acw_sc__v2`、`__cf_bm`、`ttwid` 等）以及 Java/.NET/PHP 的通用会话 ID
（`JSESSIONID`、`ASP.NET_SessionId`、`PHPSESSID`，游客也有）一律排除，不会把没登录
的人显示成已登录。万一真误判，发布链路会返回「需要先登录」兜底，不会静默失败。

新增 `loginUrl`：登录页与后台不同主机时单独声明，错误提示里的地址换成它能真正登录的那个
（以前提示「打开 a.jiemian.com 登录」，那儿根本没有登录入口）。

登录缓存 key 升到 `authCache:v3`，旧结论立即失效，不用等 5 分钟。

### 改：平台地址与入口

| 平台 | 改动 |
|---|---|
| **36氪** | **移除**（不在维护，避免给用户一个永远填不进去的入口） |
| 虎嗅 | 入口与登录页统一到 `https://mp.huxiu.com`；判断编辑器 tab 的匹配串收紧为域名，不再误命中含 `article` 的任意页面 |
| 界面新闻 | 「去登录」改为 `https://www.jiemian.com`（门户，有登录入口）；投稿后台改为 `https://a.jiemian.com/index.php?m=writer&a=submission`；去掉 `JSESSIONID` 这种游客也有的判定依据 |
| 顺企网 | 登录检测补会员票据 Cookie，去掉 `ASP.NET_SessionId`（游客也有）；提示里的地址固定到 `https://www.11467.com` |
| **InfoQ 中文站** | 不再谎报「无需登录」：改为需要登录，入口直达写作社区创作台 `https://xie.infoq.cn/application`，首页点「写点什么」即可新建文章 |

### 口径

平台数 **34 → 33**：可直发 15 / 仅草稿 18（另有 Markdown 压缩包是本地导出工具，不参与分层）。
README、平台分类、自检文档与 CLI 提示同步更新。

### 测试

- 新增 `page-publish-auth.test.ts`（12 例）：父域兜底、loginUrl 跨主机查询、会话 Cookie 兜底、
  统计/反爬/通用会话 ID 排除、过期 Cookie、空值 Cookie、InfoQ 不再是 public，
  以及「查主域不能把子域 Cookie 算进来」（`qq.com` 会带出 `mp.weixin.qq.com` 的 `ua_id`，
  不拦住的话没登录的机器也会显示企鹅号已登录）。
- core 125 例 / extension 151 例全部通过，`pnpm typecheck` 通过。

## v2.8.0 (2026-11-18)

### 新增：按平台规则自动适配标题（规则兜底 + AI 改写）

以前同一个标题原样丢给 34 个平台，超长的直接被拒：「豆瓣：标题太长了」「B站：标题不可为空或超过40字」
「微博：标题不符合规范」。现在同步前会按目标平台逐个适配，两层配合：

**第一层 · 规则表（确定性）** —— `core/src/adapters/platform-rules.ts`

- 每个平台声明标题硬上限、摘要上限、必填封面、是否接受书名号、以及「需要人工准备的前置条件」。
- 只写有把握的硬限制（小红书 20 字、B站 40 字、公众号标题 64 / 摘要 120、知乎与掘金等 100 字），
  拿不准的平台不写死 —— **写错的代价比不写大**。
- 超长按**标点语义截断**：优先断在句号 / 逗号 / 分号处，读起来是完整一句话；找不到标点才硬切，
  且不会把英文单词或数字切一半。断完去掉多余的标点，末尾加省略号。
- 标题为空时从正文首句取（跳过代码块、图片、链接语法）。
- 微博这类不吃书名号的平台自动去掉 `《》`。

**第二层 · AI 改写（创作层）** —— `extension/src/lib/title-strategy.ts`

- 只对「真的超长」的平台调模型，让 AI 在平台长度上限内换个说法，而不是硬切出半句话。
- prompt 里显式带上该平台的硬上限（`maxLen`）与调性描述：小红书口语化带场景、B站短平快、
  知乎要信息密度、豆瓣要文艺、头条前置结论。
- 成本与稳定性控制：单平台 8 秒超时、一次同步最多调 8 次、3 并发；AI 返回的标题**仍要过长度校验**，
  不合格就丢弃。
- **任何一步失败都退回规则截断的版本** —— 模型挂了只是标题平庸一点，绝不会导致同步失败。

**同步前就能看到**：发布设置顶部会出现琥珀色提示，例如「2 个平台的标题会被自动调整 ·
小红书 36 → 20 字（上限 20）· 截短」，并说明 AI 会在同步时接手。同步结果的每一行也会标
「标题按规则改为「…」」，不用去平台后台才知道被改了。

**为什么只做第一类问题**：你截图里的失败其实是四类 —— 长度/格式约束（能自动解）、页面结构变了
（选择器 bug，要单独修）、前置条件（语雀没知识库，只能提示）、接口与风控（平台侧变动）。
这一版解决第一类，同时把「需要人工准备什么」写进规则表备用。

### 测试

- `rule-adapt.test.ts`（15 例）：码点计数、标点断句、英文单词不切断、正文取首句、微博去书名号、
  无规则平台放行、规则表完整性与有效上限推导。
- `title-strategy.test.ts`（11 例）：合规平台一个字不动、AI 成功采用、AI 结果超长丢弃、
  AI 抛错降级、`maxLen` 透传、未配 key / 开关关闭 / 显式 `useAI: false` 都不调模型、前置条件收集。
- 真机验证：长标题 + 勾选小红书/哔哩哔哩/搜狐号 → 预览显示「小红书 36 → 20」「搜狐号 36 → 26」
  而 B站（40 字上限）不动，console 零报错。

## v2.7.0 (2026-11-18)

### 新增：「从飞书文档中提取」

同步页「待同步文章」右上角多了一个按钮，用来把飞书当成排版工具：

1. 点「从飞书文档中提取」→ 自动打开飞书云文档（已登录过的话直接进你企业的租户域）；
2. 在飞书里打开任意文档，正文与图片**自动**提取回来，落到「待同步文章」，控制台会自动切回来；
3. 之后照常同步或发布 —— 飞书里排好的标题层级、列表、引用、代码块、表格都会保留。

**为什么值得走飞书**：编辑器里的 Markdown 图文能力有限，飞书的图文排版 + 图床更强。这一版把图片也解决了：

- 飞书图片地址（`/space/api/box/stream/download/all/<token>/`）必须带你企业域的登录 Cookie 才能取，
  别的平台服务器拿不到，直接同步出去就是一堆裂图。现在提取时**在页面上下文里就地下载**，
  压到 1400px / JPEG 82% 后转成 dataURL 内联，跟编辑器里手动粘贴图片走同一条链路。
- 第一张图自动当封面（用于需要封面的平台）。
- 图片数量会显示在待同步文章卡片上（`224 字 · 1 张图`）。

**两条提取路径，互为兜底**：

- 主路：页面 HTML 里的 `clientVars` → `block_map`，结构化数据，加粗/链接/表格/颜色都能还原；
- 备路：新版飞书 SPA 不一定再内联 `clientVars`，改为扫 `[data-block-id]`。
  飞书正文是虚拟滚动（DOM 里只有视口附近的块），所以边滚边拍快照，用「容器 scrollTop + rect.top」
  算绝对位置还原顺序，滚完自动回到你原来的位置。

**捕获窗口**：点一次按钮后 30 分钟内有效，期间在飞书里打开任何文档都会被接住；
状态条上有「取消」。同一个文档只抽一次，不会因为你编辑时反复跳转而重复覆盖待同步文章。

### 改：飞书域的识别与打开

- 认 `*.feishu.cn` / `*.larksuite.com` / `*.larkoffice.com`；只对「文档类」路径提取
  （`docx` / `docs` / `doc` / `wiki` / `mindnotes`），表格、多维表格、幻灯片不做（结构对不上图文）。
- 打开哪个地址进云文档：优先复用你当前开着的租户域（`acme.feishu.cn/drive/home/`），
  没有才退回公共站（会先让你登录一次）。

### 测试

- 新增 `feishu-capture.test.ts`（15 例：域名识别、文档路径判定、租户域推断、捕获窗口、文案）
- 新增 `feishu-dom.test.ts`（11 例：块类型 → 标签映射、代码块转义、图片 src 回退、空块不产出空标签）
- 真机端到端验证（把 `acme.feishu.cn` 用 hosts 规则指到本地页面，跑完整链路）：
  捕获窗口 → 自动提取 → H1/H2 层级、列表、代码块、引用、分割线、顺序、图片内联成 dataURL、
  封面、卡片「224 字 · 1 张图」全部正确，console 零报错。

## v2.6.1 (2026-11-16)

### 改：「存为草稿」列全部 34 个平台

- 上一版草稿模式只列了「已登录」的平台（27 个），把平台当成了必须已有登录态才能选。草稿落库本来就不依赖自动发布接口，现在草稿模式列**全部 34 个平台**（立即发布仍是 9 个可直发平台），未登录的标「未登录」，选进目标会在同步前提示先登录。
- 切到「立即发布」时自动把未登录 / 只能存草稿的平台从选中里摘掉，避免带着一批注定失败的平台去点发布。
- 本地导出工具 `zip-download` 不算内容平台，与账号页 / 概览页 / 自检页统一口径，不进目标平台列表。

### 改：关于页文案

- 「官网」→「鱼骨智能官网」；版本号下的说明改为「鱼骨全媒体同步/分发AI助手」。

### 修：扩展页「错误」里那两条噪音

- **WebSocket `ws://localhost:9527` 连接失败**：没跑本地 MCP 服务的机器上，后台启动时仍会自动连，连一次失败一次，Chrome 就把它记成扩展错误。现在只有「历史上确实连上过」才在启动时自动连；从未连上过的最多试 2 次就静默停手，等你打开设置页或手动启用才重试。
- **`segmentfault auth error: 认证检查超时`**：平台未登录 / 响应慢被当成了程序故障。认证检查失败改用 warn 记录，不再污染错误面板（超时仍会正常显示为「未登录」）。

## v2.6.0 (2026-11-16)

### 新增：真正的文章编辑器（同步页「手动新建 / 编辑」）

- 正文区换成带工具栏的编辑器：加粗、斜体、删除线、行内代码、二级/三级标题、引用、无序/有序列表、链接、图片、代码块、表格、分割线，全部作用于当前选区（再点一次取消格式）。
- **图片可以直接 Ctrl+V 粘贴 / 拖进正文**：自动缩到 1400px 宽、转 JPEG 82%，再以 dataURL 内联，不依赖图床（GIF 原样保留）。凭据页有 `unlimitedStorage`，不会撑爆配额。
- Markdown / HTML 双格式，可切换；一键预览（预览走本地渲染，`<script>` 之类会被转义，`javascript:` 链接直接拦掉）。
- 正文长度、格式、粘贴提示常驻在编辑区底部。

### 新增：待同步文章会存下来

- 标题 / 摘要 / 标签 / 正文写进 `chrome.storage.local`，**刷新控制台、关掉标签页都不丢**；编辑器里 Ctrl+S 随时保存。
- 保存**不要求填全**：只有标题、只有正文、甚至没选发布方式和平台，都能先存着，之后再补。

### 改：平台选择跟着发布方式联动

- 编辑器里的目标平台按发布方式过滤：**立即发布只列声明了自动发布能力的平台**，**存为草稿列全部已登录平台**；切过去会自动摘掉不符合条件的已选项，并提示「另有 N 个平台只能存草稿」。
- 两处都给了一键「全选 / 清空」（编辑器和同步页）。
- 编辑器底部在同步页场景只有「取消 / 保存」，不再有「保存并重发」；失败处理页仍保留重发。

### 修：右键「同步助手 - 提取与编辑文章」

- 以前的实现是把文章丢给网页里注入的编辑面板，面板一刷新就没了，也存不下来 —— 表现为「点了没反应 / 闪一下」。
- 现在：**提取当前页正文 → 写入「待同步文章」→ 直接打开（或聚焦并刷新）控制台同步页**，在那里可以继续编辑、直接同步、或选择立即/定时发布。
- 提取失败（浏览器内部页、非文章页、正文没识别到）会把具体原因带到控制台顶部提示，不再静默。
- 控制台已开着时复用该标签页并 reload，避免用户看到内存里的旧文章。

### 改：关于页

- 开源地址 → **GitHub**（`https://github.com/jayibidi/UGAEO`）
- 控制台 → **API算力池**
- 问题反馈 → **官网**（`https://www.ugooto.cn`）

### 测试

- 新增 `markdown.test.ts`（28 例）：渲染各语法、XSS 转义、`javascript:` 拦截、工具栏包裹/取消/行前缀/块插入。
- 新增 `edit-article-modal.test.ts`（7 例）：平台按发布方式过滤、仅草稿提示、未登录不出现、全选入口、save/publish 两种底部按钮。
- 全量：core 98 例、extension 103 例通过；`pnpm typecheck` 通过。
- 真实 Chrome 实测：工具栏加粗/插入表格生效、预览正常、全选 5/5、存为草稿 5 个 → 立即发布 0 个（并给提示）、保存后刷新仍在、关于页三个链接正确、console 零报错。

## v2.5.4 (2026-11-16)

### 修复：zip 拉进扩展页装不上（`Could not unzip extension for install`）

- 🐞 **根因**：v2.5.3 为了让用户「解压出来就是一个文件夹」，给 zip 套了一层 `ugaeo-v<版本>/`。但 Chrome / Edge 在 `chrome://extensions` 里**拉入 zip 安装时是按扩展包解析的**——根目录找不到 `manifest.json` 就直接报 `Could not unzip extension for install`。v2.5.2 能正常拉入安装，正是因为它把 `manifest.json` 平铺在 zip 根目录。
- ✅ 分发 zip 恒为**平铺结构**（`manifest.json` 在根），拖进扩展页即可安装，不必先解压。
- ✅ `pnpm bundle` 打完包会自检 zip 根目录是否存在 `manifest.json`，缺失直接 `exit 1` 并打印原因——这类「装不上的包」不会再被打出来。
- 安装说明改成**输出到 zip 同目录**（`ugaeo-v<版本>-安装说明.html` / `.txt`），不再塞进 zip 变成扩展内的多余文件。
- `pnpm crx` 复用同一套打包逻辑（`--no-docs`），crx 与 zip 内层结构完全一致。
- 口径纠正：**拖 zip 进扩展页是可以装的**（前提：开发者模式已开启），v2.5.3 说明里「Chrome 一律禁止」不准确；被禁止的是本地 `.crx` 双击安装（360 极速、QQ 浏览器、企业策略下的 Chrome 仍认）。

## v2.5.3 (2026-11-16)

> 这一版完全按一轮真实账号的深度体检结果改的（35 个平台跑全量页面体检）。

### 修复：自检结论大面积误报

| 体检里看到的现象 | 真实原因 | 现在 |
|---|---|---|
| 头条号「标题✓ 正文✓ 发布键✓ 试填✓」却判「页面体检未通过」 | 入口步骤「继续编辑」没点到——那是恢复草稿的提示层，编辑器本来就在页面上 | 编辑器已就绪时跳过剩余入口步骤，并记为「可以跳过」，不再判失败 |
| 小红书「正文文字仅 44 字」被判空壳页 | 长文编辑器就是空的 | 编辑器已就绪时不判空壳，只标注全页字数 |
| 网易号落到 `www.163.com` 却只报「选择器过期」 | 入口页被重定向没识别 | 新增入口地址漂移检测：被踢走就报「重定向到 X，多半是未登录」，其余检查转成跳过 |
| 顶部「有问题 0」，表格里一排「页面体检未通过」 | 统计只看轻量体检 | 统计、筛选、行内等级统一走 `combineLevel`，页面体检参与计数 |
| 未登录平台每个白等 20 秒、报一堆「选择器过期」 | 登录墙后面本来就没有编辑器 | 未登录自动跳过深度体检并说明缺哪个 Cookie；需要时可「仍然探测」 |
| 企鹅号 / 什么值得买 / 八方 / IT之家「注入被拦截？」 | `executeScript` 拿到 undefined 时只能猜 | 探测函数整体 try/catch 返回错误信封；拿到 undefined 时查标签页地址 + ping 页面，区分「页面跳走了 / 禁止注入 / 整页刷新过」 |
| 界面新闻「Frame with ID 0 is showing error page」 | 浏览器错误页 | 单独识别，直接说「入口页打不开」 |

- 探测定时器改为「编辑器出现 / 页面跳走 / 超时」三选一，登录墙命中立即返回，不再空等。
- 试填验证补上逻辑：标题框是 `contenteditable` 时走 `insertText`，不再只认 input/textarea。

### 修复：两个平台在骗自己

- **IT之家 / InfoQ 改为 `manualOnly`**。实测：`www.ithome.com/tougao` 已 404，`dyn.ithome.com/tougao` 是纯说明页（0 个输入框）；InfoQ `/contribute` 也是介绍页（HTML 里 0 个 input/textarea）。以前拿通用表单选择器硬填，结果是往搜索框打标题 + 报红一片。现在只开页 + 说明要人工投递，一次注入都不发。IT之家入口同步改到 `dyn.ithome.com/tougao`。
- **黄页88 / 顺企网 / 八方**的标题兜底删掉 `input[type="text"]`——那会把标题打进站内搜索框，体检还显示「标题✓」。真找不到宁可在自检里报红。

### 修复：登录率把本地工具算成平台

- `zip-download`（Markdown 压缩包）不是平台，自检表与「登录状态 N/M」都不再计入。统计从 25/35 变成 25/34。

### 兼容性

- **构建目标锁 `chrome102`**：不锁的话 Vite 会按最新浏览器输出语法，`??=` / 静态初始化块在老内核上整包 `SyntaxError`（表现是点图标完全没反应）。
- **`manifest.minimum_chrome_version: 102`**：低于这个内核直接拒绝安装并给出明确提示，比装上一个跑不起来的扩展好。
- **`chrome.storage.session` 兜底**：该 API 是 Chrome 102 才有的，360 极速 / 旧 Chromium 上是 `undefined`，直接调会抛错。现在退回 `storage.local`。
- 实测检查：产物 CSS 无 `oklch()` / `color-mix()` / `:has()`（Tailwind 3 + autoprefixer），JS 无 `??=` / `||=` / 静态块；剩余的新 API 只有 `Array.prototype.at`（Chrome 92+，来自 jszip）与 `crypto.randomUUID`（Chrome 92+），均低于 102 门槛。
- 360 极速：内核 108+（X 版 / 13 以上）可用；MV3 + Service Worker 取决于其内核版本，装不上时扩展页会直接报错，不会静默失效。

### 安装体验（不再出现「下载文件」）

- **zip 里套一层 `ugaeo-v<版本>/`**：解压出来就是一个可以直接「加载已解压的扩展程序」的文件夹，不会散落一地。
- zip 根部带 `安装说明.txt`（BOM，记事本不乱码）与 `安装说明.html`（双击可看），写清 4 步安装、以及为什么拖 zip/crx 只会弹下载。
  （**该版把 zip 套了一层顶层目录，导致拉入安装报 `Could not unzip extension for install`，v2.5.4 已改回平铺**）
- 新增 `pnpm crx`：生成**签名 CRX3**（`ugaeo-v<版本>.crx`），自带结构 / 签名 / 内层 zip 三重自校验。给 360 极速、QQ 浏览器用（双击安装）；Chrome 官方版仍只能用解压加载。私钥 `scripts/.crx-key.pem` 已 gitignore，同机重复构建扩展 ID 稳定。

### 测试

- `diagnose-core.test.ts` 17 → 25 例：新增「编辑器就绪→入口步骤只算提示」「步骤跳过不算漏点」「重定向只报一条先登录」「注入脚本报错单条结论」「空壳页只判无编辑器」「combineLevel 合并统计」。
- `page-publish-submission.test.ts`：IT之家改为断言「不发注入 + 提示人工投递」。
- 全量：core 98 例、extension 75 例通过；`pnpm typecheck` 通过。

## v2.5.2 (2026-11-15)

### 修复：自检页整页空白（`document is not defined`）

- 🐞 **根因**：后台 `index.ts` 用 `await import('../lib/diagnostics')` 懒加载自检模块，
  Vite 把动态导入包成 `__vitePreload(...)`，这个 helper 为了预加载 CSS 会访问
  `document.head` / `querySelector`。MV3 的 service worker 没有 DOM，于是消息一进来就抛
  `document is not defined`，`platforms` 永远是空的 —— 页面看起来就是「只有一个展示界面」。
- ✅ 改成静态导入，并加了一条架构守卫测试（`background-imports.test.ts`），
  扫描 `src/background/**` 禁止出现 `await import(`，防止以后又写回去。

### 自检从「展示」变成「真验」

- 🔍 **深度体检重写**：打开入口页后依次验证
  1. 是否被重定向到登录页（URL / 可见密码框 / 登录文案三路判断）
  2. 入口步骤点不点得进去（每一步轮询 8 秒，记录是否点到、花了多久）
  3. 标题框 / 正文框是否命中（逐选择器统计「匹配数 / 可见数」，隐藏节点不算命中）
  4. 发布按钮是否存在
  5. 可选「试填验证」：真的写入一段测试文字再读回来，确认受控组件也认这次输入（不保存、不提交）
  6. 页面是否空壳（正文文字量）
- 🧾 每一项都产出 `pass / warn / fail / skip` + 一句人话结论，失败时直接指出断在哪一环：
  「入口步骤没点全（新的创作）」比「页面可能改版」有用得多。
- 🚀 新增**全量页面体检**：按顺序把所有页面驱动平台跑一遍，顶部显示「正在体检 X（3/16）」，可随时停止。
- 🔎 表格行可展开：看配置核对、逐项检查、选择器命中明细、入口步骤轨迹、最终地址。
- 📋 「复制报告」输出纯文本，逐项带 ✓ / ✖，可直接贴出来定位问题。
- 🛡️ 轻量体检给每个平台包了 try/catch —— 以前任何一个适配器抛错，整张表就空白。
- ➕ 轻量体检新增配置校验：声明 `publish_existing_draft` 却没实现方法、页面驱动缺选择器、
  标了纯人工却声明 `publish` 等。

### 修复：平台图标全都长一样

- 🐞 **根因**：`PlatformIcon` 在 icon 缺失或远程 favicon 挂掉时，统一退回扩展自己的
  `icon-48.png`。自检页当时压根没传 `icon`（只传了 name），所以整列表都是同一个图标；
  InfoQ 中文站的 `/favicon.ico` 会 302 成 HTML，八方资源网直接返回 403，也落进同一个兜底。
- ✅ **图标改为本地打包**：`scripts/fetch-platform-icons.mjs` 抓取 34 个平台的图标到
  `public/platform-icons/`，按真实字节校验格式（有的站点把 BMP 塞进 .ico，浏览器渲染不出来），
  运行时用 `chrome.runtime.getURL` 取，离线也能显示。新增 `pnpm icons` 可重抓。
- ✅ **兜底不再用扩展图标**：找不到图标时显示「平台名首字 + 固定配色的字母头像」，
  同一列也能一眼分清是哪个平台。
- 🛡️ 新测试 `platform-icons.test.ts`：每个内置平台必须有图标、文件必须存在、
  **不能两个平台共用一个文件**（否则又变成「图标全一样」）。加平台忘了抓图标会直接红。

### 测试

- `diagnose-core.test.ts`（17 例）：登录墙、入口步骤点不全、选择器 0 命中 / 只命中隐藏节点、
  发布按钮缺失只降级、试填失败、空壳页、结论与报告文案。
- `background-imports.test.ts`（2 例）：后台禁止动态 import、自检消息走静态 handler。
- `platform-icons.test.ts`（5 例）：图标映射完整、文件存在、无共用、格式合法。
- Playwright 冒烟：自检页 8 行图标全部指向 `platform-icons/` 且互不重复、图片真实加载成功；
  同步页与弹窗里 InfoQ 中文站 / 八方资源网都显示各自图标。
- Playwright 冒烟：列表渲染 → 单平台探测自动展开 → 全量体检进度与停止 → 过滤 → 复制报告，全部通过。

## v2.5.1 (2026-11-15)

### 修复：头条号 / 小红书 / 百科类平台同步失败

这一版全部改在「页面驱动发布」这一层（`core/adapters/page-publish.ts`）——
这三个平台都靠打开编辑器页填内容，失败也都出在同一处。

- ⏱️ **根因一：查元素只查一次**
  以前创建标签页后固定等 2.5 秒就注入，然后 `querySelector` 查一遍，
  查不到直接判「未找到标题输入框，页面结构可能已变化」。
  头条、小红书的编辑器要 5～10 秒才挂载完，所以必然查到空。现在改成**轮询等待**（默认 20 秒），
  失败时把「等了多久」写进提示，而不是含糊地说页面改版了。
- 🔐 **根因二：被踢到登录页却报成页面改版**
  注入前先判断当前 URL / 有没有可见密码框，命中就返回 `needs_login`，
  提示「请先登录该平台再重新同步」，不再误导用户去改选择器。
- 🧹 **根因三：兜底选择器把标题打进了搜索框**
  投稿类平台用了 `input[type="text"]` 当兜底，百科 / 知道的投稿页上还有站内搜索框，
  结果是"填成功了"其实什么都没提交。兜底选择器已删除。

### 小红书：打通「写长文」

- 发布首页有三/四种形态（上传视频、上传图文、写长文、播客），**首页根本没有标题框**，
  必须先点左侧「写长文」→「新的创作」才进编辑器。新增 `entrySteps` 配置做这两步。
- 长文不再强制图片：以前写死 `requireImages: true`，拿不到图就永远停在
  「请手动补充图片」，长文永远走不到下一步。
- 发布模式补上「一键排版 → 下一步 → 发布」的整理步骤（`prepareSteps`）。
- 上传图文 / 视频 / 播客仍未接入（缺图片素材与音视频源），账号卡片上有备注说明。

### 头条号

- 标题选择器补 `textarea.article-title` 等真实命中项，正文补 `.ProseMirror` 系列。
- 打开编辑器时如果弹「未发布草稿 / 新手引导」，会自动点「继续编辑 / 我知道了」清掉遮挡，
  **绝不点「放弃」**——那会丢掉用户自己的草稿。
- 草稿模式会点平台自己的「存草稿」，不再只是"填入编辑器"就返回。
- 发布仍是两步：预览并发布 → 弹窗里再确认。

### 快懂百科 / 百度知道：改成「纯人工」并说实话

- 这两家没有文章编辑器（百科是编辑词条、知道是问答），硬填只会写进搜索框。
  现在标成 `manualOnly`：只打开入口页 + 明确告诉用户要人工做什么，**一次注入都不发**。
- 结果从「失败」变成「草稿 + 说明」，因为它们本来就不可能自动完成。

### 顺带修掉的两个隐患

- `tabs.waitForLoad` 有竞态：监听器挂上之前页面可能已经 `complete`，那就永远等不到事件，
  只能干等到 30 秒超时。现在挂监听后会主动查一次 `tab.status`。
- 复用编辑器标签页时，新内容用「先全选再插入」覆盖，避免上一篇的内容留在前面拼成两篇。

### 自检页

- 深度体检支持入口步骤（会先点「写长文 → 新的创作」再统计选择器命中），
  否则小红书的体检结论永远是「选择器一个都没命中」。
- 纯人工平台直接跳过，并说明原因。

### 测试

新增 `page-publish-spa.test.ts`（10 例）：入口步骤、长文不强制图片、存草稿文案、
发布两步链路、`needs_login` 文案、纯人工平台不注入 / 报草稿而非失败。

## v2.5.0 (2026-11-13)

### 控制台「发布设置」重做：草稿与发布彻底分成两条路

- 🔀 两个页签不再共用同一套界面与逻辑
  - **存为草稿**：所有已登录平台 → 只写草稿箱，不发公开内容；同步完成后可勾选成功的草稿
  - **立即发布**：只列出声明 `publish` 能力的平台（仅草稿平台会被锁住并提示原因），可选「立即」或「定时」
  - 发布模式下会把不支持直发的平台自动剔除，避免点了「发布」却只是又存了一堆草稿
- ⏰ 定时发布直接在控制台选时间（`datetime-local`，最少晚于当前 1 分钟），入队后由后台 alarm 到点执行
- 📤 新增「草稿转发布」闭环：草稿同步 → 勾选成功的 → 带到发布页 → 立即或定时发布
  - 新增能力 `publish_existing_draft`，目前**知乎、掘金**已实现：对原来那篇草稿调发布接口，不新建第二篇
  - 其余平台明确标「需手动发布」并给出草稿链接，绝不静默重建造成重复内容
- 💾 带入的草稿持久化到 `pendingDraftRefs`，刷新控制台不丢；发布成功后自动从待发列表移除
- 🔧 后台新增 `PUBLISH_DRAFTS` 消息；定时任务支持 `kind: 'publish-drafts'`
- 🧪 测试：core 一致性体检 +2 条（能力声明必须与方法实现对齐）；extension 新增 `publish-flow` 11 例、两个页签渲染差异 4 例

## v2.4.2 (2026-11-13)

- 🐛 修复「InfoQ 中文站 / 快懂百科 没登录却显示已登录」
  - 根因：投稿型平台的适配器写了 `requiresAuth = false`，`checkAuth()` 直接返回 `{ isAuthenticated: true }`，
    界面就把「可用」当成了「已登录」。现在返回 `authMode: 'public'`：
    仍然可用（不会被同步流程过滤），但账号页 / 弹窗 / 重新检测提示统一显示 **无需登录**
  - 账号页顶部统计改为「X / Y 个平台可用（含 N 个无需登录）」
  - `authCache` key 升版为 `authCache:v2`，旧缓存立即失效（否则要等 5 分钟 TTL 才会显示正确文案）
- 🐛 修复 51CTO 没有内容形态标签：适配器 id 是 `51cto`，平台档案里写成了 `cto51`，查不到档案
- 🧪 新增「适配器一致性体检」（`core/adapters/__tests__/adapter-consistency.test.ts`，14 例）
  - 平台档案与适配器必须一一对应（这次就是靠它抓出 51CTO）
  - `editorUrlMatch` 必须出现在 `editorUrl` 里，否则永远找不到已开的编辑器标签页、每次都新开一个
  - 需要登录的页面驱动平台必须给出 Cookie 名，否则永远判未登录（等于平台不可用）
  - 投稿型（submission）平台不得声明 `publish`，否则标签谎报「可直发」
  - 适配器清单收敛到 core 的 `BUILT_IN_ADAPTERS`，扩展注册与测试共用同一份，避免漏测
- ✨ 控制台新增「自检」页（`#/diagnostics`）
  - 轻量体检：35 个平台一次跑完，不发网络请求，输出配置矛盾与 Cookie 命中情况
  - 深度体检：后台静默打开平台入口页（用完即关），统计标题 / 正文 / 发布按钮选择器的命中数，
    用于发现「页面改版导致填充失效」；能识别「跳转到登录页」「404 空壳页」
  - 一键复制完整报告

### 开源准备（2.4.2 同时作为首个公开版本）

- 🔓 仓库可公开构建：`.gitignore` 不再排除被 `index.ts` 静态引用的 `xiaohongshu.ts`；移除指向私有 SSH 仓库的 `.gitmodules`
- 🔗 对外地址收敛到 `packages/core/src/endpoints.ts`（AI 中转站 / 控制台 / 远程配置 / 版本检查 / 仓库地址），改域名只需改一处
- 🔢 版本号统一：`scripts/bump-version.mjs` 覆盖 7 个 JSON 与 4 处源码字面量，`pnpm version:check` 可在 CI 校验漂移
- 📦 CLI 的安装链接从上游站点改为 GitHub Releases，避免装成上游原版扩展
- 📖 README 平台表按 `capabilities` 重新生成：删除 5 个没有实现的平台，补齐 11 个已实现平台
- 🧾 新增 `NOTICE`（上游 Wechatsync / GPL-3.0 署名）、`SECURITY.md`、CI、issue 与 PR 模板；`CONTRIBUTING.md` 重写

## v2.4.1 (2026-11-12)

- 🐛 修复打开弹窗时控制台报 `[SyncStore] Failed to extract article: Could not establish connection. Receiving end does not exist.`
  - 根因：标签页里没有 content script。最常见是**扩展重载/更新后，文章页还是旧标签页**；其次是页面本身不允许注入（`chrome://`、应用商店、PDF 阅读器）
  - 新增 `lib/tab-extractor.ts` 统一入口：先按 scheme 过滤不可注入页面（不再发无效消息），再尝试 `chrome.scripting` 补注入 extractor 后重试 4 次（约 0.7s），失败才收手
  - 这类情况不再记为 `error`（会堆到扩展错误面板），降级为 `debug/warn`
  - 弹窗新增灰底提示条，区分「页面不支持提取」「页面刚刷新过，点这里刷新后重试」「页面没识别到正文」三种情况
  - 控制台「从当前标签页提取」同样复用该入口，提示从原始 chrome 报错改为可读文案
- 🛡️ extractor 增加重复注入保护（`window.__UGAEO_EXTRACTOR_ACTIVE__`），补注入不会重复挂监听、不会长出两个悬浮按钮

# Changelog

## v2.4.0 (2026-11-12)

- ✨ **新增 14 个平台**（悟空问答已停运，不接入）：
  - 可直发（10）：网易号、企鹅号、36氪、虎嗅、界面新闻、简书、什么值得买、顺企网、八方资源网、黄页88
  - 仅草稿（4）：IT之家、InfoQ 中文站、快懂百科、百度知道
- 🏷️ 全平台统一双标签：**内容形态**（图文类 / 资讯类）+ **发布能力**（可直发 / 仅草稿）
  - 分类表 `core/adapters/platform-profiles.ts` 是唯一真源，现有 21 个适配器文件零改动
  - 层级不写死，由 `capabilities` 是否含 `publish` 推导，避免「标了可直发其实只存草稿」
- 🗂️ 控制台账号页改为两层分组：**第一层 · 可直发**在前，**第二层 · 仅草稿**在后，组内按接入优先级排序；顶部显示图文类 / 资讯类数量
- 🔀 同步弹窗里已登录平台同样按「可直发优先」排序
- 🔧 页面驱动基类增强（头条号 / 小红书同时受益）：
  - 新增 `mode: 'submission'`：投稿型平台（IT之家、InfoQ、快懂百科）填不进去时不再报失败，降级为「已打开投稿页，请手动提交」
  - 发布按钮识别支持「包含匹配」，能命中「发布文章」「立即发布」这类带修饰的文案，同时排除「存草稿 / 定时 / 预览 / 取消」
  - 支持 iframe 富文本编辑器（UEditor / KindEditor），定位到 iframe 内部 body 再写入
  - `requiresAuth`：投稿页是公开表单，不再因为查不到 Cookie 就被判成「未登录」
- 🔧 登录态检测并发从 5 提到 8，35 个平台首轮检测不会明显变慢
- 🧪 core 新增 28 个用例：分类表覆盖、层级推导、分组排序、投稿模式降级、编辑器模式不假装成功

## v2.3.2 (2026-11-12)

- 🐛 修复**东方财富登录后仍显示「未登录」**：
  - Cookie 读取改为「按 URL 查（等价于创作者页面真实会带上的 Cookie）→ 按域名 → 单值接口」三级兜底，同一名字有多个 Cookie 时优先取域名最具体、路径最长、未过期的那个
  - 鉴权请求补齐创作平台前端必带的公共参数（`deviceid` / `version` / `plat=web` / `product=CFH`），缺这些参数时 `getauthorinfo` 会直接回 `Success:-1 未登录`
  - 新增主站 `UserInfo4jsonp` 兜底判定：Cookie 有效但账号未开通财富号时，不再被误判成「没登录」
  - 鉴权请求补 `Origin` / `Referer` 规则，且只回收本次新增的规则 id，避免与发布流程互踩
  - 找不到登录 Cookie 时，错误信息直接列出 `eastmoney.com` 域下实际存在的 Cookie 名（不含值），便于判断是「没登录」还是「Cookie 名变了」
- 🐛 已登录平台的备注信息不再被丢弃（如「财富号接口返回 -1；已按主站登录态判定」），直接显示在账号卡片上
- 🧪 core 新增 5 个东方财富检测用例；扩展测试配置改为串行执行，避免受限环境静默丢测试文件

## v2.3.1 (2026-11-12)

- 🐛 修复**头条号、小红书等页面驱动平台登录后仍显示「未登录」**：登录态检测把 origin（`https://mp.toutiao.com`）当成域名传给 `chrome.cookies.getAll({ domain })`，而该参数只接受纯域名，导致永远查不到 `sessionid`
- 🐛 修复**语雀登录态检测失败**：CSRF token 只认 `yuque_ctoken` 一个名字，取不到就直接判为未登录；改为 `yuque_ctoken` / `ctoken` / `_yuque_ctoken` → 页面 meta 依次兜底，接口 403 时补站点头重试
- 🐛 修复语雀账号**没有知识库时被误判为未登录**（`books` 为空属于正常已登录状态），发布时单独提示「请先创建知识库」
- 🔧 Cookie 查询统一支持「URL/origin」与「域名」两种写法（`runtime/cookie-query.ts`），按 URL 查询会带上父域 Cookie
- 🔧 控制台账号页：切回页面时自动重测未登录平台（10 秒节流），卡片直接显示失败原因（状态码/缺失 Cookie）
- 🔧 头条号、语雀、小红书的登录引导改为具体入口地址，不再只说「请先登录」

## v2.3.0 (2026-11-11)

- 🏷️ 品牌更名为 **UG·AEO | 新媒体中心**：扩展名、弹窗/控制台标题、侧栏品牌、README 同步
- 🆕 换用新图标（阴阳鱼 + G），提供 `scripts/make-icons.py` 一键生成 16/48/128
- 🔗 所有 `wechatsync.com` 跳转改为 `https://api.ugooto-ai.com/console`，GitHub 仓库链接改为 `https://api.ugooto-ai.com`
- 🔗 「GitHub」文案统一为「UGooTo」；移除「来自作者 fun」「by fun」等署名与链接
- 🔧 版本检查与远程配置改为自有域名（404 时静默跳过），移除指向原产品商店页的「去好评」

## v2.2.1 (2026-11-11)

- 🐛 修复扩展「错误」面板刷屏：`sendMessage` 打到没有 content script 的标签页时产生未捕获 Promise 拒绝
- 🔧 新增 `installRejectionGuard()`，仅忽略「接收端不存在 / 端口提前关闭 / 标签页已关闭 / 上下文失效」四类预期内错误，其余照常上报
- 🔧 新增 `sendTabMessage()` 统一封装，替换 `background` / `popup` / `content` 中的裸调用

## v2.2.0 (2026-11-11)

- 🏷️ 品牌更名为 **UGAEO**：包名 `@wechatsync/*` → `@ugaeo/*`，扩展名、CLI 命令、MCP/Skill、脚本与文档同步更新（外部官网、仓库、远程配置地址保持不变）
- 🆕 新增独立 **WEB 控制台**（`src/console`）：概览 / 同步 / 账号 / 记录 / 失败处理五个页面
- 🆕 账号登录态查验：逐平台实测 Cookie，支持单个或全部重新检测、一键去登录、自建站点连接测试与删除
- 🆕 同步失败查验：按时间窗、平台、失败类型筛选，展示原始错误与已有草稿链接
- 🆕 发布失败「返回编辑」：按 `syncId` 读取正文快照，改完标题/摘要/标签/正文后可直接重发并查看结果
- 🆕 后台新增文章快照存储（最多 10 份）与 `OPEN_CONSOLE` 消息（复用已打开的控制台标签页）
- 🔧 弹窗「同步」改为进入控制台，文章与已选平台通过 `consoleHandoff` 交接
- 🔧 定时任务 alarm 前缀改名后兼容旧的 `wechatsync_scheduled_*`，升级不丢任务
- 🔧 正文加工/改写结果采用后清空 `platformContents`，避免重发时用回旧的平台适配内容

## v2.1.0 (2026-11-10)

- 🆕 新增「自动发布」：立即发布 / 存为草稿 / 定时发布三种模式，支持按平台覆盖
- 🆕 知乎、掘金、CSDN、博客园实现真正公开发布（此前一律只建草稿）
- 🆕 知乎、掘金发布后轮询审核状态（已发布 / 审核中 / 未通过），结果里带状态标记
- 🆕 新增小红书、头条号适配器：页面驱动发布（打开创作者编辑器填内容并触发发布），失败降级为「已填入编辑器」
- 🆕 不支持自动发布的平台自动降级为草稿，并在结果中明确提示
- 🆕 接入 OpenAI 兼容中转站（默认 `https://api.ugooto-ai.com/v1`），支持拉取模型、测试连接、切换模型
- 🆕 AI 助手面板：标题优化、摘要生成、标签推荐、多平台风格改写，以及润色 / 扩写 / 精简
- 🆕 定时发布任务队列（chrome.alarms），支持查看与取消
- 🔧 摘要与标签写入支持该字段的平台（微信 digest、掘金 brief、CSDN tags、WordPress excerpt）
- 🔧 `draftOnly` 全链路贯通（popup / 编辑器 / 定时任务），CMS 支持草稿与发布
- 🔧 构建配置抽为 `createExtensionConfig(packageDir)`，根目录与 `packages/extension` 都能直接构建
- 🔧 根目录脚本不再依赖 yarn（改用 pnpm），`tsc` 编译改为 `--noEmit` 避免污染源码目录

---

## v2.0.8 (2026-03-17)

- 🆕 新增抖音图文
- 🆕 统一同步对话框和悬浮按钮
- 🆕 设置页增加 CLI 桥接服务器地址配置
- 🔧 修复 CLI 同步格式异常
- 🔧 改善 CLI/MCP 桥接重连稳定性
- 🔧 优化 UI 交互体验
- 🔧 修复多个用户反馈

---

## v2.0.7 (2026-03-10)

- 🆕 新增什么值得买、网易号平台
- 🆕 简书支持 Markdown 格式发布
- 🆕 支持飞书文档提取（仅兼容部分格式）
- 🔧 重新适配简书、一点号、搜狐号平台
- 🔧 修复头条、大鱼号等平台同步兼容性问题
- 🔧 优化UI交互体验

---

## v2.0.6 (2026-02-25)

- 🆕 新增东方财富 (由@mayaohua贡献)
- 🆕 新增悬浮同步按钮（设置中开启，默认关闭）
- 🔧 修复 WordPress / Typecho 部分图片因扩展名错误导致上传失败

---

## v2.0.3

### 🌐 新增平台

**小红书 (Xiaohongshu)**
- 支持长文笔记草稿同步
- ProseMirror JSON 格式输出（专为小红书编辑器优化）
- 图片自动上传并获取签名 URL（`x-ros-preview-url`）
- 图片尺寸自动获取（`createImageBitmap`）+ 显示优化（宽度 410px，按比例缩放）
- 同步完成后 Toast 提示（引导用户去草稿箱 → 长文笔记查看）
- 字数限制 10000 字

**X (Twitter)**
- 基础适配器

### 🔧 稳定性增强

**超时保护机制**
| 操作 | 超时时间 |
|-----|---------|
| `checkAuth` 认证检查 | 10 秒 |
| `publish` 发布操作 | 10 分钟 |
| `runtime.fetch` HTTP 请求 | 30 秒 |
| `tabs.waitForLoad` 页面加载 | 30 秒 |

- 防止 API 卡死导致 UI 无响应
- 超时后返回友好错误提示

### 🆕 内容转换系统

**新增 `packages/core/src/content/` 模块**
- 基于 unified/rehype/remark 生态
- 支持 ProseMirror JSON 输出（小红书专用）
- 平台能力配置化（`capabilities.ts`）
- 可扩展的转换管道

### 🔧 核心修复

**同步 API 恢复**
- 新增 `inject-api.js` + `content/api.ts` - 网页端 `$syncer` API 兼容层
- 支持官网/第三方网站调用扩展功能

**代码块提取**
- 修复 `textContent` → `innerText`

**平台适配器修复**
- 开源中国 - 登录状态检测
- 人人都是产品经理 - 图片上传
- Typecho

### 📝 文档
- ROADMAP 添加用户需求平台排名（基于 527 条反馈）

---

## v2.0.2

### 🌐 平台
- 新增 51CTO、慕课网、SegmentFault、开源中国 适配器

### 🔧 修复
- 新增 `Readability.js` + `reader.js` 文章提取库

---

## v2.0.1

### 🌐 平台
- 新增大鱼号适配器
- 搜狐号重新适配

### 🔧 稳定性
- 代码块格式保留（多行、语言标识）
- LaTeX 公式支持（`<script type="math/tex">` → Markdown）
- 表格格式优化（对齐标记、无表头 fallback、管道符转义）
- 错误提示优化

### 🐛 Bug 修复
- CSDN 图片上传
- CSDN 富文本编辑器冲突

---

## v2.0.0

### ✨ 全新架构
- Manifest V3 升级
- 全新 React UI
- 3 并发同步（速度 ~3x）
- 取消同步功能

### 🌐 平台支持
- 13 个平台适配：知乎、掘金、CSDN、今日头条、百家号、B站、微博、搜狐、语雀、雪球、人人PM、豆瓣、微信公众号

### 🔧 CMS 支持
- WordPress
- Typecho
- MetaWeblog 协议

### 📦 其他
- 兔小巢反馈入口
- v1.x 数据迁移
