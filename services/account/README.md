# @ugaeo/account

UG·AEO 自研轻账号与匿名统计服务（v4）。当前为 **M1**：匿名事件采集 + 只读管理统计；
Passkey / 邮箱验证码 / OIDC（M7）在同一服务中继续实现，方案见 `docs/产品迭代开发方案-v4-终极执行版.md` §9。

## 能力（M1）

- `GET /healthz` 健康检查
- `POST /api/telemetry/events` 批量上报匿名事件（≤50 条/批；服务端白名单裁剪 props，不存正文/密钥/Cookie）
- `GET /admin/api/overview?days=30` 管理统计（Bearer `ADMIN_TOKEN`）：安装、注册、DAU/WAU/MAU、激活与发布漏斗、版本分布

## 环境变量

复制 `.env.example` 为 `.env`（已 gitignore），至少配置 `DATABASE_URL`、`ADMIN_TOKEN`。其余（SMTP / OIDC）在 M7 使用。

## 初始化与启动

```bash
# 1) 建库（复用现有 PostgreSQL 容器，新建 ug_account 库）
psql "$DATABASE_URL" -f src/schema.sql

# 2) 启动（开发）
pnpm --filter @ugaeo/account dev

# 3) 测试与类型检查
pnpm --filter @ugaeo/account test
pnpm --filter @ugaeo/account typecheck
```

部署建议：现有阿里云 ECS 上 Docker Compose 运行本服务，Nginx 反代 `auth.ugooto.cn`，仅暴露 443；数据库不对外。
