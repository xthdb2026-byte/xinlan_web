# 新蓝恒成官网（xinlan_web）· 前后端接口契约

> 版本：v1.0
> 基准代码：`trae/agent-91ed1f79aa6945f0` @ `481df28`
> 核对方式：逐文件阅读 `backend/src/routes/*.ts`、`middleware/*`、`utils/response.ts`、`prisma/schema.prisma` 与 `frontend/lib/api.ts`、`frontend/lib/types.ts`，并与前端实际调用点交叉验证。
> 权威性：**本文以代码为准**。文中标注「偏差 / 待收敛」的条目是当前实现的真实行为与规范目标的差异，不是理想设计。
> 关联文档：[架构与搭建方案.md](./架构与搭建方案.md)（P0 问题清单）、[../DEPLOY.md](../DEPLOY.md)（部署）。

---

## 0. 速览

| 项 | 实测 |
|---|---|
| 路由模块 | 13 个（`backend/src/routes/`） |
| 处理器（handler） | 98 个 |
| 可达 URL 路径 | 100 个（`messages` 路由被挂载两次，见 §4.5） |
| 统一前缀 | 全部在 `/api` 下；后台在 `/api/admin` 下 |
| 响应信封 | 成功 `{code:"OK",data}`；失败 `{code,message,details?}` |
| 鉴权 | JWT，`Authorization: Bearer` 优先，回落 httpOnly cookie `token` |
| 分页 | **三种并存**：`{items,pagination}`、`{items,total,page,pageSize}`、纯数组 |
| 时间格式 | ISO 8601 字符串（Prisma `DateTime` → JSON） |
| 后端缓存头 | **不设置任何 `Cache-Control`**（全仓库仅备份接口设置 `Content-Type/Disposition`） |
| 请求体上限 | `express.json({limit:'10mb'})`；上传：图片 5MB、文档 50MB |

三句话结论：

1. 契约整体清晰（统一信封、统一错误结构、Prisma 做字段单一来源），但**存在三套分页形态和大量 `code:"ERROR"` 兜底**，前端只能靠模块记忆适配。
2. 少数端点存在**越权读、状态参数未校验、校验失败返回 500** 等契约级缺陷（§4 逐条标注）。
3. 契约漂移的根因是「Zod 在后端、TS 接口在前端」双份维护；治理应从**契约测试 + 类型生成**入手，而不是继续补文档（§8）。

---

## 1. 全局约定

### 1.1 基址与同源策略

| 场景 | 浏览器侧 base | 服务端（RSC/SSR）侧 base |
|---|---|---|
| 开发（`next dev`） | 同源 `/api`（rewrites → `127.0.0.1:3001`） | `http://127.0.0.1:3001/api` |
| 生产（Nginx） | 同源 `/api`（Nginx → `:3001`） | 同上（`lib/api.ts:31` 回退） |
| 完全分离部署 | `NEXT_PUBLIC_API_BASE` | 同值 |

- 代码位置：`frontend/lib/api.ts:23-37`；`frontend/next.config.mjs:37-58`。
- **约定**：前端一律使用相对路径 `/api/...`，由 `lib/api.ts` 拼 base；组件内不得直接 `fetch`。
- 后端 CORS 仅允许单一 `FRONTEND_URL`（`app.ts:37`），同源部署下不触发预检；跨域部署需同步改白名单。

### 1.2 请求头

| 头 | 必需 | 说明 |
|---|---|---|
| `Content-Type: application/json` | JSON 请求必需 | `lib/api.ts` 默认补齐；FormData 上传时**不能**设置（由浏览器生成 boundary，`lib/api.ts:261-265` 已处理） |
| `Authorization: Bearer <token>` | 后台接口二选一 | 服务端优先取它（`middleware/auth.ts:35-37`） |
| `Cookie: token=<jwt>` | 后台接口二选一 | 登录成功时由后端 `Set-Cookie`（`routes/auth.ts:180-187`）；`httpOnly`，生产 `secure+SameSite=Strict` |
| `Accept` | 否 | 未参与内容协商，始终 JSON |

### 1.3 响应信封（三种，必须按模块区分）

**A. 单对象成功**（`utils/response.ts:3-5`）

```json
{ "code": "OK", "data": { } }
```

**B. 嵌套分页**（`utils/response.ts:7-26`，公开列表 + `admin/product-documents` 使用）

```json
{ "code": "OK", "data": {
  "items": [],
  "pagination": { "total": 0, "page": 1, "pageSize": 10, "totalPages": 0 }
} }
```

**C. 平铺分页**（`admin.ts` 绝大多数列表使用）

```json
{ "code": "OK", "data": { "items": [], "total": 0, "page": 1, "pageSize": 10 } }
```

**D. 纯数组**（产品/方案/职位/媒体日志等）

```json
{ "code": "OK", "data": [] }
```

**E. 文件流**（仅 `GET /api/admin/backup`，**不是** JSON 信封）

```
Content-Type: application/json; charset=utf-8
Content-Disposition: attachment; filename="xinlan-backup-YYYYMMDD-HHmmss.json"
```

前端消费方式：`request<T>()` 统一返回 `json.data`（`lib/api.ts:142-143`），因此**外层结构不可变更**；分页形态差异由各调用函数自行约定（例如 `getNewsList` 取 `PaginatedData`，`getAdminList` 取 `PaginatedAdminList`）。

> **偏差 D1**：三套分页并存。建议新接口一律用 B（公开）/C（后台）中已定的形态，禁止新增第四种；长期收敛到 B。

### 1.4 失败结构

```json
{ "code": "INVALID_CREDENTIALS", "message": "用户名或密码错误", "attemptsLeft": 4 }
```

- `code`：机器可读（大写下划线）；`message`：中文、可直接展示。
- 附加字段有两种位置：**顶层展开**（`fail(res,msg,status,code,extra)`）或**嵌套 `details`**（仅限流 handler）。
- 前端 `lib/api.ts:109-123` 同时兼容两类，并将已知键（`lockedUntil`、`retryAfterSeconds`、`errors`、`score` 等）提取到 `err.details`。

> **偏差 D2**：限流错误用 `details` 嵌套，业务错误用顶层展开，前端需要两套读取逻辑。建议统一为顶层展开 + 保留 `details` 作为扩展。

### 1.5 分页与查询参数约定

| 参数 | 类型 | 公开列表 | 后台列表 | 说明 |
|---|---|---|---|---|
| `page` | 整数 ≥1 | 默认 1，`z.coerce` 校验 | 默认 1，**不校验**（`Number(q)||1`） | 后台传负数会导致 `skip` 为负 → Prisma 报错 → 500 |
| `pageSize` | 整数 | 1–50，默认 10 | 默认 10/20，**不校验** | `audit-logs` 单独限制 ≤100 |
| 筛选 | 字符串 | `category`/`tag`/`industry`/`department`/`type` | 各模块自定 | 均为精确匹配（`tag` 为 `contains`） |

> **偏差 D3**：后台列表不校验 `page/pageSize`，`pageSize=100000` 会全表返回。建议在 `admin.ts` 统一加 `adminListSchema`（`page≥1`、`1≤pageSize≤100`）。

### 1.6 数据类型映射（Prisma → JSON）

| Prisma | JSON | 注意 |
|---|---|---|
| `Int` | number | 主键均为自增整数 |
| `DateTime` | string（ISO） | SQLite 存毫秒整数；前端按字符串处理 |
| `Boolean` | boolean | `disabled`、`enabled`、`openInNew`、`active` |
| `String`（枚举语义） | string | 取值见各模块；**后端不校验枚举**的接口已逐个标注 |
| `String`（JSON 语义） | **string** | `Product.features/specs/priceInfo/scenarios/images`、`PageConfig.content`、`FooterContact.extras`、`AuditLog.detail` 都是 JSON **字符串**，需前端 `JSON.parse` |
| `Int?` / `String?` | number/null、string/null | 可空字段一律返回 `null` 而非省略 |

