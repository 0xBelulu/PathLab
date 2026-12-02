# 架构与运行时

## 请求链路

Next.js App Router 导出静态站点到 `out/`。Cloudflare Pages Functions 将 `/api/*` 路由到 [`lib/server/routes/`](../lib/server/routes/)，D1 保存账号、探索与运行断点。对话 API 从签名的 `pathlab_session` 取得账号，管理后台使用单独签发、作用域为 `/api/admin` 的 Cookie。

工作台统一走 `experiences` 流程。首次 `/api/probe` 发送 `mode: "experiences"`，后续轮次使用存档中的类型。旧模拟和旧画布会话由 `conversation-store.ts` 从列表滤除（`state` 段必须包含 `"experiences"`），直接读取会返回 404 `conversation_legacy`。

## 代码入口

| 目录或文件 | 职责 |
| --- | --- |
| [`app/`](../app/) | 静态路由、布局、字体和全局样式。 |
| [`components/`](../components/) | 界面按 `pathlab-landing`、`workbench`、`experiences`、`atlas`、`canvas`、`agent`、`replay`、`about`、`auth` 和 `ui` 等功能组织。 |
| [`lib/client/`](../lib/client/) | 浏览器状态与无 React 的纯逻辑。`chat-state.ts` 管对话状态，`client-api.ts` 接收 Probe NDJSON，`local-history.ts` 管本机缓存，`safe-link.ts` 校验链接，`context-assembly.ts` 和 `usage-stats.ts` 为 Agent 状态提供数据。 |
| [`hooks/`](../hooks/) | React 公用逻辑，如 `use-replay.ts`、`use-history-sync.ts`（记录与离线删除队列）及 `question-values.ts`。 |
| [`lib/server/agent/`](../lib/server/agent/) | `run.ts` 执行模型和工具循环，`model-call.ts` 管上游请求及用量，`conversations.ts` 与 `conversation-store.ts` 管记录和断点。`experiences.ts` 定义提示词、工具和人物卡，`canvas-interactions.ts`、`thoughts.ts`、`continuations.ts` 与 `experience-layout.ts` 负责画布交互与编排。 |

前端通过 `@/` 导入代码。[`workbench.tsx`](../components/workbench/workbench.tsx) 管轮次流、导航和输入联动，同目录的 `composer-panel.tsx` 提供输入界面，`conversation-body.tsx` 渲染消息和过程折叠，`inline-call.tsx` 显示单次模型或工具调用。人物详情由 [`experience-gallery.tsx`](../components/experiences/experience-gallery.tsx) 渲染。

搜索回执展示链接，读取回执展示人物，编辑回执按照服务端 `changes` 显示名称、实际改动字段和确认状态，删除后仍保留名称。在「Agent 状态」展开上下文段可查看原始 JSON。

## 持久化与运行恢复

浏览器先读 IndexedDB 再同步 D1。Service worker 缓存公共 shell，探索的完整历史、画布和运行检查点保存在 D1。`/api/probe` 归档除 `experiences.update` 外的事件以供回放，画布集合写入独立状态段。已接受的新轮次计入 `operations.submitted_at`。

「我看过的人」把人物引用和最近在画布打开的时间保存在 `person_visits`。服务端用探索 ID 与画布的 `experiencePersonKey(source.ref, personRef)` 归并，读取时从当前分支的画布状态解析经历。回看里的段落切换只更新卡片引用。探索删除会级联清理引用。本机 IndexedDB 保存引用及待同步操作，离线时从已有的探索详情解析卡片。教程在当前会话内维护临时记录。

一个探索只有一个当前分支，现有的 `conversation_parts` 保存这条可继续运行的路径。`0020_conversation_branches.sql` 为旧探索补上默认分支标识，并新增归档表。编辑发送在同一 D1 事务里归档原路径、按轮前快照截断当前路径并保存新版本的开场。切换在事务中交换当前路径和选中的归档，共用探索地址、地图槽位和对话修订号。回放从当前路径读取，晚到的录制按开场运行 ID 写入仍包含该轮的路径。本机回放缓存按分支标识与撤回修订号校验。

