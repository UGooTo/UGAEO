# 归因短链部署指南（Cloudflare Worker）

> **状态：已部署并验证通过**（2026-12-01）。
> 服务地址 `https://go.ugooto-ai.com`，五项验收全过：登记 ok、302 带 `utm_source`、点击计数、错误令牌 401、未知码回官网。
> 本文留作「重装 / 换账号 / 换域名」时的操作手册。

> 面向：没有服务器源码、但域名托管在 Cloudflare 的运营方。
> 目标：让「文章里的链接」能记录点击、能带来源参数回到官网。
> 全程在 Cloudflare 控制台点鼠标 + 粘贴代码，约 15 分钟。

## 为什么不用 api.ugooto-ai.com

那台机器是别人（上游）的，改不了路由；而且它是 AI 网关，混进跳转服务容易互相拖累。
用**新子域** `go.ugooto-ai.com` 单独跑一个 Worker：

- 不碰现有任何服务，出问题只影响短链
- `ugooto.cn` 的 DNS 在你手上，加一条记录就能生效
- Cloudflare 免费额度足够：每天 10 万次请求、10 万次 KV 读

准备好了就开始，一共 6 步。

---

## 第 1 步：创建一个 Worker

1. 打开 <https://dash.cloudflare.com>，登录后左侧点 **Workers & Pages**
2. 点右上 **Create**（或 Create application）→ 选 **Workers** → **Create Worker**
3. 名字填 `ugaeo-links`（随意，记下来即可）→ 点 **Deploy**（先用默认的 Hello World 部署出来）

## 第 2 步：把代码贴进去

1. 部署成功后点 **Edit code**（或 Continue to project → 编辑）
2. 全选左侧编辑框里原有的内容，删掉
3. 打开本仓库的 `docs/attribution-worker.js`，**整份复制**，粘贴进去
4. 右上角点 **Deploy**

> 代码里已经写好了四个接口，不需要你再改任何一行。

## 第 3 步：建一个 KV 存链接

1. Cloudflare 左侧菜单 → **Storage & Databases** → **KV** → **Create instance**
2. 名字填 `ugaeo-links-kv` → **Add**
3. 回到你的 Worker → **Settings** → **Bindings**（或 Variables and Bindings）
4. **Add** → 选 **KV Namespace** → Variable name 必须填 **`LINKS`**（全大写，写错会报错）→ 选刚才建的命名空间 → **Save**

## 第 4 步：设一个令牌

1. 同一个 **Settings** 页面 → **Variables and Secrets** → **Add**
2. Type 选 **Secret**（或 Text），Name 填 **`UG_TOKEN`**
3. Value 自己编一串，例如 `ugaeo_2026_x7k2m9`，**复制保存好**，后面我要用
4. **Save and deploy**

## 第 5 步：绑一个域名

1. Worker 页面 → **Settings** → **Domains & Routes** → **Add** → **Custom domain**
2. 填 `go.ugooto-ai.com` → **Add domain**
3. Cloudflare 会自动加一条 DNS 记录（必须是橙色云朵 Proxied），等 1~2 分钟生效

> 如果提示域名不在当前账号，说明 `ugooto.cn` 不在这个 Cloudflare 账号下，先确认域名归属。

## 第 6 步：验收（4 条命令，看到对的结果就算成功）

在任意能打开命令行的电脑上跑，或者直接贴到浏览器地址栏看前两条。

```bash
# 1) 未登记的码：应该 302 到官网，而不是 404
curl -i "https://go.ugooto-ai.com/l/abc123"

# 2) 登记一个码（把 TOKEN 换成第 4 步那串）
curl -X POST "https://go.ugooto-ai.com/link" \
  -H "content-type: application/json" \
  -H "x-ugaeo-token: TOKEN" \
  -d '{"code":"abc123","url":"https://www.ugooto.cn/","platform":"juejin","contentId":"demo"}'
# 期望：{"ok":true,"code":"abc123"}

# 3) 再点一次短链：Location 里应该带 utm_source=juejin&utm_campaign=abc123
curl -i "https://go.ugooto-ai.com/l/abc123"

# 4) 看统计
curl "https://go.ugooto-ai.com/stats/abc123"
# 期望：clicks 至少为 1
```

四条都对，说明服务活了。第 1 条要是返回 404 / 1101 / 522，看下面「排错」。

---

## Windows 命令行验收（curl 报错就看这里）

上面那段是 bash 写法。在 Windows PowerShell 5.1 里直接跑会报错，原因有两个：

1. `curl` 是 `Invoke-WebRequest` 的**别名**，它不认 `-X` / `-H` / `-d`；
2. `\` 换行是 bash 语法，PowerShell 用反引号，最省事是整条写一行。

改用 `curl.exe`（Win10 1803 以后自带）即可：

```bat
curl.exe -i "https://go.ugooto-ai.com/l/abc123"

curl.exe -X POST "https://go.ugooto-ai.com/link" -H "content-type: application/json" -H "x-ugaeo-token: TOKEN" -d "{\"code\":\"abc123\",\"url\":\"https://www.ugooto.cn/\",\"platform\":\"juejin\"}"

curl.exe -i "https://go.ugooto-ai.com/l/abc123"

curl.exe "https://go.ugooto-ai.com/stats/abc123"
```

> 上面第 2 条用双引号包 JSON，所以里面的引号要写成 `\"`；如果改用单引号包裹
> （PowerShell 里单引号是字面量），就不需要转义。

## 排错

| 现象 | 原因 | 处理 |
|---|---|---|
| 访问 `go.ugooto-ai.com` 报 522 / 1016 | 自定义域没绑定或 DNS 没代理（灰云） | 回到第 5 步，确认是橙色云朵 |
| 报 `LINKS is not defined` | KV 变量名不是 `LINKS` | 第 3 步重绑，名字必须全大写 |
| `/link` 返回 401 | `UG_TOKEN` 没设或请求头不一致 | 第 4 步检查，注意不要带空格 |
| 短链跳官网而不是目标页 | 码没登记成功，或 code 大小写不一致 | 先跑第 2 条，确认返回 `ok:true` |
| 点击数不涨 | KV 写入触发免费额度限制 | 日常几百次没问题；量大再告诉我换 D1 |

## 做完把这两样告诉我

1. 短链站点地址（默认 `https://go.ugooto-ai.com`）
2. `UG_TOKEN` 的值

我这边会接上三件事：

- 设置里加「归因短链站点 + 令牌」，默认填好 `https://go.ugooto-ai.com`
- 发布成功后，自动把每个平台的 `code → 文章链接` 登记到 `/link`
- 效果页的内容表加「复制归因链接」，正文末尾的 CTA 直接用它

## 可选：不想弄 Worker 的降级方案

不做也能用，只是数据少一层：扩展会退化成「普通 UTM 链接」
（`https://www.ugooto.cn/?utm_source=juejin&utm_campaign=xxx`）。
点击与转化只能靠官网自己的统计（GA / 百度统计），扩展这边看不到点击，
询盘只能人工在效果页登记。
