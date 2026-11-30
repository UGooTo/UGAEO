# 归因短链服务部署指南（Cloudflare Worker）

> **架构前提（别再搞混）**
> - `api.ugooto-ai.com` → 你的 API 中转站，在 **Cloudflare**
> - `www.ugooto.cn` → 你的官网，在 **阿里云**（不走 Cloudflare，Worker 管不到它）
> - `go.ugooto-ai.com` → 本 Worker，跟网关同一个 Cloudflare 账号
>
> 状态：**已部署 v1 并验证通过**。v2 增加了「落地页白名单 / 多令牌 / 清理接口 / 统计鉴权」，
> 按下面「升级到 v2」两步做即可，不用重装。

## 升级到 v2（已部署过就看这一节）

1. Workers & Pages → `ugaeo-links` → **Edit code** → 全选删除 → 粘贴最新 `docs/attribution-worker.js` → **Deploy**
2. Settings → **Variables and Secrets**：新增 **`UG_TOKENS`**（逗号分隔，支持多令牌），值填你现在的令牌；旧的 `UG_TOKEN` 可以留着（代码兼容）
3. 保存后再 Deploy 一次

升级后的行为变化：

| 项 | v1 | v2 |
|---|---|---|
| 落地页 | 任意 URL | **只允许 `www.ugooto.cn` / `ugooto.cn`** |
| 令牌 | 单个 `UG_TOKEN` | `UG_TOKENS` 逗号分隔，可一人一码 |
| `/stats` | 公开可读 | **需要令牌** |
| 清理 | 只能进 KV 手动删 | `POST /purge` |
| 限流 | 无 | 每令牌 60 次/分钟 |

## 从零部署（没装过才看）

1. **建 Worker**：Workers & Pages → Create → Workers → 命名 → Deploy
2. **贴代码**：Edit code → 清空 → 粘贴 `docs/attribution-worker.js` → Deploy
3. **建 KV**：Storage & Databases → KV → Create，命名 `ugaeo-links-kv`
4. **绑定**：Worker → Settings → Bindings → Add → KV Namespace，**变量名必须 `LINKS`**
5. **令牌**：Settings → Variables and Secrets → Secret，名字 **`UG_TOKENS`**
6. **绑域名**：Settings → Domains & Routes → Add → Custom domain → `go.ugooto-ai.com`（橙色云朵）

## 验收（Windows）

### 写法 A：PowerShell（推荐，复制即可，不用改转义）

**关键**：JSON 用**单引号**包起来。PowerShell 的单引号是纯字面量，原样交给 curl；
用双引号 + `\"` 是 **cmd 的写法，PowerShell 不认**，会报 `body 不是合法 JSON`。

```powershell
# 1) 未登记的码：302 到官网，不是 404
curl.exe -i "https://go.ugooto-ai.com/l/abc123"

# 2) 登记
curl.exe -X POST "https://go.ugooto-ai.com/link" -H "content-type: application/json" -H "x-ugaeo-token: TOKEN" -d '{"code":"t00001","url":"https://www.ugooto.cn/","platform":"juejin"}'

# 3) 非白名单落地页：必须返回 400（安全底线）
curl.exe -X POST "https://go.ugooto-ai.com/link" -H "content-type: application/json" -H "x-ugaeo-token: TOKEN" -d '{"code":"evil01","url":"https://evil.com/x"}'

# 4) 跳转：Location 带 utm_source=juejin&utm_campaign=t00001
curl.exe -i "https://go.ugooto-ai.com/l/t00001"

# 5) 统计：v2 起必须带令牌
curl.exe "https://go.ugooto-ai.com/stats/t00001" -H "x-ugaeo-token: TOKEN"
```

> 为什么用 `curl.exe`：PowerShell 5.1 把 `curl` 当成 `Invoke-WebRequest` 的别名，
> 不认 `-X / -H / -d`，反斜杠续行也不认。`curl.exe` 才是真 curl。
> 每条命令写一行，别用 `\` 续行（PS 的续行符是反引号 `` ` ``）。

### 写法 B：PowerShell 原生（完全避开引号问题）

```powershell
$h = @{ "x-ugaeo-token" = "TOKEN" }
$b = @{ code = "t00001"; url = "https://www.ugooto.cn/"; platform = "juejin" } | ConvertTo-Json -Compress
Invoke-RestMethod -Uri "https://go.ugooto-ai.com/link" -Method Post -Headers $h -ContentType "application/json" -Body $b
```

## 清理测试数据

```powershell
curl.exe -X POST "https://go.ugooto-ai.com/purge" -H "content-type: application/json" -H "x-ugaeo-token: TOKEN" -d '{"code":"chk001"}'
```

成功返回 `{"ok":true,"purged":"chk001"}`。会同时删掉映射、点击计数与全部事件计数；
之后 `/l/chk001` 会跳官网 `?utm_source=unknown`。

> 若返回 `{"ok":false,"error":"body 不是合法 JSON"}`，就是引号写错了（PS 里用了 `\"`）。

## 排错

| 现象 | 原因 | 处理 |
|---|---|---|
| 访问 `go.ugooto-ai.com` 报 522 / 1016 | 自定义域没绑或 DNS 灰云 | 第 6 步，确认橙色云朵 |
| 报 `LINKS is not defined` | KV 绑定变量名不对 | 必须全大写 `LINKS` |
| `/link` 返回 401 | 令牌不一致 | 检查 `UG_TOKENS`，注意首尾空格 |
| `/link` 返回 400「只允许跳转到…」 | 落地页不在白名单 | 用官网域名；要加新域名改 `ALLOWED_TARGET_HOSTS` |
| `/link` 返回 429 | 触发每分钟配额 | 等一分钟；正常发布到不了这个量 |
| 返回 `body 不是合法 JSON` | PowerShell 里用了 cmd 的 `\"` 转义 | JSON 换成单引号包裹，见「写法 A」 |
| 返回 `curl: (3) URL rejected` | 命令被换行拆散，后半段被当成 URL | 写成一整行，别用 `\` 续行 |
| `/stats` 返回 401 | v2 起统计要令牌 | 请求头带 `x-ugaeo-token` |
| 点击数不涨 | KV 写入额度（免费版 1000/天） | 量大告诉我换 D1 |

## 相关文档

- `docs/落地页埋点-部署.md` — 官网（阿里云）加一行脚本
- `docs/归因服务-安全与多用户.md` — 令牌泄露、多人使用怎么办