同一对话一次执行一个 Agent 操作。人物卡写入、用户消息、顺序工具记录先保存到 D1，再通知浏览器；同一批并行知乎搜索在启动前合并落库一次，各条搜索完成后立即直推浏览器展示（不被慢搜索阻塞），整批结束后再合并落库一次；流式正文实时推送并在本步模型调用完成或异常收尾时持久化。运行锁有效期为 30 秒。主 Agent 每 8 秒检查运行锁并按需续期，刚完成保存时跳过冗余检查。网页断线后，Cloudflare 的 `waitUntil()` 最多为断线后的执行保留 30 秒，服务端会在约 24 秒后主动保存断点并释放锁；若运行被强制中断，运行锁到期后也允许从保存的上下文继续。 [Workers 运行时限](https://developers.cloudflare.com/workers/platform/limits/#duration)

停止最近一轮或遇到可恢复的连接故障后，若服务端已有可用的检查点，对话会显示「继续」。点击后在原提问下继续，沿用原模型和思考档位。未完成的模型请求使用保存的同一份请求正文重新发起，半截思考、正文和工具参数只用于查看当时的调用。已提交的模型响应、工具结果和画布写入直接复用，完整回复已经保存时直接结束本轮。仍在运行的请求通过同步取回进度。旧记录可继续用普通追问。

主 Agent 的流式连接每 10 秒发出 NDJSON 保活空行。浏览器遇到断线、60 秒未收到提交确认或连接数据、网关错误或可重试的运行错误时，立即用轻量状态接口（`?status=1`）核对已保存的进度。版本变化或运行结束时拉取完整详情。找到本轮可用的断点后自动继续，同一轮最多自动尝试三次。原请求仍在执行时等待其结束或运行锁到期。「重新同步进度」在检查期间也可点击，立即发起一次检查。用完自动尝试后，有可用断点时输入区显示「继续本轮」。未确认送达的消息或画布提交可点「重新发送」，沿用原请求内容和操作 ID 去重。如果原操作 ID 已被占用且确认这一轮未写入历史，重新发送会换一个 ID。离线时可点「重新连接」，联网后自动检查已有进度。普通 API 请求限时 15 秒，状态检查限时 5 秒。本机缓存操作也有限时。问卷只在实际提交答案时显示「正在提交」。

地图地点预览只读取画布和轮次数，打开画布时再读取调用记录。流式断开或运行错误会自动把连接元数据（错误码、耗时、`CF-Ray`、D1 查询次数，不含对话正文）写入 D1，在 `/admin` 的「断连日志」中可查看最近记录；同时浏览器控制台的「PathLab 探索流中断」也会输出本地连接元数据便于实时排障。 [Pages 日志](https://developers.cloudflare.com/pages/functions/debugging-and-logging/)

可以在提交、运行和恢复进度期间新建、切换或删除对话。删除会先从本机视图移除，再同步服务端，迟到的请求和缓存结果会被忽略。服务端删除直接撤销运行中的写入权限，同时保留操作去重记录，确保尚未确认的创建请求和迟到的模型结果也无法恢复已删除对话。

输入框下方显示本对话累计估算模型费用和最近有完整用量的聊天请求的上下文占用，以 K 表示千 token。点开「Agent 状态」上方是对话的「用量汇总」，以及按消息列出输入、输出、缓存命中和费用的「消息用量明细」表格（包括文字消息和画布提交，工具调用产生的用量计入触发它的那条消息）。中间可以切换轮次，包括第 0 轮的初始提示词与工具定义，查看该轮最后一次模型请求的「上下文装配」：按 messages 顺序列出系统提示词、历史消息、用户原文、继续邀请、画布索引、工具调用与结果、模型回复和工具定义，并标出相对上一轮新增的段落；历史消息默认折叠，展开装配条目可核对原始消息。不再单独显示调用流水。累计命中率按报告缓存数据的请求计算。上下文占用用供应商返回的输入与输出 token 相加，Flash 窗口为 1,048,576 token。

研究运行时，发送键会变成「停止本轮」。停止请求会中止模型执行并释放运行锁。可见片段已在发送前持久化，停止后可从历史恢复。超时、输出截断和主动停止的轮次都会保留已保存的用户原话、澄清答案、工具结果、错误和半截回复，下一轮主 Agent 会读取这些进度与当前画布。界面和模型上下文都会标记回复未完成。已完成的工具写入继续生效。正常结束的历史继续保留原模型的工具调用与推理结构。

请求体、状态字段与流事件见 [HTTP API](api.md)。

## 供应商适配

### 模型

[`llm-profiles.ts`](../lib/server/llm-profiles.ts) 管理供应商差异。DeepSeek 使用 `reasoning_effort`，历史请求要保留来自该模型的 `reasoning_content`。如果模型以 DSML 文本输出工具调用，[`deepseek-calls.ts`](../lib/server/agent/deepseek-calls.ts) 会从流式展示中清理标记，运行时以 `llm_tool_format` 拒绝该轮输出，并补一条纠错用户消息后重试一次。探索请求省略 `max_tokens` 与 `max_completion_tokens`，沿用供应商默认预算。

换模型时，其他模型的历史轮次只传用户消息和最终回复。原模型继续使用其完整工具调用与推理结构。

### 搜索

[`zhihu.ts`](../lib/server/zhihu.ts) 在每个 isolate 内缓存搜索 5 分钟，并合并正在执行的同一查询。请求头 `Cache-Control: no-cache` 会绕过缓存并发起独立查询。

同一个 Pages 实例内，知乎站内搜索和全网搜索共用 500 毫秒的发送间隔（可用 `ZHIHU_SEARCH_INTERVAL_MS` 覆盖）。上一条请求还在等待响应时，下一条到点就可以发出。缓存命中直接返回，相同的进行中请求合并，已经取消的请求会退出等待。带 `Cache-Control: no-cache` 的刷新会绕过缓存，并发起独立查询。

收到知乎频率限制（业务码 `30001` 或 HTTP 429）后，同一实例的待发搜索一起冷却。优先使用 `Retry-After`，缺省时冷却 1 秒再加最多 300 毫秒的随机等待。单条搜索最多自动重试一次，预计冷却超过 3 秒时直接返回 `zhihu_rate_limited`。直调 `/api/search` 时返回 HTTP 429，冷却尚未结束时附带 `Retry-After`。Agent 只收到该次工具调用的最终结果。