> **偏差 D4**：`FooterContact.extras` 后端返回 JSON 字符串，但 `frontend/lib/types.ts:227` 声明为 `Record<string, unknown> | null`；前端若直接渲染会拿到字符串。需统一（建议后端解析后返回对象，或前端显式 parse）。

### 1.7 已知协议层偏差（当前实现真实行为）

| 编号 | 现象 | 证据 | 影响 | 建议 |
|---|---|---|---|---|
| P1 | 请求体 JSON 语法错误 → **500** 而非 400 | `middleware/error.ts:22` 只读 `statusCode`，未读 body-parser 的 `err.status` | 客户端收到 500，监控误报 | 读取 `err.status ?? err.statusCode`，并按 `type==='entity.parse.failed'` 返回 400 `INVALID_JSON` |
| P2 | 请求体超过 10MB → **500** 而非 413 | 同上 | 同上 | 同上，映射 `entity.too.large` → 413 |
| P3 | 公开新闻列表可通过 `?status=draft` 读到草稿 | `routes/news.ts:14`（`status` 直接取自 query） | 内容泄漏 | 公开接口固定 `status='published'`，不接受客户端覆盖 |
| P4 | 公开新闻详情不校验 `status`；方案详情/职位详情同样不校验上下架 | `routes/news.ts:80`、`solutions.ts:38`、`jobs.ts:36` | 未发布内容可被按 slug/id 直接访问 | 与列表口径对齐，仅暴露已发布/上架/开放数据 |
| P5 | 公开媒体列表 `GET /api/media` 无需鉴权且返回 `filepath` | `routes/media.ts:88` | 媒体库全量可枚举 | 改为后台接口，或在公开侧仅返回 `url` 且按需分页 |
| P6 | `messages` 路由被挂载两次，产生 4 个可达 URL | `app.ts:108-110`、`routes/messages.ts:38/62` | 契约面膨胀，客户端可能误用 | 明确 `/api/messages` 与 `/api/contact` 为规范入口，其余两个视为未定义行为；后续移除重复挂载 |
| P7 | 校验失败返回 `code:"ERROR"` 且状态码不统一（400/422 混用） | 见 §6 全表 | 前端无法按 code 分支 | 统一 `422 VALIDATION_ERROR`，并补 `details.issues` |
| P8 | 删除不存在的资源返回 500（Prisma `P2025`）而非 404 | `admin.ts` 各 DELETE 直接调用 `prisma.*.delete` | 前端无法区分「已删除」与「服务异常」 | 统一先查后删，或捕获 `P2025` → 404 |
| P9 | `PUT /admin/messages/:id/status`、`PUT /admin/applications/:id/status` 不校验 `status` 取值 | `admin.ts:732-744`、`844-856` | 可写入任意状态，破坏状态机 | 用 Zod 枚举校验（`pending|read|replied`、`pending|reviewed|accepted|rejected`） |
| P10 | `GET /auth/me` 只回显 JWT 载荷，不回查数据库 | `routes/auth.ts:214-217` | 用户被禁用/删除后，前端仍显示已登录（API 调用会失败） | `/me` 增加 DB 校验并回传最新 `role/disabled/twoFactorEnabled` |
| P11 | 登出接口未挂 `authMiddleware`，仅清 cookie | `routes/auth.ts:206` | 不会使已泄露的 Bearer token 失效 | 若继续支持 Bearer，需要 token 黑名单或短 TTL；否则明确「仅 cookie 会话」 |

另有两项协议级偏差在对应章节展开：**P13** cookie 有效期与 JWT 有效期不联动（§2.1）、**P14** 密码生成接口使用 GET 且未禁缓存（§4.7）。

### 1.8 幂等、并发与限制

- 写接口**无** `ETag/If-Match`，无乐观锁；并发后写覆盖先写。
- 批量操作上限：`POST /api/admin/products/batch` 单次 ≤200 条（`admin.ts:346`）。
- 全局限流：`/api/*` 默认 15 分钟 100 次/IP（`app.ts:51-61`），超限返回 429 `RATE_LIMIT_EXCEEDED`。
- 慢请求日志阈值 500ms（`SLOW_REQUEST_MS`），仅记录不拦截。
- 文件上传：单文件，字段名统一 `file`。

> **偏差 P12（重要）**：RSC/SSR 内部请求默认走 `http://127.0.0.1:3001/api`，`req.ip` 即 `127.0.0.1`，会与本站服务端流量**共用同一个限流桶**（100 次/15 分钟）。动态页（如 `/news/[slug]`，`force-dynamic`）每次访问都会触发 SSR 请求，高并发下会先把服务端自己限流成 429。建议：内部请求带服务令牌并单独限流桶，或对 loopback 跳过全局限流（`middleware/rateLimit.ts` 已实现该策略，但**未被 `app.ts` 使用**）。

---

## 2. 鉴权与权限

### 2.1 会话模型

```
POST /api/auth/login
  → 200 { code:"OK", data:{ token, user:{id,username,role,twoFactorEnabled} } }
  → Set-Cookie: token=<JWT>; HttpOnly; Path=/; Max-Age=604800;
                SameSite=Strict(生产)/Lax(开发); Secure(生产)
```

- JWT 载荷：`{ id, username, role }`，签名 `JWT_SECRET`，有效期 `JWT_EXPIRES_IN`（默认 7d）。
- **偏差 P13**：cookie `Max-Age` 固定 7 天，与 `JWT_EXPIRES_IN` 无联动；若把 token 调短，cookie 仍在但校验失败。
- 服务端取 token：`Authorization: Bearer` → `cookie.token`（`middleware/auth.ts:33-45`）。
- 角色：`admin` | `editor`（`User.role`，默认 `editor`）。
- 前端另存 `localStorage.admin_token`（`AuthContext.tsx:40`）并注入 Bearer（`lib/api.ts:266`），因此刷新后仍可调用后台接口。

### 2.2 权限矩阵

| 能力 | 访客 | editor | admin |
|---|---|---|---|
| 公开内容读（新闻/产品/方案/职位/Banner/页脚/页面配置/Logo） | ✅ | ✅ | ✅ |
| `GET /api/media`（公开媒体列表） | ✅（当前如此，见 P5） | ✅ | ✅ |
| 提交留言/咨询/投递/产品浏览埋点 | ✅ | ✅ | ✅ |
| 登录、登出、`/auth/me` | 登录除外 | ✅ | ✅ |
| 后台只读（stats、各资源列表、分析、页面配置读取、限流状态） | ❌ | ✅ | ✅ |
| 后台写（新闻/产品/方案/职位/文档/Banner/友情链接/页脚/页面配置/留言状态与回复/投递状态） | ❌ | ❌ | ✅ |
| 审计日志、用户管理、备份导出/恢复、限流清理（全局） | ❌ | ❌ | ✅ |
| 2FA 自助开启/关闭、密码生成器 | ❌ | ❌ | ✅（仅本人） |
| 修改本人密码 | ❌ | ✅ | ✅ |

实现方式：`app.ts` 对 `/api/admin` 整体挂 `authMiddleware`（`routes/admin.ts:23`），写接口逐个加 `adminOnly`；`media/logo/footer` 的 admin 子路由在各自文件内挂 `authMiddleware` 并逐条 `adminOnly`。

### 2.3 2FA 流程（TOTP）

