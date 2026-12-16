# 投票 / 问卷工具 MVP 技术设计（架构方案）

| 项目 | 内容 |
| --- | --- |
| 文档版本 | v1.0 |
| 状态 | 待评审（可据此直接实现） |
| 作者 | 架构师 |
| 更新日期 | 2026-12-16 |
| 上游文档 | `docs/product/voting-survey.md` v1.0（产品方案） |
| 技术栈 | Next.js 15（App Router）+ React 19 + TypeScript + PostgreSQL 16 + Prisma + Docker Compose |
| 适用范围 | P0（M0 内部可用、M1 MVP 上线），并对 P1 预留扩展点 |

---

## 0. 阅读指引

- 第 1–3 章：选型、架构、模块边界，供评审与研发分工。
- 第 4–6 章：数据模型、接口契约、关键机制，**研发按此实现，不另行发挥**。
- 第 7–10 章：工程结构、命令、环境变量、测试与 CI/部署，可直接照抄建骨架。
- 第 11–13 章：实施顺序（P0）、风险、待确认项。
- 文中 `[AC-xx]` 指产品方案第 6.1 节验收编号，`[F-xx]` 指第 3.1 节功能编号。

---

## 1. 设计目标与约束

### 1.1 要达成的目标

| 目标 | 落实方式 |
| --- | --- |
| 30 秒发起、免登录 | 单一全栈应用，创建即写库，用高熵管理 token 代替账号体系 |
| 移动端填写体验优先 | 填写页服务端渲染 + 极小客户端 JS，预算见 8.3 |
| 一条链接分享 | `/v/{slug}`，slug 与 id/token 完全解耦、不可枚举 |
| 数据准确 | 提交事务化 + 幂等键 + 去重唯一索引，统计口径 SQL 化 |
| 能快速上线 | 单仓库单进程 + 单台 VPS 的 Docker Compose，无 Kubernetes、无消息队列、无 Redis |
| 可演进 | 分层边界清晰：限频/去重/统计都有单点替换实现，P1 可换 Redis、加账号 |

### 1.2 硬约束

- 当前仓库为空，无既有技术栈、无 CI、无运行时依赖，技术选型自由。
- 本机无 GitHub 推送凭据：**架构阶段只做本地提交**，CI 与部署方案以文档 + 可执行脚本形式交付，无需 push 才能验证。
- 不修改 `.git` 与远端配置。
- 容量基线（产品 5.9 / 6.2）：单投票 10,000 次提交、峰值 50 QPS 提交、读接口 P95 ≤ 300ms、提交 P95 ≤ 500ms。
- 只有一名全栈工程师落地，**运维复杂度必须压到最低**：不使用需要专门运维的中间件。

### 1.3 非目标

- 不做微服务、不做读写分离、不做多地域。
- 不引入账号体系（P1）、不引入实时推送（P1 用轮询）。
- 不引入富文本、图片上传、文件存储。

---

## 2. 技术选型

### 2.1 选型结论一览

| 层次 | 选型 | 版本基线 | 一句话理由 |
| --- | --- | --- | --- |
| 语言 | TypeScript（strict） | 5.7+ | 前后端共享类型与校验规则，减少契约漂移 |
| 运行时 | Node.js LTS | 22.x | 与 Next.js 生产支持一致，单进程即可 |
| 全栈框架 | Next.js（App Router） | 15.x | 一个仓库同时产出 SSR 页面与 REST API，分享页需要 SSR/OG |
| UI 库 | React | 19.x | Next 15 默认，RSC 降低填写页 JS 体积 |
| 样式 | Tailwind CSS | 4.x | 无运行时、构建期裁剪，移动端快速还原低保真稿 |
| 表单/校验 | zod（共享 schema） + react-hook-form（仅创建页） | 3.x / 7.x | 同一份 schema 服务端复校验，杜绝前后端规则不一致 |
| 数据库 | PostgreSQL | 16.x | 强约束、事务、部分唯一索引、JSONB，单机足够 10k 提交 |
| ORM/迁移 | Prisma | 6.x | 类型安全、迁移可评审，聚合统计用 `$queryRaw` 兜底 |
| 日志 | pino（JSON 到 stdout） | 9.x | 结构化日志，容器场景零成本采集 |
| 错误监控 | Sentry（`@sentry/nextjs`） | 9.x | 前端 + 服务端统一捕获，P0 只需 DSN |
| 二维码 | `qrcode`（按需动态加载） | 1.5.x | 纯前端生成，避免额外接口 |
| 单元/集成测试 | Vitest | 2.x | 与 Vite 生态一致，启动快 |
| E2E | Playwright | 1.4x | 覆盖移动视口与真实浏览器流程 |
| 包管理 | pnpm | 9.x | 锁文件稳定、安装快、磁盘占用低 |
| 部署 | Docker Compose（app + postgres + caddy）+ 单台 VPS | — | 一条命令起全栈，TLS 由 Caddy 自动签发 |
| CI | GitHub Actions（提交但不依赖 push 才能用） | — | 标准方案；无凭据时走手工部署 runbook |

### 2.2 为什么是"单体全栈"而不是前后端分离

1. 分享链接要能被微信/IM 正确抓取标题与描述，必须有服务端渲染；Next.js 一个进程同时解决 SSR 和 API。
2. 只有一名研发，前后端分离会带来双份构建、CORS、契约同步、两套部署的固定成本，对 MVP 无收益。
3. 峰值 50 QPS、单投票 10k 提交，单进程 + 单库余量充足（见 12.1 容量估算）。
4. P1 若需拆分（例如统计服务），已按"服务层"隔离，届时抽走 `src/server/services/*` 即可。

### 2.3 备选方案与取舍

| 方案 | 优点 | 否决/未选原因 |
| --- | --- | --- |
| A. Vite + React SPA + Fastify API + PostgreSQL | 前后端解耦清晰、构建轻 | 两套工程两套部署；分享页 SSR/OG 需额外补；对单人团队成本更高 |
| B. Next.js + SQLite（单文件库） | 零数据库运维、本地极简 | 容器多副本/换机迁移与备份弱；高并发写有单写锁；未来上云要迁移 |
| C. Vercel + 托管 Postgres（Neon/Supabase） | 免运维、自动扩缩、预览环境好 | 依赖外网与付费额度；国内访问与合规不确定；本次环境无法验证部署链路 |
| D. 低代码/表单 SaaS 二次包装 | 上线最快 | 无法满足自定义规则（匿名、去重、幂等、结果可见性），不可控 |
| **E. Next.js 单体 + PostgreSQL + Docker Compose（选定）** | 一套代码一次部署；SSR 与 API 同源；数据库可平滑迁托管 | 需要一台 VPS 与基础运维（已用脚本 + Caddy 压到最低） |

### 2.4 架构决策记录（ADR）

> 后续重大变更按 `docs/architecture/adr/NNNN-*.md` 追加；以下为 P0 基线决策。

**ADR-001 采用 Next.js App Router 单体全栈**
- 背景：需要 SSR 分享页 + 免登录 API + 极短上线路径。
- 决策：单一 Next.js 应用，页面用 RSC，写操作与鉴权用 Route Handler。
- 备选：前后端分离（否决，见 2.3-A）；纯 SPA（否决，SEO/OG 与首屏指标受损）。
- 后果：需要约束"页面/接口不得直接写 SQL"，统一走服务层（见 3.3）；Next 大版本升级需专项验证。

**ADR-002 数据库选 PostgreSQL + Prisma**
- 背景：需要事务、唯一约束、部分唯一索引、聚合统计与软删除。
- 决策：PostgreSQL 16 单实例；Prisma 管 schema 与迁移，统计用参数化 `$queryRaw`。
- 备选：SQLite（容器化与并发扩展差）；MySQL（部分索引与 JSONB 支持弱）；MongoDB（统计与约束成本高）。
- 后果：新增一个需要备份的组件，备份与恢复演练纳入上线门槛（10.4）。

**ADR-003 组织者身份 = 管理 token（无账号），token 只存哈希、经 URL fragment 传递**
- 背景：免登录是核心定位；管理链接是唯一凭证。
- 决策：32 字节 CSPRNG → base64url（256 bit）作为 token；库中仅存 `HMAC-SHA256(APP_SECRET, token)`；管理链接 `/manage/{id}#t={token}`，fragment 不会发送到服务端，避免 token 进入访问日志/Referer；管理接口用 `Authorization: Bearer <token>`。
- 备选：token 存 query（否决：日志与 Referer 泄漏）；自设口令（弱口令风险）；必须登录（与定位冲突）。
- 后果：管理页无法 SSR 预取数据，改为挂载后请求（可接受，非 SEO 页面）；链接丢失即失去管理权，靠 P1 账号"认领"解决。

**ADR-004 去重以"设备 ID"为主，IP 仅用于限频（对产品 5.5 的显式修正）**
- 背景：产品建议 L2 用"IP + UA"做唯一性判定；但同一 Wi-Fi + 同型号手机（教室/办公室）会大量误伤，直接违背场景 A。
- 决策：唯一性判定用前端 `X-Device-Id`（localStorage UUID）哈希后的 `dedupe_key`；IP+UA 只用于计数型限频，不参与唯一约束。
- 后果：清缓存/无痕可绕过（产品已接受，文案不承诺一人一票）；换来 NAT 场景零误伤。

**ADR-005 部署形态：单 VPS + Docker Compose + Caddy**
- 背景：无既有运维体系，交付窗口短。
- 决策：2C4G VPS，`app`（Next standalone）、`db`（postgres:16-alpine，命名卷）、`caddy`（自动 HTTPS）；迁移以一次性容器执行。
- 备选：Vercel/Serverless（本次不可验证、外网依赖）；K8s（过重）。
- 后果：单点故障；P0 接受，靠每日备份 + 5 分钟可重建镜像的部署脚本兜底。

**ADR-006 限频在应用进程内实现，P1 可换 Redis**
- 背景：P0 单实例，引入 Redis 只为限频不划算。
- 决策：内存滑动窗口计数（LRU 上限 10 万 key），多实例前必须替换；接口层保留 `RateLimiter` 接口。
- 后果：进程重启计数清零（可接受）；扩到多副本时需先落地共享存储，写入上线检查清单。

**ADR-007 读走 RSC 直连服务层，写/鉴权/实时走 REST**
- 背景：避免为 SSR 页面多一跳 HTTP。
- 决策：填写页、分享页元数据由服务端组件调用服务层读库；提交、结果查询、管理操作走 REST；**服务端组件不得直接调用 Prisma，必须经 `src/server/services`**。
- 后果：同一份读逻辑需要同时被页面与 API 复用，服务层函数签名需稳定。

---

## 3. 系统架构与模块划分

