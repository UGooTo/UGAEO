# Cloudflare 热榜 Worker 部署教程（零基础一步步照做）

> 目标：把仓库里已经写好的 `workers/hotlist` 部署到你的 Cloudflare 账号，让找到的六平台热点（微博 / 抖音 / 知乎 / B站 / 百度 / 头条）走同一个地址、共享 10 分钟缓存，并且在上游临时失败时还能返回 24 小时内的旧榜单。
>
> 适合谁：没用过 Cloudflare、没碰过命令行部署也能跟着做。全程约 10–20 分钟（不含注册）。
>
> 先说结论：**这一步是可选的**。不做也能用扩展里的「直连 + 本地缓存」（微博 / 抖音 / 知乎已实测可用，B站 / 百度 / 头条可能时好时坏）；做了之后六平台由 Cloudflare 的海外节点统一抓取，稳定性最好，且所有用户共用一份缓存。

---

## 0. 用一张表看懂「做与不做」

| | 不部署 Worker（现状） | 部署 Worker 之后 |
|---|---|---|
| 数据怎么来 | 扩展在你浏览器里直连各平台接口 | 扩展 → Cloudflare Worker → 六平台接口 |
| 六平台可用性 | 微博 / 抖音 / 知乎较稳；B站 / 百度 / 头条受跨域与风控影响，时好时坏 | 六平台在 Worker 端统一抓取，实测全部 15 条 |
| 缓存 | 只在你自己的浏览器（IndexedDB） | Worker 端 KV 共享缓存 10 分钟，失败回 24 小时内旧数据 |
| 需要服务器吗 | 不需要 | 不需要，Cloudflare 免费额度够个人使用 |
| 要花钱吗 | 0 | 免费套餐即可（用量小到几乎用不完） |
| 失败影响 | — | 不致命：Worker 挂了扩展会自动退回直连（熔断 5 分钟） |

Worker 端做了什么（供你心里有数）：

- 只有两个接口：`GET /health`（健康检查）与 `GET /hot?platforms=...`（聚合六平台榜单）。
- **不读取、不返回任何用户数据**，不记 IP 日志，没有登录、没有数据库表，只读写一个 KV 缓存。
- 代码就在仓库 `workers/hotlist/`，你随时可以改。

---

## 1. 开始前准备

| 准备项 | 说明 |
|---|---|
| 一个 Cloudflare 账号 | 邮箱 + 密码即可，免费注册，不需要绑卡 |
| 本机 Node.js | 项目已经在用，不需要新装；确认方法：终端里输入 `node -v` 能看到版本号 |
| 本仓库代码 | 路径 `C:\Users\jayib\Documents\Wechat`（下文都以这个路径为例） |
| 终端 | 按 `Win + R`，输入 `cmd` 回车；或使用 Git Bash（下文命令两种都能用，路径不同处会分别写出） |
| 你的域名（可选） | 只有想把 `hot.ugooto-ai.com` 绑上去才需要。**不绑也能用**，Cloudflare 会直接给你一个 `https://ugaeo-hotlist.xxx.workers.dev` 地址 |

> 如果你之前运行过 `npx` 下载 wrangler，第一次会多等几十秒下载依赖，属正常现象。

---

## 2. 第一步：注册 / 登录 Cloudflare

1. 浏览器打开 <https://dash.cloudflare.com/sign-up>。
2. 填邮箱和密码 → 点 **Create Account**。
3. 打开邮箱收验证邮件，点邮件里的 **Verify Email**。
4. 回到 <https://dash.cloudflare.com> 登录。
5. 首次进入会问你要不要添加域名（Add a domain），**先跳过**（点页面底部或左侧的 Workers & Pages 也行）。绑定自有域名放到第 9 步。

到这一步你只需要记住：Cloudflare 控制台左侧菜单里有 **Workers & Pages**（中文界面可能叫「Workers 和 Pages」），后面检查与绑定域名都在这里。

---

## 3. 第二步：在本机登录 Wrangler

Wrangler 是 Cloudflare 官方的命令行工具，负责把 `workers/hotlist` 的代码上传到你的账号，不需要额外全局安装。

