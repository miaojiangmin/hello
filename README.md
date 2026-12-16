# 投票 / 问卷工具（P0 MVP）

免登录发起投票与问卷：一条链接发到群里，手机点开就能投，票数与占比自动统计，截止时间到点自动停止收集。

- 产品方案：`docs/product/voting-survey.md`
- 技术设计：`docs/architecture/voting-survey.md`
- 本仓库为 P0（M0 内部可用 + M1 上线）实现，覆盖 AC-01 ~ AC-12。

## 1. 技术栈

| 层次 | 选型 |
| --- | --- |
| 运行时 | Node.js 22 LTS |
| 框架 | Next.js 15（App Router）+ React 19 + TypeScript strict |
| 样式 | Tailwind CSS 4（无运行时、系统字体栈） |
| 数据库 | PostgreSQL 16 |
| ORM / 迁移 | Prisma 6（统计用参数化 `$queryRaw`） |
| 校验 | zod（前后端共用 `src/server/validation/schemas.ts`）+ react-hook-form（创建页） |
| 日志 / 监控 | pino（JSON → stdout）+ Sentry（可选，未配置 DSN 时自动禁用） |
| 测试 | Vitest（单元 + 集成，真实 Postgres）、Playwright（E2E）、k6（压测） |
| 部署 | Docker Compose（app + db + migrate + caddy）+ 单台 VPS，Caddy 自动 HTTPS |

## 2. 快速开始

### 2.1 用 Docker 起全栈（推荐）

```bash
cp .env.example .env
# 必改：APP_SECRET、HASH_SALT、PUBLIC_BASE_URL、POSTGRES_PASSWORD
#   生成随机密钥：openssl rand -base64 32

docker compose up -d --build      # 自动执行 prisma migrate deploy（migrate 服务）
curl -fsS localhost:3000/api/health
# 浏览器打开 http://localhost:3000
```

### 2.2 本地开发（Node + 已有的 Postgres）

```bash
corepack enable && pnpm install
cp .env.example .env              # DATABASE_URL 指向本地库
docker compose up -d db           # 只起数据库（可选，也可用本机 Postgres）
pnpm db:deploy                    # 生产同款迁移执行；频繁改 schema 时用 pnpm db:migrate
pnpm db:seed                      # 可选：创建一条示例投票并打印分享/管理链接
pnpm dev                          # http://localhost:3000
```

质量门禁：

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm test:integration             # 需要可用的 Postgres（见 2.3）
pnpm test:e2e                     # 自动 build+start 于 3100 端口，需要 Playwright 浏览器
```

### 2.3 集成测试数据库

集成测试会清空测试库（`TRUNCATE`），**必须指向独立测试库**：

```bash
createdb voting_test   # 或 psql -c 'CREATE DATABASE voting_test'
DATABASE_URL='postgresql://app:app_password@localhost:5432/voting_test?schema=public' \
  pnpm db:deploy
pnpm test:integration
```

若 `DATABASE_URL` 中不含 `voting_test`，测试会直接报错退出，避免误清生产数据。

## 3. 环境变量

见 `.env.example`，要点：

| 变量 | 必填 | 说明 |
| --- | --- | --- |
| `PUBLIC_BASE_URL` | 是 | 生成分享/管理链接，同时是写接口 `Origin` 校验基准 |
| `DATABASE_URL` | 是 | Prisma 连接串（容器内由 compose 覆盖为 `db:5432`） |
| `APP_SECRET` | 是 | 管理 token HMAC、去重键、Cookie 签名主密钥（≥32 字节随机） |
| `HASH_SALT` | 是 | `ip_hash`/`ua_hash` 盐，与 `APP_SECRET` 分离便于独立轮换 |
| `TRUST_PROXY` | 否 | 反代部署必须为 `true`，才会采信 `X-Real-IP` |
| `RATE_LIMIT_*` | 否 | 创建 20/h/IP、提交 10/min 与 50/day/IP、事件 30/min |
| `MAX_BODY_BYTES` | 否 | 请求体上限，默认 32KB |
| `RETENTION_*_DAYS` | 否 | PII 30 天、事件 90 天、软删除 30 天 |
| `SENTRY_DSN` / `NEXT_PUBLIC_SENTRY_DSN` | 否 | 服务端/客户端错误上报，留空即禁用 |
| `PUBLIC_DOMAIN` / `ACME_EMAIL` | 否 | compose 中 Caddy 的域名与证书邮箱 |

`src/server/config.ts` 在启动时用 zod 校验，缺项直接抛错并打印具体缺失项。

## 4. 目录结构

```
app/                        # 页面与 Route Handler
  api/{polls,manage,events,health}/
  create/  v/[slug]/{,done,results}/  manage/[id]/{,share}/  privacy/