### 3.1 逻辑架构

```mermaid
flowchart TB
  subgraph Browser["浏览器（移动优先）"]
    P1["首页 / 创建页"]
    P2["填写页 / 成功页"]
    P3["结果页"]
    P4["管理页 / 分享页"]
  end

  subgraph Next["Next.js 应用（单容器）"]
    direction TB
    subgraph UI["展示层 app/**"]
      SC["RSC 页面（SSR）"]
      CC["Client 组件（表单/交互）"]
    end
    subgraph API["接口层 app/api/** Route Handlers"]
      A1["POST /api/polls"]
      A2["GET /api/polls/{slug}"]
      A3["POST /api/polls/{slug}/submissions"]
      A4["GET /api/polls/{slug}/results"]
      A5["/api/manage/{id} (GET/PATCH/DELETE)"]
      A6["POST /api/events · GET /api/health"]
    end
    subgraph Domain["领域/服务层 src/server/services"]
      S1["pollService 创建/读取/截止/删除"]
      S2["submissionService 校验/幂等/去重/落库"]
      S3["resultService 聚合统计与可见性"]
    end
    subgraph Infra["基础设施层 src/server/*"]
      I1["db.ts Prisma"]
      I2["tokens.ts 哈希/签名"]
      I3["rate-limit.ts 内存限频"]
      I4["logger.ts pino"]
      I5["config.ts 环境变量校验"]
      I6["validation/ zod schemas"]
    end
  end

  DB[("PostgreSQL 16")]
  SENTRY["Sentry"]

  Browser -->|HTTPS| Next
  SC --> Domain
  API --> Domain
  Domain --> I1 --> DB
  Next -.错误上报.-> SENTRY
  A5 --> I2
  A1 --> I3
  A3 --> I3
```

### 3.2 模块职责

| 模块 | 职责 | 关键文件 | 不做什么 |
| --- | --- | --- | --- |
| 展示层-创建 | 动态题目/选项编辑、设置折叠、发布 | `app/create/page.tsx`、`src/components/create/*` | 不写校验规则（复用 zod schema） |
| 展示层-填写 | 渲染题目、必答校验、提交与错误定位 | `app/v/[slug]/page.tsx`、`src/components/fill/*` | 不做统计 |
| 展示层-结果 | 票数/占比/条形图、多选口径标注 | `app/v/[slug]/results/page.tsx`、`app/manage/[id]/page.tsx` | 不自己算分母（服务端算好） |
| 展示层-分享 | 分享链接、二维码、文案、管理链接保存提示 | `app/manage/[id]/share/page.tsx` | 不拼 slug/token |
| 接口层 | HTTP 语义、鉴权、限频、错误映射、日志埋点 | `app/api/**/route.ts` | 不直接写 SQL |
| 服务层 | 业务规则、事务边界、聚合查询 | `src/server/services/*.ts` | 不感知 HTTP（不读 Request、不写 Response） |
| 基础设施 | 连接、密钥、限频、校验 schema、配置 | `src/server/{db,tokens,rate-limit,config}.ts`、`src/server/validation/*` | 不含业务分支 |
| 清理任务 | 软删除物理清除、PII 到期抹除、事件过期删除 | `scripts/purge.mjs` | 不常驻，由宿主 cron 触发 |

依赖方向固定：`app/**` → `services` → `infra` → DB；**反向依赖一律禁止**。

### 3.3 关键代码约束（供实现评审）

1. `app/api/**/route.ts` 只允许：解析请求 → 调 `services` → 组织响应/错误。禁止出现 `prisma.`。
2. 所有响应统一经 `src/server/http/respond.ts`（含 `requestId`、`Cache-Control: no-store`）。
3. 所有入参先过 `src/server/validation/schemas.ts` 的 zod schema（客户端复用同一 schema）。
4. 数据库写操作必须在 `prisma.$transaction` 内完成"提交 + 明细 + 计数"三步。
5. 任何用户输入按纯文本存储与渲染；**全仓库禁止 `dangerouslySetInnerHTML`**，禁止富文本编辑器。
6. 时间一律 `timestamptz`，服务端算截止；前端只做展示与本地输入换算。

### 3.4 请求流程（提交）

```mermaid
sequenceDiagram
  autonumber
  participant B as 浏览器
  participant H as POST /api/polls/{slug}/submissions
  participant RL as 内存限频
  participant S as submissionService
  participant DB as PostgreSQL

  B->>H: JSON + X-Device-Id + idempotencyKey
  H->>H: Content-Type / Origin / 体积校验（≤32KB）
  H->>RL: 按 ip_hash 计数（10/min、50/day）
  RL-->>H: 通过 / 429
  H->>S: 入参 zod 校验（结构）
  S->>DB: SELECT poll by slug
  DB-->>S: poll（含 status/closes_at）
  S->>S: 状态与截止校验（服务端时间）
  S->>DB: 事务：题/选项归属校验 → INSERT submission → INSERT answers → submission_count+1
  alt 唯一约束冲突
    S-->>H: 幂等回放 或 ALREADY_SUBMITTED
  else 成功
    S-->>H: submissionId
  end
  H-->>B: 201 + Set-Cookie vs_done_{slug}（或 200 回放 / 409 / 410 / 422 / 429）
```

### 3.5 部署拓扑

```mermaid
flowchart LR
  U["用户（手机/桌面）"] -->|443 HTTPS| C["Caddy 容器<br/>自动证书 + 反代"]
  C -->|:3000| A["app 容器<br/>Next.js standalone"]
  A --> D[("db 容器<br/>PostgreSQL 16 + 命名卷")]
  A -.->|错误/性能| S["Sentry"]
  CR["宿主 cron"] -->|每日 03:00| BK["pg_dump → 异地对象存储"]
  CR -->|每小时| PG["scripts/purge.mjs 容器"]
  PG --> D
  MON["外部探活 /api/health"] --> C
```

---

## 4. 数据模型

### 4.1 ER 关系

```mermaid
erDiagram
  polls ||--o{ questions : "1:N"
  questions ||--o{ options : "1:N"
  polls ||--o{ submissions : "1:N"
  submissions ||--o{ answers : "1:N"
  questions ||--o{ answers : "1:N"
  options ||--o{ answers : "1:N"

  polls {
    uuid id PK
    varchar slug UK
    char admin_token_hash UK
    varchar title
    varchar description
    bool is_anonymous
    bool allow_multiple_submissions
    enum results_visibility
    enum status
    timestamptz closes_at
    timestamptz closed_at
    timestamptz deleted_at
    int submission_count
  }
  questions {
    uuid id PK
    uuid poll_id FK
    smallint position
    varchar title
    enum type
    bool required
  }
  options {
    uuid id PK
    uuid question_id FK
    smallint position
    varchar label
  }
  submissions {
    uuid id PK
    uuid poll_id FK
    varchar idempotency_key
    char dedupe_key
    char ip_hash
    char ua_hash
    timestamptz created_at
  }
  answers {
    uuid submission_id PK,FK
    uuid question_id FK
    uuid option_id PK,FK
  }
```

> `answers` 每行 = 一个被选中的选项（单选题也只有 1 行）。这样单选/多选统计口径一致，无需 JSON 解析。

### 4.2 Prisma Schema（可直接落地）

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

enum PollStatus {
  ACTIVE
  CLOSED
  DELETED
}

enum ResultVisibility {
  OWNER_ONLY
  AFTER_SUBMIT
  ALWAYS
}

enum QuestionType {
  SINGLE
  MULTIPLE
}

model Poll {
  id                String           @id @default(uuid()) @db.Uuid
  slug              String           @unique @db.VarChar(12)
  adminTokenHash    String           @unique @map("admin_token_hash") @db.Char(64)
  title             String           @db.VarChar(100)
  description       String?          @db.VarChar(500)
  isAnonymous       Boolean          @default(true) @map("is_anonymous")
  allowMultiple     Boolean          @default(false) @map("allow_multiple_submissions")
  resultsVisibility ResultVisibility @default(AFTER_SUBMIT) @map("results_visibility")
  status            PollStatus       @default(ACTIVE)
  closesAt          DateTime?        @map("closes_at") @db.Timestamptz(3)
  closedAt          DateTime?        @map("closed_at") @db.Timestamptz(3)
  deletedAt         DateTime?        @map("deleted_at") @db.Timestamptz(3)
  submissionCount   Int              @default(0) @map("submission_count")
  createdAt         DateTime         @default(now()) @map("created_at") @db.Timestamptz(3)
  updatedAt         DateTime         @updatedAt @map("updated_at") @db.Timestamptz(3)

  questions   Question[]
  submissions Submission[]

  @@index([status, closesAt])
  @@index([createdAt])
  @@map("polls")
}

model Question {
  id       String       @id @default(uuid()) @db.Uuid
  pollId   String       @map("poll_id") @db.Uuid
  position Int          @db.SmallInt
  title    String       @db.VarChar(200)
  type     QuestionType
  required Boolean      @default(true)

  poll    Poll     @relation(fields: [pollId], references: [id], onDelete: Cascade)
  options Option[]
  answers Answer[]

  @@unique([pollId, position])
  @@map("questions")
}

model Option {
  id         String   @id @default(uuid()) @db.Uuid
  questionId String   @map("question_id") @db.Uuid
  position   Int      @db.SmallInt
  label      String   @db.VarChar(80)

  question Question @relation(fields: [questionId], references: [id], onDelete: Cascade)
  answers  Answer[]

  @@unique([questionId, position])
  @@map("options")
}

model Submission {
  id             String   @id @default(uuid()) @db.Uuid
  pollId         String   @map("poll_id") @db.Uuid
  idempotencyKey String   @map("idempotency_key") @db.VarChar(64)
  dedupeKey      String?  @map("dedupe_key") @db.Char(64)
  ipHash         String?  @map("ip_hash") @db.Char(64)
  uaHash         String?  @map("ua_hash") @db.Char(64)
  createdAt      DateTime @default(now()) @map("created_at") @db.Timestamptz(3)

  poll    Poll     @relation(fields: [pollId], references: [id], onDelete: Cascade)
  answers Answer[]

  @@unique([pollId, idempotencyKey])
  @@index([pollId, createdAt])
  @@map("submissions")
}

model Answer {
  submissionId String @map("submission_id") @db.Uuid
  questionId   String @map("question_id") @db.Uuid
  optionId     String @map("option_id") @db.Uuid

  submission Submission @relation(fields: [submissionId], references: [id], onDelete: Cascade)
  question   Question   @relation(fields: [questionId], references: [id], onDelete: Cascade)
  option     Option     @relation(fields: [optionId], references: [id], onDelete: Cascade)

  @@id([submissionId, optionId])
  @@index([questionId, optionId])
  @@index([submissionId, questionId])
  @@map("answers")
}

