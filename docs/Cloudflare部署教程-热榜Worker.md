# Cloudflare 热榜 Worker 部署教程（开源多租户版：个人 / 企业 / 公司）

> 目标：把仓库里写好的 `workers/hotlist` 部署到你自己的 Cloudflare 账号，让六平台热点（微博 / 抖音 / 知乎 / B站 / 百度 / 头条）走一个统一地址，带边缘缓存与上游失败兜底。
>
> 适用对象：想把热榜 Worker 部署到自己账号的任何人——个人、小团队、企业 / 公司的 IT，或者社区公共实例的维护者。全程约 10–20 分钟（不含注册）。
>
> **读之前先看定位**：UGAEO 是开源工具，面向个人、企业、公司，开源后使用人数不确定。这份教程**不假设「只有你一个人用」**，也不承诺「免费额度永远够」：先在 §0 选你的模式，部署后按 §10 的规模清单决定是否加限流、域名与付费计划。
>
> 已部署示例：项目维护者实例 `https://hot.ugooto-ai.com`（2027-01-01 绑定自定义域，`workers.dev` 地址仍保留），扩展「设置 → 平台维护 → 热榜服务」填它并测试连接即可体验；自己部署请把下面步骤里的地址换成你自己的。

---

## 0. 先选模式：三种角色，三种做法

### 0.1 谁需要部署？

| 角色 | 典型用户 | 要做的事 | 费用预期 | 看哪几节 |
|---|---|---|---|---|
| **A 普通使用者** | 安装扩展写内容 / 做运营的人 | 不用部署。默认「本机直连 + 本地缓存」；如果团队或社区给了热榜服务地址，到「设置 → 平台维护 → 热榜服务」填上即可 | 无需付费（没有自建服务） | 直接看 §8.1 |
| **B 自部署者** | 个人、小团队、公司内部 | 按 §2–§8 部署到自己的 Cloudflare 账号，地址自己用或给团队成员 / 同事 | 试用与小规模可落在免费套餐内；规模化按 §0.3 评估付费 | §1–§8 |
| **C 公共实例维护者** | 项目方、社区维护者、准备给全网用户提供默认地址的团队 | 同 B，并完整执行 §10 的公共实例加固（限流、监控、成本告警、域名与回滚） | 从 Workers Paid（$5/月）起步评估，按量计费 | 全部 |

三条必须守住的原则：

1. **开源分发的扩展不预置任何人的 Worker 地址**：`packages/extension/src/lib/hotlist/config.ts` 里 `HOTLIST_WORKER_ORIGIN = ''`，不会把全网流量导到某一个账号。
2. **用户本机填写的地址永远优先**：设置页填了就走 Worker；清除后回退「版本内置默认值」；开源版默认值为空，即回退本机直连。
3. **公共实例「谁部署、谁承担」**：没有必须依赖的唯一官方实例。某个实例不可用，用户清除地址或扩展自动熔断 5 分钟后仍可回直连；企业可以自建内部实例，个人也可以只走直连。

### 0.2 做与不做对比

| | 不部署 Worker | 部署 Worker 后 |
|---|---|---|
| 数据怎么来 | 扩展在你浏览器里直连六平台接口 | 扩展 → Worker → 六平台接口 |
| 六平台可用性 | 微博 / 抖音 / 知乎较稳；B站 / 百度 / 头条受跨域与风控影响，时好时坏 | Worker 端 5 个平台稳定（微博 / 抖音 / 知乎 / 百度 / 头条，线上实测各 15 条）；**B 站因 Cloudflare 出口 IP 被 B 站风控（HTTP 412）返回空，扩展自动在本机直连补位**；如需 Worker 端 B 站也通，见 §7.1 的 `BILI_SOURCE_URL` |
| 缓存范围 | 只在你自己的浏览器（IndexedDB） | Worker 端边缘缓存 10 分钟 + KV last-good 24 小时（**只有指向同一个 Worker 地址的人才共享这份缓存**） |
| 需要服务器吗 | 不需要 | 不需要（Cloudflare 边缘运行） |
| 扩展怎么接 | 默认就是 | 设置页填地址（运行时生效，不需要重新打包）；或企业定制构建内置默认地址 |
| 失败影响 | — | 不致命：Worker 挂了，扩展熔断 5 分钟后自动回直连 |

### 0.3 成本与容量：按规模看，别按「一个人」估算

