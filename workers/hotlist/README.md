# ugaeo-hotlist · 六平台热榜聚合 Worker

独立、无状态、无账号依赖的 Cloudflare Worker：聚合微博 / 抖音 / 知乎 / B站 / 百度 / 头条热榜，带边缘缓存与上游失败兜底。

> **产品定位**：UGAEO 开源、面向个人 / 企业 / 公司，使用人数不确定。本 Worker 可按三种形态使用：
> - **自部署者**（个人 / 团队 / 企业）：部署到自己的 Cloudflare 账号；
> - **公共实例**（项目方 / 社区）：按下方「公共实例加固」评估成本、限流与监控；
> - **普通使用者**：不部署，在扩展「设置 → 平台维护 → 热榜服务」填别人提供的地址，留空则扩展直连。
>
> 开源分发的扩展默认 `HOTLIST_WORKER_ORIGIN = ''`（不预置任何人的地址），本机设置优先于版本内置默认值。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | `{ ok, service: 'ugaeo-hotlist', platforms, kv, edgeCache, forceIntervalSec }` |
| GET | `/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=0` | `{ ok, fetchedAt, boards: { [platform]: { platform, name, items, fetchedAt, source, stale?, error? } } }` |

- 每平台按上游优先级试源（5s 超时，最多 4 源；微博 / 抖音 / 知乎主源为各自官方接口，备用为 60s v3；B 站默认顺序 app 热搜 → 60s v3 → 官方 popular → 官方 ranking），解析失败自动换下一个源。
- **B 站说明**：Cloudflare 出口访问 `api/app.bilibili.com` 会被风控 HTTP 412，60s 公共实例对 Worker 出口 403，因此默认配置下 Worker 端 `boards.bilibili` 为空（`error` 列出各源原因）；扩展检测到空平台会自动改走本机直连补位。要给 Worker 端 B 站也供数，自部署 60s 或自有代理后在 `wrangler.toml` 配置 `[vars] BILI_SOURCE_URL = "https://your-60s.example.com/v3/bili"`（返回 60s v3 数组）。
- `platforms` 只认六个平台 id 并去重；仅允许 GET / OPTIONS。
- 不读取 / 不返回任何用户数据，不记 IP 日志；CORS `*`，只做公开榜单聚合。

## 缓存与防护（面向公共实例）

| 机制 | 行为 |
|---|---|
| fresh 缓存 | Cache API 边缘缓存每平台 600 秒（`FRESH_TTL_SEC`），**不占 KV 写额度** |
| last-good | KV `hot:last:{platform}` 24 小时兜底；**每平台每小时最多写一次**（6 平台 ≤ 144 次写 / 天） |
| 强制刷新节流 | `force=1` 每平台 60 秒内只生效一次（`FORCE_MIN_INTERVAL_MS`） |
| 上游合并 | 同平台同模式并发请求合并（`inflight`），只发一次上游 |
| 降级 | 上游全失败 → 未过期边缘缓存 → KV last-good（`stale: true`）→ 空 + error（多个源时 `error` 用 ` | ` 连接每个源的失败原因） |
| 无 KV / 无 Cache API 环境 | KV 未绑定时退化为「边缘缓存 + 实时聚合」；无 Cache API 时自动改写 KV fresh |

## 部署

```bash
cd workers/hotlist
npx wrangler login                        # 或设置 CLOUDFLARE_API_TOKEN（Workers Scripts:Edit + KV:Edit）
npx wrangler kv namespace create HOT_KV   # 把返回的 id 填进 wrangler.toml，并取消 [[kv_namespaces]] 注释
npx wrangler dev --port 8788              # 可选：本地验 /health 与 /hot?platforms=...&force=1
npx wrangler deploy
```

然后在 Cloudflare 控制台给 Worker 绑定自定义域名（如 `hot.ugooto-ai.com`），或启用 `wrangler.toml` 顶层 `routes`（`custom_domain = true`）后重新 deploy（维护者实例已绑 `hot.ugooto-ai.com`，`workers.dev` 地址保留）。

验证：

```bash
curl "https://<你的地址>/health"
curl "https://<你的地址>/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1" | head -c 600
```

## 扩展侧接入（两种方式）

1. **运行时设置（所有用户适用，不需要重新打包）**：扩展控制台 → 设置 → 平台维护 → 热榜服务 → 填地址 → 测试连接 → 保存；清除本机设置即回退版本默认值。
2. **构建默认值（企业 / 官方定制分发）**：把 `packages/extension/src/lib/hotlist/config.ts` 的 `HOTLIST_WORKER_ORIGIN` 改成默认地址后重新打包。写入默认地址意味着构建方承接这些用户的流量、成本与可用性；开源官方构建保持为空。

## 规模与成本（参考）

| 规模 | 日活量级 | 估计日请求量（每人每天 5–10 次刷新） | 建议 |
|---|---|---|---|
| 个人 / 试用 | 1–10 | < 100 | 免费套餐足够 |
| 小团队 / 公司内部 | 100–1,000 | 1 千–1 万 | 免费套餐通常够；注意额度是 Cloudflare 账号级的 |
| 中型企业 / 社区 | 1,000–10,000 | 1 万–10 万 | Workers Paid（$5/月）起步 + 自定义域名 + WAF 限流 + 费用告警 |
| 全网公共实例 | > 10,000 | > 10 万 / 天 | Workers Paid 按量 + 限流 / 监控 / 告警；评估多实例与更长缓存 |

上游六平台抓取量由缓存兜住（每平台约 144 次 / 天，6 平台约 864 次 / 天），与用户数无关；只有有人触发刷新才会抓取。

## 公共实例加固清单

1. 绑自定义域名，验证后可将 `workers_dev = false` 收窄入口。
2. Cloudflare WAF → Rate limiting：对 `/hot` 按 IP 限流（约 60 次 / 分钟，按实际调整）。
3. Billing → Notifications 设置 Workers 请求、KV 读写与月度费用告警。
4. 关注 Workers Logs / Metrics 的上游失败率；上游接口变更时更新 `UPSTREAMS` 并重新 deploy。
5. 改动走评审，生产用 Deployments 回滚；不把 Worker 改成通用代理，不放开 `platforms` 白名单。

完整零基础部署教程（注册、登录、KV、验证、绑域名、排查表）：`docs/Cloudflare部署教程-热榜Worker.md`。