model Event {
  id        BigInt   @id @default(autoincrement())
  name      String   @db.VarChar(40)
  pollId    String?  @map("poll_id") @db.Uuid
  props     Json?
  createdAt DateTime @default(now()) @map("created_at") @db.Timestamptz(3)

  @@index([name, createdAt])
  @@index([createdAt])
  @@map("events")
}
```

### 4.3 字段说明与约束

**polls**

| 字段 | 类型 | 约束/默认 | 说明 |
| --- | --- | --- | --- |
| `id` | uuid | PK | 内部主键，仅管理页路径使用，不对外作为分享标识 |
| `slug` | varchar(12) | unique, not null | 10 位 Base62 随机，分享页唯一标识 |
| `admin_token_hash` | char(64) | unique, not null | `HMAC-SHA256(APP_SECRET, token)` 十六进制；明文不入库 |
| `title` | varchar(100) | 1–100 字符 | 前后端同规则；PG 的 varchar 按字符计，中文与 emoji 计数正确 |
| `description` | varchar(500) | 可空，≤500 | 空字符串归一化为 NULL |
| `is_anonymous` | bool | 默认 true | 匿名仅影响展示口径，P0 未收集身份 |
| `allow_multiple_submissions` | bool | 默认 false | false 时写入 `dedupe_key` 并受唯一索引约束 |
| `results_visibility` | enum | 默认 `AFTER_SUBMIT` | `OWNER_ONLY` / `AFTER_SUBMIT` / `ALWAYS` |
| `status` | enum | 默认 `ACTIVE` | `ACTIVE` / `CLOSED` / `DELETED`；有效状态另按 `closes_at` 实时判定 |
| `closes_at` | timestamptz(3) | 可空 | 空 = 手动截止；存储 UTC |
| `closed_at` | timestamptz(3) | 可空 | 提前截止或定时任务置位的时间 |
| `deleted_at` | timestamptz(3) | 可空 | 软删除时间，30 天后物理删除 |
| `submission_count` | int | 默认 0 | 冗余计数，与提交同事务 +1，用于管理页与限流判断 |
| `created_at` / `updated_at` | timestamptz(3) | now / 自动 | 审计与保留策略 |

**questions / options**

| 字段 | 说明 |
| --- | --- |
| `position` | 0 起连续整数，创建时按提交顺序生成；渲染与排序依据 |
| `type` | `SINGLE` 恰好 1 项；`MULTIPLE` ≥1 项、不设上限 |
| `required` | 默认 true；false 时整题可空（不产生任何 answers 行） |
| `label` | 选项文本，≤80 字符；同题内去重（trim + NFKC 归一后比较） |

**submissions / answers**

| 字段 | 说明 |
| --- | --- |
| `idempotency_key` | 前端生成的 UUIDv4，`(poll_id, idempotency_key)` 唯一；网络重试命中则回放，不重复计数 |
| `dedupe_key` | `HMAC(APP_SECRET, "dedupe:{pollId}:{deviceId}")`；`allow_multiple_submissions=true` 时为 NULL |
| `ip_hash` / `ua_hash` | 防刷辅助，SHA-256 + 盐；30 天后置 NULL（保留策略） |
| `answers` | 复合主键 `(submission_id, option_id)` 天然防止同题重复选同一项 |

**events**

| 字段 | 说明 |
| --- | --- |
| `name` | `create_started` / `poll_published` / `poll_viewed` / `submit_succeeded` / `results_viewed` |
| `props` | 仅允许白名单键：`visibility`、`questionCount`、`source`；禁止写入任何答案内容或 IP |
| 保留 | 90 天后删除 |

### 4.4 索引设计

| 索引 | 承载查询 | 说明 |
| --- | --- | --- |
| `polls.slug` unique | 填写页/提交/结果按 slug 定位 | 唯一索引即查询路径，避免额外索引 |
| `polls.admin_token_hash` unique | 管理接口鉴权 | 由哈希反查投票，避免全表扫描 |
| `polls(status, closes_at)` | 定时截止任务 | 每轮扫描 `ACTIVE AND closes_at <= now()` |
| `polls(created_at)` | 保留策略/运营统计 | 低频 |
| `questions(poll_id, position)` unique | 渲染顺序 + 防重复位次 | 同时服务 `WHERE poll_id` 过滤 |
| `options(question_id, position)` unique | 渲染顺序 | — |
| `submissions(poll_id, idempotency_key)` unique | 幂等判定 | 冲突即回放 |
| **`submissions(poll_id, dedupe_key)` 部分唯一** | 同设备去重 | `WHERE dedupe_key IS NOT NULL`，Prisma schema 不支持部分索引，需迁移中手写 SQL |
| `submissions(poll_id, created_at)` | 参与人数时间序、导出（P1） | — |
| `answers(question_id, option_id)` | 结果聚合 | 覆盖统计查询的扫描路径 |
| `answers(submission_id, question_id)` | 单次提交回读 | — |
| `events(name, created_at)` | 漏斗查询 | — |

迁移中补充的部分唯一索引与检查约束（手写 SQL）：

```sql
-- 去重：仅当 dedupe_key 非空时生效
CREATE UNIQUE INDEX submissions_poll_dedupe_key
  ON submissions (poll_id, dedupe_key)
  WHERE dedupe_key IS NOT NULL;

-- 兜底长度约束（应用层 zod 已校验，DB 层防止绕过）
ALTER TABLE polls
  ADD CONSTRAINT polls_title_len      CHECK (char_length(title) BETWEEN 1 AND 100),
  ADD CONSTRAINT polls_desc_len       CHECK (description IS NULL OR char_length(description) <= 500),
  ADD CONSTRAINT polls_slug_len       CHECK (slug ~ '^[0-9A-Za-z]{10}$');

ALTER TABLE questions
  ADD CONSTRAINT questions_title_len  CHECK (char_length(title) BETWEEN 1 AND 200);

ALTER TABLE options
  ADD CONSTRAINT options_label_len    CHECK (char_length(label) BETWEEN 1 AND 80);

ALTER TABLE submissions
  ADD CONSTRAINT submissions_keys_len CHECK (char_length(idempotency_key) BETWEEN 8 AND 64);
```

### 4.5 结果聚合 SQL（唯一统计口径来源）

```sql
-- $1 = poll_id
WITH answered AS (
  SELECT q.id AS question_id, COUNT(DISTINCT a.submission_id) AS answered_count
  FROM questions q
  LEFT JOIN answers a ON a.question_id = q.id
  WHERE q.poll_id = $1
  GROUP BY q.id
), totals AS (
  SELECT a.question_id, COUNT(*) AS total_selections
  FROM answers a
  JOIN questions q2 ON q2.id = a.question_id
  WHERE q2.poll_id = $1
  GROUP BY a.question_id
)
SELECT q.position AS question_position,
       q.id       AS question_id,
       q.type,
       q.title,
       COALESCE(ans.answered_count, 0)  AS answered_count,
       o.position AS option_position,
       o.id       AS option_id,
       o.label,
       COUNT(a.submission_id)           AS votes,
       COALESCE(tot.total_selections, 0) AS total_selections
FROM questions q
JOIN options o              ON o.question_id = q.id
LEFT JOIN answers a         ON a.option_id = o.id
LEFT JOIN answered ans      ON ans.question_id = q.id
LEFT JOIN totals tot        ON tot.question_id = q.id
WHERE q.poll_id = $1
GROUP BY q.position, q.id, q.type, q.title, ans.answered_count,
         o.position, o.id, o.label, tot.total_selections
ORDER BY q.position ASC, votes DESC, o.position ASC;
```

服务层把行结果组装为：

- 单选题 `share = votes / answered_count`（分母为该题作答人数）。
- 多选题同上，但额外输出 `totalSelections`，前端展示"共 N 次选择"，并明确"占比 = 选择该选项人数 / 作答人数"，允许合计 > 100%。
- 排序：题目按 `position`；选项按 `votes` 降序、`position` 升序。
- `answered_count = 0` 时 `share = 0`，前端显示空态。

性能：10,000 提交 × 5 题 × 4 选项 ≈ 20 万 `answers` 行，命中 `answers(question_id, option_id)` 覆盖索引，单次聚合在毫秒级；P0 不加缓存，接口 `Cache-Control: no-store`。

### 4.6 状态机

```mermaid
stateDiagram-v2
  [*] --> ACTIVE: 创建并发布
  ACTIVE --> CLOSED: 到达 closes_at（定时任务/惰性判定）
  ACTIVE --> CLOSED: 组织者提前截止（PATCH close）
  ACTIVE --> DELETED: 组织者删除
  CLOSED --> DELETED: 组织者删除
  DELETED --> [*]: 30 天后物理删除
```

- **有效状态**统一由服务层函数 `resolveStatus(poll, now)` 计算：`DELETED` 优先 > `closed_at` 非空 > `closes_at <= now` > `ACTIVE`。DB 中的 `status` 由定时任务补齐，接口不依赖任务是否已跑，避免竞态。
- 已截止后：提交接口一律拒绝；结果读取不受影响（受可见性控制）；删除仍允许。

---

## 5. API 约定

### 5.1 通用规范

| 项 | 约定 |
| --- | --- |
| 基础路径 | 同源 `/api`，无 API 版本前缀（P0 单版本；破坏性变更走 `/api/v2`） |
| 内容类型 | 请求/响应均 `application/json; charset=utf-8`；非 JSON 的写请求返回 415 |
| 鉴权 | 管理接口 `Authorization: Bearer <manageToken>`；公共接口无鉴权 |
| 时间 | 一律 ISO 8601 UTC，毫秒精度，如 `2026-12-20T10:00:00.000Z` |
| 命名 | JSON 字段 camelCase；DB 字段 snake_case（Prisma `@map` 转换） |
| 响应头 | `Cache-Control: no-store`、`X-Request-Id`、限频接口附 `X-RateLimit-*` |
| 请求大小 | ≤ 32KB（`MAX_BODY_BYTES`），超限 413 |
| CSRF | 写请求校验 `Origin` 等于 `PUBLIC_BASE_URL`（同源部署，防跨站提交）；不使用跨站 Cookie 鉴权 |
| 日志脱敏 | 不记录 `manageToken`、`answers` 内容、`X-Device-Id` 原文、IP 原文（只记 `ip_hash` 前 8 位） |

### 5.2 统一错误结构

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "提交内容校验失败",
    "fields": [
      { "path": "answers[0].optionIds", "code": "REQUIRED", "questionId": "0b6b...e1" }
    ],
    "requestId": "r_01J8Z3K9"
  }
}
```

