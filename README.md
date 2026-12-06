# PathLab｜路径实验室

> **从一个念头开始，换个角度想想，看看别人的经历，或试试另一种可能。**

[![CI](https://github.com/0xBelulu/PathLab/actions/workflows/test.yml/badge.svg)](https://github.com/0xBelulu/PathLab/actions/workflows/test.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
![Next.js 16](https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-149eca?logo=react)
![Cloudflare Pages & D1](https://img.shields.io/badge/Cloudflare-Pages%20%2B%20D1-F38020?logo=cloudflare)
![Node >=22](https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=nodedotjs)

PathLab 是一个围绕**知乎真实亲历**构建的中文探索工作台。  
问答流按热度排序，但人的困惑往往需要按「自身处境」寻找参考——写下一件卡住你的事，AI 搭档小山会先帮你收束方向，检索**可追溯出处的知乎亲历**，把相似处境与破局走法对照整理到同一张探索画布上，并在需要时陪你起草贴着原文的请教消息，把「刷回答」变成真正能走下去的下一步。

- **先上手**。跟着真实录制的交互教程亲手操作，随时展开查看小山的工作过程。 [免登录体验核心篇](https://pathlab-9oe.pages.dev/tutorial) · [查看四章教程](#新手教程)
- **发起自己的探索**。支持知乎 OAuth 和账号密码登录。 [打开 PathLab](https://pathlab-9oe.pages.dev/)

![PathLab 首页，左侧是「让一个问题，长出更多可能」，右侧是探索地图](docs/media/pathlab-landing.webp)

---

## 目录

- [核心玩法](#核心玩法)
- [与知乎社区生态的结合](#与知乎社区生态的结合)
- [界面与可观测性概览](#界面与可观测性概览)
- [系统架构与工程亮点](#系统架构与工程亮点)
- [项目代码结构](#项目代码结构)
- [工程规范、测试与 CI 门禁](#工程规范测试与-ci-门禁)
- [体验 PathLab 与本地启动](#体验-pathlab-与本地启动)
- [文档索引](#文档索引)
- [开源协议](#开源协议)

---

## 核心玩法

| 场景 | 你想做什么 | 怎么操作 | 你带走什么 |
| :--- | :--- | :--- | :--- |
| **01 探索** | 带着具体问题来，但回答太散，分不清哪条适合自己 | 先用 `Thought` 分层岔路口对齐方向，再并发检索知乎亲历与全网资料，整理成**「相似处境」×「破局走法」**双层人物卡 | 一份有出处、可反复试调数字取舍（`Experiment`）与对照执行的行动计划（`Note`） |
| **02 写信** | 读到某位知乎答主的经历很受触动，想请教却不知从何问起 | 载入该人物各阶段经历、知乎原文摘录、原探索对话与画布索引，支持划选批注局部改写与版本 Diff 对照 | 一条贴着原文细节、问到点上的请教草稿（复制后前往知乎联系作者） |
| **03 下一站** | 心里堵着一团模糊的事，连一个明确的问题都还没想好 | 刘看山陪你聊 3～5 轮近况（必要时全网检索扩展方向），在二维等高线地图上帮你收敛出切入点 | 2 张带推荐理由的出发题卡，以及可拖拽整理、叠放成文件夹的个人探索地图 |
| **04 分身群聊** | 读过几段经历，想把不同走法放在一起聊，再问一个具体细节 | 在「工作室 → 分身群聊」从看过的人中选 2～4 位，查看设定按顺序写入，开聊后可以插话、引用或用 `@` 点名 | 一场基于知乎原文演绎的 AI 分身对话，随账号保存，可回看设定和发言过程 |

工作室也收纳**已收藏**、**我看过的人**和**我的信稿**。有录制的探索可按原节奏回看思考与写卡过程。已保存的探索可生成免登录只读快照（`/share?token=…`）。

---

## 与知乎社区生态的结合

- **知乎是一枚人间探针，不替你编故事**：工作台直连知乎开放平台站内搜索（`zhihu_search`）与全网搜索（`global_search`）。人物卡在服务端强制进行**来源绑定（Source Binding）**：`edit_canvas` 只接受当前会话在知乎检索中登记过的 `sourceRef`（SHA-256 来源指纹），作者署名、原文链接与完整正文摘录由服务端写入并保留，杜绝模型虚构经历与虚假出处。
- **双层处境对照，还原人的完整路径**：不同于“直接甩结论”，PathLab 支持将同一当事人的经历拆分为 `mirror`（当时卡点）与 `solution`（破局转折与做法）两层并自动配对，支持卡片间互跳对照，原文未交代的后续留白处理。
- **把阅读转化为有质量的社区连接**：所有经历卡都保留知乎原文直达入口；「写消息给作者」帮助用户结合原文具体段落发起克制、聚焦的请教，形成「检索真实经历 → 结合处境整理 → 回流知乎交流」的社区闭环。
- **知乎 OAuth 授权与角色陪伴体验**：工作台已接入知乎开放平台 OAuth 登录（[`lib/server/routes/zhihu-oauth.ts`](lib/server/routes/zhihu-oauth.ts)），服务端仅持久化基于应用维度摘要的 `zhihu_subject` 指纹，不额外留存多余身份信息；同时融入知乎官方刘看山动图与动作切片（通过 [`scripts/kanshan-sprites.mjs`](scripts/kanshan-sprites.mjs) 编译为按帧还原延时的 WebP 雪碧图），在信纸开场、长考等待、探索地图与关于相册中陪伴探索。

---

## 界面与可观测性概览

### 核心体验、教程与分享

| 01 探索画布：Thought 分支、经历卡片与对齐提问 | 02 写信请教：贴合原文的追问选项与可编辑草稿 |
| :---: | :---: |
| ![01 探索画布：Thought 分支、人物经历卡片与右侧对齐提问](docs/media/canvas-explore.jpg) | ![02 写信请教：围绕知乎原文细节生成追问并与草稿联动](docs/media/write-to-author.jpg) |
| **03 探索地图与下一站：等高线纸面、文件夹收纳与推荐题卡** | **04 分身群聊：从看过的人中选 2～4 位建群** |
| ![03 探索地图：可平移缩放、文件夹叠放与下一站题卡](docs/media/atlas-map.jpg) | ![04 分身群聊：已选中米春、阿砚和杨毅，等待确认建群](docs/media/group-chat.png) |
| **新手教程：四章可独立上手的录制回放** | **免登录公开分享：画布、对话与执行过程的只读快照** |
| ![新手教程选章目录：让小山认识你、核心篇、写消息给作者、分身群聊](docs/media/tutorial-catalog.png) | ![分享探索预览弹窗：支持免登录查看画布、对话与执行过程](docs/media/share-canvas.jpg) |

### Agent 工具调用与状态可观测性

同一轮探索在对话侧栏与「Agent 状态」面板中的完整对应关系——左侧透明呈现思考、多路并发知乎搜索与画布写入过程；右侧公开展示 Token 用量、Cache 命中率、按序组装的上下文分段（绿点标出本轮新增）及一键「复制工具诊断」：

| 探索对话内：多轮思考与并发知乎搜索 / 整理画布流水 | Agent 状态面板：用量汇总、上下文装配与工具诊断 |
| :---: | :---: |
| ![探索对话内的思考、并发知乎站内搜索与整理画布工具调用流水](docs/media/agent-calls.jpg) | ![Agent 状态面板：用量汇总、上下文装配与工具诊断](docs/media/agent-state.jpg) |

---

## 系统架构与工程亮点

PathLab 采用 **静态导出前端 + Cloudflare 边缘计算与 D1 数据库 + 浏览器离线优先存储** 的全栈 Serverless 架构：

```mermaid
flowchart LR
    Browser["浏览器端<br/>Next.js 16 静态导出 / React 19<br/>IndexedDB + Service Worker"]
    Edge["Cloudflare Pages Functions<br/>/api/* 路由 & AgentRuntime"]
    D1[("Cloudflare D1<br/>增量 SQL 迁移<br/>会话/OAuth/断点/额度池/分支/分身群聊")]
    Zhihu["知乎开放平台 API<br/>zhihu_search / global_search"]
    LLM["大模型上游<br/>DeepSeek / OpenAI 兼容多模型"]

    Browser <-- "NDJSON 流式事件 & 断线接力<br/>离线队列补发" --> Edge
    Edge <-- "事务读写 / 租约锁 / 快照归档" --> D1
    Edge <-- "Isolate 缓存 / 并发合并 / 冷却退避" --> Zhihu
    Edge <-- "推理流 / Tool Calling / Prompt Cache" --> LLM
```

### 核心工程设计

1. **边缘长任务分段检查点与断线接力（`run.handoff`）**
   - 针对 Cloudflare Workers 请求及 `waitUntil()` 的 30 秒运行时限，服务端在模型输出或上下文载荷达到安全阈值、或完成画布编辑批次后，主动持久化断点并释放 D1 运行租约，下发 `run.handoff` 由前端自动接棒（[`lib/server/agent/run.ts`](lib/server/agent/run.ts)）。
   - 配合每 10 秒 NDJSON 保活、轻量 `?status=1` 状态同步、最多 3 次自动断点恢复与原子抢占式「立刻重试」，保证长推理探索在弱网、刷新或切换设备时不丢失已完成卡片与搜索结果。
2. **结构化画布工具契约与流式草稿预览**
   - 统一 `AgentRuntime`（[`lib/server/agent/agent-runtime.ts`](lib/server/agent/agent-runtime.ts)）驱动工作台探索（`canvasToolVersion: 2`）、地图采访与作者请教三条独立 Agent 链路。
   - `edit_canvas` 支持 `partial` / `preview`（试运行校验）/ `atomic`（全批校验回滚）三种写入模式；流式阶段实时解析半闭合工具参数（`card_progress`），让草稿卡片逐张浮现；画布索引以只追加（append-only）检查点进入上下文，最大化复用模型前缀 Prompt Cache。
3. **离线优先同步、多分支版本树与任务回放**
   - 探索记录、地图坐标与文件夹收纳、收藏与浏览足迹遵循 **IndexedDB 先读 + D1 后台同步**；离线编辑与删除请求自动入队（包含防迟到写入覆盖已删记录的去重屏障）。
   - 支持任意轮次的**原位编辑分叉**与**事务级快照撤回**，同一条探索可在多个历史分支间无损切换，并提供按原始时间帧还原推理与写卡过程的「任务回放」。
4. **知乎 OAuth、分级共享额度池与知乎网关保护**
   - **安全鉴权与 OAuth 防重放**：知乎 OAuth 登录采用高熵随机 `state` + `HttpOnly` `nonce` Cookie 双重指纹落库并一次性消费防重放，安全签发 `pathlab_session`；账号密码登录采用随机盐 `scrypt` 哈希与 HMAC 签名 Cookie，具备申请审批、递进冷却与 IP 限流。
   - **双层预算池与独立通道隔离**：[`lib/server/daily-budget.ts`](lib/server/daily-budget.ts) 内置账号级每日预算原子预留与北京时间高峰/空闲/法定节假日分时结算。通过 `zhihu_subject` 识别公网知乎 OAuth 账号，在单次 D1 写入中同时核减个人每日限额与全体 OAuth 账号共用的公示体验池（通过环境变量 `DAILY_MODEL_BUDGET_CNY`、`PUBLIC_DAILY_MODEL_BUDGET_CNY` 与 `PUBLIC_DAILY_ZHIHU_SEARCH_LIMIT` 灵活配置）；账号密码体系保留独立计费而不占用公示池。
   - `/admin` 管理后台支持账号审核、用量明细统计与不含对话正文的 `CF-Ray` 断连诊断日志追踪。
   - 知乎搜索（[`lib/server/zhihu.ts`](lib/server/zhihu.ts)）在每个 Isolate 内缓存 5 分钟并合并同查询并发请求，控制发送间隔并自动处理 `429 / 30001` 冷却退避；DeepSeek 流式遇到 DSML 错格式工具输出时自动清理并纠错重试。
5. **统一视觉系统与无障碍规范**
   - 基于 [`app/styles/tokens.css`](app/styles/tokens.css) 与 [`app/styles/base.css`](app/styles/base.css) 构建暖白纸墨 Design Token 体系；交互式 `Experiment` 仅允许白名单数值运算并支持本地实时重算；全站响应 `prefers-reduced-motion` 与窄屏键盘导航。

---

## 项目代码结构

```text
PathLab/
├── app/                      # Next.js 16 静态路由与全局样式（/, /app, /tutorial, /share, /research-plan, /admin）
├── components/               # 按业务域拆分的 React 19 组件
│   ├── pathlab-landing/      # 首页滚动画卷（知乎探针、三大场景分镜演示、物理滚动编排）
│   ├── workbench/            # 工作台主框架、新手教程引导引擎、工作室入口
│   ├── canvas/               # Thought、多题问卷、本地实时推演实验、Markdown 整理卡、继续邀请
│   ├── experiences/          # 双层人物经历卡、知乎来源署名、明信片与同页阅读器
│   ├── atlas/                # 二维等高线地图、文件夹收纳、刘看山「下一站」采访
│   ├── agent/                # 通用 Agent 工作区、流式推理/工具展示、上下文装配检查器
│   ├── replay/ & shares/     # 任务回放控制器、只读公开分享弹窗与预览页
│   ├── auth/ & favorites/    # 登录与申请访问表单、工作室收藏与分身群聊
│   └── about/                # 实验守则、更新日志、代码生长图表（GrowthPanel）与小山相册
├── .github/workflows/         # CI：真实构建、类型检查 / Lint / 测试与双平台冒烟
├── eslint.config.mjs          # ESLint（eslint-config-next Core Web Vitals）
├── wrangler.toml              # Cloudflare Pages 与 D1 绑定（含 preview 环境）
├── .env.example               # 环境变量空模板，复制为 .dev.vars
├── functions/api/[[path]].ts # Cloudflare Pages Functions 统一 /api/* 路由入口
├── lib/                      # 前后端共享领域类型、画布交互与校验逻辑
│   ├── client/               # 浏览器对话状态机、NDJSON 客户端、IndexedDB 缓存、录制教程剧本
│   └── server/               # D1 持久化、scrypt/HMAC 鉴权、知乎网关、多模型适配、每日额度与管理路由
│       └── agent/            # AgentRuntime、run.handoff 分段接力、流式参数解析、画布工具执行引擎
├── migrations/               # Cloudflare D1 增量 SQL 迁移脚本
├── hooks/                    # 公共 React Hooks（回放、离线历史同步队列、表单草稿）
├── data/                     # 更新日志（changelog.json）与 Git 提交代码生长统计（code-growth.json）
├── public/ & assets/         # 刘看山雪碧图、线描头像、纸纹纹理、缓存与安全响应头（_headers）及构建生成的 Service Worker
├── scripts/                  # 15 套 node:test 单元测试、自包含 Mock 冒烟测试、雪碧图/生长构建脚本
└── docs/                     # 完整产品设计、画布契约、系统架构、HTTP API 与部署运维文档
```

### 能力与代码入口

| 能力 | 代码入口 | 测试 | 文档 |
| :--- | :--- | :--- | :--- |
| 探索 Agent 与工具调用 | [`agent-runtime.ts`](lib/server/agent/agent-runtime.ts) | [`probe-handoff.test.mjs`](scripts/probe-handoff.test.mjs) | [画布与 Agent](docs/canvas.md) |
| 画布写入与来源绑定 | [`run.ts`](lib/server/agent/run.ts)、[`experience-edit.ts`](lib/server/agent/experience-edit.ts) | [`experiences.test.mjs`](scripts/experiences.test.mjs) | [画布与 Agent](docs/canvas.md) |
| 断点接力与运行恢复 | [`run.ts`](lib/server/agent/run.ts) | [`probe-handoff.test.mjs`](scripts/probe-handoff.test.mjs) | [架构与运行时](docs/architecture.md) |
| 离线优先同步 | [`local-history.ts`](lib/client/local-history.ts)、[`use-history-sync.ts`](hooks/use-history-sync.ts) | [`offline-ui.test.mjs`](scripts/offline-ui.test.mjs) | [架构与运行时](docs/architecture.md) |
| 鉴权、OAuth 与额度池 | [`zhihu-oauth.ts`](lib/server/routes/zhihu-oauth.ts)、[`daily-budget.ts`](lib/server/daily-budget.ts) | [`routes.test.mjs`](scripts/routes.test.mjs) | [HTTP API](docs/api.md) |
| 教程与分身群聊 | [`tutorial.ts`](lib/client/tutorial.ts)、[`group-chat-view.tsx`](components/favorites/group-chat-view.tsx) | [`tutorial.test.mjs`](scripts/tutorial.test.mjs) | [产品行为](docs/product.md) |

---

## 工程规范、测试与 CI 门禁

仓库严格执行「类型检查 + Lint + 单元测试 + 跨平台自包含冒烟测试」多层验证门禁（详见 [docs/development.md](docs/development.md#检查与测试)）：

- **静态检查、Lint 与单元测试（`npm run check`）**：
  - 依次执行 `tsc --noEmit`、`eslint .` 与 **15 套基于 Node 内置 `node:test` 的测试套件**（覆盖画布 CRUD 与来源绑定、分段接力与断点恢复、流式超时与错误映射、知乎检索缓存/去重/限流、离线同步与删除防复活、路由鉴权、分支撤回、引导教程等）。
  - ESLint 使用 `eslint-config-next` 的 Core Web Vitals 规则，`npm run lint:fix` 可自动修复。
  - 通过 [`scripts/helpers/transpile.mjs`](scripts/helpers/transpile.mjs) 保留真实源码路径加载转译，运行 `npm run coverage` 可直接输出对应 `.ts`/`.tsx` 源码的 `c8` 覆盖率报告。
- **全自包含端到端冒烟测试（`npm run smoke:probe -- --multi`）**：
  - 由 [`scripts/probe-smoke.mjs`](scripts/probe-smoke.mjs) 在本地环回端口同时拉起 **Mock LLM + Mock 知乎 API + 隔离的 Wrangler Pages 与本地 D1**，零消耗真实 API 额度验收多模型切换、无效 `sourceRef` 拦截、长原文保留、账号并发额度结算、断线接力恢复及账号隔离。
- **GitHub Actions 双平台 CI（[`.github/workflows/test.yml`](.github/workflows/test.yml)）**：
  - 每次 `push` 到 `main` 或发起 PR 时自动运行真实前端构建（`npm run build`）与 `npm run check`，并在 **`ubuntu-latest` 与 `windows-latest` 双平台**跑通 `--multi` 端到端冒烟测试。

---

## 体验 PathLab 与本地启动

### 新手教程

教程在工作台界面中播放脱敏的真实录制。跟着绿框和便签亲手选择、发送、改稿或建群，模型的思考、工具调用和结果随操作逐步呈现。演示不消耗额度，也不改动账号记录。

登录后从「更多 → 新手教程」任选一章。

- **让小山认识你**。在地图上和小山聊几句，带走两张「下一站」题卡。
- **核心篇**。选一个录制案例，体验提问、读知乎亲历、试调实验参数，再把探索整理到地图上。
- **写消息给作者**。沿原文细节起草请教消息，划选一段加批注，再对照改稿前后的版本。
- **分身群聊**。亲手选中米春、阿砚和杨毅，看看设定怎样逐位写入，然后开聊、`@` 米春并发出追问。

想先试玩，可以在登录页点「免登录看流程」，直接进入核心篇。 [免登录体验核心篇](https://pathlab-9oe.pages.dev/tutorial)

### 在线体验

- 点击「进入 PathLab」，使用知乎 OAuth 或账号密码登录。公示共享额度用尽后，仍可观看教程和查看历史。 [打开 PathLab](https://pathlab-9oe.pages.dev/)
- 评委可使用赛事提交表单提供的专用账号，使用独立额度体验实时探索。

### 本地启动（Node.js 22+）

```bash
npm ci
cp .env.example .dev.vars
# 在 .dev.vars 中填写 SESSION_SECRET、ADMIN_ACCESS_KEY、LLM_DEEPSEEK_API_KEY 与 ZHIHU_ACCESS_SECRET（如需启用知乎登录，再选填 ZHIHU_OAUTH_APP_ID 与 ZHIHU_OAUTH_APP_KEY）
```

初始化本地 D1、创建测试账号并构建启动（Windows PowerShell 请使用 `npm.cmd`，详见 [本地启动指南](docs/development.md#本地启动)）：

```bash
npx wrangler d1 migrations apply DB --local
npm run account -- create local-user "本地测试"
npm run build
npm run dev -- --ip 127.0.0.1
```

启动后访问 `http://127.0.0.1:8788`（首页）、`http://127.0.0.1:8788/app`（工作台）、`http://127.0.0.1:8788/tutorial`（免登录教程）。

执行本地工程验证：

```bash
npm run check                  # TypeScript 类型检查 + 15 套单元测试
npm run smoke:probe -- --multi # 自包含 Mock 服务 + 本地 D1 端到端冒烟测试
```

---

## 文档索引

| 文档 | 内容说明 |
| :--- | :--- |
| [AGENTS.md](AGENTS.md) | 仓库约定、界面视觉守则与任务导航 |
| [docs/product.md](docs/product.md) | 首页交互、新手教程、工作台动效、工作室、分身群聊、地图与分享行为 |
| [docs/canvas.md](docs/canvas.md) | Agent 探索规则、知乎来源绑定、画布工具（`read_canvas` / `edit_canvas`）与卡片设计 |
| [docs/architecture.md](docs/architecture.md) | 代码分层、分段运行恢复、断线重连策略、D1/IndexedDB 同步与供应商适配 |
| [docs/api.md](docs/api.md) | HTTP 接口规范、Probe NDJSON 事件流、回放与撤回快照格式 |
| [docs/development.md](docs/development.md) | 环境变量、多模型配置、管理后台与每日预算机制、测试与 Cloudflare Pages 部署 |

---

## 开源协议

- 本项目源代码基于 [MIT License](LICENSE) 开源。
- 项目内使用的刘看山相关角色形象及官方赛事素材版权归**知乎**所有，仅用于知乎黑客松参赛与项目展示，不适用上述 MIT 开源许可。