src/
  components/{create,fill,results,share,manage,ui}/
  server/{config,db,logger,tokens,rate-limit,request,viewer}.ts
  server/http/{errors,respond}.ts
  server/validation/schemas.ts
  server/services/{poll,submission,result,event}-service.ts
  lib/{api-client,device,time,constants,types,clipboard,manage-token}.ts
prisma/{schema.prisma,migrations/,seed.ts}
scripts/{purge.mjs,calibrate-counts.mjs,deploy.sh}
tests/{unit,integration,e2e,load}/
docs/{product,architecture}/
```

依赖方向固定：`app/**` → `services` → `infra` → DB；`app/api/**` 不出现 `prisma.`。

## 5. 接口一览

| 方法 | 路径 | 鉴权 | 说明 |
| --- | --- | --- | --- |
| POST | `/api/polls` | 无（限频 20/h/IP） | 创建并发布，返回 slug、分享链接、管理链接、明文 token（仅此一次） |
| GET | `/api/polls/{slug}` | 无 | 填写页数据 + `viewer.hasSubmitted/canViewResults` |
| POST | `/api/polls/{slug}/submissions` | 无（10/min、50/day/IP） | 提交作答，幂等键 + 设备去重，下发 `vs_done_{slug}` |
| GET | `/api/polls/{slug}/results` | 视可见性 / Bearer | 结果聚合，单选分母=作答人数，多选附 `totalSelections` |
| GET | `/api/manage/{id}` | Bearer | 管理详情（含结果、分享/管理链接） |
| PATCH | `/api/manage/{id}` | Bearer | `{"action":"close"}` 提前截止（幂等、不可撤回） |
| DELETE | `/api/manage/{id}` | Bearer | 软删除（幂等，立即 410） |
| POST | `/api/events` | 无（30/min/IP） | 漏斗事件上报（`sendBeacon`），失败静默 |
| GET | `/api/health` | 无 | DB 连通检查，供探活使用 |

统一错误结构：

```json
{ "error": { "code": "VALIDATION_FAILED", "message": "提交内容校验失败",
  "fields": [{ "path": "answers[0].optionIds", "code": "REQUIRED", "questionId": "…" }],
  "requestId": "r_1a2b3c4d5e" } }
```

错误码：`INVALID_JSON`/`INVALID_ORIGIN`/`TOKEN_MISSING`/`TOKEN_INVALID`/`RESULTS_FORBIDDEN`/`POLL_NOT_FOUND`/`METHOD_NOT_ALLOWED`/`POLL_CLOSED`/`ALREADY_SUBMITTED`/`POLL_DELETED`/`PAYLOAD_TOO_LARGE`/`UNSUPPORTED_MEDIA_TYPE`/`VALIDATION_FAILED`/`RATE_LIMITED`/`INTERNAL`。

## 6. 验收项实现位置（AC-01 ~ AC-12）

| AC | 实现 | 测试 |
| --- | --- | --- |
| AC-01 免登录创建 | `app/create/page.tsx` + `POST /api/polls`，无任何登录拦截 | E2E |
| AC-02 发布与分享 | `app/manage/[id]/share`：分享链接、二维码（动态 import `qrcode`）、分享文案、管理链接强提示 | E2E |
| AC-03 管理凭证 | token 32 字节 CSPRNG，库存 HMAC，URL fragment 传递，`Authorization: Bearer` 校验，按 `(id, hash)` 查询 | 集成 + E2E |
| AC-04 完整闭环 | 填写页 RSC + 提交 → 成功页 → 结果页（受可见性控制） | E2E |
| AC-05 截止时间 | `resolveStatus` 惰性判定 + 创建/提交双校验（服务端时间），到点 409 | 集成 + E2E |
| AC-06 校验规则 | 共用 zod schema，错误定位到具体题目；前端保留已填内容 | 单元 + 集成 + E2E |
| AC-07 结果统计 | 单一聚合 SQL（`result-service`），多选展示「共 N 次选择」 | 集成 |
| AC-08 重复提交 | 幂等键回放 200 + `(poll_id, dedupe_key)` 部分唯一索引 + `vs_done` Cookie | 集成 + E2E |
| AC-09 截止与删除 | `PATCH close` 幂等不可撤回；`DELETE` 软删除，公共访问 410 | 集成 + E2E |
| AC-10 异常状态 | 已截止/已删除/链接无效/无管理权限/网络失败均有独立文案与下一步操作 | E2E |
| AC-11 输入安全 | 纯文本存储与渲染，ESLint `react/no-danger` 禁用 `dangerouslySetInnerHTML` | 单元 + E2E |
| AC-12 可观测 | `events` 表 5 个漏斗事件 + pino 结构化日志 + Sentry（可选） | 集成（写入 events） |

首屏预算实测（`next build` 输出 + 真实 Chrome 传输量）：填写页 First Load JS **111 kB**（gzip），页面全部 script 传输约 150 kB，低于产品 6.2 的 200 kB 上限。为达成该预算，Sentry 客户端 SDK 改为「配置了 `NEXT_PUBLIC_SENTRY_DSN` 才在浏览器空闲时动态加载」，未配置时完全不进首屏包。

## 7. 关键机制

- **slug**：`randomBytes` 拒绝采样取 10 位 Base62，唯一索引 + DB 正则约束，冲突重试 3 次。
- **管理 token**：`randomBytes(32).toString('base64url')`（43 字符 / 256 bit），库中仅存 `HMAC-SHA256(APP_SECRET, "admin:"+token)`；管理链接 `/manage/{id}#t={token}`，前端读取后立即从地址栏清除并存入 `sessionStorage`。
- **防刷**：L1 签名 Cookie + localStorage 设备 ID；L2 `(poll_id, dedupe_key)` 部分唯一索引；L3 幂等键唯一约束 + 冲突回放；L4 IP 维度限频（不参与唯一性）；L5 创建限频；L6 长度/数量硬限制 + 纯文本渲染。
- **统计**：`answered` = 该题作答人数（分母），多选额外给 `totalSelections`，因此多选占比合计可 > 100%，界面已注明。
- **时间**：库内 `timestamptz` UTC；展示默认东八区并标注，浏览器端水合后切换为本地时区。

## 8. 部署（单 VPS + Docker Compose）

首次部署：

1. 安装 Docker + Compose 插件，创建 `/opt/voting`。
2. 交付代码（无远端推送凭据时用 bundle）：
   ```bash
   # 本地
   git bundle create votes.bundle --all
   scp votes.bundle user@host:/opt/voting/
   # 服务器
   cd /opt/voting && git clone votes.bundle app && cp app/* -r . 2>/dev/null || true
   ```
3. 写入 `.env`（`APP_SECRET`、`HASH_SALT` 用 `openssl rand -base64 32` 生成，只存服务器），设置 `PUBLIC_DOMAIN`。
4. 启动：
   ```bash
   docker compose up -d --build db
   docker compose run --rm migrate
   docker compose up -d app caddy
   curl -fsS https://<域名>/api/health
   ```
5. 外部探活每 5 分钟请求 `/api/health`，连续 2 次失败告警。

日常发布/回滚：`./scripts/deploy.sh <git-sha>`（备份 → 切代码 → migrate → 重启 app → 健康检查，失败自动回滚应用层）。迁移纪律：只增不删，禁止 `migrate reset`。

## 9. 运维

| 任务 | 命令 | 建议频率 |
| --- | --- | --- |
| 全量备份 | `docker compose exec -T db pg_dump -U app -d voting \| gzip > backups/$(date +%F_%H%M).sql.gz` | 每日 03:00 |
| 清理（软删除物理删除 / PII 抹除 / 事件过期） | `docker compose run --rm app node scripts/purge.mjs` | 每小时 |
| 计数校准 | `docker compose run --rm app node scripts/calibrate-counts.mjs` | 每周 |
| 健康检查 | `curl -fsS localhost:3000/api/health` | 持续 |
| 漏斗统计 | 查询 `events` 表按日聚合（`create_started`/`poll_published`/`poll_viewed`/`submit_succeeded`/`results_viewed`） | 按需 |

## 10. 安全与隐私

- 匿名：不收集姓名/手机号/邮箱，结果不含任何参与者维度字段；`ip_hash`/`ua_hash` 仅用于限频与排查，30 天后置空。
- 响应头：CSP、HSTS、`X-Content-Type-Options`、`Referrer-Policy: no-referrer`、`Permissions-Policy`、`X-Frame-Options: DENY`。
- 写接口校验 `Origin` 与 `PUBLIC_BASE_URL` 同源；请求体上限 32KB；非 JSON 返回 415。
- 日志脱敏：不记录管理 token、答案内容、设备 ID 与 IP 原文（只记 `ip_hash`）。
- 隐私与能力边界页面：`/privacy`（上线门槛项）。

## 11. 与架构文档的差异说明

| 项 | 架构文档 | 实现 | 原因 |
| --- | --- | --- | --- |
| `vs_done_{slug}` Cookie Path | `/v/{slug}` | `/` | 结果接口 `/api/polls/{slug}/results` 需要读取该 Cookie 才能实现「提交后可见」；Cookie 名已按 slug 隔离且只含签名后的 submissionId |
| 客户端 Sentry DSN | `SENTRY_DSN` | 服务端用 `SENTRY_DSN`，客户端用 `NEXT_PUBLIC_SENTRY_DSN` | Next 仅把 `NEXT_PUBLIC_*` 注入浏览器包 |
| 文本归一化 | NFKC | 存储用 NFC，仅选项去重用 NFKC 比较 | 避免把中文全角标点（，？）改成半角，影响展示 |
| 管理 token 校验 | `WHERE id AND hash` | 同左；额外区分「已删除 → 410」 | 满足 AC-10 的已删除文案 |
| 集成测试入口 | `vitest --project` | `vitest run tests/unit` / `tests/integration` | 保持 Vitest 2.x 兼容，脚本行为一致 |

## 12. 已知限制（P0 有意为之）

- 清理缓存/无痕/换设备可绕过「同设备限投一次」，文案不承诺「一人一票」。
- 管理链接是唯一凭证，丢失即失去管理权（P1 账号认领）。
- 提前截止不可撤回；不支持延长截止时间、发布后编辑（P1）。
- 只有单选/多选，无短文本/评分/图片选项（P1）。
- 限频在进程内存中，多实例部署前必须替换为 Redis（ADR-006）。

## 13. 提交与推送

本环境没有 GitHub 推送凭据，代码只做本地提交：

```bash
git log --oneline
# 在具备凭据的机器上：
git push origin master
```