`fields` 仅在 `VALIDATION_FAILED` 出现；`message` 为可直接展示的中文文案，不包含堆栈/SQL。

### 5.3 错误码表

| HTTP | code | 触发场景 | 前端处理 |
| --- | --- | --- | --- |
| 400 | `INVALID_JSON` | 请求体不是合法 JSON | 通用错误提示 + 重试 |
| 401 | `TOKEN_MISSING` | 管理接口未带 token | 展示"无管理权限"页 |
| 401 | `TOKEN_INVALID` | token 不匹配 | 同上，不清除本地已填内容 |
| 403 | `RESULTS_FORBIDDEN` | 结果可见性为"仅组织者"或"提交后可见"但未提交 | 结果页展示引导文案 |
| 404 | `POLL_NOT_FOUND` | slug/id 不存在 | "链接无效"状态页 |
| 405 | `METHOD_NOT_ALLOWED` | 方法不支持 | 通用错误 |
| 409 | `POLL_CLOSED` | 已到截止时间或已提前截止 | "已截止"状态页 + 结果入口（若公开） |
| 409 | `ALREADY_SUBMITTED` | 同设备已提交且未允许重复 | "你已提交过"提示 + 结果入口 |
| 410 | `POLL_DELETED` | 已软删除 | "已删除"状态页 |
| 413 | `PAYLOAD_TOO_LARGE` | 请求体超限 | 通用错误 |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | 非 JSON | 通用错误 |
| 422 | `VALIDATION_FAILED` | 字段/业务校验失败，含 `fields` | 定位到具体题目/字段 |
| 429 | `RATE_LIMITED` | 超出限频，附 `Retry-After` 秒 | "操作过于频繁，请稍后再试" |
| 500 | `INTERNAL` | 未捕获异常（已上报 Sentry） | 通用错误 + 重试，展示 `requestId` |

### 5.4 接口清单

| # | 方法 | 路径 | 鉴权 | 用途 |
| --- | --- | --- | --- | --- |
| 1 | POST | `/api/polls` | 无 | 创建并发布投票 |
| 2 | GET | `/api/polls/{slug}` | 无 | 填写页数据（公开视图） |
| 3 | POST | `/api/polls/{slug}/submissions` | 无 | 提交作答 |
| 4 | GET | `/api/polls/{slug}/results` | 视可见性 | 结果数据 |
| 5 | GET | `/api/manage/{id}` | Bearer | 管理详情（含结果与分享信息） |
| 6 | PATCH | `/api/manage/{id}` | Bearer | 提前截止（P0 唯一可变更操作） |
| 7 | DELETE | `/api/manage/{id}` | Bearer | 软删除 |
| 8 | POST | `/api/events` | 无 | 漏斗事件上报（`sendBeacon`） |
| 9 | GET | `/api/health` | 无 | 健康检查（DB 连通 + 版本） |

---

### 5.5 `POST /api/polls` 创建并发布

请求头：`Content-Type: application/json`

```json
{
  "title": "周五团建去哪吃？",
  "description": "本周五晚上，人均 100 内",
  "isAnonymous": true,
  "allowMultipleSubmissions": false,
  "resultsVisibility": "AFTER_SUBMIT",
  "closesAt": "2026-12-20T10:00:00.000Z",
  "questions": [
    {
      "title": "去哪吃？",
      "type": "single",
      "required": true,
      "options": ["烧烤", "火锅", "日料", "家常菜"]
    },
    {
      "title": "可参加的时间（可多选）",
      "type": "multiple",
      "required": true,
      "options": ["周五 18:30", "周五 19:00", "周六 12:00"]
    }
  ]
}
```

校验规则：

| 字段 | 规则 | 失败文案示例 |
| --- | --- | --- |
| `title` | trim 后 1–100 字符 | "请填写标题（100 字以内）" |
| `description` | ≤500，空串转 null | "说明不能超过 500 字" |
| `questions` | 1–10 题 | "至少添加 1 道题目，最多 10 道" |
| `questions[].title` | 1–200 字符 | "第 2 题的题目不能为空" |
| `questions[].type` | `single` / `multiple` | — |
| `questions[].options` | 2–10 项，每项 1–80 字符，同题去重后不重复 | "第 1 题至少需要 2 个选项" |
| `closesAt` | 可空；非空必须 > 服务端 now | "截止时间必须晚于当前时间" |
| `resultsVisibility` | 枚举 | — |

响应 `201 Created`：

```json
{
  "poll": {
    "id": "5f0a1c62-9c1f-4a54-9c0f-2b7d5c8e1a33",
    "slug": "K7mQ2xR9pA",
    "title": "周五团建去哪吃？",
    "status": "active",
    "closesAt": "2026-12-20T10:00:00.000Z",
    "shareUrl": "https://polls.example.com/v/K7mQ2xR9pA",
    "manageUrl": "https://polls.example.com/manage/5f0a1c62-9c1f-4a54-9c0f-2b7d5c8e1a33#t=c2VjcmV0LXRva2Vu..."
  },
  "manageToken": "c2VjcmV0LXRva2VuLTMxLWJ5dGVz..."
}
```

实现要点：

1. 事务内写 `polls` + `questions` + `options`，`position` 由数组下标生成。
2. slug：`randomBytes` → Base62 取 10 位；唯一冲突重试最多 3 次，仍失败返回 500。
3. token：`randomBytes(32).toString('base64url')`（43 字符），响应返回明文一次，库中只存哈希；日志不得打印响应体。
4. 限频：`create:{ip_hash}` 20 次/小时（`RATE_LIMIT_CREATE_PER_HOUR`）。
5. 埋点：`poll_published`（props：`questionCount`、`visibility`）。

---

### 5.6 `GET /api/polls/{slug}` 填写页数据

响应 `200`：

```json
{
  "poll": {
    "slug": "K7mQ2xR9pA",
    "title": "周五团建去哪吃？",
    "description": "本周五晚上，人均 100 内",
    "status": "active",
    "isAnonymous": true,
    "resultsVisibility": "AFTER_SUBMIT",
    "closesAt": "2026-12-20T10:00:00.000Z",
    "createdAt": "2026-12-16T08:12:00.000Z",
    "questions": [
      {
        "id": "0b6b3a76-2b1e-4c6a-9c6e-3f0f2a1b7c11",
        "position": 0,
        "title": "去哪吃？",
        "type": "single",
        "required": true,
        "options": [
          { "id": "a1b2c3d4-0000-4000-8000-000000000001", "position": 0, "label": "烧烤" },
          { "id": "a1b2c3d4-0000-4000-8000-000000000002", "position": 1, "label": "火锅" }
        ]
      }
    ]
  },
  "viewer": {
    "hasSubmitted": true,
    "canViewResults": true
  }
}
```

- `poll.status` 为**有效状态**：`active` / `closed`（已删除直接 410，不进此处）。
- `viewer` 由 `vs_done_{slug}` Cookie 校验得出，用于：隐藏表单、展示"已提交"、决定结果入口。
- `canViewResults`：`ALWAYS` 为 true；`AFTER_SUBMIT` 取决于 `hasSubmitted`；`OWNER_ONLY` 恒 false。
- 不返回 `id`、`adminTokenHash`、`submissionCount`、任何参与者信息。
- 已软删除 → `410 POLL_DELETED`；不存在 → `404 POLL_NOT_FOUND`。

---

### 5.7 `POST /api/polls/{slug}/submissions` 提交

请求头：

```
Content-Type: application/json
X-Device-Id: 8f14e45f-ea3d-4c1b-9a2e-6d5c4b3a2918
```

请求体：

```json
{
  "idempotencyKey": "1c9a7f3e-5b2d-4c8a-9e1f-0a2b3c4d5e6f",
  "answers": [
    { "questionId": "0b6b3a76-2b1e-4c6a-9c6e-3f0f2a1b7c11", "optionIds": ["a1b2c3d4-0000-4000-8000-000000000002"] },
    { "questionId": "7d8e9f00-1111-4222-8333-444455556666", "optionIds": ["b1b2c3d4-0000-4000-8000-000000000001", "b1b2c3d4-0000-4000-8000-000000000002"] }
  ]
}
```

成功 `201`：

```json
{
  "submissionId": "e2f3a4b5-6c7d-4e8f-9a0b-1c2d3e4f5a6b",
  "accepted": true,
  "resultsAvailable": true
}
```

响应同时下发：

```
Set-Cookie: vs_done_K7mQ2xR9pA=<submissionId>.<sig>; Path=/v/K7mQ2xR9pA; Max-Age=15552000; HttpOnly; Secure; SameSite=Lax
```

需要处理的组合：

| 情况 | 行为 | 响应 |
| --- | --- | --- |
| 同一 `idempotencyKey` 重放 | 不再写库，返回原 `submissionId` | `200`，`"accepted": true` |
| 同设备重复（`dedupe_key` 冲突），且未允许重复 | 不写库 | `409 ALREADY_SUBMITTED` |
| `allow_multiple_submissions=true` | `dedupe_key` 为 NULL，无唯一约束，可重复提交 | `201` |
| 已截止 / 已提前截止 | 不写库 | `409 POLL_CLOSED` |
| 已删除 | 不写库 | `410 POLL_DELETED` |
| 必答未答 / 多选 0 项 / 选项不属于该题 / 单选多选 | 不写库 | `422 VALIDATION_FAILED` + `fields` |
| 超过 10/min 或 50/day | 不写库 | `429 RATE_LIMITED` + `Retry-After` |

实现要点：

1. `ip_hash = SHA256(salt + "ip:" + clientIp)`；`ua_hash = SHA256(salt + "ua:" + userAgent)`。
2. 设备标识：优先 `X-Device-Id`（须为 UUID）；缺失/非法时由服务端下发 `vs_did` Cookie（随机 UUID，1 年，`HttpOnly`）并用之，**同一请求内保持一致**。
3. `dedupeKey = HMAC(APP_SECRET, "dedupe:" + pollId + ":" + deviceId)`，`allowMultiple` 为 true 时置 NULL。
4. 事务顺序：`SELECT poll` → 状态判定 → 校验答案归属（一次查询拉取该 poll 的题/选项集合）→ `INSERT submission` → `createMany answers` → `UPDATE polls SET submission_count = submission_count + 1`。
5. 捕获 Prisma `P2002`，按 `meta.target` 区分 `(poll_id, idempotency_key)` 与 `(poll_id, dedupe_key)`，分别回放/409。
6. `answers` 校验：`questionId` 必须属于该投票且不重复；`optionIds` 每项属于该题；单选长度必须为 1；多选 ≥1；必答题必须有 ≥1 项。
7. 埋点：`submit_succeeded`（props 仅 `questionCount`）。

---