打开终端，进入 Worker 目录：

**Git Bash：**

```bash
cd /c/Users/jayib/Documents/Wechat/workers/hotlist
```

**命令提示符 / PowerShell：**

```bat
cd C:\Users\jayib\Documents\Wechat\workers\hotlist
```

然后执行登录：

```bash
npx wrangler login
```

接下来会发生什么：

1. 终端会显示一行提示，并自动打开你的默认浏览器（如果没有自动打开，把终端里打印的那条 `https://dash.cloudflare.com/oauth2/...` 链接复制到浏览器）。
2. 浏览器里会出现 Cloudflare 的授权页，问「Allow Wrangler to ...」→ 点 **Allow**（允许）。
3. 浏览器显示成功提示 → 回到终端，看到 `Successfully logged in.` 之类的字样即可。

验证登录状态：

```bash
npx wrangler whoami
```

能看到你的邮箱和 Account ID 就说明登录成功。

### 如果浏览器授权走不通（备用方案：API Token）

如果电脑打不开浏览器授权页、公司网络拦截，或者更喜欢 Token 方式：

1. 打开 Cloudflare 控制台 → 右上角头像 → **My Profile**（我的个人资料）→ **API Tokens** → **Create Token**。
2. 找到模板 **Edit Cloudflare Workers** → 点 **Use template** → 直接 **Continue to summary** → **Create Token**。
3. 页面只会显示一次 Token，点 **Copy** 并保存好（不要发到群里或写进代码仓库）。
4. 回到终端，把 Token 设成环境变量后再部署：

   **Git Bash：**

   ```bash
   export CLOUDFLARE_API_TOKEN="这里粘贴你的Token"
   ```

   **PowerShell：**

   ```powershell
   $env:CLOUDFLARE_API_TOKEN = "这里粘贴你的Token"
   ```

   **命令提示符：**

   ```bat
   set CLOUDFLARE_API_TOKEN=这里粘贴你的Token
   ```

   > 环境变量只在当前这个终端窗口生效，关掉窗口就失效。不要把它写进 `wrangler.toml` 或任何仓库文件。

---

## 4. 第三步：创建 KV 缓存并填进配置

KV 是 Cloudflare 提供的轻量键值存储，这里只用来放六平台榜单缓存（10 分钟新鲜 + 24 小时兜底）。

在 `workers/hotlist` 目录下执行：

```bash
npx wrangler kv namespace create HOT_KV
```

成功后会打印一段类似下面的内容（ID 每个人不同）：

```
🌀 Creating namespace with title "ugaeo-hotlist-HOT_KV"
✨ Success!
To access your new KV Namespace in your Worker, add the following to your configuration file in your kv_namespaces array:
[[kv_namespaces]]
binding = "HOT_KV"
id = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
```

打开 `workers/hotlist/wrangler.toml`（记事本 / VS Code 都行），当前文件长这样：

```toml
name = "ugaeo-hotlist"
main = "src/index.ts"
compatibility_date = "2026-12-01"
workers_dev = true

# KV 缓存（可选）：wrangler kv namespace create HOT_KV 后把返回的 id 填进来并取消注释
# 未绑定 KV 也能工作（实时聚合、不缓存）
# [[kv_namespaces]]
# binding = "HOT_KV"
# id = "<kv namespace id>"
```

把 KV 相关三行前面的 `#` 去掉，并把 `id` 换成刚才输出的那串：

```toml
[[kv_namespaces]]
binding = "HOT_KV"
id = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
```

保存文件即可。

> 说明：
> - `binding = "HOT_KV"` 必须原样保留（Worker 代码按这个名字找缓存）。
> - 不绑 KV 也能部署和运行，只是每次请求都实时抓上游，既慢又容易被平台限流；建议绑定。
> - `workers_dev = true` 保留，它决定部署后是否给你 xxx.workers.dev 地址。

---

## 5. 第四步：本机先试跑（可选，但强烈建议）

先在本地验证一遍，确认代码、KV、上游抓取都正常再上传：

