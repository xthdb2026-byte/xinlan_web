# 三补丁合并与验收报告（backend / frontend / docs）

- 生成时间：2026-12-23 20:35 CST
- 合并仓库：`/workspace/xinlan_web-merge`（从 `https://github.com/xthdb2026-byte/xinlan_web.git` 全新克隆，非浅克隆，`git rev-parse --is-shallow-repository` = `false`，无需 `--deepen`）
- 基线提交：`481df281d2504f52b3e01fdc1e0ba368a9ebed77`（`feat: 官网迭代收口 + 湘潭大学投标材料启动`）
- 工作分支：`integration/p0-p4`（基于基线新建，当前处于该分支，未 detached）
- 最终提交：`04ce64251cfe0413edb8c430fbbd84133a3467d3`
  `merge: 合并 backend/frontend/docs 三份 P0-P4 补丁到基线 481df28`
- 远程操作：**未 push、未改动任何远程分支**
- 工作区状态：验收结束后 `git status --short` 为空（测试上传文件已清理）

## 1. 应用结果总览

| 补丁 | `git apply --check` | `git apply --3way` | 清单文件数 | 实际落地 |
| --- | --- | --- | --- | --- |
| backend.patch | 通过 | 退出码 0，全部成功 | 51 | 51 |
| frontend.patch | 通过 | 退出码 0，全部成功 | 71 | 71 |
| docs.patch | **失败**（`deploy/nginx.conf.example:46` 冲突） | 退出码 1，7 个文件成功 + 1 个文件冲突（`UU`） | 8 | 8（含 1 处人工合并） |

- 三份补丁并集：**129 个文件**（51 + 71 + 8 = 130，`deploy/nginx.conf.example` 被 backend 与 docs 同时修改，去重后 129）。
- 提交统计：`129 files changed, 11051 insertions(+), 924 deletions(-)`。
- 按目录：`backend/` 47、`frontend/` 69、`docs/` 6、`deploy/` 2、根级 4（`DEPLOY.md`、`docker-compose.yml`、`.env.production.example`、`.gitignore`）、`test/` 1。
- 与清单一致性：backend 补丁的 4 个非 backend 文件（`DEPLOY.md`、`deploy/ALIYUN_DEPLOY.md`、`deploy/nginx.conf.example`、`docs/上线前本地验证_P4-04_P3-10_20261222.md`）与 frontend 补丁的 2 个非 frontend 文件（`docker-compose.yml`、`.env.production.example`）均按清单落地。
- 冲突标记扫描：全仓库（排除 `node_modules`）`<<<<<<<` / `=======` / `>>>>>>>` 命中数 = 0。

## 2. 冲突清单与解决方式

### 冲突 1：`deploy/nginx.conf.example`（backend 侧 vs docs 侧）

- 触发位置：第 46 行起，`server { listen 80; }` 之后的请求体大小配置块（原第 49–61 行）。
- 双方意图：
  - **backend 侧（ours）**：把 `client_max_body_size` 保持 60m，并补充精确注释——上限必须 ≥ `backend/src/config/limits.ts` 的 `MAX_DOCUMENT_UPLOAD_BYTES`（50MB），改一处需同步另一处与 `DEPLOY.md`，且本文件改动不影响已部署的生产 Nginx（需人工 reload）。
  - **docs 侧（theirs）**：同样取 60m，补充「原值 10m 会导致 10MB 以上产品文档在代理层 413、后端无感知」的原因说明，并新增 `client_body_timeout 120s`（大文件上传的请求体读取超时）。
- 解决方式（保守合并，保留双方意图）：合成单一配置块，数值统一为 60m，注释同时保留 backend 的「50MB 来源 / 需同步 limits.ts 与 DEPLOY.md / 需人工 reload」和 docs 的「413 原因」说明，并采纳 docs 新增的 `client_body_timeout 120s`。

合并后的最终内容：

```nginx
    # 客户端上传文件大小限制：必须 ≥ 后端 MAX_DOCUMENT_UPLOAD_BYTES（backend/src/config/limits.ts，50MB）
    # 取 60m 给 multipart 边界、表单字段等开销留出余量；修改任一处时需同步另一处与 DEPLOY.md。
    # 仅调整本文件不会影响已部署的生产 Nginx，需人工 reload。
    # 产品文档上限 50MB（图片 5MB）；原值 10m 会导致 10MB 以上的产品文档在代理层直接 413，后端无感知
    client_max_body_size 60m;
    # 大文件上传的请求体读取超时
    client_body_timeout 120s;
```