```
① GET  /api/auth/2fa/setup        （admin）→ { secret, qrDataUrl, otpauth, note }
   — 同时把 secret 写入用户记录、twoFactorEnabled=false
② POST /api/auth/2fa/verify       （本人）{ password, totpCode(6) } → { ok:true, twoFactorEnabled:true }
③ POST /api/auth/2fa/disable      （admin）{ password, totpCode? } → { ok:true, twoFactorEnabled:false }
④ 后续登录：POST /api/auth/login { username, password, totpCode } 
   — 未带 totpCode → 428 TWO_FA_REQUIRED；错误 → 401 INVALID_CREDENTIALS（并计入失败次数）
```

注意：`setup` 阶段即落库 secret；若用户中途放弃，记录处于「有 secret 但未启用」，不影响登录。前端目前**还没有 2FA 入口页面**（属 P2 功能项）。

### 2.4 密码策略（`backend/src/lib/passwordPolicy.ts`）

- 长度 ≥8；至少 1 大写、1 小写、1 数字、1 特殊字符；不含 3 位连续/重复字符；不含用户名（大小写不敏感）。
- 违反时统一：`422 WEAK_PASSWORD` + `errors[] / score / warnings[]`。
- 适用接口：`POST /api/admin/users`、`PUT /api/admin/users/:id/password`、`PATCH /api/auth/user/password`、`POST /api/auth/password/change`、seed 的 `SEED_*`。

> **偏差 D5**：修改本人密码有两个语义重复的接口（`PATCH /auth/user/password` 用 `oldPassword`，`POST /auth/password/change` 用 `currentPassword`）。建议保留 `POST /auth/password/change`，另一个标记弃用并在下一主版本移除。

### 2.5 登录安全

| 机制 | 行为 | 证据 |
|---|---|---|
| 账户锁定 | 连续失败达阈值 → 423 `ACCOUNT_LOCKED`，附 `lockedUntil`、`remainingMinutes` | `lib/loginLock.ts`、`routes/auth.ts:64-78` |
| 恒定时延 | 成功/失败均 sleep ≥250ms（500±80ms） | `routes/auth.ts:33-37` |
| 用户枚举防护 | 不存在的用户名也执行 bcrypt compare；统一文案 | `routes/auth.ts:82-119` |
| 登录日志 | 记录 username/结果/原因/IP/设备/OS/浏览器，成功失败都写 | `LoginAttemptLog`、`lib/loginLog.ts` |
| 登录限流 | **策略已定义但未挂载**（见 §4.7） | `middleware/rateLimit.ts:83` |
| 禁用账号 | 密码正确也返回 403 `ACCOUNT_DISABLED` | `routes/auth.ts:123-130` |

---

## 3. 端点总览（按 13 个模块）

> 权限列：`公开` = 无鉴权；`登录` = `authMiddleware`；`管理员` = `authMiddleware + adminOnly`。

| # | 模块 | 挂载点 | 端点数 | 文件 |
|---|---|---|---|---|
| 1 | news | `/api/news` | 3 | `routes/news.ts` |
| 2 | products | `/api/products` | 6 | `routes/products.ts` |
| 3 | solutions | `/api/solutions` | 2 | `routes/solutions.ts` |
| 4 | jobs | `/api/jobs` | 2 | `routes/jobs.ts` |
| 5 | messages | `/api/messages`、`/api/contact` | 2（4 URL） | `routes/messages.ts` |
| 6 | applications | `/api/applications` | 1 | `routes/applications.ts` |
| 7 | auth | `/api/auth` | 9 | `routes/auth.ts` |
| 8 | media | `/api/media`、`/api/admin/media` | 3 | `routes/media.ts` |
| 9 | logo | `/api/logo`、`/api/admin/logo` | 6 | `routes/logo.ts` |
| 10 | footer | `/api/footer`、`/api/admin/footer` | 7 | `routes/footer.ts` |
| 11 | banners | `/api/banners` | 1 | `routes/banners.ts` |
| 12 | page-configs | `/api/page-configs` | 1 | `routes/pageConfigs.ts` |
| 13 | admin | `/api/admin` | 55 | `routes/admin.ts` |
| — | 合计 | — | **98** | — |

---

## 4. 分模块契约

### 4.1 news（`/api/news`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/news` | 公开 | query：`page≥1`(默认1)、`pageSize 1-50`(默认10)、`category`、`tag`(模糊)、`status`(默认 `published`，**可被覆盖**，P3) | 信封 B：`items[{id,title,slug,summary,coverImage,category,tags,viewCount,publishedAt}]` | 参数非法 → 500（Zod 未单独捕获） |
| GET | `/api/news/latest` | 公开 | query：`limit`（默认 3，上限 10） | 信封 D：数组 `[{id,title,slug,summary,coverImage,category,publishedAt}]` | — |
| GET | `/api/news/:slug` | 公开 | path：`slug` | 信封 A：完整 `News`（含 `content/status/createdAt/updatedAt`） | 404 `ERROR`「新闻不存在」；每次访问 `viewCount+1` |

说明：

- 列表只返回摘要字段，详情返回全字段；`content` 为纯文本/富文本字符串（未做 HTML 清洗）。
- 详情通过 `prisma.news.update` 自增浏览量，写操作在读路径上（高并发下会争用 SQLite 写锁）。
- 列表排序：`publishedAt desc, createdAt desc`。
- 标签筛选为 `tags contains`（逗号分隔字符串的模糊匹配，可能误命中）。

### 4.2 products（`/api/products`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/products` | 公开 | query：`category` | 信封 D：`ProductSummary[]`（`id,name,slug,category,description,coverImage,sortOrder,viewCount`，仅 `active`） | — |
| GET | `/api/products/categories` | 公开 | — | 信封 D：`string[]`（去重分类，仅 `active`） | — |
| GET | `/api/products/featured` | 公开 | query：`limit`（默认 3，上限 10） | 信封 D：`[{id,name,slug,category,description,coverImage}]` | — |
| GET | `/api/products/:slug` | 公开 | path：`slug` | 信封 A：完整 `Product`（`features/specs/priceInfo/scenarios/images` 为 **JSON 字符串**） | 404 `ERROR`「产品不存在或未上架」 |
| GET | `/api/products/:slug/related` | 公开 | query：`limit`（默认 4，上限 8） | 信封 D：`ProductSummary[]`（同分类、排除自身、按 `viewCount desc, sortOrder asc`） | 404 `ERROR`「产品不存在」 |
| POST | `/api/products/:slug/view` | 公开 | body：`{ referrer?: string|null, ≤500 }` | 信封 A：`{ ok:true }` | 404 `ERROR`「产品不存在或未上架」 |

说明：

- `view` 在事务中同时写 `ProductView` 与 `Product.viewCount+1`（`products.ts:145-151`）；匿名，不存 IP/UA。
- 前端按 session 去重（`ProductViewTracker`），后端不做幂等。
- 详情与列表口径一致（仅 `active`）；`related` 的 slug 查询不过滤 status，但返回项过滤。

### 4.3 solutions（`/api/solutions`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/solutions` | 公开 | query：`industry` | 信封 D：`[{id,title,slug,industry,content,coverImage,sortOrder}]`（**列表即含全文 `content`**，仅 `active`） | — |
| GET | `/api/solutions/:slug` | 公开 | path：`slug` | 信封 A：完整 `Solution` | 404 `ERROR`「解决方案不存在」；**不校验 status**（P4） |

> 列表携带全文会让首屏载荷随方案数量线性增长，建议列表改为摘要（`content` 截断或不返回），详情再取全文。