先记住 Cloudflare 的额度是**账号级**的：同一个 Cloudflare 账号下所有 Worker、KV 共享额度。

| 资源 | 免费套餐 | 付费起步 | 说明 |
|---|---|---|---|
| Workers 请求 | 10 万次 / 天 | Workers Paid $5/月，含 1000 万次 / 月，超出按量（约 $0.30 / 百万次） | 每打开 / 刷新一次「找选题」或「总控台热点」约 1 次 `/hot` 请求；扩展本地缓存 10 分钟内命中时不请求 Worker |
| KV | 10 万读 / 天、1000 写 / 天、1GB | KV 付费（$5/月起） | 本 Worker 已把写入降到**每平台每小时最多 1 次**（只存 last-good）：6 平台 ≤ 144 次写 / 天 |
| 边缘缓存（Cache API） | 不额外计费（占用 Workers 请求） | 同左 | 榜单新鲜缓存（10 分钟）走 Cache API，**不占 KV 写额度** |
| 上游六平台抓取 | — | — | 抓取由 Worker 缓存兜住：每个平台约 144 次 / 天，6 平台约 864 次 / 天，**与用户数无关**（只取决于是否有人触发刷新）；上游为公开热榜接口，非官方开放 API，别把抓取间隔调得太激进 |

按使用人数的参考档位（假设每人每天 5–10 次刷新「找选题 / 总控台」，且扩展本地缓存能吃掉一部分请求）：

| 规模 | 日活量级 | 估计日请求量 | 建议方案 |
|---|---|---|---|
| 个人 / 试用 | 1–10 人 | < 100 次 | 免费套餐足够 |
| 小团队 / 公司内部（< 100 人） | 100–1,000 人 | 1 千–1 万次 | 免费套餐通常够；确认同账号没有其它高流量服务共享额度 |
| 中型企业 / 社区 | 1,000–10,000 人 | 1 万–10 万次 | 建议 Workers Paid（$5/月）起步，绑自定义域名 + WAF 限流 + 费用告警 |
| 全网公共实例 | > 10,000 人 | > 10 万次 / 天 | Workers Paid 按量 + 限流 / 监控 / 告警；评估多实例或更长的边缘缓存 |

> 公共实例不要拿「免费额度」当容量规划依据；先按上表估算，再在 Cloudflare 控制台的 Billing → Notifications 里设好用量与费用告警。

Worker 的工作方式（部署前先有数）：

- 只有两个接口：`GET /health`（健康检查）与 `GET /hot?platforms=...`（聚合榜单）。
- **不读取、不返回任何用户数据**，不记 IP 日志，没有登录、没有数据库表；只读写缓存。
- 防护已内置：`force=1` 每平台 60 秒内只生效一次；`platforms` 只认六个平台 id；只允许 GET / OPTIONS；无用户输入拼进上游地址。
- 代码就在仓库 `workers/hotlist/`，可自行改缓存时长、源顺序、超时常量后重新部署。

---

## 1. 开始前准备

| 准备项 | 说明 |
|---|---|
| 一个 Cloudflare 账号 | 邮箱 + 密码即可注册。**企业部署建议用公司账号 / 团队邮箱与共享账单**，避免个人离职后服务失联 |
| 本机 Node.js | 项目已经在用，不需要新装；确认方法：终端输入 `node -v` 能看到版本号 |
| 本仓库代码 | 下文以 `C:\Users\jayib\Documents\Wechat` 为例 |
| 终端 | `Win + R` 输入 `cmd` 回车即可；或用 Git Bash（路径写法不同处会分别注明） |
| 域名（可选） | 只有想绑 `hot.ugooto-ai.com` 或公司子域名才需要；不绑也能用 Cloudflare 给的 `https://ugaeo-hotlist.xxx.workers.dev` 地址 |

---

## 2. 第一步：注册 / 登录 Cloudflare

1. 浏览器打开 <https://dash.cloudflare.com/sign-up>，填邮箱和密码，点 **Create Account**。
2. 打开邮箱点验证邮件里的 **Verify Email**。
3. 回到 <https://dash.cloudflare.com> 登录。首次进入会提示添加域名，**先跳过**；绑定自有域名放到 §9。
4. 企业用户：在账号右上角可切到公司账号 / 邀请同事为成员；不要共用个人密码，给运维同事分配最小权限（Workers Scripts:Edit、KV:Edit 即可部署）。