```bash
npx wrangler dev
```

终端会显示本地地址，通常是 `http://127.0.0.1:8787`。保持这个窗口不要关，另外用浏览器访问：

1. 健康检查：<http://127.0.0.1:8787/health>
   应返回类似：

   ```json
   {"ok":true,"service":"ugaeo-hotlist","platforms":["weibo","douyin","zhihu","bilibili","baidu","toutiao"],"kv":true}
   ```

2. 六平台榜单：<http://127.0.0.1:8787/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1>

   应该是一段很长的 JSON，其中：

   - `boards.weibo.items`、`boards.douyin.items`、`boards.zhihu.items`、`boards.bilibili.items`、`boards.baidu.items`、`boards.toutiao.items` 各有 **15 条左右**；
   - 每条的 `title` 是热榜标题，`rank` 是排名；
   - 正常时 `stale` 为 `false`；第一次启动本地 KV 是空的，稍等几秒能出结果。

验证完在终端按 `Ctrl + C` 停止本地服务。

> 如果某个平台 `items` 为空，看该平台返回里的 `error` 字段；大多数是上游临时超时，重新刷新一次（或稍等 1 分钟）即可。也可先继续部署，Worker 端有多源回退。

---

## 6. 第五步：正式部署

确认还在 `workers/hotlist` 目录，执行：

```bash
npx wrangler deploy
```

终端会先打包、上传，最后一屏类似：

```
Total Upload: xx KiB / gzip: xx KiB
Uploaded ugaeo-hotlist (x.x sec)
Deployed ugaeo-hotlist triggers
  https://ugaeo-hotlist.你的子域.workers.dev
Current Version ID: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

**把 `https://ugaeo-hotlist.你的子域.workers.dev` 这一行记下来**，这就是你的 Worker 地址（下文叫它 `WORKER_URL`）。

常见提示处理：

- 第一次部署如果问是否创建 Worker / 选择账号，按提示确认（有多个账号时选你刚注册的那个）。
- 提示 telemetry（是否发送使用数据）时随意选，不影响使用。
- 部署失败先看终端最后几行红字，对照第 11 节「常见问题」。

---

## 7. 第六步：验证六平台是否全通

把上一步的地址分别加上 `/health` 和 `/hot?...` 在浏览器打开：

```
WORKER_URL/health
WORKER_URL/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1
```

期望看到：

- `/health` 返回 `"ok":true`，`"kv":true`（说明 KV 绑定成功）；
- `/hot?...` 里六个平台的 `items` 都有内容，`source` 分别类似 `weibo-ajax`、`douyin-web`、`zhihu-api`、`bilibili-search`、`baidu-board`、`toutiao-hot`。

也可以打开 Cloudflare 控制台 → **Workers & Pages** → 点 `ugaeo-hotlist` → **Logs**（实时日志），能看到刚才的请求记录。或者在终端执行 `npx wrangler tail` 实时看日志（按 `Ctrl + C` 退出）。

> 如果 `WORKER_URL` 打不开：先确认 `wrangler.toml` 里有 `workers_dev = true` 且部署输出的地址没错；某些网络环境对 `.workers.dev` 访问不稳定，直接做第 8 步绑自定义域名即可。

---

## 8. 第七步：把地址接入扩展

Worker 部署好之后，扩展默认还是走直连。只需要改一个常量，有两种做法：

**做法 A：你把地址发给我**（最省事）

在对话里发一句「Worker 已部署，地址是 https://...」，我来改常量、跑测试并重新打包。

**做法 B：自己改**

1. 打开 `packages/extension/src/lib/hotlist/config.ts`，把这一行：

   ```ts
   export const HOTLIST_WORKER_ORIGIN = ''
   ```

   改成（把地址换成你的 `WORKER_URL`，**结尾不要加斜杠**）：

   ```ts
   export const HOTLIST_WORKER_ORIGIN = 'https://ugaeo-hotlist.你的子域.workers.dev'
   ```