- 核对是否丢改动：合并后文件相对「仅 backend 补丁」的结果，唯一新增即 docs 的 413 注释与 `client_body_timeout 120s`；相对「仅 docs 补丁」的结果，唯一差异即保留了 backend 已有的配置增强（`/api/admin/` no-store 反代块、`/uploads/*.svg` 的 CSP+sandbox 隔离、`X-Forwarded-For $remote_addr` 覆盖、`proxy_send_timeout 180s`、keepalive 注释），**两侧改动均未丢弃**。
- 该文件最终 diff：`+63 / -10`（与 docs 清单声明的 63 处变更规模一致，且包含 backend 侧增强）。

其余 128 个文件均为纯新增/纯修改，无重叠、无冲突，`--3way` 未产生任何 `UU`/`AA` 条目。

## 3. 后端检查（`backend/`）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 依赖安装 | `npm ci` | 通过（630 packages） |
| Prisma Client | `npx prisma generate` | 通过（`npm ci` 无 postinstall，需显式生成后才能 build/test） |
| 静态检查 | `npm run lint` | 通过，**0 error / 8 warning** |
| 单元与接口测试 | `npm test` | 通过：**25 suites / 119 tests 全部 PASS**（24.6s） |
| 构建 | `npm run build` | 通过（`tsc` 退出码 0） |

- 8 条 ESLint warning（不阻断）：`src/middleware/rateLimit.ts` 第 72/109/147/148/153/160 行 `no-explicit-any`；`src/routes/products.ts` 第 4 行 `paginate`、`fail` 导入未使用。
- Jest 结束时提示 `Force exiting Jest`（`npm test` 脚本本身带 `--forceExit`，属既有配置，不影响用例结果）。

## 4. 前端检查（`frontend/`）

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 依赖安装 | `npm ci` | 通过（729 packages） |
| 静态检查 | `npm run lint` | 通过（`✔ No ESLint warnings or errors`） |
| 类型检查 | `npx tsc --noEmit` | 通过（退出码 0） |
| 单元与组件测试 | `npx jest` | 通过：**23 suites / 260 tests 全部 PASS**（5.8s） |
| 构建 | `npm run build` | 通过：`output: 'standalone'`，30 个静态页生成 30/30，共 33 条路由 |

- 构建期的非阻断提示：Next.js 14 对 `viewport` / `themeColor` 写在 `metadata` 中的弃用告警（`/`、`/news`、`/products`、`/careers`、详情页等）；未影响构建产物。
- 测试期非阻断提示：`__tests__/safeImageRender.test.tsx` 触发 React 告警 `Received true for a non-boolean attribute 'unoptimized'`（`SafeImage` 把 `unoptimized` 透传给原生 `<img>`），断言全部通过，见第 7 节观察项。

## 5. 联调冒烟

环境准备：
- 临时库：`DATABASE_URL="file:/tmp/xinlan-smoke/smoke.db"`（不触碰仓库内 `*.db`）。
- `npx prisma migrate deploy`：6 个迁移全部成功（`20260811132953_init` … `20261221000000_sync_missing_models`）。
- `npm run prisma:seed`：用户 2、页面配置、产品 3、解决方案 2、新闻 3、招聘 4、留言 2 全部写入。
- 后端：`NODE_ENV=production node dist/app.js`，`PORT=3001`，`FRONTEND_URL=http://localhost:3000`，`/health` = 200。
- 前端：`frontend/.next/standalone/server.js`（已补 `static/` 与 `public/`），`PORT=3000`，首页 200 且含「新蓝恒成」，`/api/products` 代理返回 200。

`test/smoke.sh` 结果（`SITE_URL=http://127.0.0.1:3000 API_URL=http://127.0.0.1:3001`）：

- 只读模式：**PASS=13 FAIL=0 SKIP=1**（跳过项为写入用例），脚本退出码 0，「冒烟通过」。
  - 通过项：后端 `/health`、新闻/产品/解决方案/招聘/Banner 列表、页面配置（200）、首页 `/`、`/news`、`/products`、`/admin/login`、新闻详情、产品详情。
- 写入模式（`SMOKE_WRITE=1`）：**PASS=14 FAIL=0 SKIP=0**，`POST /api/messages` 返回 201 并落库（id=3，临时库，无需后台清理）。