控制台左侧的 **Workers & Pages**（Workers 和 Pages）是后面检查与绑定域名的主入口。

---

## 3. 第二步：在本机登录 Wrangler

Wrangler 是 Cloudflare 官方命令行工具，负责把 `workers/hotlist` 上传到你的账号，不需要全局安装。

**Git Bash：**

```bash
cd /c/Users/jayib/Documents/Wechat/workers/hotlist
```

**命令提示符 / PowerShell：**

```bat
cd C:\Users\jayib\Documents\Wechat\workers\hotlist
```

然后登录：

```bash
npx wrangler login
```

1. 终端会打印一行提示并打开默认浏览器；没自动打开就把终端里 `https://dash.cloudflare.com/oauth2/...` 链接复制到浏览器。
2. 浏览器授权页点 **Allow**。
3. 回到终端看到 `Successfully logged in.` 即成功。验证：

```bash
npx wrangler whoami
```

能看到邮箱与 Account ID 即登录成功。若账号同时属于多个 Cloudflare 账号（个人 + 公司），部署前确认选的是正确账号（`wrangler whoami` 会列出；企业场景先选再部署）。

### 浏览器授权走不通（备用：API Token）

1. Cloudflare 控制台 → 右上角头像 → **My Profile** → **API Tokens** → **Create Token**。
2. 模板 **Edit Cloudflare Workers** → **Use template** → **Continue to summary** → **Create Token**。
3. 复制 Token（只显示一次，妥善保存；不要发到群里或写进仓库）。
4. 在终端设置环境变量后再部署：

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

   > 环境变量只在当前终端窗口有效。不要写进 `wrangler.toml`、`.env` 或任何仓库文件。企业场景建议用专用 Token 并设定到期时间，离职 / 交接时直接撤销。

---

## 4. 第三步：创建 KV 并填进配置

KV 在这里只做一件事：存 24 小时内的「上次成功榜单」（last-good），在上游全部失败时兜底；**榜单新鲜缓存（10 分钟）走 Cache API，不占 KV 写入**。未绑定 KV 也能部署运行（退化为边缘缓存 + 实时聚合），但建议绑定。

在 `workers/hotlist` 目录执行：

```bash
npx wrangler kv namespace create HOT_KV
```

成功后会打印（ID 每个人不同）：

```
🌀 Creating namespace with title "ugaeo-hotlist-HOT_KV"
✨ Success!
To access your new KV Namespace in your Worker, add the following to your configuration file in your kv_namespaces array:
[[kv_namespaces]]
binding = "HOT_KV"
id = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
```

打开 `workers/hotlist/wrangler.toml`，把 KV 三行前面的 `#` 去掉并填入 id：

```toml
[[kv_namespaces]]
binding = "HOT_KV"
id = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6"
```

保存即可。说明：

- `binding = "HOT_KV"` 必须原样保留（Worker 代码按这个名字找 KV）。
- `workers_dev = true` 保留，它决定部署后是否给你 `xxx.workers.dev` 地址；公共实例绑好自定义域名后可以改为 `false` 收窄入口（见 §10.2）。
- KV 每天写入量：本 Worker 只写 last-good，且每平台每小时最多一次（6 平台 ≤ 144 次 / 天），免费套餐 1000 次 / 天有充足余量；不要把它改回「每次抓取写两次」。

---

## 5. 第四步：本机先试跑（可选，强烈建议）

```bash
npx wrangler dev
```

终端会显示本地地址（通常是 `http://127.0.0.1:8787`，被占用时自动换端口）。保持窗口不关，浏览器访问：

1. 健康检查：`http://127.0.0.1:8787/health`

   ```json
   {"ok":true,"service":"ugaeo-hotlist","platforms":["weibo","douyin","zhihu","bilibili","baidu","toutiao"],"kv":true,"edgeCache":true,"forceIntervalSec":60}
   ```

   - `kv:true` 表示 KV 绑定成功（未绑定时为 `false`）；
   - `edgeCache:true` 表示边缘缓存可用（本地 dev 也支持）；
   - `forceIntervalSec:60` 是强制刷新的最小间隔。

2. 六平台榜单：`http://127.0.0.1:8787/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1`
   返回长 JSON，`boards` 下六个平台各有 15 条左右；每条含 `title`、`rank`，正常时 `stale:false`。