### 4.4 jobs（`/api/jobs`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/jobs` | 公开 | query：`department`、`type` | 信封 D：`Job[]`（仅 `status='open'`，按 `createdAt desc`） | — |
| GET | `/api/jobs/:id` | 公开 | path：`id`(整数) | 信封 A：完整 `Job` | 400 `ERROR`「无效的职位 ID」；404 `ERROR`「职位不存在」；**不校验 status**（P4） |

`Job` 字段：`id,title,department,location,type(enum 语义),description,requirements,status,createdAt,updatedAt`。

### 4.5 messages（`/api/messages`、`/api/contact`）

| 方法 | 路径（规范） | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| POST | `/api/messages` | 公开 | `{ name≤50, phone≤20, email?(email 或 ""), company?≤100, content≤2000 }` | 201 信封 A：`{ id }` | 422 `VALIDATION_ERROR`；429 `RATE_LIMIT_EXCEEDED` |
| POST | `/api/contact` | 公开 | 同上（合作咨询，写入同一 `Message` 表） | 201 信封 A：`{ id }` | 同上 |

**非规范但当前可达**（P6）：`POST /api/messages/contact`、`POST /api/contact/contact`。调用方不应使用。

说明：

- 校验：`messageSchema`（`messages.ts:10-16`）；`email` 允许 `""`，落库转 `null`。
- 入库后 fire-and-forget 发送管理员通知邮件（`SMTP_*` 未配置则静默跳过），不阻塞响应。
- `status` 初始 `pending`，状态机：`pending → read → replied`（后台修改，接口不校验取值，P9）。

### 4.6 applications（`/api/applications`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| POST | `/api/applications` | 公开 | `{ jobId:number>0, name≤50, phone≤20, email?, resumeUrl?(URL 或 ""), coverLetter?≤2000 }` | 201 信封 A：`{ id }` | 404 `NOT_FOUND`「职位不存在」；400 `JOB_CLOSED`；422 `VALIDATION_ERROR` |

说明：`resumeUrl` 只接受 URL 字符串（**不接收文件上传**，简历文件需先经其他渠道落 URL）；`status` 初始 `pending`，后台可改为 `reviewed|accepted|rejected`（不校验，P9）。

### 4.7 auth（`/api/auth`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| POST | `/login` | 公开 | `{ username 1-64, password 1-256, totpCode? 6位 }` | 200 `{ token, user:{id,username,role,twoFactorEnabled} }` + Set-Cookie | 422 `VALIDATION_ERROR`；401 `INVALID_CREDENTIALS`(+`attemptsLeft`)；423 `ACCOUNT_LOCKED`(+`lockedUntil`,`remainingMinutes`)；403 `ACCOUNT_DISABLED`；428 `TWO_FA_REQUIRED`/`TWO_FA_MISCONFIGURED`；429；500 `SERVER_ERROR` |
| POST | `/logout` | 公开（不校验 token） | — | 200 `{ ok:true }` + 清除 cookie | — |
| GET | `/me` | 登录 | — | 200 `{ user:{id,username,role} }`（JWT 载荷，P10） | 401 |
| GET | `/2fa/setup` | 管理员 | — | 200 `{ secret, qrDataUrl, otpauth, note }` | 401；403 `FORBIDDEN`；404 `NOT_FOUND`；500 |
| POST | `/2fa/verify` | 登录 | `{ password, totpCode(6) }` | 200 `{ ok:true, twoFactorEnabled:true }` | 401；404；412 `PRECONDITION_REQUIRED`；422；500 |
| POST | `/2fa/disable` | 管理员 | `{ password, totpCode? }` | 200 `{ ok:true, twoFactorEnabled:false }` | 401；403；404；422；500 |
| PATCH | `/user/password` | 登录 | `{ oldPassword, newPassword }` | 200 `{ ok:true, score, warnings }` | 401；422 `WEAK_PASSWORD`(+`errors`,`score`,`warnings`) |
| POST | `/password/change` | 登录 | `{ currentPassword, newPassword }` | 同上 | 同上 |
| GET | `/password/generate?len` | 管理员 | query：`len`（默认 16） | 200 `{ password, ok, score, warnings }` | 401；403 |

> **偏差 P14**：`GET /password/generate` 通过 GET 返回密码明文，虽然不落库，但会进入访问日志/代理日志。建议改为 POST 且禁止缓存（当前后端未设置 `Cache-Control: no-store`）。

### 4.8 media（`/api/media`、`/api/admin/media`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/media` | **公开**（P5） | query：`page≥1`、`pageSize 1-50`（默认10） | 信封 B：`items[Media]` | — |
| POST | `/api/admin/media/upload` | 管理员 | `multipart/form-data`，字段 `file` | 201 信封 A：`Media` | 400 `ERROR`「请选择要上传的文件」/「文件大小不能超过 5MB」/「仅支持 jpg/jpeg/png/gif/webp 格式的图片」；401；403 |
| DELETE | `/api/admin/media/:id` | 管理员 | path：`id` | 200 `{ ok:true }` | 404 `ERROR`「媒体不存在」；401；403 |

`Media` 字段：`id,filename,filepath,url,mimeType,size,width,height,createdAt,updatedAt`。

限制：仅 `image/jpeg|png|gif|webp`，≤5MB，落盘 `uploads/YYYY/MM/<ts>-<rand>.<ext>`，`url=/uploads/YYYY/MM/...`。
删除会同时删库与磁盘文件；若该媒体正被 `LogoConfig` 引用，关系为可选外键，`mediaId` 会被置空。

### 4.9 logo（`/api/logo`、`/api/admin/logo`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/logo/current` | 公开 | — | 200 `{ id,url,filename,mimeType,isDefault:true }`；无 Logo 时 `{ url:null, isDefault:false, fallbackIcon:'/icon.svg' }` | — |
| GET | `/api/admin/logo/list` | 管理员 | — | 200 信封 D：`Media[] + {isDefault}` | 401；403 |
| POST | `/api/admin/logo/upload` | 管理员 | `multipart/form-data`，字段 `file`（**允许 SVG**） | 201 信封 A：`Media` | 400 `ERROR`「文件大小不能超过 5MB」/「仅支持 png/jpg/jpeg/svg/webp/gif 格式」；401；403 |
| POST | `/api/admin/logo/set-default` | 管理员 | `{ mediaId:number>0 }` | 200 `{ ok:true, config }` | 404 `ERROR`「指定的 logo 文件不存在」；401；403 |
| DELETE | `/api/admin/logo/:id` | 管理员 | path：`id` | 200 `{ ok:true, wasDefault }` | 404 `ERROR`「logo 不存在」；401；403 |
| GET | `/api/admin/logo/audit-logs` | 管理员 | — | 200 信封 D：`AuditLog[]`（`targetType='logo'`，最近 50 条） | 401；403 |

说明：Logo 落盘 `uploads/logos/`；`LogoConfig` 固定使用 `id=1` 单例；`set-default` 先清空其他 `isDefault`。