### 5.8 `GET /api/polls/{slug}/results` 结果

鉴权判定顺序（服务层 `assertCanViewResults`）：

1. 携带有效管理 token → 放行（管理页复用此接口亦可）。
2. `resultsVisibility = ALWAYS` → 放行。
3. `AFTER_SUBMIT` 且 `vs_done_{slug}` 签名有效且 submission 属于该 poll → 放行。
4. 其余 → `403 RESULTS_FORBIDDEN`。

响应 `200`：

```json
{
  "poll": {
    "slug": "K7mQ2xR9pA",
    "title": "周五团建去哪吃？",
    "status": "closed",
    "closesAt": "2026-12-20T10:00:00.000Z",
    "closedAt": "2026-12-20T10:00:02.000Z",
    "resultsVisibility": "AFTER_SUBMIT"
  },
  "summary": {
    "submissions": 18,
    "lastSubmissionAt": "2026-12-20T09:58:31.000Z"
  },
  "questions": [
    {
      "id": "0b6b3a76-2b1e-4c6a-9c6e-3f0f2a1b7c11",
      "position": 0,
      "title": "去哪吃？",
      "type": "single",
      "answered": 18,
      "totalSelections": 18,
      "options": [
        { "id": "a1b2c3d4-0000-4000-8000-000000000002", "label": "火锅", "votes": 9, "share": 0.5 },
        { "id": "a1b2c3d4-0000-4000-8000-000000000001", "label": "烧烤", "votes": 5, "share": 0.2778 }
      ]
    },
    {
      "id": "7d8e9f00-1111-4222-8333-444455556666",
      "position": 1,
      "title": "可参加的时间（可多选）",
      "type": "multiple",
      "answered": 18,
      "totalSelections": 31,
      "options": [
        { "id": "b1b2c3d4-0000-4000-8000-000000000001", "label": "周五 18:30", "votes": 14, "share": 0.7778 }
      ]
    }
  ]
}
```

- `share` 为 0–1 小数，前端 `Math.round(share * 100)` 展示；分母为 `answered`，无作答时为 0。
- 多选题额外暴露 `totalSelections`，前端文案："{answered} 人参与，共 {totalSelections} 次选择"。
- `submissions` 来自 `polls.submission_count`（同事务维护），与 `COUNT(*)` 一致；迁移后首次上线可跑一次校准脚本。
- 缓存：`no-store`；P1 再引入 ETag / 自动刷新。

---

### 5.9 `GET /api/manage/{id}` 管理详情

请求头：`Authorization: Bearer <manageToken>`

响应 `200`：

```json
{
  "poll": {
    "id": "5f0a1c62-9c1f-4a54-9c0f-2b7d5c8e1a33",
    "slug": "K7mQ2xR9pA",
    "title": "周五团建去哪吃？",
    "description": "本周五晚上，人均 100 内",
    "status": "active",
    "isAnonymous": true,
    "allowMultipleSubmissions": false,
    "resultsVisibility": "AFTER_SUBMIT",
    "closesAt": "2026-12-20T10:00:00.000Z",
    "closedAt": null,
    "createdAt": "2026-12-16T08:12:00.000Z",
    "submissionCount": 18,
    "shareUrl": "https://polls.example.com/v/K7mQ2xR9pA",
    "manageUrl": "https://polls.example.com/manage/5f0a1c62-9c1f-4a54-9c0f-2b7d5c8e1a33#t=..."
  },
  "questions": [
    {
      "id": "0b6b3a76-2b1e-4c6a-9c6e-3f0f2a1b7c11",
      "position": 0,
      "title": "去哪吃？",
      "type": "single",
      "required": true,
      "answered": 18,
      "totalSelections": 18,
      "options": [
        { "id": "a1b2c3d4-0000-4000-8000-000000000002", "label": "火锅", "votes": 9, "share": 0.5 }
      ]
    }
  ]
}
```

鉴权实现：`adminTokenHash = HMAC(APP_SECRET, token)`，`SELECT ... WHERE id = $id AND admin_token_hash = $hash`；查不到统一返回 `401 TOKEN_INVALID`（不区分 id 不存在与 token 错误，防探测）。

---

### 5.10 `PATCH /api/manage/{id}` 提前截止

```json
{ "action": "close" }
```

- 幂等：已是 `CLOSED` 返回 `200` 与当前状态（不报错）。
- 已删除 → `410`；`action` 非 `close` → `422`（P1 的编辑功能另立接口）。
- 成功后 `status = CLOSED`、`closed_at = now()`；不可撤回。
- 响应：`200 { "poll": { "id": "...", "status": "closed", "closedAt": "..." } }`。

### 5.11 `DELETE /api/manage/{id}` 软删除

- 置 `status = DELETED`、`deleted_at = now()`；不立即删数据。
- 所有公共访问立即 `410 POLL_DELETED`。
- 响应：`204 No Content`；重复删除返回 `204`（幂等）。

### 5.12 `POST /api/events` 事件上报

```json
{ "name": "poll_viewed", "pollId": "5f0a1c62-...", "props": { "source": "share" } }
```

- `name` 仅接受白名单 5 个；`props` 仅接受白名单键，超限裁剪。
- 客户端用 `navigator.sendBeacon('/api/events', blob)`，失败静默。
- 限频 30 次/分钟/IP；批量场景由前端合并（同一事件 500ms 内去重）。
- 响应 `204`；不因写入失败阻塞任何业务流程（捕获异常仅记日志）。

### 5.13 `GET /api/health`

```json
{ "status": "ok", "version": "0.1.0", "db": "ok", "uptime": 1234 }
```

- `SELECT 1` 探测数据库；失败返回 `503 { "status": "degraded", "db": "down" }`。
- 不鉴权、不含敏感信息；供 Caddy/外部探活使用。

---

## 6. 关键机制

### 6.1 分享 slug

| 项 | 方案 |
| --- | --- |
| 生成 | `crypto.randomBytes(16)` 取前 10 个 Base62 字符（拒绝采样保证均匀），熵 ≈ 59.5 bit |
| 约束 | `polls.slug` 唯一索引 + DB 正则 `^[0-9A-Za-z]{10}$` |
| 碰撞 | 唯一冲突重试最多 3 次，仍失败 500 并告警（概率可忽略） |
| 不可枚举 | 不使用自增 ID；`404` 对不存在/格式非法返回同一响应与相近耗时 |
| 展示 | `/v/{slug}`；OG 元数据由 RSC `generateMetadata` 输出标题与说明（纯文本转义） |

### 6.2 管理 token

| 项 | 方案 |
| --- | --- |
| 生成 | `crypto.randomBytes(32).toString('base64url')` → 43 字符，256 bit（产品要求 ≥128 bit） |
| 存储 | 仅存 `HMAC-SHA256(APP_SECRET, "admin:" + token)` 的 64 位十六进制 |
| 校验 | 按 `(id, hash)` 查询；命中即通过；不做明文比较、不回显 token |
| 传递 | 管理链接 `#t=<token>`（fragment 不上送服务端）→ 前端读取后放 `Authorization` 头，并写入 `sessionStorage` 以便刷新 |
| 泄漏防护 | `Referrer-Policy: no-referrer`；接口响应 `no-store`；日志与 Sentry 过滤 `Authorization` 与 `#t=`；分享链接与 slug 无法推导 token |
| 丢失 | P0 明示"唯一凭证，请保存"；P1 账号体系支持认领 |

### 6.3 匿名实现

- 不收集姓名/手机号/邮箱，无账号表。
- 结果接口与页面不返回任何参与者维度字段（无姓名、无设备指纹、无提交时间列表）。
- `ip_hash`/`ua_hash` 仅用于限频与滥用排查：不入结果、不入事件、30 天后由清理任务置 NULL。
- 前端不加载任何第三方统计/广告脚本；Sentry 关闭 `sendDefaultPii`，不采集 IP 与请求体。
- 隐私页固定表述："不收集参与者身份信息；为防滥用会短期保存不可逆的哈希标识，30 天内清除；不承诺一人一票。"

### 6.4 防刷与重复提交

分层策略（与产品 5.5 对齐，唯一性口径按 ADR-004 修正）：

| 层 | 机制 | 强度 | 落点 |
| --- | --- | --- | --- |
| L1 | 成功后下发 `vs_done_{slug}` 签名 Cookie + `localStorage` 标记 | 中 | 拦截普通用户误重复；前端直接展示"已提交" |
| L2 | `(poll_id, dedupe_key)` 部分唯一索引（设备维度） | 强（同设备） | 数据库兜底，并发下也不会重复计数 |
| L3 | `(poll_id, idempotency_key)` 唯一 + 冲突回放 | 强（重试） | 网络抖动/连点不产生重复提交 |
| L4 | `ip_hash` 计数限频：提交 10/min、50/day | 中 | 拦脚本批量；**不参与唯一性判定**，避免 NAT 误伤 |
| L5 | 创建限频 20/h/IP | 中 | 防垃圾创建 |
| L6 | 输入长度/数量硬限制 + 纯文本渲染 | 强 | 防 XSS 与超大 payload |

明确不做的：设备指纹、验证码（P1 视滥用数据再评估 Cloudflare Turnstile）、手机号验证（P2）。

绕过面与话术：清缓存/换设备/无痕可绕过 L1/L2 —— 产品文案统一为"同一设备默认限投一次"，不承诺"一人一票"；结果页只展示参与人数，不展示拦截次数。

实现细节：

- `clientIp` 仅在 `TRUST_PROXY=true` 时读取 Caddy 注入的 `X-Real-IP`，否则用 socket 地址，避免伪造头绕过限频。
- 限频键：`submit:{ipHash}`、`create:{ipHash}`、`events:{ipHash}`；固定窗口 + LRU 上限 10 万键，每 5 分钟清理过期桶。
- 超限统一 `429` + `Retry-After`，文案可读，不暴露剩余额度细节（避免探测）。

### 6.5 截止时间与幂等语义

- 创建时 `closes_at > now()` 校验（服务端时间），提交时再次校验，双重保险。
- 前端 `datetime-local` → `new Date(value).toISOString()` 存 UTC；展示时 `Intl.DateTimeFormat` 按浏览器时区并附绝对时间。
- 每小时定时任务把 `ACTIVE AND closes_at <= now()` 置为 `CLOSED`（仅用于运营统计与列表），接口不依赖它（`resolveStatus` 惰性判定）。
- 幂等键生命周期：进入填写页时在 `sessionStorage` 生成 `vs_idem_{slug}`，首次提交沿用；成功后清除。失败重试复用同一键。

### 6.6 内容安全