3. 再刷新一次普通地址（去掉 `force=1`）：应命中缓存，`fetchedAt` 不变。60 秒内重复 `force=1` 也会被节流（返回缓存，不会反复打上游）。

验证完在终端按 `Ctrl + C` 停止本地服务。

---

## 6. 第五步：正式部署

确认还在 `workers/hotlist` 目录：

```bash
npx wrangler deploy
```

终端最后会输出：

```
Total Upload: xx KiB / gzip: xx KiB
Uploaded ugaeo-hotlist (x.x sec)
Deployed ugaeo-hotlist triggers
  https://ugaeo-hotlist.你的子域.workers.dev
Current Version ID: xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx
```

记下 `https://ugaeo-hotlist.你的子域.workers.dev`（下文叫 `WORKER_URL`）。企业 / 公共实例建议接着做 §9 绑定自定义域名，`workers.dev` 只作为备用地址。

---

## 7. 第六步：验证六平台与公共实例行为

用浏览器或 curl 访问：

```
WORKER_URL/health
WORKER_URL/hot?platforms=weibo,douyin,zhihu,bilibili,baidu,toutiao&force=1
```

期望：

- `/health`：`"ok":true`、`"kv":true`、`"edgeCache":true`、`"forceIntervalSec":60`；
- `/hot?...`：微博 / 抖音 / 知乎 / 百度 / 头条 `items` 各 15 条左右，`source` 类似 `weibo-ajax`、`douyin-web`、`zhihu-api`、`baidu-board`、`toutiao-hot`；
- `boards.bilibili` 在默认配置下为 `items: []`，`error` 类似 `bilibili-app-trending:HTTP 412 | bilibili-60s-v3:HTTP 403 | bilibili-popular:HTTP 412 | bilibili-ranking:HTTP 412`（**这是当前网络环境下的预期结果**，扩展端会自动把 B 站改走本机直连，用户侧六平台仍可用；若要让 Worker 端 B 站也通，见 §7.1）；
- 立刻再请求一次去掉 `force=1` 的同一地址：`fetchedAt` 与上次相同（走缓存）；60 秒内重复 `force=1` 同样不重新抓取；
- 在终端 `npx wrangler tail` 可看实时日志（`Ctrl + C` 退出）；控制台 → Workers & Pages → `ugaeo-hotlist` → Logs 也能看。

如果某个平台 `items` 为空，看该平台的 `error` 字段；多数是上游临时超时，稍等重试或检查是否有新的上游变更（日志里会显示 `empty list` / `HTTP xxx`）。

### 7.1 B 站数据源说明与可选配置

- 现象（2027-01-01 线上实测）：从 Cloudflare 边缘访问 `api.bilibili.com`（search/square、popular、ranking）与 `app.bilibili.com`（App 热搜）均被 B 站风控返回 **HTTP 412**；60s 公共实例 `api/v3/bili` 对 Worker 出口返回 **HTTP 403**。本机直连 B 站接口通常正常。
- 默认行为：Worker 端 B 站返回空 + `error` 列出各源原因；扩展 `HotService` 在 Worker 返回空平台时会自动改走**本机直连**（search/square → popular → App 热搜 → 60s v3），所以用户侧六平台热榜仍然全可用。
- 如果希望 Worker 端 B 站也返回数据（例如给不装扩展的调用方用），自部署一个 60s（<https://github.com/vikiboss/60s>）或自有 B 站代理，然后取消 `wrangler.toml` 里 `[vars]` 注释并填地址：

  ```toml
  [vars]
  BILI_SOURCE_URL = "https://your-60s.example.com/v3/bili"
  ```

  该地址需返回 60s v3 榜单数组 `[{ id?, title, url? }]`；保存后重新 `npx wrangler deploy`。`/health` 不会暴露这个变量，配置后 `/hot` 的 `source` 会出现 `bilibili-custom`。
- 60s 备用源说明：/v2 将于 2027-07-01 停服，Worker 与扩展的 60s 备用源已全部迁移到 /v3；公共实例对数据中心出口有严格限流，因此只作为最后备用，各平台主源仍是各自官方接口。

---

## 8. 第七步：把地址接入扩展

> 与旧版教程不同：**现在不需要改代码重新打包**。扩展在「设置 → 平台维护 → 热榜服务」里支持运行时填写地址，本机设置优先于版本内置默认值。

### 8.1 方式一：本机设置（所有人适用，推荐）