### 4.10 footer（`/api/footer`、`/api/admin/footer`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/footer` | 公开 | — | 200 `{ contact:FooterContact, links:[{id,group,label,href,iconName,openInNew,sortOrder}] }`；无记录时 `contact` 返回内置默认值 | — |
| PUT | `/api/admin/footer/contact` | 管理员 | `{ companyName≤100, address≤200, phone≤50, email, copyrightText≤200, extras?:object|null }` | 200 信封 A：`FooterContact`（`extras` 存 JSON 字符串） | 400 `ERROR`「参数错误：…」；401；403 |
| GET | `/api/admin/footer/links` | 管理员 | — | 200 信封 D：`FooterLink[]`（含 `active=false`） | 401；403 |
| POST | `/api/admin/footer/links` | 管理员 | `{ group≤32(默认info), label≤50, href≤500, iconName?≤50, openInNew(默认false), sortOrder(默认0), active(默认true) }` | 201 信封 A：`FooterLink` | 400 `ERROR`；401；403 |
| PUT | `/api/admin/footer/links/:id` | 管理员 | 上述字段**部分可选** | 200 信封 A：`FooterLink` | 400 `ERROR`「无效ID」；404 `ERROR`「链接不存在」 |
| PATCH | `/api/admin/footer/links/:id/sort` | 管理员 | `{ sortOrder:integer }` | 200 信封 A：`FooterLink` | 校验失败 → 500（Zod 未捕获）；401；403 |
| DELETE | `/api/admin/footer/links/:id` | 管理员 | path：`id` | 200 `{ ok:true }` | 400/404 `ERROR` |

说明：`FooterContact` 为单例（`version=1` upsert）；每次写操作落 `AuditLog`（`footer_contact`/`footer_link`）。

### 4.11 banners（`/api/banners`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/banners` | 公开 | — | 200 `{ items:[{id,title,subtitle,image,link,sortOrder}] }`（仅 `enabled`，按 `sortOrder,id`） | 查询异常时**降级为 200 空数组**（不报错） |

后台 Banner CRUD 在 `admin.ts`（§4.13）。

### 4.12 page-configs（`/api/page-configs`）

| 方法 | 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| GET | `/api/page-configs/:page/:section` | 公开 | path：`page`、`section` | 200 `{ page, section, updatedAt, content }`（`content` 已 `JSON.parse`，失败则原样字符串） | 404 `PAGE_CONFIG_NOT_FOUND` |

说明：`page`/`section` 取值由前端约定（如 `home/hero`、`about/hero`），后端不做枚举校验；无记录时前端使用代码内默认值兜底。

### 4.13 admin（`/api/admin`，55 个）

> 全部经过 `authMiddleware`（`admin.ts:23`）；标「管理员」的额外加 `adminOnly`。

#### A. 仪表盘与统计

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 1 | GET `/stats` | 登录 | — | `{ counts:{news,products,solutions,jobs,messages,applications}, recentMessages[≤5], recentApplications[≤5]（含 job.title） }` | 401 |

#### B. 新闻

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 2 | GET `/news` | 登录 | `page`、`pageSize` | 信封 C：`items[{id,title,slug,category,status,viewCount,createdAt,publishedAt}]` | 401 |
| 3 | POST `/news` | 管理员 | `{ title, slug, summary, content, category?='公司动态', tags?, coverImage?, status?='published' }`（`title/slug/summary/content` 必填） | 201 完整 `News` | 422 `ERROR`（P7） |
| 4 | PUT `/news/:id` | 管理员 | 同 POST（**全量覆盖**） | 200 完整 `News` | 422 `ERROR`；404 不存在时 500（P8） |
| 5 | DELETE `/news/:id` | 管理员 | path：`id` | `{ ok:true }` | 不存在 → 500（P8） |

#### C. 产品与资料文档

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 6 | GET `/products` | 登录 | `page`、`pageSize` | 信封 C：`items[Product]`（全字段，含 JSON 字符串） | 401 |
| 7 | POST `/products` | 管理员 | `{ name, slug, category?='智能车辆管理', description, features?='[]', specs?, priceInfo?, scenarios?, images?='[]', coverImage?, sortOrder?=0, status?='active'(draft|active|archived) }` | 201 `Product`；`status=active` 时自动写 `publishedAt` | 422 `ERROR` |
| 8 | PUT `/products/:id` | 管理员 | 同 POST（全量） | 200 `Product`；首次进入 `active` 时回填 `publishedAt` | 422 `ERROR`；404 `ERROR`「产品不存在」 |
| 9 | DELETE `/products/:id` | 管理员 | — | `{ ok:true }` | 不存在 → 500（P8） |
| 10 | GET `/products/analytics` | 登录 | — | `{ totals:{products,totalViews,viewsLast30d,zeroViewActive}, byStatus[], byCategory[], topViewed[≤10], trend30[{day,views}] }` | 401 |
| 11 | POST `/products/batch` | 管理员 | `{ action:'publish'|'archive'|'delete', ids:number[1..200] }` | `{ ok:true, action, affected }` | 422 `ERROR` |
| 12 | POST `/product-documents/upload` | 管理员 | `multipart/form-data`，字段 `file`（pdf/doc/docx/xls/xlsx/ppt/pptx/zip/rar/7z，≤50MB） | 200 `{ fileName, fileUrl, fileType, fileSize }` | 422 `ERROR`「请选择需要上传的文档」/「上传失败：…」 |
| 13 | GET `/product-documents` | 登录 | `page`、`pageSize`(默认20)、`productId?` | **信封 B**（嵌套分页）：`items[ProductDocument & {product:{id,name,slug}}]` | 401 |
| 14 | POST `/product-documents` | 管理员 | `{ productId, title≤200, description?, category?(whitepaper|manual|driver|sdk|datasheet|other, 默认other), fileName, fileUrl, fileType?='application/octet-stream', fileSize?=0, version?, sortOrder?=0, status?='active', publishedAt? }` | 201 `ProductDocument` | 422 `ERROR` |
| 15 | PUT `/product-documents/:id` | 管理员 | 同 POST（全量） | 200 `ProductDocument` | 422 `ERROR` |
| 16 | DELETE `/product-documents/:id` | 管理员 | — | `{ ok:true }`；本地文件同时删除（外链不删） | 不存在 → 500（P8） |

> **偏差 D6**：`product-documents` 列表用信封 B，其他后台列表用信封 C。前端如用 `getAdminList()`（期望 C）会取不到 `total`。新页面接入时须显式适配。

#### D. 解决方案 / 职位

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 17 | GET `/solutions` | 登录 | `page`、`pageSize` | 信封 C | 401 |
| 18 | POST `/solutions` | 管理员 | `{ title, slug, industry?='政府机关', content, coverImage?, sortOrder?=0, status?='active' }` | 201 `Solution` | 422 `ERROR` |
| 19 | PUT `/solutions/:id` | 管理员 | 同 POST | 200 | 422；不存在 → 500 |
| 20 | DELETE `/solutions/:id` | 管理员 | — | `{ ok:true }` | 不存在 → 500 |
| 21 | GET `/jobs` | 登录 | `page`、`pageSize` | 信封 C | 401 |
| 22 | POST `/jobs` | 管理员 | `{ title, department?='研发部', location?='长沙', type?='full-time', description, requirements, status?='open' }` | 201 `Job` | 422 `ERROR` |
| 23 | PUT `/jobs/:id` | 管理员 | 同 POST | 200 | 422；不存在 → 500 |
| 24 | DELETE `/jobs/:id` | 管理员 | — | `{ ok:true }` | 不存在 → 500 |

#### E. 留言 / 投递

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 25 | GET `/messages` | 登录 | `page`、`pageSize` | 信封 C：`items[Message]`（含手机号/邮箱，注意合规） | 401 |
| 26 | DELETE `/messages/:id` | 管理员 | — | `{ ok:true }` | 不存在 → 500 |
| 27 | PUT `/messages/:id/status` | 管理员 | `{ status:string }`（**不校验**，P9） | 200 `Message` | 401；403 |
| 28 | POST `/messages/:id/reply` | 管理员 | `{ reply 1-2000 }` | 200 `Message + { mailQueued:boolean }`；状态置 `replied`、写 `repliedAt` | 400 `MESSAGE_REPLY_INVALID`；404 `MESSAGE_NOT_FOUND` |
| 29 | GET `/applications` | 登录 | `page`、`pageSize` | 信封 C：`items[Application & {job:{title}}]` | 401 |
| 30 | PUT `/applications/:id/status` | 管理员 | `{ status:string }`（**不校验**，P9） | 200 `Application` | 401；403 |
| 31 | DELETE `/applications/:id` | 管理员 | — | `{ ok:true }` | 不存在 → 500 |