- 存储：原样文本（trim、NFKC 归一、去除 `\u0000-\u001F` 控制字符），不做 HTML 转义（避免二次转义）。
- 渲染：React 默认转义；全仓库禁用 `dangerouslySetInnerHTML`（ESLint 规则 `react/no-danger` 开启）。
- 响应头：`Content-Security-Policy` 第二期上 nonce；P0 至少 `default-src 'self'; img-src 'self' data:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`（Next 的内联脚本需 `'unsafe-inline'` 或 nonce，P0 先在预发验证再收紧）。
- 其他头：`Strict-Transport-Security`、`X-Content-Type-Options: nosniff`、`Referrer-Policy: no-referrer`、`Permissions-Policy: geolocation=(), camera=(), microphone=()`。

---

## 7. 工程结构与运行

### 7.1 目录结构

```
hello/
├── app/
│   ├── layout.tsx                     # 全局布局、字体（系统字体，不加载 Web Font）
│   ├── page.tsx                       # 首页：创建入口
│   ├── globals.css                    # Tailwind 入口
│   ├── create/page.tsx                # 创建页（Client）
│   ├── v/
│   │   └── [slug]/
│   │       ├── page.tsx               # 填写页（RSC + Client 表单岛）
│   │       ├── done/page.tsx          # 提交成功页
│   │       └── results/page.tsx       # 参与者结果页
│   ├── manage/
│   │   └── [id]/
│   │       ├── page.tsx               # 管理页（Client，读 #t=）
│   │       └── share/page.tsx         # 分享页（Client）
│   ├── privacy/page.tsx               # 隐私与能力边界说明（上线门槛）
│   ├── api/
│   │   ├── health/route.ts
│   │   ├── events/route.ts
│   │   └── polls/
│   │       ├── route.ts               # POST 创建
│   │       └── [slug]/
│   │           ├── route.ts           # GET 公开详情
│   │           ├── submissions/route.ts
│   │           └── results/route.ts
│   └── api/
│       └── manage/[id]/route.ts       # GET / PATCH / DELETE（Bearer 鉴权）
├── src/
│   ├── components/
│   │   ├── create/                    # 题目编辑器、选项编辑器、设置面板
│   │   ├── fill/                      # 题目渲染、选项控件、提交栏
│   │   ├── results/                   # 结果列表、占比条、空态
│   │   └── ui/                        # Button / Input / Toast 等原子组件
│   ├── server/
│   │   ├── config.ts                  # 环境变量读取 + zod 校验（启动即失败）
│   │   ├── db.ts                      # Prisma 单例
│   │   ├── logger.ts                  # pino
│   │   ├── tokens.ts                  # slug / manage token / HMAC / 签名 Cookie
│   │   ├── rate-limit.ts              # 内存限频
│   │   ├── request.ts                 # clientIp、requestId、Origin 校验
│   │   ├── http/{errors.ts,respond.ts}
│   │   ├── validation/schemas.ts      # 客户端服务端共用
│   │   └── services/
│   │       ├── poll-service.ts        # create/getBySlug/resolveStatus/close/softDelete
│   │       ├── submission-service.ts  # submit/validate/idempotency/dedupe
│   │       ├── result-service.ts      # aggregate/visible
│   │       └── event-service.ts
│   └── lib/
│       ├── api-client.ts              # fetch 封装（错误映射、重试、幂等键）
│       ├── device.ts                  # deviceId 生成与读取
│       ├── time.ts                    # UTC/本地换算、格式化
│       └── constants.ts               # 文案与限制常量（与 schema 同源）
├── prisma/
│   ├── schema.prisma
│   ├── migrations/                    # 含手写部分唯一索引与 CHECK
│   └── seed.ts                        # 仅本地：示例投票
├── scripts/
│   ├── purge.mjs                      # 过期清理（软删除物理删除 / PII 抹除 / 事件清理）
│   └── calibrate-counts.mjs           # 校准 submission_count
├── tests/
│   ├── unit/                          # Vitest
│   ├── integration/                   # Vitest + 真实 Postgres
│   └── e2e/                           # Playwright
├── docs/
│   ├── product/voting-survey.md
│   └── architecture/voting-survey.md  # 本文
├── public/                            # favicon、og 默认图
├── Dockerfile
├── docker-compose.yml
├── Caddyfile
├── .env.example
├── .github/workflows/ci.yml
├── package.json
├── pnpm-lock.yaml
├── tsconfig.json
├── next.config.ts
├── vitest.config.ts
├── playwright.config.ts
├── eslint.config.mjs
└── README.md
```

> 路由命名决策：`app/api/polls/[slug]/...` 与 `app/api/polls/[id]/admin/...` 在同一动态段下使用两种参数命名，Next.js 会视为冲突。因此管理接口独立到 `/api/manage/[id]` 命名空间，公共接口保持 `[slug]`，两者语义也自然分离：

| 方法 | 最终路径 |
| --- | --- |
| POST | `/api/polls` |
| GET | `/api/polls/{slug}` |
| POST | `/api/polls/{slug}/submissions` |
| GET | `/api/polls/{slug}/results` |
| GET/PATCH/DELETE | `/api/manage/{id}` |

### 7.2 package.json 基线

```json
{
  "name": "hello-voting",
  "private": true,
  "engines": { "node": ">=22" },
  "scripts": {
    "dev": "next dev",
    "build": "prisma generate && next build",
    "start": "next start -p ${PORT:-3000}",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run --project unit",
    "test:integration": "vitest run --project integration",
    "test:e2e": "playwright test",
    "db:migrate": "prisma migrate dev",
    "db:deploy": "prisma migrate deploy",
    "db:seed": "tsx prisma/seed.ts",
    "purge": "node scripts/purge.mjs"
  },
  "dependencies": {
    "@prisma/client": "^6",
    "@sentry/nextjs": "^9",
    "next": "^15",
    "pino": "^9",
    "qrcode": "^1.5",
    "react": "^19",
    "react-dom": "^19",
    "react-hook-form": "^7",
    "zod": "^3"
  },
  "devDependencies": {
    "@playwright/test": "^1.4",
    "@types/node": "^22",
    "@types/qrcode": "^1.5",
    "@types/react": "^19",
    "eslint": "^9",
    "eslint-config-next": "^15",
    "pino-pretty": "^13",
    "prisma": "^6",
    "tailwindcss": "^4",
    "@tailwindcss/postcss": "^4",
    "tsx": "^4",
    "typescript": "^5.7",
    "vitest": "^2"
  }
}
```

### 7.3 构建与运行命令

```bash
# 本地开发
corepack enable && pnpm install
cp .env.example .env            # 填 DATABASE_URL / APP_SECRET
docker compose up -d db         # 只起数据库
pnpm db:migrate
pnpm db:seed                    # 可选
pnpm dev                        # http://localhost:3000

# 质量门禁
pnpm lint && pnpm typecheck && pnpm test
pnpm test:integration           # 需要本地 Postgres
pnpm test:e2e                   # 自动起 next start

# 生产
pnpm build && pnpm start
docker compose up -d --build
docker compose run --rm migrate # prisma migrate deploy
curl -fsS localhost:3000/api/health
```

### 7.4 环境变量清单

| 变量 | 必填 | 示例 | 说明 |
| --- | --- | --- | --- |
| `NODE_ENV` | 是 | `production` | 影响 Next 构建与 Cookie `Secure` |
| `PORT` | 否 | `3000` | 容器内监听端口 |
| `PUBLIC_BASE_URL` | 是 | `https://polls.example.com` | 生成分享/管理链接；`Origin` 校验基准 |
| `DATABASE_URL` | 是 | `postgresql://app:***@db:5432/voting?schema=public` | Prisma 连接串 |
| `APP_SECRET` | 是 | 32+ 字节随机（base64） | 管理 token HMAC、去重与 Cookie 签名的主密钥；轮换需兼容期（P1） |
| `HASH_SALT` | 是 | 随机字符串 | `ip_hash`/`ua_hash` 盐（与 APP_SECRET 分离，便于独立轮换） |
| `TRUST_PROXY` | 否 | `true` | 是否信任反代注入的 `X-Real-IP` |
| `RATE_LIMIT_CREATE_PER_HOUR` | 否 | `20` | 每 IP 每小时创建数 |
| `RATE_LIMIT_SUBMIT_PER_MIN` | 否 | `10` | 每 IP 每分钟提交数 |
| `RATE_LIMIT_SUBMIT_PER_DAY` | 否 | `50` | 每 IP 每天提交数 |
| `RATE_LIMIT_EVENTS_PER_MIN` | 否 | `30` | 事件上报限频 |
| `MAX_BODY_BYTES` | 否 | `32768` | 请求体上限 |
| `RETENTION_PII_DAYS` | 否 | `30` | `ip_hash`/`ua_hash` 抹除期限 |
| `RETENTION_EVENT_DAYS` | 否 | `90` | 事件表保留期 |
| `RETENTION_DELETED_POLL_DAYS` | 否 | `30` | 软删除投票物理清除期限 |
| `SENTRY_DSN` | 否 | `https://...@sentry.io/1` | 未配置则禁用上报（本地/CI 不阻塞） |
| `LOG_LEVEL` | 否 | `info` | pino 级别 |
| `NEXT_PUBLIC_APP_NAME` | 否 | `投票` | 页面标题后缀 |

`src/server/config.ts` 用 zod 在启动时校验，缺少必填项直接退出并打印缺哪一项（避免生产带病启动）。

### 7.5 Dockerfile 要点

```dockerfile
FROM node:22-alpine AS deps
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM node:22-alpine AS build
WORKDIR /app
RUN corepack enable
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm prisma generate && pnpm next build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
RUN addgroup -S app && adduser -S app -G app
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "server.js"]
```

`next.config.ts` 关键项：`output: 'standalone'`、`poweredByHeader: false`、`compress: true`、安全响应头（见 6.6）、`experimental.optimizePackageImports` 针对 `qrcode` 等。

---

## 8. 前端实现要点

### 8.1 路由与数据来源

| 页面 | 渲染方式 | 数据来源 | 说明 |
| --- | --- | --- | --- |
| `/` | RSC（静态） | 无 | 单一主 CTA"创建投票" |
| `/create` | Client | 无 | 纯本地状态，发布后跳分享页；草稿存 `sessionStorage` |
| `/v/[slug]` | RSC + Client 岛 | 服务层直读 | SSR 出标题/说明/题目，表单交互由客户端组件接管 |
| `/v/[slug]/done` | RSC | Cookie 校验 | 按可见性展示"查看结果" |
| `/v/[slug]/results` | Client | `GET /results` | 受 403 时展示引导 |
| `/manage/[id]` | Client | `GET /api/manage/{id}` | 从 `location.hash` 取 token |
| `/manage/[id]/share` | Client | 同上 | 复制链接、二维码、管理链接警示 |