1. 打开扩展控制台 → 左下角 / 顶部进入 **设置** → 切到 **平台维护**。
2. 找到 **热榜服务（可选）** 区块：粘贴 `WORKER_URL`（或自定义域名，如 `https://hot.ugooto-ai.com`，**结尾不要带斜杠**）。
3. 点 **测试连接**：显示「连接成功：热榜服务正常，6 个平台，边缘缓存已开，KV 已绑」即可。
4. 点 **保存**：「当前生效」会显示该地址（本机设置）。需要撤回时点 **恢复默认**：清除本机设置，回退版本默认（开源版为空 → 本机直连）。
5. 打开「找选题」或总控台，点一次刷新热点：六平台正常出数据即接入成功。

设置页会校验地址：必须 `https://`（仅本机调试允许 `http://localhost` / `http://127.0.0.1`），不能带账号密码；不合法会提示错误且不覆盖旧设置。

### 8.2 方式二：普通使用者（只装扩展、不自建）

- 什么都不用做：默认「本机直连 + 本地缓存」可用，微博 / 抖音 / 知乎较稳，B站 / 百度 / 头条可能时好时坏。
- 如果所在团队、公司或社区提供了热榜服务地址，按 §8.1 填上即可；没有地址就不填。
- 地址失效或变慢时，回到设置页点「恢复默认」。

### 8.3 方式三：企业 / 官方定制构建预置默认地址

适合「公司内部分发扩展，员工装完不用自己填」的场景：

1. 打开 `packages/extension/src/lib/hotlist/config.ts`，把默认值改成公司 / 团队地址：

   ```ts
   export const HOTLIST_WORKER_ORIGIN = 'https://hot.你的公司域名'
   ```

2. 重新打包分发（`PATH="/c/tmp/bin:$PATH" pnpm bundle` 与 `node scripts/make-crx.mjs`，或 PowerShell 里直接 `pnpm bundle`、`node scripts/make-crx.mjs`）。
3. 员工本机如果又填了别的地址，仍以本机设置为准；点「恢复默认」回到这个内置默认值。

> 注意：把地址写进构建默认值，意味着**你要承接这些用户的流量、成本与可用性**。开源官方分发的构建必须保持 `HOTLIST_WORKER_ORIGIN = ''`，不要把某个人的 workers.dev 地址带进公开版本。

### 8.4 怎么确认真的走了 Worker

- 设置页「当前生效」显示你的地址（本机设置）；
- Cloudflare 控制台 → Workers & Pages → `ugaeo-hotlist` → Metrics / Logs 出现请求；或终端 `npx wrangler tail` 有输出；
- 10 分钟内反复刷新「找选题」更快（扩展本地缓存 + Worker 边缘缓存）；
- `/health` 返回正常，设置页「测试连接」通过。

---

## 9. 可选：绑定自定义域名 `hot.ugooto-ai.com`（或公司子域名）

`.workers.dev` 够用；但公共实例、企业内部分发建议绑自有域名：更稳定、可加限流、可随时迁移。**前提是域名已托管在 Cloudflare。**

### 情况一：域名已托管在 Cloudflare（控制台首页左侧 Websites 能看到它）

1. 控制台 → **Workers & Pages** → 点 `ugaeo-hotlist`。
2. **Settings** → **Domains & Routes** → **Add** → **Custom Domain**。
3. 输入 `hot.ugooto-ai.com`（或公司子域名）→ 确认。Cloudflare 会自动加 DNS 记录并签证书。
4. 等 1–2 分钟状态变为 Active。

或用命令行：取消 `wrangler.toml` 里这四行的注释，再 `npx wrangler deploy`：

```toml
routes = [
  { pattern = "hot.ugooto-ai.com", custom_domain = true }
]
```

验证：`https://hot.ugooto-ai.com/health` 与 `/hot?...` 正常后，回到 §8.1 把扩展设置里的地址换成这个域名并测试连接。

### 情况二：域名不在 Cloudflare 托管

到 Cloudflare 控制台 → **Add a domain** → 输入域名 → 按提示到域名注册商把两条 Nameserver 改为 Cloudflare 给出的两条 → 等待生效（几分钟到几小时）→ 再按情况一绑定。

> 不想折腾 DNS 就不绑，继续用 `xxx.workers.dev`（注意部分网络对 workers.dev 访问不稳，公共实例建议还是绑自有域名）。

---

## 10. 公共实例 / 企业加固清单

