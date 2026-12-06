# 账户服务接口契约（后端待实现）

> 插件端已按本契约实现（`lib/credential-vault.ts`），后端就绪后只需在控制台「账户与 AI 凭据 →
> 账户服务」里填地址即可启用，插件端不用改代码。
>
> 未配置地址时：凭据只存本机，登录态仍由 Casdoor 提供。这是默认状态，不影响任何现有功能。

---

## 一、鉴权

所有接口都要求：

```
Authorization: Bearer <access_token>
```

`access_token` 来自 Casdoor 的 token 端点（插件已拿到并自动续期）。
**不要用 sub 当凭证** —— sub 只是标识符，任何人知道它都能伪造。

后端校验方式（二选一）：

1. **本地验签**：用 `https://auth.ugooto.cn/.well-known/jwks` 的 JWKS 验 JWT 签名，
   并校验 `iss === https://auth.ugooto.cn`、`aud === 973eafae9996338f0519a`、`exp` 未过期。
2. **远程自省**：调 Casdoor 的 `/api/login/oauth/introspect`（多一次网络往返，不推荐高频接口用）。

验签通过后，把 `sub` 作为用户主键。**服务端不信任请求体里的任何 user_id。**

---

## 二、数据表

```sql
-- 用户与 AI 凭据：一张表足够，sub 即主键
CREATE TABLE account_credentials (
  user_sub      text PRIMARY KEY,              -- Casdoor 的 sub
  email         text,                          -- 冗余一份，便于运营排查
  api_key_enc   bytea NOT NULL,                -- AES-256-GCM 密文
  key_version   integer NOT NULL DEFAULT 1,    -- 密钥轮换用
  quota_daily   integer NOT NULL DEFAULT 50,   -- 每日调用上限（阶段 2 才用）
  quota_used    integer NOT NULL DEFAULT 0,
  quota_date    date,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX ON account_credentials (email);

-- 审计：谁在什么时候改过凭据（不记录明文 Key）
CREATE TABLE account_audit (
  id         bigserial PRIMARY KEY,
  user_sub   text NOT NULL,
  action     text NOT NULL,        -- set_credential / clear_credential / login
  ip         inet,
  created_at timestamptz NOT NULL DEFAULT now()
);
```

加密方式：

```js
// 主密钥只放环境变量，不进仓库
const key = Buffer.from(process.env.CREDENTIAL_KEY_BASE64, 'base64') // 32 字节
const iv = crypto.randomBytes(12)
const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
const enc = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()])
const stored = Buffer.concat([iv, cipher.getAuthTag(), enc]) // 存这个 bytea
```

---

## 三、接口

### GET /api/v1/me/credential

返回当前用户的 Key（**明文只在 HTTPS 通道内传一次，接口本身不回掩码**）。

```json
{ "apiKey": "sk-...", "updatedAt": "2026-12-06T05:00:00Z" }
```

无记录返回 `204`。插件收到 204 会退回本机存储。

### PUT /api/v1/me/credential

```json
{ "apiKey": "sk-..." }
```

- 校验长度（8~256）、字符集
- 加密入库，`updated_at = now()`
- 返回 `{ "ok": true }`

### DELETE /api/v1/me/credential

删除凭据。插件端「清除」按钮会先删本地，再尽力调这个。

### GET /api/v1/me/quota（阶段 2）

```json
{ "plan": "free", "daily": 50, "used": 12, "date": "2026-12-06" }
```

---

## 四、部署要点

| 项 | 做法 |
|---|---|
| 运行位置 | 与 Casdoor 同一台或同 VPC，减少跨机延迟 |
| 最小实现 | Fastify + `pg`，两个路由约 150 行 |
| 限流 | `/me/*` 每用户 60 次/分钟；`PUT` 每用户 10 次/分钟 |
| 日志 | 禁止打印 `apiKey` 与完整 Authorization |
| 备份 | 与主库一起 `pg_dump` |
| CORS | 只允许 `chrome-extension://eejeckifacnncahjnbhnnpgmhcpbgdlb` |

---

## 五、安全检查清单（上线前逐条过）

- [ ] Bearer 是 access_token，且服务端验签（不是"存在就放行"）
- [ ] 数据库里没有明文 Key（抽查 `api_key_enc` 是否是二进制）
- [ ] 日志、错误堆栈、APM 里没有 Key
- [ ] 接口只返回自己的数据（用 sub 查，不接受客户端传 user_id）
- [ ] 主密钥在环境变量或 KMS，不在代码/镜像/仓库
- [ ] HTTPS 强制，HSTS 开启
- [ ] 备份文件加密