管理页 token 读取顺序：`location.hash` → `sessionStorage[manage_{id}]` → 无则展示"无管理权限"。**不要把 token 写入 URL query 或 localStorage**（query 会进日志，localStorage 长期驻留风险更高）。

### 8.2 交互规则

- 创建页：标题自动聚焦；题目卡片可增删（至少 1 题）；选项 2–10 个；"更多设置"默认折叠；发布按钮固定底部；校验失败滚动并聚焦首个错误字段。
- 填写页：单选点击即切换；多选显示"已选 N 项"；提交按钮吸底、提交中禁用并显示 loading；失败保留作答；`ALREADY_SUBMITTED`/`POLL_CLOSED` 直接切状态视图。
- 结果页：条形图用 CSS 宽度百分比（不引入图表库）；选项按票数降序；无数据显示空态 + 分享入口；组织者额外展示"提前截止""删除"并二次确认。
- 分享页：链接只读输入框 + 复制；二维码由 `qrcode` 按需 `import()` 生成 data URL；管理链接独立区块 + 强提示。

### 8.3 性能与可访问性预算

| 项 | 目标 | 手段 |
| --- | --- | --- |
| 填写页首屏 JS | ≤ 120KB gzip（产品上限 200KB） | RSC 输出内容、无 UI 库、无图表库、`qrcode` 仅分享页动态加载 |
| 首屏可交互 | 4G 下 ≤ 2.5s | 无 Web Font（用系统字体栈）、Tailwind 构建期裁剪、SSR 直出 |
| 图片 | 仅 favicon/og | 不使用大图 |
| 可访问性 | WCAG 2.1 AA 关键项 | 每个控件 `<label>`/`aria-label`；点击区 ≥ 44px；`:focus-visible` 可见；错误用 `aria-live="polite"`；对比度 ≥ 4.5:1 |
| 响应式 | 320–1440px 无横向滚动 | 单列布局，`max-w-xl` 居中 |

---

## 9. 测试策略

### 9.1 分层

| 层 | 工具 | 范围 | 运行方式 |
| --- | --- | --- | --- |
| 单元 | Vitest | zod schema（边界/去重/必答）、slug/token 生成与哈希、`resolveStatus`、结果占比计算（单选/多选/零作答）、限频窗口、设备 ID 归一 | 无外部依赖，CI 必跑 |
| 集成 | Vitest + 真实 Postgres | 服务层与 API：创建→读取→提交→结果；幂等回放；去重 409；截止 409；删除 410；管理鉴权 401；结果可见性 403；`submission_count` 一致 | `docker compose up -d db` 后跑，测试间 TRUNCATE |
| E2E | Playwright（Mobile Safari iPhone 13 视口 + Desktop Chrome） | AC-01/02/03/04/05/08/09/10/11 全链路；刷新与返回、双击提交、新开无痕窗口二次提交 | CI 用 `next build && next start` |
| 压测 | k6（脚本入库 `tests/load/submit.js`） | 50 常驻 VU 提交 2 分钟；断言 0 个 5xx、无重复计数、P95 ≤ 500ms | 预发环境手动执行 |

### 9.2 验收项 → 测试映射

| AC | 测试 | 类型 |
| --- | --- | --- |
| AC-01 免登录创建 | 从 `/` 到发布成功，无任何拦截 | E2E |
| AC-02 发布与分享 | 复制链接在无痕上下文打开可填写；二维码元素存在 | E2E |
| AC-03 管理凭证 | 正确 token 可读；篡改 token 401；用 slug 访问管理接口 404/401 | 集成 + E2E |
| AC-04 完整闭环 | 第二浏览器上下文提交成功并看到结果入口 | E2E |
| AC-05 截止时间 | 冻结时间（`closesAt` 过去）后接口 409、页面已截止 | 集成 + E2E |
| AC-06 校验规则 | 必答空、多选 0 项、标题空、选项 <2 → 422 且 `fields` 指向具体题目 | 单元 + 集成 |
| AC-07 结果统计 | 构造已知分布，断言每题票数/占比/`totalSelections`；单选合计 100% | 集成 |
| AC-08 重复提交 | 同幂等键回放 200 且计数不变；换幂等键同设备 409；允许重复时 201 且计数 +1 | 集成 |
| AC-09 截止与删除 | 提前截止幂等；删除后分享链接 410、管理接口 410 | 集成 + E2E |
| AC-10 异常状态 | 6 类状态页文案断言 | E2E |
| AC-11 输入安全 | 标题含 `<script>` 时填写页/结果页文本展示且无脚本执行（`page.on('dialog')` 断言） | E2E |
| AC-12 可观测 | `events` 表出现 5 类事件；Sentry 测试错误被捕获（用 DSN mock） | 集成 |

### 9.3 测试数据与隔离

- 集成测试使用独立 schema（`DATABASE_URL` 指向 `voting_test`），`beforeEach` 按外键顺序 TRUNCATE。
- 时间相关用例通过 `vi.setSystemTime` + 注入 `now` 参数（服务层函数接受可选 `now`）避免 sleep。
- E2E 每个用例独立 poll，避免相互污染；不依赖外部网络。

---

## 10. CI / 部署 / 运维

### 10.1 CI 流水线（GitHub Actions）

```yaml
name: ci
on:
  push:
    branches: [master]
  pull_request:

jobs:
  quality:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@v4
        with: { version: 9 }
      - uses: actions/setup-node@v4
        with: { node-version: 22, cache: pnpm }
      - run: pnpm install --frozen-lockfile
      - run: pnpm lint
      - run: pnpm typecheck
      - run: pnpm test

  integration:
    runs-on: ubuntu-latest
    services:
      postgres:
        image: postgres:16-alpine
        env:
          POSTGRES_PASSWORD: postgres
          POSTGRES_DB: voting_test
        ports: ['5432:5432']
        options: >-
          --health-cmd pg_isready --health-interval 10s --health-timeout 5s --health-retries 5
    env:
      DATABASE_URL: postgresql://postgres:postgres@localhost:5432/voting_test?schema=public
    steps:
      - uses: actions/checkout@v4
      # 同上安装步骤
      - run: pnpm prisma migrate deploy
      - run: pnpm test:integration

  e2e:
    runs-on: ubuntu-latest
    needs: [quality]
    steps:
      - uses: actions/checkout@v4
      # 同上安装 + 起 postgres service + migrate
      - run: pnpm exec playwright install --with-deps chromium webkit
      - run: pnpm build
      - run: pnpm test:e2e

  image:
    runs-on: ubuntu-latest
    needs: [integration, e2e]
    steps:
      - uses: actions/checkout@v4
      - run: docker build -t hello-voting:${{ github.sha }} .
      # 仅当配置了 registry 凭据时才推送，避免阻塞无凭据场景
      - if: ${{ secrets.REGISTRY_USER != '' }}
        run: echo "${{ secrets.REGISTRY_TOKEN }}" | docker login ghcr.io -u "${{ secrets.REGISTRY_USER }}" --password-stdin
      - if: ${{ secrets.REGISTRY_USER != '' }}
        run: docker push ghcr.io/OWNER/hello-voting:${{ github.sha }}
```

> 当前环境无推送凭据：以上工作流不影响本地交付；**部署不依赖 CI 成功**，见 10.2 手工 runbook。

### 10.2 部署 runbook（无 push 凭据可用）

**首次部署（VPS，Ubuntu 22.04+）**

1. 安装 Docker + Compose 插件；创建 `/opt/voting`。
2. 交付方式二选一：
   - A（推荐）：本地 `git bundle create votes.bundle --all` → `scp` 到服务器 → `git clone votes.bundle app`（**不需要远端推送**）。
   - B：本地 `docker save hello-voting:<tag> | gzip | ssh host 'docker load'`。
3. 写入 `/opt/voting/.env`（见 7.4，`APP_SECRET`、`HASH_SALT` 用 `openssl rand -base64 32` 生成，**只存服务器**）。
4. `docker compose up -d db` → `docker compose run --rm migrate` → `docker compose up -d app caddy`。
5. 验证：`curl -fsS https://<域名>/api/health`；用手机真实走一遍 AC-01→AC-04。
6. 外部探活：UptimeRobot/自建 cron 每 5 分钟请求 `/api/health`，连续 2 次失败告警。

**日常发布（含回滚）**

```bash
# 服务器上
cd /opt/voting
./scripts/deploy.sh <git-sha>     # 内容见下
```

`scripts/deploy.sh` 的固定顺序：

1. `pg_dump` 备份到 `backups/$(date +%F_%H%M).sql.gz`（失败即中止）。
2. 更新代码/镜像到 `<sha>`（git fetch bundle 或 `docker load`）。
3. `docker compose run --rm migrate` 执行 `prisma migrate deploy`。
4. `docker compose up -d --no-deps app`，等待健康检查通过（最多 60s）。
5. 健康检查失败 → 自动 `docker compose up -d --no-deps app:<上一 tag>` 回滚应用层。

**迁移纪律**：只增不删（expand → migrate → contract 分两次发布）；禁止在发布脚本里跑 `migrate reset`；破坏性 DDL 必须有对应备份与回滚说明。

### 10.3 备份与数据保留

| 项 | 策略 |
| --- | --- |
| 全量备份 | 每日 03:00 `pg_dump -Fc`，保留 14 天，异地对象存储（rclone），每月做一次恢复演练 |
| 软删除清除 | `scripts/purge.mjs` 每小时：`deleted_at < now() - 30d` 的 poll 物理删除（级联题目/选项/提交/答案） |
| PII 抹除 | 同脚本：`created_at < now() - 30d` 的 submission 置 `ip_hash = NULL, ua_hash = NULL` |
| 事件清理 | `created_at < now() - 90d` 的 events 删除（分批 5000 行，避免长事务） |
| 计数校准 | 每周跑 `calibrate-counts.mjs`，修正 `submission_count` 漂移 |

### 10.4 可观测与告警

| 项 | 方案 |
| --- | --- |
| 错误 | Sentry（前端 + Node），`tracesSampleRate=0.1`、关闭 PII；告警：5 分钟内 error 事件 > 10 |
| 日志 | pino JSON → 容器 stdout → `docker logs`/可选 Loki；保留 7 天；`requestId` 贯穿 |
| 漏斗 | `events` 表 5 个事件，按日聚合 SQL 出比率（创建完成率、提交转化率、结果查看率） |
| 探活 | `/api/health` 外部探测；连续失败 2 次告警 |
| 业务告警 | 提交 5xx 比例 > 1%（5 分钟窗口）、429 比例突增 > 20% |

---

## 11. 分阶段实现计划（P0 优先）