#### F. 页面配置

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 32 | GET `/page-configs?page=` | 登录 | query：`page?` | `{ items:[PageConfig] }`（`content` 为**字符串**） | 401 |
| 33 | GET `/page-configs/:page/:section` | 登录 | — | `PageConfig`（`content` 字符串） | 404 `PAGE_CONFIG_NOT_FOUND` |
| 34 | PUT `/page-configs/:page/:section` | 管理员 | `{ content:string }`（必须能 `JSON.parse`） | 200 `PageConfig`（规范化后的字符串）；写 `PageConfigRevision` + `AuditLog` | 400 `PAGE_CONFIG_INVALID_CONTENT`（`message` 恰为 `"VALIDATION_ERROR"`，属实现瑕疵）；400 `PAGE_CONFIG_INVALID_JSON` |
| 35 | GET `/page-configs/:page/:section/revisions` | 登录 | — | `{ items:[PageConfigRevision] }`（最近 30 条） | 401 |
| 36 | POST `/page-configs/:page/:section/rollback` | 管理员 | `{ revisionId:number>0 }` | 200 `PageConfig`；回滚也生成新快照与审计 | 400 `PAGE_CONFIG_REVISION_ID_INVALID`；404 `PAGE_CONFIG_REVISION_NOT_FOUND` |

#### G. Banner / 友情链接

> 注：`/api/admin/friend-links` 目前**没有前端管理页面**（后台菜单入口已移除），站点底部链接使用 `/api/admin/footer/links`，两者数据不互通；该资源后续是否下线或并入 `FooterLink` 待产品决策（见执行清单 §12.4）。

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 37 | GET `/banners` | 登录 | — | `{ items:[Banner] }`（含禁用） | 401 |
| 38 | POST `/banners` | 管理员 | `{ title≤100, subtitle?≤200, image, link?≤300, sortOrder?≥0, enabled?=true }` | 201 `Banner` | 400 `BANNER_VALIDATION_ERROR` |
| 39 | PUT `/banners/:id` | 管理员 | 同 POST | 200 `Banner` | 400 `BANNER_ID_INVALID`/`BANNER_VALIDATION_ERROR`；404 `BANNER_NOT_FOUND` |
| 40 | DELETE `/banners/:id` | 管理员 | — | `{ id }` | 400 `BANNER_ID_INVALID`；404 `BANNER_NOT_FOUND` |
| 41 | GET `/friend-links` | 登录 | — | `{ items:[FriendLink] }`（含禁用） | 401 |
| 42 | POST `/friend-links` | 管理员 | `{ title≤100, url(≤300, http(s):// 或 `/` 开头), sortOrder?≥0, enabled?=true }` | 201 `FriendLink` | 400 `FRIEND_LINK_VALIDATION_ERROR` |
| 43 | PUT `/friend-links/:id` | 管理员 | 同 POST（全量） | 200 `FriendLink` | 400 `FRIEND_LINK_ID_INVALID`/`FRIEND_LINK_VALIDATION_ERROR`；404 `FRIEND_LINK_NOT_FOUND` |
| 44 | DELETE `/friend-links/:id` | 管理员 | — | `{ id }` | 400 `FRIEND_LINK_ID_INVALID`；404 `FRIEND_LINK_NOT_FOUND` |

#### H. 备份 / 审计 / 限流 / 用户

| # | 方法 路径 | 权限 | 请求 | 成功响应 | 主要错误 |
|---|---|---|---|---|---|
| 45 | GET `/backup` | 管理员 | — | **JSON 文件下载**：`{ meta:{version:'1.0',exportedAt,operator,counts{...}}, data:{17 张表} }`；`users` 不含 `twoFactorSecret` | 401；403 |
| 46 | POST `/backup/restore` | 管理员 | 备份对象本体 `{ meta:{version:'1.0',...}, data:{...} }` | `{ results:{表:{restored,failed}}, totalRestored, totalFailed }`；按 id upsert，不删新数据，不恢复 `auditLogs` | 400 `BACKUP_INVALID_META`/`BACKUP_INVALID_DATA` |
| 47 | GET `/audit-logs` | 管理员 | `page`、`pageSize≤100`(默认20)、`targetType`、`action`、`keyword`(模糊匹配 operator/detail) | 信封 C | 401；403 |
| 48 | GET `/rate-limit/status` | 登录 | — | `{ config:{global:{windowMs,max}, login:{windowMs,max}}, counts:{...}, client:{ip,loopback,xff,loginKeyIfLoginToday} }`；**读数来自未挂载的 limiter 实例**（见 §7 注） | 401 |
| 49 | POST `/rate-limit/reset` | 管理员 | `{ scope:'login_all'|'global_all'|'all'|'login_by_ip'|'global_by_ip', ip?, username? }` | `{ ok:true, scope, cleared:[], client:{ip,loginCountdownSeconds} }` | 400 `VALIDATION_ERROR`；403 `ROLE_REQUIRED_ADMIN` |
| 50 | GET `/users` | 管理员 | — | `{ items:[{id,username,role,disabled,twoFactorEnabled,failedAttempts,lockedUntil,lastLoginAt,lastLoginIp,createdAt,updatedAt}] }`（**永不返回 password/secret**） | 401；403 |
| 51 | POST `/users` | 管理员 | `{ username(3-32, [A-Za-z0-9_-]), password, role?='editor' }` | 200 安全字段用户对象 | 400 `USER_CREATE_INVALID`；409 `USER_EXISTS`；422 `WEAK_PASSWORD` |
| 52 | PUT `/users/:id/role` | 管理员 | `{ role:'admin'|'editor' }` | 200 安全字段 | 400 `USER_ROLE_INVALID`/`USER_SELF_ROLE_CHANGE`/`USER_LAST_ADMIN`；404 `USER_NOT_FOUND` |
| 53 | PUT `/users/:id/password` | 管理员 | `{ password }` | `{ id, ok:true }`（同时清零失败次数与锁定） | 400 `USER_PASSWORD_INVALID`；404 `USER_NOT_FOUND`；422 `WEAK_PASSWORD` |
| 54 | PUT `/users/:id/disabled` | 管理员 | `{ disabled:boolean }` | 200 安全字段 | 400 `USER_DISABLED_INVALID`/`USER_SELF_DISABLE`/`USER_LAST_ADMIN`；404 `USER_NOT_FOUND` |
| 55 | GET `/audit-logs/facets` | 管理员 | — | `{ actions:string[], targetTypes:string[] }` | 401；403 |

保护性规则：不能降级自己、不能禁用自己、不能移除最后一个可用 admin（`admin.ts:1740-1748,1820-1829,1913-1922`）。

---

## 5. 上传与静态资源

### 5.1 三条上传通道

| 通道 | 路径 | 字段 | 类型 | 大小 | 落盘 | 响应 |
|---|---|---|---|---|---|---|
| 媒体库 | `POST /api/admin/media/upload` | `file` | jpg/jpeg/png/gif/webp（MIME+扩展名双校验） | ≤5MB | `uploads/YYYY/MM/<ts>-<rand>.<ext>` | 201 `Media` |
| Logo | `POST /api/admin/logo/upload` | `file` | png/jpg/jpeg/**svg**/webp/gif | ≤5MB | `uploads/logos/logo-<ts>-<rand>.<ext>` | 201 `Media` |
| 产品文档 | `POST /api/admin/product-documents/upload` | `file` | pdf/doc/docx/xls/xlsx/ppt/pptx/zip/rar/7z | ≤50MB | `uploads/product-docs/<ts>-<rand>.<ext>` | 200 `{fileName,fileUrl,fileType,fileSize}` |