2. 在仓库根目录重新构建打包：

   ```bash
   cd /c/Users/jayib/Documents/Wechat
   PATH="/c/tmp/bin:$PATH" pnpm typecheck
   PATH="/c/tmp/bin:$PATH" pnpm test
   PATH="/c/tmp/bin:$PATH" pnpm bundle
   node scripts/make-crx.mjs
   ```

   （Windows 命令提示符没有 `PATH="/c/tmp/bin:$PATH"` 这个写法，用 Git Bash 或直接在 PowerShell 里执行 `pnpm bundle`、`node scripts/make-crx.mjs` 即可。）

3. 在 Chrome 扩展页重新加载解压目录（或重新安装新 zip），打开控制台 → 总控台 / 创作 → 找选题 → 点一次刷新，能看到六平台数据即可。

怎么确认真的走了 Worker：在 Cloudflare 控制台 `ugaeo-hotlist` 的 Metrics / Logs 里能看到请求数增加；`/hot` 响应头/返回体里 `source` 来源正常；同一用户 10 分钟内重复刷新会明显变快。

---

## 9. 可选：绑定自定义域名 `hot.ugooto-ai.com`

`.workers.dev` 地址够用；但如果你希望地址稳定、好记，并且国内访问更稳，可以绑自有域名。

### 情况一：`ugooto-ai.com` 已经托管在 Cloudflare（推荐）

查询方式：Cloudflare 控制台首页 → 左侧 **Websites**（网站）里能看到 `ugooto-ai.com`，就是已托管。

绑定步骤：

1. 控制台 → **Workers & Pages** → 点 `ugaeo-hotlist`。
2. 切到 **Settings**（设置）→ 找到 **Domains & Routes**（域和路由）。
3. 点 **Add**（添加）→ 选 **Custom Domain**（自定义域）。
4. 输入 `hot.ugooto-ai.com` → 点确认/添加。
5. 等 1–2 分钟，Cloudflare 会自动加一条 DNS 记录并签证书，状态变为 Active。

或者用命令行（把 `workers/hotlist/wrangler.toml` 里这四行的 `#` 去掉）：

```toml
routes = [
  { pattern = "hot.ugooto-ai.com", custom_domain = true }
]
```

保存后重新执行一次 `npx wrangler deploy`。

验证：

```
https://hot.ugooto-ai.com/health
https://hot.ugooto-ai.com/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1
```

### 情况二：`ugooto-ai.com` 不在 Cloudflare 托管

需要先把域名的 DNS 托管迁到 Cloudflare：Cloudflare 控制台 → **Add a domain** → 输入 `ugooto-ai.com` → 按提示到域名注册商把两条 Nameserver 改成 Cloudflare 给的两条 → 等生效（几分钟到几小时）。迁移完成后按「情况一」绑定。

> 不想折腾 DNS 就不用绑，继续用 `xxx.workers.dev` 地址，功能完全一样。

绑好自定义域名后，回到第 8 步把 `HOTLIST_WORKER_ORIGIN` 改成 `https://hot.ugooto-ai.com`。

---

## 10. 日常维护

- **改代码后重新上线**：在 `workers/hotlist` 目录执行 `npx wrangler deploy`（不需要重新建 KV、不需要重新登录，除非登录过期）。
- **看实时日志**：`npx wrangler tail`，或控制台 → Workers & Pages → ugaeo-hotlist → Logs。
- **查看用量**：控制台 → Workers & Pages → ugaeo-hotlist → Metrics；KV 用量在 **Storage & Databases → KV**。
- **修改缓存时长**：在 `workers/hotlist/src/index.ts` 顶部的 `FRESH_TTL_SEC = 600`（新鲜 10 分钟）与 `LAST_TTL_SEC = 86400`（兜底 24 小时），改完重新 deploy。
- **回滚**：控制台 → ugaeo-hotlist → Deployments（部署记录）→ 选之前的版本 → Rollback。
- **删除**：不再使用时，控制台 → Workers & Pages → ugaeo-hotlist → Settings → Delete；KV 在 Storage & Databases → KV 里删除 `ugaeo-hotlist-HOT_KV`。删除后把 `HOTLIST_WORKER_ORIGIN` 改回空字符串并重新打包即可。