> 顺序即依赖顺序；每个阶段结束都有可验证产物，便于全栈工程师逐段交付与评审。

### 阶段 0：工程骨架（可运行空壳）

- 初始化 pnpm + Next.js + TS strict + Tailwind + ESLint/Prettier。
- 落地 `src/server/config.ts`（环境变量校验）、`logger.ts`、`http/errors.ts`、`respond.ts`。
- `docker-compose.yml`（db + app + caddy）、`Dockerfile`、`.env.example`、`/api/health`。
- 验收：`docker compose up -d` 后 `/api/health` 返回 ok；`pnpm lint && pnpm typecheck` 通过。

### 阶段 1：数据模型与创建发布（F-01 ~ F-06）[AC-01][AC-02]

- Prisma schema + 首次迁移（含部分唯一索引与 CHECK）。
- `poll-service.createPoll`（事务、slug、token 哈希）、`POST /api/polls`。
- 创建页（题目/选项增删、必答、更多设置）、分享页（链接、二维码、文案、管理链接）。
- 首页入口与基础布局/样式系统。
- 验收：E2E 走通"首页 → 创建 → 发布 → 分享页"，AC-01/AC-02 通过。

### 阶段 2：填写与提交（F-08、F-09 部分）[AC-04][AC-06]

- `GET /api/polls/{slug}`、`submission-service.submit`（校验、事务、幂等、去重）。
- 填写页（RSC + 表单岛）、成功页、状态页（截止/删除/无效）。
- 客户端幂等键与设备 ID 工具。
- 验收：AC-04、AC-06 通过；并发双击与网络重试不重复计数（集成测试）。

### 阶段 3：结果与管理（F-07、F-10、F-11、F-09 剩余）[AC-03][AC-05][AC-07][AC-09]

- `result-service` 聚合与可见性判定；`GET /api/polls/{slug}/results`。
- 管理接口 `GET/PATCH/DELETE /api/manage/{id}`，管理页（结果、提前截止、删除二次确认）。
- 参与者结果页与成功页结果入口。
- 验收：AC-03/05/07/09 通过；统计口径与原始数据一致。

### 阶段 4：防滥用、安全与异常收尾（F-12、F-13）[AC-08][AC-10][AC-11]

- `rate-limit.ts` 接入创建/提交/事件；Origin 校验；请求体上限。
- 全部错误码到 UI 文案的映射；404/410/409/422/429 页面态。
- 安全响应头、Sentry 接入（含脱敏）、纯文本渲染核查。
- 验收：AC-08/10/11 通过；OWASP 基础项自查表完成。

### 阶段 5：可观测、压测与上线（F-14）[AC-12]

- 事件上报 + 漏斗 SQL；`/api/health` 接入探活；告警规则。
- 清理脚本（purge / calibrate）与宿主 cron。
- k6 压测（50 QPS、10k 提交数据集）、真机走查（iOS Safari 15+ / Android Chrome）。
- 隐私与能力边界页面；备份恢复演练；部署 runbook 实操一次。
- 验收：产品 6.1/6.2 全项 + 6.3 DoD 清单。

### P1 预留（不在本次实现）

| 增强 | 架构预留点 |
| --- | --- |
| 账号与"我的投票" | `polls` 增加 `owner_id` 可空列 + `users` 表；管理链接增加"认领"接口；token 鉴权逻辑不变 |
| 结果导出 CSV | 复用 `answers` 索引按 `poll_id` 流式导出；不新增表 |
| 短文本/评分题 | `questions.type` 增枚举 + `answers` 增加 `text_value`/`numeric_value` 可空列（或新表 `answer_texts`） |
| 发布后编辑 | 服务层加 `updatePoll`，以"是否有 submissions"分支限制字段；DB 无需变更 |
| 结果自动刷新 | 结果接口加 ETag/`updatedAt`，前端 5s 轮询；后续可换 SSE |
| 多实例 | `rate-limit.ts` 换 Redis 实现；会话/幂等已在 DB，无需改 |
| 参与者口令 | `polls.access_code_hash` 可空列 + 进入填写页前校验 |

---

## 12. 风险与对策

### 12.1 容量与性能估算

| 指标 | 估算 | 结论 |
| --- | --- | --- |
| 峰值提交 | 50 QPS，每笔 1 事务 3 语句 + 1 次选项校验查询 | 单实例 Node + PG（连接池 10）可承载；P95 目标 500ms 有余量 |
| 单投票数据量 | 10,000 提交 × 5 题 ≈ 50,000 answers 行（约 5MB） | 聚合毫秒级 |
| 读接口 | slug 唯一索引点查 + 题目/选项两次查询（可合并为一次 include） | P95 < 100ms |
| 增长上限 | 若单日创建 > 10,000 或提交 > 100 万，再评估分区与只读副本 | P1 观察后再动 |

### 12.2 风险清单

| 风险 | 影响 | 概率 | 对策 |
| --- | --- | --- | --- |
| 去重可被清缓存/无痕绕过 | 票数被稀释 | 高（产品已知） | 文案不承诺一人一票；监控同 IP 提交密度；P1 评估 Turnstile |
| IP 限频误伤 NAT（教室/公司） | 正常用户被 429 | 中 | 阈值按"10/min、50/day"偏高设置；429 文案可读；可按 `slug` 维度放宽 |
| 管理 token 泄漏（截图/转发） | 投票被他人截止或删除 | 中 | fragment 传递 + `no-referrer`；页面强提示；P1 账号认领与二次确认 |
| Next.js 大版本升级破坏构建 | 阻塞发布 | 中 | 锁版本 + 仅安全补丁升级；升级前跑全量 E2E |
| 单实例故障 | 全站不可用 | 中 | 每日备份 + 5 分钟重建；`/api/health` 探活；P1 上双实例需先落 Redis |
| 无 CI 凭据导致部署手工化 | 发布易漏步骤 | 高 | 固定 `deploy.sh` + 发布检查清单；bundle 交付不依赖远端 |
| 数据库迁移误操作 | 数据损坏 | 低 | 迁移只增不删；发布前 `pg_dump`；禁止 reset |
| 统计与原始数据不一致 | 结果失真 | 低 | 单一聚合 SQL + `submission_count` 校准脚本 + 集成测试断言 |
| 时区处理错误 | 截止时间偏差 | 中 | 全链路 UTC；前端 `datetime-local` 显式转换；E2E 断言绝对时间 |
| 二维码库进入首屏包 | 首屏 JS 超标 | 中 | 仅分享页 `dynamic import`；CI 加 bundle 体积检查（`next build` 输出对比预算） |
| 内容违规（公开 SaaS） | 合规风险 | 中 | 提供删除能力 + 隐私页 + 举报入口（P1）；P0 先明确使用边界 |
| 免费 VPS 磁盘打满（事件表增长） | 写入失败 | 低 | 事件 90 天清理；日志轮转；磁盘告警 |

### 12.3 架构评审清单（供全栈实现后自查）

- [ ] `app/api/**` 无 `prisma.` 直接调用，全部经服务层。
- [ ] 所有写接口都有 zod 校验 + 统一错误结构 + `requestId`。
- [ ] 提交路径在事务内，且 `P2002` 分支被测试覆盖（幂等/去重两种）。
- [ ] 管理接口只认 token 哈希，不接受仅 `id` 或前端隐藏字段。
- [ ] 分享链接不含 id/token；管理链接 token 只在 fragment。
- [ ] 所有用户文本均按纯文本渲染，无 `dangerouslySetInnerHTML`。
- [ ] 截止判定用服务端时间，且有集成测试。
- [ ] 结果统计复用 4.5 的唯一 SQL，单选占比合计 100%。
- [ ] 首屏 JS 体积、可访问性、320px 布局检查通过。
- [ ] 清理脚本与备份脚本在预发实际跑过一次。

---

## 13. 待确认问题（不阻塞开发）

| 问题 | 架构默认 | 需确认 |
| --- | --- | --- |
| 域名与对外形态（公开 SaaS / 内部） | 按公开 SaaS 设计：`polls.example.com`、隐私页、限频 | 团队负责人 |
| 部署目标：自有 VPS 还是托管平台 | 默认自有 VPS + Docker Compose；托管方案见 2.3-C | 团队负责人 |
| Sentry 是否可用（外网/额度） | 可缺省，缺失时仅日志告警 | 团队负责人 |
| 对象存储用于备份 | 默认本地磁盘 + rclone 异地（可后置） | 团队负责人 |
| 管理链接丢失后的申诉流程 | P0 不提供，仅文案提示；P1 账号认领 | 产品 |

---

## 14. 附录

### 14.1 关键常量（前后端共用 `src/lib/constants.ts`）

| 常量 | 值 |
| --- | --- |
| `TITLE_MAX` | 100 |
| `DESC_MAX` | 500 |
| `QUESTIONS_MIN / MAX` | 1 / 10 |
| `QUESTION_TITLE_MAX` | 200 |
| `OPTIONS_MIN / MAX` | 2 / 10 |
| `OPTION_LABEL_MAX` | 80 |
| `SLUG_LENGTH` | 10（Base62） |
| `ADMIN_TOKEN_BYTES` | 32 |
| `DONE_COOKIE_TTL` | 180 天 |
| `DEVICE_COOKIE_TTL` | 365 天 |
| `IDEMPOTENCY_KEY_TTL` | 会话级（sessionStorage） |

### 14.2 事件字典

| 事件 | 触发点 | props 白名单 |
| --- | --- | --- |
| `create_started` | 进入创建页 | `source` |
| `poll_published` | 创建接口成功 | `questionCount`、`visibility`、`hasDeadline` |
| `poll_viewed` | 填写页 SSR / 首次打开 | `status`、`source` |
| `submit_succeeded` | 提交接口 201/200 | `questionCount`、`replayed` |
| `results_viewed` | 结果接口 200 | `viewer`（owner/participant/public） |

### 14.3 与产品文档的差异说明

| 项 | 产品建议 | 本设计 | 原因 |
| --- | --- | --- | --- |
| 唯一性判定维度 | 同 IP + UA 限频（5.5-L2 隐含唯一性） | 设备 ID 唯一，IP 仅计数限频 | NAT 场景误伤，见 ADR-004 |
| 管理页路径 | `/manage/:id` | `/manage/{id}#t={token}` | 避免 token 进入服务端日志/Referer |
| 创建接口 | 未定义 | `POST /api/polls` 单次事务创建并发布 | P0 无草稿持久化需求，前端暂存即可 |
| 结果接口 | 未定义鉴权 | 三级可见性在服务端强制 | 防止前端隐藏被绕过 |
| 截止状态 | DB 状态机 | DB 状态 + 惰性 `resolveStatus` 双轨 | 消除定时任务与请求的竞态 |