### 5.2 静态访问

| 项 | 约定 |
|---|---|
| URL | `/uploads/<相对路径>`，由 `express.static('uploads')`（`app.ts:64`）直接服务 |
| 同源 | 浏览器经 Nginx `/uploads/` → 后端；Next rewrites 仅开发/无 Nginx 时生效 |
| 前端取值 | `getMediaUrl()`：绝对 URL 原样返回；`/uploads/` 原样返回；其他拼 base origin（`lib/api.ts:39-50`） |
| 缓存 | 后端不设 `Cache-Control`（`express.static` 默认 ETag/Last-Modified）；Nginx 对 `/uploads/` 设 `expires 7d` + `immutable` |
| SVG | 仅 Logo 通道允许上传；`next/image` 对 SVG 有 `dangerouslyAllowSVG + CSP sandbox` 限制（`next.config.mjs:29-31`） |

### 5.3 已知不一致

- **上传体积 vs Nginx**：文档允许 50MB，但 `deploy/nginx.conf.example:50` 为 `client_max_body_size 10m` → 10MB 以上文档在代理层直接 413，后端无感知。上线前必须把该值调到 ≥50m（或文档上限下调）。
- **媒体删除无引用检查**：删除被产品/链接引用的图片会产生死链；需在 UI 提示或后端加引用计数。
- **文件类型以客户端 `mimetype` + 扩展名判断**，未做魔数校验；SVG 可能携带脚本，仅靠 `next/image` 的 sandbox 兜底，直接访问 `/uploads/logos/x.svg` 时无防护。建议对 SVG 下发 `Content-Security-Policy: sandbox` 或以 `<img>` 方式使用。

---

## 6. 错误码全表

> `message` 为默认中文文案；前端应只依赖 `code` + HTTP 状态，不依赖文案。

| HTTP | code | 出现位置 | 含义 / 前端处理 |
|---|---|---|---|
| 400 | `ERROR` | 多数模块的通用参数错误、无效 ID、404 兜底 | 展示 `message` |
| 400 | `INVALID_JSON`（建议新增） | 当前为 500（P1） | 重试/报错 |
| 400 | `JOB_CLOSED` | 投递 | 提示职位已关闭 |
| 400 | `PAGE_CONFIG_INVALID_CONTENT` | 页面配置更新 | 检查提交内容 |
| 400 | `PAGE_CONFIG_INVALID_JSON` | 页面配置更新 | 内容非合法 JSON |
| 400 | `PAGE_CONFIG_REVISION_ID_INVALID` | 页面配置回滚 | 重新选择版本 |
| 400 | `BANNER_ID_INVALID` / `BANNER_VALIDATION_ERROR` | Banner | 校验表单 |
| 400 | `FRIEND_LINK_ID_INVALID` / `FRIEND_LINK_VALIDATION_ERROR` | 友情链接 | 校验表单 |
| 400 | `MESSAGE_REPLY_INVALID` | 留言回复 | 校验回复内容 |
| 400 | `BACKUP_INVALID_META` / `BACKUP_INVALID_DATA` | 备份恢复 | 重新选择备份文件 |
| 400 | `USER_CREATE_INVALID` / `USER_ROLE_INVALID` / `USER_PASSWORD_INVALID` / `USER_DISABLED_INVALID` | 用户管理 | 校验表单 |
| 400 | `USER_SELF_ROLE_CHANGE` / `USER_SELF_DISABLE` / `USER_LAST_ADMIN` | 用户管理 | 业务规则提示 |
| 401 | `UNAUTHORIZED` | 需登录接口 | 跳登录 |
| 401 | `TOKEN_EXPIRED` | token 失效 | 跳登录并清 token |
| 401 | `INVALID_CREDENTIALS` | 登录、2FA、改密 | 展示剩余尝试次数（`attemptsLeft`） |
| 403 | `FORBIDDEN` | 非 admin 写操作、2FA 管理 | 提示无权限 |
| 403 | `ACCOUNT_DISABLED` | 登录 | 联系管理员 |
| 403 | `ROLE_REQUIRED_ADMIN` | 限流清理 | 提示无权限 |
| 404 | `NOT_FOUND` | 投递（职位不存在）、2FA 用户不存在 | 提示资源不存在 |
| 404 | `PAGE_CONFIG_NOT_FOUND` | 页面配置（公开/后台） | 用默认值兜底 |
| 404 | `PAGE_CONFIG_REVISION_NOT_FOUND` | 回滚 | 刷新历史列表 |
| 404 | `BANNER_NOT_FOUND` / `FRIEND_LINK_NOT_FOUND` / `MESSAGE_NOT_FOUND` / `USER_NOT_FOUND` | 各模块 | 刷新列表 |
| 409 | `USER_EXISTS` | 新建用户 | 提示用户名占用 |
| 412 | `PRECONDITION_REQUIRED` | 2FA verify | 先调用 setup |
| 422 | `VALIDATION_ERROR` | 留言、投递、登录、2FA、改密 | 展示校验信息 |
| 422 | `WEAK_PASSWORD` | 改密、建用户、重置密码 | 展示 `errors[]`、`score` |
| 423 | `ACCOUNT_LOCKED` | 登录 | 展示 `remainingMinutes` 倒计时 |
| 428 | `TWO_FA_REQUIRED` / `TWO_FA_MISCONFIGURED` | 登录 | 弹 TOTP 输入 / 联系管理员 |
| 429 | `RATE_LIMIT_EXCEEDED` | 全局限流 | 展示「稍后再试」，按 `Retry-After` 处理 |
| 429 | `LOGIN_RATE_LIMIT_EXCEEDED` | **已定义未挂载，当前不可达** | 保留 |
| 500 | `ERROR` | 未捕获异常、Prisma 错误、Zod 未捕获 | 通用报错 + 上报 |
| 500 | `SERVER_ERROR` | auth 模块内部异常 | 通用报错 |

> **偏差 D7**：`422` 场景中，`admin.ts` 的新闻/产品/方案/职位/文档/批量接口返回 `code:"ERROR"`（`fail(res,msg,422)` 未传 code），而留言/投递/登录返回 `VALIDATION_ERROR`。前端无法统一按 code 判断校验失败，只能看 HTTP 422。

---

## 7. 缓存约定

### 7.1 分层现状

| 层 | 现状 | 证据 |
|---|---|---|
| 后端 | **不设置任何 `Cache-Control`**（唯一头部设置是备份下载） | 全仓库 grep |
| 后端静态 | `express.static('uploads')` 默认 ETag + Last-Modified，`maxAge=0` | `app.ts:64` |
| Nginx | `/uploads/` → `expires 7d, immutable`；`/_next/static/` → `365d, immutable`；`/api`、`/` 未设缓存头 | `deploy/nginx.conf.example:95,107` |
| Next fetch | `getSolutions` 显式 `no-store`；`getPageConfig` 显式 `revalidate:60`；其余**未声明**（走 Next 默认） | `lib/api.ts:212,431` |
| 页面渲染 | `/news/[slug]` 显式 `force-dynamic`；`/hima` 显式 `revalidate=60`；`/news`、`/products`、`/careers` 读取 `searchParams`（请求时渲染）；`/products/[slug]`、`/solutions/[slug]`、`/careers/[id]` 为动态段且未 `generateStaticParams`（请求时渲染）；`/`、`/about`、`/contact` 经 `PageHero` 的 60s fetch 成为 ISR 60 | 各 `page.tsx`、`components/common/PageHero.tsx` |
| sitemap | `revalidate:3600` + 5s 超时静默失败 | `app/sitemap.ts:33-49` |