产品资料（`documents`）专项验证（真实走上传+建记录+公开详情+下载链路）：

1. `POST /api/admin/product-documents/upload`（admin JWT，multipart PDF）→ 200，返回 `fileUrl=/uploads/product-docs/1798029134918-267270f69982a704.pdf`、`fileType=application/pdf`、`fileSize=193`。
2. `POST /api/admin/product-documents`（productId=1，`category=whitepaper`，`status=active`）→ 201，记录 id=1。
3. `GET /api/products/smart-vehicle-management` → 200，`data.documents` 含 1 条，字段为公开投影 `id/title/fileName/fileUrl/fileType/fileSize/category/version/sortOrder`（未暴露 `productId/status/downloadCount` 等内部字段），`fileUrl=/uploads/product-docs/...pdf`。
4. 下载链接：后端直取 `GET http://127.0.0.1:3001/uploads/product-docs/...pdf` → **200，`application/pdf`，193 字节**；经前端同源代理 `GET http://127.0.0.1:3000/uploads/product-docs/...pdf` → **200，`application/pdf`，193 字节**。
5. 页面：`GET http://127.0.0.1:3000/products/smart-vehicle-management` → 200，HTML 内包含资料标题「冒烟测试产品白皮书」、文件名 `smoke-doc.pdf`、`href="/uploads/product-docs/...pdf"` 与「下载」文案。
6. 新增后台页可达：`/admin/product-documents` 200、`/admin/security` 200、`/admin/login` 200。

清理：
- 两个服务进程已停止（3001/3000 均连接被拒，`ps` 无残留进程）。
- 冒烟产生的 `backend/uploads/product-docs/` 已删除，`git status --short` 为空；临时库与日志留在 `/tmp/xinlan-smoke/`（沙箱临时目录，不入库）。

## 6. 未通过项

**无**。三份补丁全部落地、双端 lint/类型检查/测试/构建全绿、冒烟零失败。

## 7. 观察项（不阻断验收，建议后续跟进）

1. `backend` ESLint 仍有 8 条 warning（`no-explicit-any` 6 条、未使用导入 2 条），非本次合并引入的阻断问题，但建议清理 `src/routes/products.ts` 第 4 行的无用导入。
2. `frontend/components/common/SafeImage.tsx` 将 `unoptimized` 透传给原生 `<img>`，React 会告警 `Received true for a non-boolean attribute 'unoptimized'`；建议在展开属性前剔除该字段。
3. Next.js 14 弃用告警：多个页面把 `themeColor` / `viewport` 写在 `metadata` 中，建议迁移到 `generateViewport`。
4. `backend/prisma/seed.ts` 结尾固定打印「默认账号: admin / admin123, editor / editor123」，但实际口令来自 `SEED_ADMIN_PASSWORD` / `SEED_EDITOR_PASSWORD`（未配置时随机生成），提示文案与实际不一致，易误导运维。
5. `docs.patch` 与 `backend.patch` 同时维护 `deploy/nginx.conf.example`，后续若并行改动仍会冲突，建议指定唯一 owner。

## 8. 产物

- 合并补丁（相对基线的完整 diff，`--binary`，可对基线干净工作区 `git apply` 验证通过）：`/home/trae/merge/merged.patch`（722,160 字节，129 文件，`+11051 / -924`；实际无二进制块，全部为文本变更）。
- 校验：`git apply --check -R merged.patch` 通过；在基线全新克隆上 `git apply --check merged.patch` 通过。
- 本报告：`/home/trae/merge/merge-report.md`。

## 9. 复现命令

