# 开发与部署

## 本地启动

使用 Node.js 22 或更高版本。在项目根目录运行以下命令。

```powershell
npm.cmd ci
if (-not (Test-Path .dev.vars)) { Copy-Item .env.example .dev.vars }
notepad .dev.vars
```

| 变量 | 填写内容 |
| --- | --- |
| `SESSION_SECRET` | 用于签发登录会话的随机密钥，至少 32 个字符。 |
| `ADMIN_ACCESS_KEY` | 独立的后台登录密钥。用 `npm.cmd run --silent admin:key` 生成，生产与预览分别设置。 |
| `LLM_DEEPSEEK_API_KEY` | DeepSeek API Key 原文。 |
| `DAILY_MODEL_BUDGET_CNY` | 可选。每个活跃账号的 DeepSeek Flash 每日预算，单位为人民币元，默认 `3`。此配置只在服务端使用。 |
| `PUBLIC_DAILY_MODEL_BUDGET_CNY` | 可选。所有知乎登录账号共用的 DeepSeek Flash 每日预算，单位为人民币元，默认 `20`。 |
| `PUBLIC_DAILY_ZHIHU_SEARCH_LIMIT` | 可选。所有知乎登录账号共用的每日上游知乎搜索次数，默认 `3000`。 |
| `ZHIHU_ACCESS_SECRET` | 在知乎开放平台个人中心申请的 Access Secret，填写凭证原文。后端会补齐 Bearer 前缀并生成秒级时间戳。 |
| `ZHIHU_BASE_URL` | 可选。知乎开放平台 API 根地址覆盖（网关/代理场景），冒烟测试依赖此项指向模拟服务。 |
| `ZHIHU_SEARCH_INTERVAL_MS` | 可选。搜索请求的发送间隔，默认 `500` 毫秒。冒烟测试设为 `0` 以跳过固定发送间隔。 |
| `ZHIHU_TIMEOUT_MS` | 可选。每次发往知乎的请求超时，默认 `12000` 毫秒。冒烟测试调短以快速覆盖超时分支。 |