### 10.1 Worker 已经内置的能力

| 能力 | 行为 |
|---|---|
| 边缘缓存 | Cache API 缓存每平台榜单 600 秒（不占 KV 写额度）；同一实例的用户共享 |
| last-good 兜底 | KV 存 24 小时内的上次成功榜单；**每平台每小时最多写一次**（6 平台 ≤ 144 次 / 天） |
| 强制刷新节流 | `force=1` 每平台 60 秒内只生效一次（`/health` 的 `forceIntervalSec: 60`），防被当成刷新放大器 |
| 参数白名单 | `platforms` 只认六个平台 id 并去重；仅允许 GET / OPTIONS；其它方法 405、未知路径 404 |
| 上游保护 | 每源 5 秒超时、最多 2 源回退、并发请求合并（同平台同模式只发一次上游） |
| 无用户数据 | 不读 Cookie、不记 IP、不写外部日志；只返回公开榜单；CORS `*` 只读 |
| 响应头 | `cache-control: public, max-age=60` |

### 10.2 公共实例 / 企业建议再做的事

1. **WAF 限流**：Cloudflare 控制台 → 对应域名 → **Security → WAF → Rate limiting rules**，对路径 `/hot` 设每 IP 每分钟约 60 次（按实际用户量调），超限返回 429。挡住脚本刷量。
2. **费用与用量告警**：控制台右上角 → **Billing → Notifications**，设置 Workers 请求数、KV 读写量、月度费用的告警阈值；企业账号把账单联系人设成团队邮箱。
3. **监控上游失败率**：Workers → ugaeo-hotlist → Logs / Metrics；如果某平台 `error` 持续升高，检查该平台上游客服接口是否变更（改 `workers/hotlist/src/index.ts` 的 `UPSTREAMS` 后重新 `deploy`）。
4. **收紧入口**：绑好自定义域名并验证后，可把 `wrangler.toml` 的 `workers_dev` 改为 `false`（不再暴露 workers.dev 地址）；公共实例至少保留一个可访问入口。
5. **只做热榜**：不要把 Worker 改成通用代理（不要加「目标 URL」参数）；`platforms` 白名单不要放开。
6. **发布流程**：本地 `wrangler dev` 验证 → `wrangler deploy` → 控制台 Deployments 可一键回滚上一版本；Worker 代码与 `wrangler.toml` 走代码评审。
7. **多实例 / 多组织**：用户量增大或需要隔离时，可以部署多个实例（不同 Cloudflare 账号 / 不同 KV / 不同域名），扩展端改「热榜服务」地址就能切换，**不需要重新发版**。
8. **数据合规**：公开实例只提供公开榜单；不收集个人信息；在隐私说明里写明扩展会向该地址请求公开热榜数据。

### 10.3 企业内部分发建议

- 用公司 Cloudflare 账号部署，绑公司子域（例如 `hot.公司域名`），再按 §8.3 做企业定制构建把默认地址写进 `HOTLIST_WORKER_ORIGIN`；员工仍可在设置页覆盖。
- 访问控制：扩展直接 `fetch` 不便走 Cloudflare Access 的交互式登录；如果确实需要收紧，可在公司网络出口层限制，或接受「地址只在内部分发、只读公开数据」的现状（本 Worker 无任何写接口与用户数据）。
- 交接与轮换：把 Cloudflare 账号、域名、Token 纳入公司资产清单；换实例时先在设置页切地址验证，再下线旧实例。

---

## 11. 常见问题排查

