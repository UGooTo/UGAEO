# ugaeo-hotlist · 六平台热榜聚合 Worker

独立、无状态、无账号依赖的 Cloudflare Worker：聚合微博 / 抖音 / 知乎 / B站 / 百度 / 头条热榜，KV 缓存 10 分钟（last-good 24 小时），扩展的 `HotService` 在 `HOTLIST_WORKER_ORIGIN` 配置后优先走它。

## 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/health` | `{ ok, service: 'ugaeo-hotlist', platforms, kv }` |
| GET | `/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=0` | `{ ok, fetchedAt, boards: { [platform]: { platform, name, items, fetchedAt, source, stale?, error? } } }` |

- 每平台按上游优先级试源（5s 超时，最多 2 源：微博/抖音/知乎各有 60s 备用源）；解析失败自动换下一个源。
- 绑定 KV `HOT_KV` 时：`hot:fresh:{platform}` TTL 600s、`hot:last:{platform}` TTL 86400s；上游失败回 last-good 并标 `stale: true`。
- 不读取 / 不返回任何用户数据，不记 IP 日志；CORS `*`，只支持 GET。

## 部署（需要 Cloudflare 账号权限）

```bash
cd workers/hotlist
npx wrangler login                 # 或设置环境变量 CLOUDFLARE_API_TOKEN（Workers Scripts:Edit + KV:Edit）
npx wrangler kv namespace create HOT_KV   # 把返回的 id 填进 wrangler.toml，并取消 [[kv_namespaces]] 注释
npx wrangler deploy
```

然后在 Cloudflare 控制台给 Worker 绑定自定义域名 `hot.ugooto-ai.com`（或取消 `wrangler.toml` 里 routes 注释后重新 deploy）。

验证：

```bash
curl "https://hot.ugooto-ai.com/health"
curl "https://hot.ugooto-ai.com/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1" | head -c 600
```

## 扩展侧开关

部署完成后把 `packages/extension/src/lib/hotlist/config.ts` 里的 `HOTLIST_WORKER_ORIGIN` 改成 `https://hot.ugooto-ai.com` 并重新打包；留空则走扩展直连 + 本地缓存（三层中的后两层）。