---

## 11. 常见问题排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `npx wrangler login` 浏览器没反应 / 超时 | 默认浏览器被拦截或网络限制 | 复制终端打印的 `https://dash.cloudflare.com/oauth2/...` 链接手动打开；或改用第 3 步的 API Token 方式 |
| `wrangler` 提示未登录 / `Not logged in` | 没完成授权，或换了新终端窗口（Token 环境变量失效） | 重新 `npx wrangler login`，或重新设置 `CLOUDFLARE_API_TOKEN` |
| `kv namespace create` 报无权限 | Token 缺少 KV 权限 | Token 模板用 **Edit Cloudflare Workers**，或用浏览器登录方式 |
| 部署报 `Authentication error` / `10000` | Token 过期或权限不足 | 重新创建 Token，确认权限含 Workers Scripts:Edit 与 Workers KV Storage:Edit |
| 打开 `WORKER_URL/health` 返回 404 或打不开 | 地址抄错；或网络对 `workers.dev` 不稳 | 以 `wrangler deploy` 输出为准；换网络/手机热点试；或绑自定义域名（第 9 步） |
| `/health` 返回 `"kv":false` | `wrangler.toml` 的 KV 绑定没生效 | 检查 `[[kv_namespaces]]` 三行是否取消了注释、`binding` 是否为 `HOT_KV`、`id` 是否正确，然后重新 deploy |
| 某个平台 `items` 为空，带 `error` 字段 | 上游临时超时 / 风控 / 接口变动 | 稍等再刷新；Worker 会自动回退到备用源或 24h 内旧缓存（`stale:true`）。长期为空则看 `workers/hotlist/src/index.ts` 的该平台源是否需要更新 |
| 首次部署后访问较慢 | 缓存是冷的，每次都在抓六个平台 | 10 分钟内的第二次请求走缓存会明显变快；`force=1` 会强制刷新 |
| KV 提示写入超限 | 免费 KV 每天写 1000 次；团队高频刷新可能触顶 | 个人使用几乎不会遇到；触顶时 Worker 仍能工作（只是不写缓存）。升级 Workers 付费计划（$5/月）可解除 |
| 改完 `HOTLIST_WORKER_ORIGIN` 没效果 | 改完没重新打包 / 没重新加载扩展 | 重新 `pnpm bundle` 并重新加载扩展；确认地址没有写错或带结尾斜杠 |

---

## 12. 花费、额度与安全

- **花费**：Workers 免费套餐每天 10 万次请求；KV 免费每天 10 万次读、1000 次写、1GB 存储。我们这个 Worker 只有你打开「找选题 / 总控台」时才产生请求，且 10 分钟内走缓存，个人/小团队远远用不完，正常情况 **0 元**。
- **安全**：
  - 仓库里没有保存任何 Cloudflare 账号、Token 或密码；`wrangler login` 的凭据保存在你本机用户目录，不在项目里。
  - 不要把 `CLOUDFLARE_API_TOKEN` 写进 `wrangler.toml`、`.env` 或聊天记录；用完可以到控制台撤销该 Token。
  - Worker 只暴露两个只读 GET 接口，不接收任何用户输入以外的参数（只有 `platforms` 白名单与 `force`），不返回用户数据。
- **扩展侧兜底**：即使 Worker 被限流、被删或网络不通，扩展的 `HotService` 会自动熔断 5 分钟并退回「直连六平台 + 本机缓存」，不会出现白屏或报错卡住。

---

## 13. 一页命令速查（已登录之后）

```bash
cd /c/Users/jayib/Documents/Wechat/workers/hotlist
npx wrangler dev --port 8788          # 本地试跑（可选）
npx wrangler deploy                   # 部署 / 更新
npx wrangler tail                     # 看实时日志
npx wrangler kv namespace list        # 查看已有的 KV
```

部署完成后告诉我一声（或直接把 `workers.dev` 地址发我），我来把 `HOTLIST_WORKER_ORIGIN` 填好并重新打包，你重装扩展就能用上「Worker 优先」的三层热榜。