### 7.2 需要明确写进契约的规则

| 内容类型 | 允许缓存 | 生效延迟（业务可接受） | 实现建议 |
|---|---|---|---|
| 新闻/产品/方案/职位 列表与详情 | 是 | ≤60s | 统一 `next:{revalidate:60}`；后台保存后无需手动刷新 |
| 页面配置（Hero/Banner 文案） | 是 | ≤60s | 保持现状（`getPageConfig` 已 60s） |
| 页脚/Logo/友情链接 | 是 | ≤300s | 显式 `revalidate:300` |
| 后台接口（`/api/admin/*`） | **否** | 立即 | 前端 `cache:'no-store'`；Nginx 对 `/api/admin/` 加 `no-store` |
| 公开写接口（留言/投递/埋点） | **否** | 立即 | 前端已 `POST`，无需额外处理 |
| `/uploads/*` | 是 | 由文件名唯一性保证 | 保持 7d immutable（文件名含时间戳+随机串） |
| `/_next/static/*` | 是 | 构建版本 | 保持 365d immutable |
| 备份下载、密码生成 | **否** | 立即 | 后端加 `Cache-Control: no-store` |

> **风险 C1**：列表类 `fetch` 未声明 `revalidate`，与页面级 60s 重渲染可能不同步（页面壳更新而列表数据仍取旧缓存）。上线前应在预发用「后台改一条新闻 → 前台观察生效时间」实测确认，并按 §7.2 显式声明，不依赖默认行为。
> **风险 C2**：后端无缓存头意味着一旦将来在前面加 CDN，可能缓存 `/api/admin/*` 的敏感响应。建议现在就为后台路由下发 `Cache-Control: no-store, private`。

---

## 8. 契约漂移治理（落地建议）

### 8.1 根因

- 后端：Zod schema 与 Prisma 类型在路由文件内（`admin.ts` 55 个端点集中在一个 1,969 行文件）。
- 前端：`lib/types.ts` 手写接口，无生成、无校验。
- 结果：字段新增/改名时，前后端各自改、靠人工对齐；已有实例见 §1.6 D4、§4.13 D6。

### 8.2 四层防线（按落地成本排序，建议全部纳入 P1/P2）

**第 1 层：契约测试（本周可做，收益最高）**

在 `backend/tests/contract/` 增加用例，用 supertest 断言「外层信封 + 关键字段存在性」，不做全量快照：

```ts
// backend/tests/contract/news.contract.test.ts（示意）
const res = await request(app).get('/api/news?page=1&pageSize=1');
expect(res.body).toMatchObject({
  code: 'OK',
  data: { items: expect.any(Array), pagination: { total: expect.any(Number) } },
});
expect(Object.keys(res.body.data.items[0] ?? {})).toEqual(
  expect.arrayContaining(['id', 'title', 'slug', 'summary', 'publishedAt']),
);
```

- 覆盖优先级：登录/错误信封 → 新闻/产品公开读 → 后台 6 大 CRUD 的创建+列表 → 上传 → 分页三形态。
- 该测试同时充当「契约回归」：字段被删会立刻变红。
- 接入 CI 后，任何 PR 改响应结构必须同步改测试，评审时即暴露。

**第 2 层：类型单源（P2，消除手写漂移）**

1. 把 `admin.ts` 内的 Zod schema 抽到 `backend/src/schemas/<domain>.ts`，路由只引用；
2. 用 `zod-to-json-schema` 导出各响应模型；
3. 前端用脚本生成 `frontend/lib/types.gen.ts`，`lib/types.ts` 只保留别名与 UI 专用类型；
4. CI 增加 `npm run gen:types && git diff --exit-code`，生成物未提交即失败。

短期若不想引生成链：在 `lib/types.ts` 头部加「与 `backend/src/routes/*` 同步维护」注释，并用第 1 层测试兜底。

**第 3 层：OpenAPI 文档（P2 后期）**

- `zod-to-openapi` 从同一批 schema 生成 `openapi.json`，`/api/docs` 仅内网/登录可见；
- 好处：Swagger UI 可直接调试、第三方对接有标准描述、可做 breaking-change diff（如 `oasdiff`）；
- 成本：需要先把 schema 从路由文件抽离（与第 2 层共用前置工作）。

**第 4 层：变更流程与护栏**

| 措施 | 具体做法 |
|---|---|
| 变更分级 | 新增字段=兼容；改语义/删字段/改分页形态=破坏性，必须在 PR 标题标注 `BREAKING` |
| 弃用策略 | 破坏性变更保留一个版本：旧字段继续返回（可为 `null`），新字段并行；下一主版本移除 |
| PR 模板 | 勾选项：「是否改动响应结构」「是否同步前端类型」「契约测试是否通过」 |
| 契约变更记录 | 本文末尾 §9 追加一行（日期/端点/变更/影响端） |
| 代码评审红线 | ① 不得改 `response.ts` 外层结构；② 新增后台写接口必须 `adminOnly`；③ 新增枚举必须 Zod 校验；④ 新增公开接口必须显式指定 `status` 过滤 |
| 监控兜底 | 前端 `request()` 在 `code !== 'OK'` 且 HTTP 200，或必需字段缺失时上报（可先 `console.warn` + 采样） |

### 8.3 建议的落地顺序（与 P1/P2 对齐）

1. **P1 内**：契约测试骨架 + 本文定稿 + PR 模板与评审红线。
2. **P2 内**：抽 `schemas/` → 生成前端类型 → CI 校验；同步修复 §1.7 中 P1–P11（多数是 10 行内改动）。
3. **P3 内**：OpenAPI + breaking-change diff + 前端字段缺失监控。

### 8.4 本次核对中建议优先修复的契约缺陷（按影响排序）

| 优先级 | 缺陷 | 位置 | 修法 |
|---|---|---|---|
| 高 | 公开新闻可读草稿（P3） | `routes/news.ts:14` | 公开接口固定 `status='published'` |
| 高 | 详情页可读未发布/未上架内容（P4） | `news.ts:80`、`solutions.ts:38`、`jobs.ts:36` | 增加状态过滤 |
| 高 | 校验失败返回 500（P1/P2） | `middleware/error.ts:22` | 映射 body-parser 错误 |
| 高 | 后台列表 `pageSize` 无上限（D3） | `admin.ts` 各列表 | 统一 `adminListSchema` |
| 中 | `messages` 双挂载产生 4 个 URL（P6） | `app.ts:108-110` | 保留规范入口，移除重复挂载 |
| 中 | 状态字段不校验（P9） | `admin.ts:732,844` | Zod 枚举 |
| 中 | 删除不存在资源 500（P8） | 各 DELETE | 捕获 `P2025` → 404 |
| 中 | `422` 的 code 不统一（D7） | 各路由 | 统一 `VALIDATION_ERROR` |
| 低 | 公开媒体列表（P5） | `media.ts:88` | 改为后台接口 |
| 低 | 密码生成用 GET（P14） | `auth.ts:363` | 改 POST + `no-store` |

---

## 9. 变更记录

| 日期 | 版本 | 变更 | 影响端 |
|---|---|---|---|
| 2026-12-21 | v1.0 | 首次逐端点核对并定稿（基准 `481df28`） | — |

> 后续任何响应结构、错误码、鉴权方式、分页形态的变更，须在此表追加一行，并在 PR 描述中链接对应端点章节。