[知乎开放平台个人中心](https://developer.zhihu.com/profile) · [知乎开放平台文档](https://developer.zhihu.com/docs) · [OpenAI Chat Completions 参考](https://developers.openai.com/api/reference/resources/chat)

运行以下命令生成 `SESSION_SECRET`。

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

保存配置，初始化本地数据库并创建账号。

```powershell
npm.cmd exec -- wrangler d1 migrations apply DB --local
npm.cmd run account -- create local-user "本地测试"
npm.cmd run build
npm.cmd run dev -- --ip 127.0.0.1
```

更新代码后，重新运行 `npm.cmd exec -- wrangler d1 migrations apply DB --local`，让现有本地数据库应用新增迁移。

用创建账号命令输出的用户名和密码登录。修改 `.dev.vars` 后重启 Wrangler，修改前端后重新构建。

[本地首页](http://127.0.0.1:8788) · [本地工作台](http://127.0.0.1:8788/app) · [本地免登录教程](http://127.0.0.1:8788/tutorial)

## 多模型配置

[.env.example](../.env.example) 默认只启用 DeepSeek，并将其设为默认模型。如需接入其他兼容模型，可把多个别名填入 `LLM_MODELS`。本地修改 `.dev.vars` 后重启 Wrangler，线上在 Pages 生产和预览环境分别更新变量。

`LLM_MODELS` 列出启用的模型别名，只有列出的模型可以选择和调用。`LLM_DEFAULT_MODEL` 可选，省略时默认选第一项。每个别名对应 `LLM_别名大写_` 前缀，必须填写 `API_KEY` 和 `MODEL`，也可填写 `NAME`、`PROFILE`、`BASE_URL`、`TOKEN_LIMIT_FIELD` 和 `REASONING_LEVELS`。留空 `LLM_MODELS` 时，可继续使用单模型配置 `LLM_API_KEY`、`LLM_MODEL` 和其他对应的 `LLM_*` 字段。

各模型独立校验。配置有误的别名会从可用列表略过，并在模型目录的 `warnings` 中说明，其他模型继续可用。默认模型不可用时，默认选择列表中的首个可用模型。显式请求配置有误的别名仍会返回其具体错误。

`PROFILE` 支持 `deepseek` 和 `generic`（OpenAI 兼容，默认）。运行中每条消息使用发送时选定的模型。

供应商密钥填在被 Git 忽略的 `.dev.vars` 或 Pages Functions 的秘密变量中。

## 访问申请与管理后台

队友在 `/app` 点击「申请访问」，填写队内称呼、用户名和密码，提交后可以在群里提醒管理员。用户名使用 3–32 位英文字母、数字、短横线或下划线，以字母或数字开头，登录时忽略大小写。密码须有 8–128 个字符，常见弱密码和与用户名相同的密码会被拒绝。审批结果会在申请人输入正确凭证时显示。只有已开通的账号能获得登录会话。

同一用户名连续输错 5 次后需等 1 分钟。冷却结束后每输错一次，等待时间依次升到 2、4、8、15 分钟，单次最多 15 分钟。冷却期间的请求不会延长等待，登录成功或 24 小时没有新的失败后重新计数。服务端同时保留按 IP 的登录限流。

### 知乎登录

在知乎黑客松项目页领取 App ID 和 App Key，向 Pages 环境分别添加 `ZHIHU_OAUTH_APP_ID` 和加密的 `ZHIHU_OAUTH_APP_KEY`。知乎搜索继续使用 `ZHIHU_ACCESS_SECRET`。真实授权使用部署的 HTTPS 域名，在赛事后台登记完全一致的回调地址，正式站用 `https://pathlab-9oe.pages.dev/api/auth/zhihu/callback`。回调地址的域名应与访客打开工作台的域名一致。预览环境用独立凭据和自己的回调地址。

先应用 D1 迁移 `0028_zhihu_oauth.sql`，再部署代码。配置两项凭据后才显示知乎登录入口。联调时确认知乎回传 `state`、基础身份包含 `hash_id`，并用同一账号登录两次确认能恢复原有记录。知乎首次登录自动开通账号，使用现有的账号每日额度。

### 管理后台

后台入口为 `/admin`。在本机生成密钥，填入 `.dev.vars` 的 `ADMIN_ACCESS_KEY` 后重启 Wrangler。在线上将同名配置保存为 Pages Function Secret。后台用这一串密钥登录，签发独立会话，退出后台只清除后台 Cookie。

```powershell
npm.cmd run --silent admin:key
```

持有密钥的人都可以审核密码账号、停用账号和查看用量，也可删除已停用的密码账号。停用知乎账号后，同一知乎身份仍会关联到该停用账号。删除会一并清除该账号的对话和用量记录，无法恢复。新审核记录显示为「后台密钥」。更换 `ADMIN_ACCESS_KEY` 并应用到部署后，原后台会话失效。评委账号和密码重置通过本地命令完成，命令生成随机密码。

```powershell
npm.cmd run account -- create judge-01 "评委一"
npm.cmd run account -- reset judge-01
```

「用量统计」按北京时间显示今天、近 7 天或近 30 天的数据。活跃会话是所选日期内有新提问的去重会话数，提问按提交操作计数，模型调用按上游请求计数。后台从初始化统计的迁移开始记录，删除或重放会话不会修改已记录的用量。输入、输出 Token 来自供应商响应，人民币费用按调用发生时适用的 DeepSeek Flash 价格估算。缺少用量或适用价格时标记为「未计价」。后台汇总只包含账号和用量字段。

### 账号每日额度

每个活跃账号独享一份完整的每日额度，默认 3 元，于北京时间 00:00 重置。工作台右上角账号胶囊显示当前账号的剩余百分比，点开可查看账号、恢复时间或退出登录。额度用完后，该账号需要 DeepSeek Flash 的新探索、追问、画布提交、恢复、请教和直调模型请求会暂停。历史、画布和录制仍可查看，途中暂停的探索轮次可在额度恢复后继续。

知乎登录账号在公示期间使用 DeepSeek Flash，同时计入个人额度和公示共享额度。两份预留在同一次 D1 写入中完成，以实际用量结算。公示搜索额度在将请求发给知乎前原子登记，同一上游请求合并和缓存命中均可复用。模型共享额度或公示搜索额度用完后，公示账号可继续看历史或打开免登录教程，待次日 00:00 再发起实时探索。密码账号额度独立计费。发布前应用迁移 `0029_public_experience_budget.sql`，它将已有知乎账号的模型额度记录纳入公示共享额度。

每次 DeepSeek Flash 上游请求先从当前账号的额度中原子预留最多 ¥0.10，完成后沿用现有的 Token 估价结算到请求发起当天。缺少可计价用量时保留预留额。若已发出的请求结算额高于预留额，账号日总额可能超过预算，后续请求将被拦截。迁移通过调用 ID 回填可归属到账号的额度记录，账号额度只统计有归属的记录。删除对话仍保留账号用量，永久删除停用账号时一并清理其额度记录。额度只计 DeepSeek Flash 的模型请求。

工作室分身群聊使用 `0030_group_chat.sql`。发布前应用该 D1 迁移并配置已接入计费的 DeepSeek Flash。运行 `npm.cmd run smoke:probe -- --multi` 可在隔离库中验证串行整理、提示词续接、并发中断和模型计费。

Flash 预算由 [`daily-budget.ts`](../lib/server/daily-budget.ts) 管理。每次上游调用用独立调用 ID 记账。模型使用数据独立于对话历史。

服务端随 `model.finish` 归档 Flash 的估算费用 `cost`，其中 `units` 是人民币元的一亿分之一，`at` 是请求时间（Unix 毫秒），`period` 和 `rates` 记录使用的时段及人民币元／百万 token 单价。空闲价的命中输入、未命中输入和输出依次为 ¥0.02、¥1、¥4，高峰价依次为 ¥0.04、¥2、¥8。按北京时间周一至周五 09:00–12:00、14:00–18:00 计算高峰，周末和法定假期用空闲价。假期表已录入 2026、2027 年，未录入年份的潜在高峰请求会显示费用缺失。历史响应若保留 Flash 型号、时间和完整用量，可按适用费率回填。停止或供应商未返回完整用量时，对话显示部分统计。费用仅涵盖已估算的模型请求。 [DeepSeek 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)

## 检查与测试

仓库使用 npm，提交 `package-lock.json`。ESLint 使用 `eslint-config-next` 的 Core Web Vitals 规则，通过 `npm.cmd run lint` 执行，`npm.cmd run lint:fix` 可自动修复。仓库不配置 pre-commit hook，由 `npm.cmd run check` 和 CI 统一把关。

### 单元测试与覆盖率

单元测试使用 Node 内置的 `node:test`，通过真实文件路径编译加载 TypeScript，覆盖率行号可回溯到源码：

- `npm.cmd run test:agent`：Agent 业务逻辑与 UI 行为（人物卡 CRUD、来源绑定、部分作答、坏搜索条目、草稿进度），连接韧性（超时、取消、离线删除队列、登录重连），以及模型档位与请求参数。
- `npm.cmd run test:server`（包含在 `test:agent` 中）：服务端纯函数——HTTP 请求校验与 CSRF、上游状态映射与超时、会话签名与 Cookie、限流窗口、模型档位与请求参数。
- `npm.cmd run test:routes`（包含在 `test:agent` 中）：路由层的鉴权、参数校验、成功/失败响应与 NDJSON 流式输出，外部服务通过依赖注入替换为测试替身。

`npm.cmd run test` 聚合以上全部单元测试。`npm.cmd run check` 依次执行 `typecheck`、`lint` 与 `test`，是提交前的完整本地门禁；GitHub Actions（`.github/workflows/test.yml`）在 main 分支推送和所有 PR 上运行：`check` 任务额外执行一次真实的前端构建（`npm run build`），`smoke` 任务在 Ubuntu 和 Windows 双平台执行 `--multi` 冒烟。

`npm.cmd run lint` 以 error 阻断提交；现有代码中的 Hooks 依赖提示保留为 warning，便于逐步收敛，不阻塞门禁。

运行 `npm.cmd run coverage` 用 c8 收集上述单元测试的覆盖率：终端输出摘要，并在 `coverage/` 下生成 HTML 与 lcov 报告（该目录已被 Git 忽略）。c8 的包含范围与报告格式在 `package.json` 的 `c8` 字段配置；测试以真实文件路径编译加载，覆盖率行号可回溯到 `.ts`/`.tsx` 源码。整体与各目录的当前行覆盖率以 `npm.cmd run coverage` 的输出为准（手写数字会随代码演化失真）。冒烟测试同时覆盖对应的完整接口流程。构建会清理 `.next`，请在构建完成后运行冒烟测试。

[`scripts/helpers/transpile.mjs`](../scripts/helpers/transpile.mjs) 统一加载和转译 TypeScript，处理 `@/` 别名并保留 c8 的源码路径。路由测试通过 `loadRoute` 按导入注入测试替身。路由增加导入时，同时补上相应的 mock。

### 模拟 API 冒烟测试

运行 `npm.cmd run smoke:probe -- --multi` 验收当前人物卡流程：工具列表、分批提交、无效来源隔离、超过 1,600 字的来源全文保留、详情与调用轨迹保存、读取大纲与详情（来源返回节选）、增删改、多模型切换、进程重启恢复、账号隔离和空结果。冒烟测试也覆盖账号额度隔离、同账号并发预留、按价结算、额度拦截与跨日恢复。先构建，再加 `--serve` 可保留模拟卡片工作台。模型和搜索均为本地模拟，不消耗真实额度。

`npm.cmd run test:smoke` 一次执行带 `--multi` 的完整本地冒烟，使用本地 Pages、临时 D1 和模拟供应商，不消耗真实额度。首次运行会把迁移后的空 D1 缓存在 `node_modules/.cache/pathlab-smoke-d1`（键包含迁移文件与 Wrangler / Miniflare 版本），之后重复运行跳过迁移；设置 `SMOKE_TIMING=1` 可打印各阶段耗时。

`npm.cmd run smoke:probe` 默认使用 generic 单模型跑同一套人物卡验收，加 `-- --deepseek` 可验证 DeepSeek 思考档位，加 `-- --multi` 可验证多模型别名、跨模型追问和管理后台验收。先构建，再加 `--serve` 可保留模拟卡片工作台。终端会给出网址及临时用户名和密码，按 Ctrl+C 退出。

[`scripts/probe-smoke.mjs`](../scripts/probe-smoke.mjs) 会启动环回地址上的模拟模型、知乎 API 和 Wrangler Pages，将 Functions、服务端代码、迁移和 Wrangler 配置复制到 `.next/pathlab-smoke-*` 的隔离项目。优先通过 Node 的 `node:sqlite` 导入 fixture，必要时改用 Wrangler CLI。需强制重跑迁移时，可移除上述空库缓存。`--serve` 使用真实构建产物 `out/`。构建会清空 `.next`，两项都要运行时先构建。

Fixture 会校验提示词前缀、工具列表、事件字段和文本。改动这些契约时同步核对 fixture 并运行 `npm.cmd run smoke:probe -- --multi`。`experiences-fixture.mjs` 覆盖 CRUD、来源、长内容、渐进更新、回放、用量和持久化。`deletion-fixture.mjs` 与 `recovery-fixture.mjs` 覆盖删除、中断和恢复。

### 真实服务冒烟测试

保持应用运行，在项目目录的另一个终端执行：

```powershell
npm.cmd run smoke
```

命令从进程环境或 `.env.local` 读取 `PATHLAB_USERNAME` 和 `PATHLAB_PASSWORD`，会消耗真实的模型和知乎额度。每项都报告 `PASS` 或 `FAIL`，空搜索结果也算连通。

默认地址是 `http://127.0.0.1:8788`。可传入其他应用地址。

### 本地调试首轮发送动画

在地址后加 `?debug=1` 打开调试模式。此时发送第一条消息只在前端播放一段固定的事件（搜索、工具回执、卡片和流式回复），不会请求 `/api/probe`、模型或知乎，也不会写入 D1，适合反复调发送后的转场。首轮发送使用统一的简单淡入淡出，不做缩放、模糊或跨屏位移；左下角可点「慢放 ×6」放慢转场，点「重播」回到首页再次发送。调试模式只模拟首轮，发送后的追问和画布提交会被禁用。

## 资源维护

- `npm.cmd run build` 先运行 [`scripts/code-growth.mjs`](../scripts/code-growth.mjs)，从 Git 历史统计截至最后一次有提交的已结束北京时间日期中的 `ts`、`tsx`、`css`、`mjs` 和 `sql` 行数，写入 `data/code-growth.json`。浅克隆沿用已提交的快照。需要刷新快照的 CI 任务用 `fetch-depth: 0`，也可手动运行 `npm.cmd run code-growth`。
- 替换 [`assets/kanshan/`](../assets/kanshan/) 的源 GIF 后，运行 `node scripts/kanshan-sprites.mjs`。脚本按片段生成 WebP 雪碧图、`lib/kanshan-clips.ts` 和 `app/styles/kanshan-sprites.css`，保留 GIF 原始帧延时。运行时只加载雪碧图，通过 `steps(1)` 变换播放。

## Cloudflare Pages 部署

生产环境已连接 GitHub 仓库 `0xBelulu/PathLab`。推送到 `main` 会自动触发 Cloudflare Pages 构建和生产部署。常规发布在 GitHub 的提交检查中确认 Cloudflare Pages 部署成功。涉及 D1 迁移时，先更新生产数据库，再推送 `main`。

1. 创建 Pages 项目和两份 D1 数据库（生产 + 预览）。先 `npm.cmd exec -- wrangler d1 create pathlab`、`npm.cmd exec -- wrangler d1 create pathlab-preview`，把返回的 database_id 分别填入 `wrangler.toml` 顶层（生产）和 `[[env.preview.d1_databases]]`（预览）。两套环境各自配置 `SESSION_SECRET`（≥ 32 字符）、`ADMIN_ACCESS_KEY` 和供应商凭证，生产与预览分别生成各自的会话密钥与后台密钥。完整清单见 `.env.example` 与 `npm.cmd run deploy:check` 的输出。填完后运行 `npm.cmd run deploy:check` 自检，确认没有残留占位符。
2. 用 `npm.cmd exec -- wrangler d1 migrations apply DB --remote --env preview` 初始化预览库。部署预览后直接到预览域名的 `/admin`，使用该环境的后台密钥登录。
3. 用 `npm.cmd run build` 生成 `out`，从仓库根目录运行 `npm.cmd exec -- wrangler pages deploy out --project-name pathlab --branch local-first-preview`。wrangler 4.x 的 `pages deploy` 会委派到新版 Workers 平台，如遇兼容问题可按提示加 `--force` 回退旧直传，部署前先在预览分支实跑一遍。在目标用户网络验证页面、登录和长流式请求，再为正式环境执行迁移并部署。静态页面和 API 使用同一个 HTTPS Pages 域名。
4. 生产首次上线或新增迁移时，运行 `npm.cmd exec -- wrangler d1 migrations apply DB --remote` 更新生产 D1。到正式域名的 `/admin` 使用生产后台密钥登录。用 `npm.cmd run account -- create judge-01 "评委一" --remote` 创建已开通的评委账号。每位评委用独立用户名和由命令生成的密码。密码重置用 `reset <用户名>`，评审结束后可在后台停用账号。旧个人 key 在账号迁移中退役。

登录会话有效期为 8 小时，停用账号或重置密码后旧会话失效。D1 历史使用稳定账号 ID，重置密码后仍可访问。密码使用随机盐与 scrypt（N=16,384，r=8，p=5），申请和登录由 D1 跨实例限速。部署建议使用 Workers Paid，Free 的 10 ms CPU 上限可能中断密码校验，请先在目标 Cloudflare 套餐的预览环境实测登录与申请。搜索缓存和原有模型限流继续按 isolate 计数。service worker 缓存公共 shell。重新部署后新访客立即拿到新版本，已打开的页面在下次导航时通过 `skipWaiting` 接管新缓存。`/_next/static/*` 的长缓存与基础安全头由 `public/_headers` 配置。 [Workers CPU 限额](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) · [D1 限额](https://developers.cloudflare.com/d1/platform/limits/)