```bash
# 1. 克隆与分支
cd /workspace && git clone https://github.com/xthdb2026-byte/xinlan_web.git xinlan_web-merge
cd xinlan_web-merge && git checkout -b integration/p0-p4 481df281d2504f52b3e01fdc1e0ba368a9ebed77

# 2. 应用
git apply --check /home/trae/merge/backend.patch  && git apply --3way /home/trae/merge/backend.patch
git apply --check /home/trae/merge/frontend.patch && git apply --3way /home/trae/merge/frontend.patch
git apply --check /home/trae/merge/docs.patch     && git apply --3way /home/trae/merge/docs.patch   # nginx 冲突，人工合并
git add -A && git commit -m "merge: 合并 backend/frontend/docs 三份 P0-P4 补丁到基线 481df28"

# 3. 后端
cd backend && npm ci && npx prisma generate && npm run lint && npm test && npm run build

# 4. 前端
cd ../frontend && npm ci && npm run lint && npx tsc --noEmit && npx jest && npm run build

# 5. 冒烟
cd ../backend
DATABASE_URL="file:/tmp/xinlan-smoke/smoke.db" npx prisma migrate deploy
DATABASE_URL="file:/tmp/xinlan-smoke/smoke.db" SEED_ADMIN_PASSWORD="ChangeMe@2026" npm run prisma:seed
DATABASE_URL="file:/tmp/xinlan-smoke/smoke.db" JWT_SECRET="smoke-jwt-secret-0123456789abcdef0123456789abcdef" PORT=3001 FRONTEND_URL="http://localhost:3000" node dist/app.js &
cd ../frontend/.next/standalone && PORT=3000 node server.js &
cd ../.. && SITE_URL=http://127.0.0.1:3000 API_URL=http://127.0.0.1:3001 ./test/smoke.sh

# 6. 导出
git diff --binary 481df28 HEAD > /home/trae/merge/merged.patch
```

## 10. 推送 origin/main 的尝试与结果（2026-12-23 21:1x CST）

沙箱在验收后重置，`/workspace/xinlan_web-merge` 与提交 `04ce642` 已不存在（`/home/trae/merge/*` 与工作区内的 `merge-output/` 副本仍在）。为完成推送，按以下方式原样重建：

1. 重新克隆仓库，检出基线 `481df28`，新建 `integration/p0-p4`。
2. `git apply /home/trae/merge/merged.patch`（该补丁即上一轮人工解决 nginx 冲突后的最终结果），提交为 **`586b2314cee42b1d7fc7e7fd017394675c830bc8`**（提交信息与 `04ce642` 相同）。
3. 一致性校验：重建后的 `git diff 481df28 HEAD` 与 `merged.patch` 的 SHA-256 完全相同（`a5f45345384a1f9a58292894b2c33c9dc82e8f8f0306f283541e9b30891ba398`），即推送内容与已验收内容逐字节一致。

远程状态与预检：

- `git fetch origin main` 成功；`git ls-remote origin main` → `481df281d2504f52b3e01fdc1e0ba368a9ebed77	refs/heads/main`，远程 main **仍在基线**，未前进，因此无需 rebase。
- `git rev-list --left-right --count origin/main...HEAD` → `0	1`（仅领先 1 个提交，可快进）。
- 推送前重跑全部检查（重建克隆上）：后端 lint `0 error / 8 warning`、`25 suites / 119 tests` 全过、`tsc` build 通过；前端 `next lint` 无告警、`tsc --noEmit` 通过、`23 suites / 260 tests` 全过、`next build` 30/30 静态页通过。

推送结果：**失败（未推送成功），原因：沙箱内无 GitHub 写凭证**。

```text
$ GIT_TERMINAL_PROMPT=0 git push origin HEAD:main
致命错误：could not read Username for 'https://github.com': terminal prompts disabled
退出码 128（--dry-run 同样报此错）
```

已核查的凭证来源均为空：无 `credential.helper`（system/global/local 均未配置）、无 `~/.git-credentials`、无 `~/.ssh` 密钥、`gh auth status` 为未登录、`/run/shared/git/config` 不存在。按「不绕过权限拒绝」的要求，**未尝试** force push、未修改远程、未向仓库写入任何凭证。

当前本地状态：仓库 `/workspace/xinlan_web-merge`，分支 `integration/p0-p4`，HEAD `586b231`，工作区干净，远程 main 仍为 `481df28`，二者仍可快进合并。

凭证就绪后的推送命令（任选其一）：

```bash
# 方案 A：gh 登录后使用 GitHub CLI 的凭证助手
gh auth login && gh auth setup-git
cd /workspace/xinlan_web-merge && git push origin HEAD:main

# 方案 B：使用具备 repo 写权限的 PAT（避免写入 shell 历史/配置文件）
cd /workspace/xinlan_web-merge && git -c credential.helper='!f() { echo username=x-access-token; echo password="$GH_TOKEN"; }; f' push origin HEAD:main
```

推送成功后可用以下命令核对：

```bash
git ls-remote origin main                 # 应等于本地 HEAD
git rev-parse HEAD                        # 586b2314cee42b1d7fc7e7fd017394675c830bc8
git fetch origin main && git rev-list --left-right --count origin/main...HEAD   # 0	0
```