| 现象 | 原因 | 处理 |
|---|---|---|
| `npx wrangler login` 浏览器没反应 / 超时 | 默认浏览器被拦或网络受限 | 复制终端打印的授权链接手动打开；或改用 §3 的 API Token |
| `wrangler` 提示未登录 / `Not logged in` | 没完成授权，或换了新终端（Token 环境变量失效） | 重新 `npx wrangler login` 或重设 `CLOUDFLARE_API_TOKEN` |
| `kv namespace create` 报无权限 | Token 缺 KV 权限 | 用 **Edit Cloudflare Workers** 模板，或改用浏览器登录 |
| 部署报 `Authentication error` / `10000` | Token 过期或权限不足 | 重开 Token（Workers Scripts:Edit + Workers KV Storage:Edit） |
| 打开 `WORKER_URL/health` 返回 404 / 打不开 | 地址抄错；或当前网络对 `workers.dev` 不稳 | 以 `deploy` 输出为准；换网络试；公共实例 / 企业按 §9 绑自有域名 |
| `/health` 返回 `"kv":false` | `wrangler.toml` 的 KV 绑定没生效 | 检查 `[[kv_namespaces]]` 取消注释、`binding` 是 `HOT_KV`、`id` 正确，然后重新 `deploy` |
| `/health` 返回 `"edgeCache":false` | 运行环境不支持 Cache API（少见） | Worker 会自动退回 KV fresh 兜底；重新 `deploy` 与检查 Cloudflare 控制台状态 |
| 某平台 `items` 为空，带 `error` | 上游超时 / 风控 / 接口变动 | 稍等再刷新；`stale:true` 表示用了 last-good；持续为空查日志并更新对应源的 `UPSTREAMS` |
| `boards.bilibili` 为空，`error` 含 `HTTP 412` / `HTTP 403` | Cloudflare 出口 IP 被 B 站风控（412），60s 公共实例拒绝 Worker 出口（403） | 正常现象：扩展会自动改走本机直连补位；要 Worker 端也通，按 §7.1 配置 `BILI_SOURCE_URL`（自部署 60s 或自有代理） |
| 点刷新后 `fetchedAt` 没变 | 正常：10 分钟边缘缓存 + 60 秒内 `force=1` 节流 | 需要更新数据等 10 分钟或（不同实例）看缓存时长常量 `FRESH_TTL_SEC` |
| 提示 KV 写入超限 | 免费 KV 每天 1000 次写；本 Worker 正常 ≤ 144 次 / 天，除非代码被改成高频写入 | 检查是否改动了缓存写入逻辑；升级 Workers Paid 与 KV 付费可解除 |
| Workers 请求超免费额度 | 免费 10 万次 / 天是账号级，账号内其它服务也占用 | 控制台 Billing 看用量；升级 Workers Paid（$5/月）；加 WAF 限流；或把实例拆到另一个账号 |
| 设置页保存地址后「找选题」没变化 | 没点保存、地址写错、或旧页面缓存未刷新 | 看设置页「当前生效」；点「测试连接」；重新打开找选题或点一次刷新（60 秒内 force 会被节流） |
| 清除地址后还在走 Worker | 版本内置了默认值（企业定制构建） | 「恢复默认」只会回退到版本默认值；要完全直连，联系构建方把默认值清空 |
| 设置页提示「必须用 https://」 | 填了 `http://` 的非本机地址 | 改成 `https://`（本机调试允许 `http://localhost` / `http://127.0.0.1`） |

---

## 12. 花费、额度与安全

- **费用不看「个人」，看规模和账号**：
  - 普通使用者：不自建就没有云服务费用；
  - 自部署者：个人试用 / 小团队一般能落在 Workers 免费 10 万请求 / 天 + KV 免费额度内；中型企业与公共实例应直接按 Workers Paid（$5/月，含 1000 万请求 / 月）+ 可选 KV 付费评估，并设置费用告警（§0.3 表）。
  - 额度是账号级的，和同账号其它项目共享。
- **安全**：
  - 仓库不保存任何 Cloudflare 账号、Token 或密码；`wrangler login` 凭据只在本机用户目录。
  - 不要把 `CLOUDFLARE_API_TOKEN` 写进 `wrangler.toml`、`.env` 或发到聊天：用完可到控制台撤销；企业用专用 Token 并设到期。
  - Worker 只暴露只读 GET 接口（`/health`、`/hot`），不接收用户数据，不做通用代理，不返回任何账号 / 内容 / 密钥。
- **扩展侧兜底**：Worker 被限流、下线或网络不通时，扩展 `HotService` 自动熔断 5 分钟并退回直连 + 本机缓存，不白屏、不卡住。

---

## 13. 一页命令速查（已登录之后）

```bash
cd /c/Users/jayib/Documents/Wechat/workers/hotlist
npx wrangler dev --port 8788          # 本地试跑（可选）
npx wrangler deploy                   # 部署 / 更新
npx wrangler tail                     # 看实时日志
npx wrangler kv namespace list        # 查看已有 KV
```

后续：Worker 地址填在扩展「设置 → 平台维护 → 热榜服务」里即可生效（测试连接 → 保存），不需要改代码；企业 / 公共实例把地址写进定制构建默认值的方式见 §8.3。
