# HTTP API

Cloudflare Pages Functions 为工作台提供同源 `/api/*` 接口。请求体、NDJSON 事件和回放格式以本页为准。Agent 内部的画布工具见[画布与 Agent](canvas.md#画布工具)。

## 会话、账号与诊断

| 路径 | 调用方式 |
| --- | --- |
| `/api/session` | `POST {"username":"…","password":"…"}` 为已开通账号签发 Cookie。冷却时返回 `429`、`login_cooldown` 和 `Retry-After` 秒数。`GET` 返回当前账号摘要、模型配置和知乎可用状态。已设头像的账号摘要含 `avatar`。登录后 `PATCH {"avatar":"scarf-wave"}` 保存内置小像并返回 `{avatar}`。可选标识见[小像目录](../lib/person-avatars.ts)。旧的坐姿标识如 `scarf-sit` 在读回和保存时统一为角色原图的标识 `scarf`。`DELETE {}` 退出。 |
| `/api/auth/zhihu` | `GET` 返回 `{ready}`，表示当前部署是否配置知乎登录。`POST {}` 建立有效期十分钟的一次性授权请求，设置短期 Cookie 并返回 `{url}`。 |
| `/api/auth/zhihu/callback` | `GET` 校验知乎返回的 `state` 和发起授权的浏览器，原子消费授权请求，再交换 `authorization_code`（兼容 `code`）。成功时签发同一个 PathLab 会话 Cookie 并重定向到 `/app`。失败时带简短状态返回登录页，`token` 表示交换令牌失败，`profile` 表示读取身份失败。 |
| `/api/quota` | 登录后 `GET` 返回当前账号额度的 `remainingPercent`、北京时间下次零点的 `resetAt`（Unix 毫秒）和 `status`（`available`、`busy` 或 `exhausted`）。知乎账号额外收到 `shared: {remainingPercent,status,searchExhausted}`。 |
| `/api/applications` | `POST {"username":"…","password":"…","name":"队内称呼"}` 创建待审核申请，返回 `201`。 |
| `/api/admin/session` | `POST {"key":"…"}` 签发后台 Cookie，`GET` 校验会话，`DELETE {}` 退出后台。 |
| `/api/admin/accounts` | 管理员 `GET` 获取账号清单，知乎登录账号的 `username` 为 `null`。`POST {"id":"…","action":"approve"}` 审核，另支持 `reject`、`disable`，以及删除已停用密码账号的 `delete`。 |
| `/api/admin/usage` | 管理员 `GET ?range=7d` 获取总计与账号明细。范围可用 `today`、`7d`、`30d`。金额单位为一亿分之一元。 |
| `/api/public-stats` | 公开 `GET` 返回知乎登录有效账号的累计匿名汇总 `{startedAt,zhihuUsers,interactions,calls,inputTokens,outputTokens}`（涵盖画布探索、地图采访、作者写信和分身群聊互动，不含内部测试账号与用户名、费用等明细），附带短时公开缓存。 |
| `/api/admin/diagnostics` | 管理员 `GET` 返回最近 50 条断连与运行异常诊断记录（不含对话内容）。 |
| `/api/diagnostics` | 登录后 `POST` 上报浏览器端捕获的探索流断连元数据（错误码、状态码、探查请求的 `CF-Ray`、耗时和最后收到的已知事件类型）。 |

## 直调模型与搜索

| 路径 | 调用方式 |
| --- | --- |
| `/api/llm` | `POST {"prompt":"…","modelId":"deepseek"}`，省略 `modelId` 使用默认模型。提示词最多 1500 字，每账号每分钟 8 次、全实例每小时 120 次。返回模型名和文本。 |
| `/api/llm` | 请求体加 `"stream":true` 可读取 NDJSON。将各行 `assistant.delta` 的 `text` 依次拼接，成功时以包含 `model` 的 `llm.end` 结束，模型请求失败时以包含 `error` 的 `llm.error` 结束。 |
| `/api/search` | `POST {"scope":"zhihu","query":"…","count":5}`，`scope` 可填 `zhihu` 或 `web`。站内最多 10 条，全网最多 20 条，默认 5 条。每账号每分钟 20 次。请求头带 `Cache-Control: no-cache` 可绕过缓存，且不并入进行中的相同查询。 |

## 地图采访与下一站

`/api/atlas/interview` 要求账号登录。以下响应均为 `{revision,rounds,phase,turns,recommendations}`。`rounds` 计首次采访已提交的回答，`phase` 为 `interview` 或 `recommended`。旧的推荐反馈阶段读出时统一为 `recommended`。推荐包含 `question`、`reason` 与 `sourceTurns`（一基对话轮次）。`turns` 按时间顺序返回，每轮含用户原话、助手回复及可选的执行回执。历史轮次可能带有旧版的 `accept` 或 `reject` 操作。

| 方法 | 调用方式 |
| --- | --- |
| `GET` | 读取当前账号的采访和推荐。未开始时返回版本 `0`、空对话和空推荐。 |
| `POST` | `{revision,operationId,action:"answer",text?,answers?,modelId?,reasoningLevel?,stream?}` 提交回答。补充文字最多 600 字，可与 `answers` 一起发送，也可单独发送。模型和档位使用与 Probe 相同的已配置选项，调用信息保存在轮次中。至少三轮且方向明确后给首次推荐。已提交的 `operationId` 重试会返回已保存的结果。 |
| `POST` | `{revision,action:"revert",targetTurnId}` 撤回指定轮次及后续轮次，恢复作答前的阶段、计数和推荐，并递增版本。目标为当前账号的 `turns[].id`，不存在时返回 `404 interview_turn_missing`。 |
| `POST` | 回答请求额外带 `targetTurnId` 时，从该轮之前重新作答。新回答保存时一并归档原分支，返回 `branchId`、可切换的 `turnVersions` 和其他分支 `otherBranches`。 |
| `POST` | `{revision,action:"switch_branch",branchId}` 恢复目标分支的回答和推荐。找不到该分支时返回 `404 interview_branch_missing`。 |
| `DELETE` | `{revision}` 清空本账号采访和推荐，并递增版本。工作台在用户确认后调用。 |

版本冲突返回 `409 interview_changed`，已有一轮正在处理时返回 `409 interview_busy`。推荐题目由工作台确认后作为普通 `message` 进入 `/api/probe`。

回答提交设 `stream:true` 时，新轮使用 NDJSON。采访与 Probe 共用 `model.start`、`model.stream`、`model.finish`、`tool.start` 和 `tool.finish`。新提问保存在 `reply.questions`，已提交的选项与补充文字保存在 `turn.response`。搜索轮的 `work.directionChoices` 为 `true`，第一题可选搜索方向或「换一批方向」，也可直接输入。旧轮次仍可读取 `reply.options`。校验失败可看到带 `error` 的工具回执。推荐工具成功回执在 D1 提交后发送。`interview.end` 返回已保存的 `snapshot`，打开流后整轮失败以 `interview.error {status,error}` 结束。保活帧为空行。实时 `model.start` 的 `input` 是实际请求，`historyLength` 是首条系统消息与本轮用户消息之间的消息数。`work.events` 归档调用回执、用量和最后一份符合体积上限的完整输入。`work.modelMessages` 可保存本轮原始消息以供同模型续接。

## 原文作者请教

`POST /api/consultation` 要求登录。传 `{conversationId,branchId,cardId,action,message?,answers?,quotes?,history,draft,draftBase?,replay?,modelId?,reasoningLevel?,operationId?,sessionBranchId?,previousId?,currentBranch?}`。服务端从本人探索的当前分支读取人物卡及知乎出处。分支变化返回 `409 consultation_context_changed`。提交时传 `action:"chat"`，可组合发送 `answers`、最多 800 字的补充 `message` 和 `quotes`。旧客户端的 `action:"open"` 沿用默认开场，`action:"draft"` 仍可直接起草。旧的请教历史以最多八条 `{message,reply?,questions?,quotes?}` 传入，兼容旧的 `question`。仅含引用的历史轮次传 `message:""`。当前编辑稿和可选的手改基准稿各最多 1,200 字。

服务端在 `run.end` 前保存已完成轮次。相同操作编号和输入的重试直接读回该轮事件。相同编号还在处理时返回 `409 consultation_running`，已用于其他输入时返回 `409 consultation_operation_changed`。省略操作编号时由服务端生成。写信分支通过 `sessionBranchId` 标识，`previousId` 指向同一人物卡下已提交的上一轮。`currentBranch` 传 `{id,headId}` 校验当前写信分支与最后一轮，空分支的 `headId` 为 `null`。

`GET /api/consultation` 不带目标参数时要求登录并返回当前账号各探索当前分支下已写过的作者请教汇总 `{items}`（含目标引用、探索标题、人物名、经历标题、作者、出处链接、头像、轮次数、最近提交时间、最新草稿正文与草稿预览）。携带 `?conversationId=…&branchId=…&cardId=…` 时校验探索归属、当前分支和可请教的经历卡，返回 `{turns,branches?,nextBefore?}`，每页轮次按记录顺序排列，有更多时将 `nextBefore` 作为下页的 `before`。首页的 `branches` 包含 `{id,headId}`，第一项是当前写信分支。每轮记录含提交时间、答题与文字、引用、提交时的工作稿、草稿改动和回放帧 `{atMs,event}`。归档保留最后一份符合体积上限的完整模型输入，并节流短时间内的回答片段及草稿预览。旧记录可能缺少模型请求。

切换或撤回通过 `POST /api/consultation` 提交同一目标和 `currentBranch`。切换传 `action:"switch_branch"` 及 `targetBranchId`，撤回传 `action:"revert"` 及 `targetTurnId`。返回当前分支的 `{id,headId}`，状态已变化时返回 `409 consultation_context_changed`。

带 `replay` 的请求按顺序续接此前 `consultation.replay` 返回的完整轮次，首次传空数组。历史最多 384 KiB，达到上限后按完整轮次收起早期内容。同模型保留工具调用和回执。切换模型时沿用用户消息和可见回复。`draft` 是本轮的完整工作稿，服务端用它校验并执行局部编辑，模型自动收到版本与存在标记。传入 `draftBase` 时再追加本轮手改的变化段落及其基准版本。`read_draft({})` 返回本轮最新的 `{revision,body}`。旧客户端沿用完整草稿注入。

每轮最多三条引用 `{source,text,comment?,start?}`，其中 `text` 最长 1,200 字，`comment` 最长 300 字。来源为 `person:<id>`、`note:<id>`、`reply:<id>` 或 `draft`。草稿引用必须带从零开始的 UTF-16 偏移 `start`。

响应使用 NDJSON，复用共享的模型、思考、正文与工具回执。普通回复通过 `assistant.delta` 发出。写稿参数还在生成时，`consultation.draft.preview {body}` 推送当前可显示的正文前缀。工具通过校验后，`consultation.draft {body}` 提交一版完整草稿，同轮可以出现多次。写稿结束当前轮时，成功回执之后用 `assistant.delta` 发送确认。启用 `replay` 时，`consultation.replay {turn}` 在 `run.end` 前返回本轮追加的模型消息和来源标识。以 `run.end` 或 `run.error` 结束，空行保活。模型调用登记在当前账号的用量中，DeepSeek Flash 调用还会计入每日额度。

地图采访和作者请教使用相同的 `ask_user_question` 工具。一次成功回执带 `{intro?,items}`，包含一到三道 `{label,question,type,options?}`。题型支持 `single_choice`、`multiple_choice` 和 `text`。客户端的 `answers` 是已回答的 `{question,answer}` 数组。`answer` 支持字符串、选中项数组以及带自填文字的 `{choices,custom}`。自填文字最多 240 字，单选自填或多选只自填时传 `choices:[]`。未答的题省略。编辑合并后的已发送消息时可提交整条文字。

## 分身群聊

`GET /api/group-chat` 要求登录，返回账号下的 `{rooms,catalog}`，模型目录只列可计费的 DeepSeek Flash。带 `?id=…` 返回该群的成员、当前及历史设定、设置、会话状态、执行记录和已提交消息。新分身消息的 `work` 包含调用编号、唤醒原因与耗时。查询 `?id=…&message=…` 时按消息序号从本账号的工具回放读取该条分身发言的 `{thought,thoughtTruncated?}`，也支持未保存 `work` 的旧发言。回看不会触发模型调用。

`POST /api/group-chat` 传群 ID（UUID）及 `action`。新建用 `create`，附上按选择顺序排列的 `people:[{conversationId,personKey}]` 和 `settings:{modelId,levels:{identity,speech}}`。服务端核对该账号的浏览记录和原文，以同一群 ID 重试时返回已创建的群。用 `identity` 加 `member` 写下一位，用 `start` 开始对话并建立按入群顺序发言的 `introducing` 轮次，重复开始返回当前群快照。并发写入当前角色时返回 `409 group_chat_changed`，已完成步骤可安全重查。

`send` 附上 UUID `operation`、`text` 及可选 `replyTo`，提交用户消息并替换旧的待发轮次。`continue` 附上 UUID `operation` 排一段自动发言，空群时排入群招呼。每次用 `speech` 传 `round` 和零基 `step` 唤醒一位。用 `pause` 中断，`settings` 更新各环节档位，`edit` 附 `member,version,text` 修改设定，`rollback` 附用户消息的 `seq` 撤回。删除用 `delete`。消息序号按群递增，撤回后不复用。

`identity`、`speech` 使用 NDJSON。`group-chat.running` 给出当前环节、调用编号、唤醒原因及实际档位。`group-chat.thought` 推送模型的思考增量，界面最多展示前 4,000 个 UTF-16 代码单元。整理设定时，`group-chat.identity-write` 推送写入工具的可显示参数与状态。发言时，`group-chat.speech-sending` 表示发送工具开始执行，提交结果以 `group-chat.end {room}` 的持久化消息为准。可修正的提交错误用 `group-chat.correction {correction:{code,message}}` 显示，并在本轮最多修正一次。最终失败返回 `group-chat.error {status,error}`。新发言记录思考开关和发生过的修正，执行记录汇总模型调用次数、用量与费用。实际模型调用统一计入账号用量和 DeepSeek Flash 额度。

## Probe 探索请求

| 路径 | 调用方式 |
| --- | --- |
| `/api/probe` | `POST {"message":"…","conversationId":"…","modelId":"deepseek","reasoningLevel":"…"}`。新探索传 `mode:"experiences"` 并省略 `conversationId`。返回 NDJSON 调用事件流，画布通过 `experiences.update` 推送。 |
| `/api/probe` | 在已有探索中提交 `quotes:[{source,text,comment?}]`。来源为 `person:<id>`、`note:<id>` 或 `reply:<id>`，每轮至多三段，每段最多 1,200 字，评论最多 300 字。可单独发送，或与 `message`、`canvasAction` 一起提交。仅引用的 `run.start.message` 为空字符串，引用保存在 `run.start.quotes`。编辑有文字的消息时沿用原引用。 |
| `/api/probe` | 续发时可带 `branchId` 校验当前分支。文字消息同时传 `edit: {"turnIndex":0,"revision":12}` 时，使用该轮的轮前快照提交新版本；原路径继续可用。成功时 `run.start.fork` 为 `{branchId,turnIndex}`，后一帧画布更新返回新分支的画布。版本过期、运行中或缺少快照返回 409。画布提交和内容未修改的编辑返回 400。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"submit_canvas","actions":[{"type":"answer","id":"问题卡 ID","version":1,"answers":{"小题 ID":"回答"}},{"type":"share_experiment","id":"实验 ID","version":1,"values":{"输入 ID":4}}],"message":"补充消息"}}` 在同一轮提交一项或多项画布内容。`actions` 可混合 `answer`、`respond_thought`、`share_experiment` 和 `continue_exploration`，每张卡只出现一次。多题问题卡传 `answers` 对象（至少回答一项，未填项按跳过处理）；旧式单题卡仍支持直接传 `answer`。`message` 可省略，最多 2,000 字。服务端先校验整批，任一卡片过期时返回 409，页面保留清单供调整。旧的单卡操作和 `answer_questions`（`answers` 为 `{id,version,answer}` 数组）仍支持。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"respond_thought","id":"Thought ID","version":1,"choices":["方向 ID","子选项 ID"],"note":"补充想法"}}` 提交 Thought。子选项要带齐上级 ID，只写文字时传 `choices:[]`，可省略 `note`。版本变化或已提交时返回 409。服务端保存回应后开启新轮，`run.start.message` 带选中的完整路径和文字。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"continue_exploration","id":"继续卡 ID","version":1,"directionId":"方向 ID","text":"补充条件"}}` 选择方向并可附加最多 500 字的 `text`。只传 `text` 可提交自定义想法。旧单条卡可省略 `directionId` 和 `text` 直接接受，也可沿用旧式简短确认。服务端保存回应并开启新一轮，`run.start.message` 带实际发送给 Agent 的内容。无有效选择或文字时返回 400，已处理或过期时返回 409。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"share_experiment","id":"实验 ID","version":1,"values":{"输入 ID":4}}}` 分享实验。按控件 ID 提交全部当前数值，新轮的 `run.start.message` 带服务端生成的消息。实验过期时返回 409。 |
| `/api/probe` | `POST {"conversationId":"…","resume":{"runId":"…"}}` 继续最近一轮，`resume.runId` 取流末帧 `run.handoff.runId` 或详情的 `resumableRunId`。继续时沿用原模型配置，省略 `message`、`canvasAction`、`modelId`、`reasoningLevel` 和 `mode`。两个标签同时提交时只有一个会获得执行租约。原运行仍在执行或状态已变化时返回 409。 |
| `/api/probe` | `POST {"conversationId":"…","resume":{"runId":"…","retry":true}}` 立即重试最近一轮。`runId` 可取原流的 `run.start.runId`、当前 `activeRunId` 或 `resumableRunId`。仍在执行时，服务端原子替换该运行的租约，并从最新已保存的断点继续。租约或检查点已变更时返回 409。 |
| `/api/probe` | `DELETE {"conversationId":"…","runId":"…"}` 停止 `run.start` 对应的请求或等待接力的断点。`run.stopped` 可从该请求的流或已保存的历史读取。 |

DeepSeek Flash 请求在开始前遇到当前账号额度用尽或被占满时返回 `429` 和 `Retry-After`，错误码为 `daily_quota_exhausted` 或 `daily_quota_busy`。流已打开后，探索通过 `run.error`、直调通过 `llm.error` 报告相同错误码。

知乎登录账号的公示模型共享额度对应 `daily_quota_shared_exhausted` 和 `daily_quota_shared_busy`。当公示搜索额度用完，新的探索轮次及需要请求知乎上游的搜索返回 `429`，错误码为 `daily_quota_search_exhausted`。

发送请求体时使用 JSON。探索记录、对话、LLM 和搜索都要求登录 Cookie。主对话的 POST 可传 `operationId` 以防同一操作重复执行。启动新对话时，该 ID 也是会话 ID。浏览器的带账号请求还会发送 `X-PathLab-Account`，账号须与 Cookie 一致。

开启新轮时，`run.start.operationId` 与请求的操作 ID 一致，可用于恢复发送确认。画布提交还带 `message` 文本和可选的 `canvasSubmission` 快照。`submit_canvas` 的快照类型为 `batch`，包含按发送顺序排列的 `items`（单卡快照数组）和可选的 `message`（补充消息）。旧的批量问答快照类型为 `questions`，用 `answers` 保存问答列表。单卡快照含原卡 `id`、`version` 和 `type`。新版问题卡 `question` 带 `title` 和有序 `items`（含 `id`、`question`、`questionType` 与已校验的 `answer` 或 `skipped:true`）；旧式单题 `question` 带 `question`、`questionType` 和已校验的 `answer`。`thought` 带 `title`、选中的 `branches`（节点含 `id`、`label` 和可选 `children`）及可选 `note`。`experiment` 带 `title`、`settings`（`id`、`label`、格式化后的 `value`）和 `results`（`id`、`label`、数值或 `null` 的 `value`、可选 `unit`、`meterMax` 和 `feedback`）。`continuation` 带 `invitation`、`response` 和表示是否接受邀请的 `accepted`。通过方向 ID 提交时，`response` 为 `{direction:{id,label},text?}`。自定义想法和旧式单条回应的 `response` 是字符串。开场事件在普通历史和录制中保留这份快照。

## 探索历史、收藏与分享

| 路径 | 调用方式 |
| --- | --- |
| `/api/conversations` | `GET` 返回当前账号的历史清单和版本号。首条消息保存后，记录带 `atlas: {slot, question}`，分别是账号内的地点槽位和首条用户原文。迁移为此前只在记录里的探索补分槽位，已有地点沿用原位置和落点问题。首轮撤回后继续返回原槽位，`question` 为空字符串。`GET ?id=…` 返回保存的结果、调用摘要和对话版本，`revertibleTurns` 是具有轮前快照的零基轮次索引。最近一轮可恢复时带 `resumableRunId`。有录制时带 `hasReplay: true`，`GET ?id=…&replay=1` 按需读取录制。 |
| `/api/conversations` | `GET ?id=…&preview=1` 返回 `{conversation:{revision,experiences,turnCount}}`，供地图地点读取画布预览；`GET ?id=…&status=1` 返回 `{conversation:{status,revision,activeRunId?}}` 供轻量状态同步。 |
| `/api/conversations` | `PATCH {"id":"…","title":"…"}` 重命名，`DELETE {"id":"…"}` 删除探索及其录制，包括正在运行或初始化的对话。重复删除安全。提交确认前也可用创建请求的 `operationId` 取消创建。 |
| `/api/conversations` | `POST {"id":"…","targetTurnIndex":0,"revision":12}` 恢复指定轮提交前的快照并截断对话、模型上下文及录制。返回 `{conversation,input}`，其中 `input` 是该轮的原始 `{message}` 或 `{canvasAction}`，有引用时另带 `quotes`。会话版本及账号历史版本各递增 1，详情的 `revertedAtRevision` 标记最近一次撤回，用于刷新本机缓存。运行中、版本变化或缺少快照时分别返回 409 `conversation_busy`、`conversation_changed` 或 `snapshot_missing`。 |
| `/api/conversations` | `POST {"id":"…","branchId":"…","revision":12}` 切换已保存的分支，返回 `{conversation}`。详情的 `branchId` 是当前分支，`turnVersions` 按轮次索引提供 `{index,ids}` 供消息内切换，`otherBranches` 提供当前路径缺少可见分叉点时可用的分支。`GET ?id=…&replay=1&branchId=…` 返回当前分支从开头起的录制，分支变化时返回 409。 |
| `/api/favorites` | 登录后 `GET` 返回 `{version,entries}`，带 `?version=<本机版本>` 时，版本相同则返回 `{version,unchanged:true}`。`POST {id,conversationId,exploration,target,kind,title,text,createdAt,body?,attribution?,portrait?}` 收藏本人探索内的内容，返回 `{ok:true,id}`，其中 `id` 为去重后实际保存的编号，同编号已取消时为 `null`。`kind` 支持 `exploration`、`person`、`note` 和 `quote`。探索使用 `exploration:<conversationId>`，其余使用 `person:…`、`note:…` 或 `reply:…`。经历和整理保存正文 `body`（最多 80,000 字符），经历可带出处及头像。摘录最多 2,400 字。`DELETE {id}` 接受原提交编号和去重后的编号。旧编号只能取消它当时指向的收藏，重新收藏后使用新编号。 |
| `/api/revisit` | 登录后 `GET` 返回 `{visits,people,hasMore}`，包含私有浏览引用、当前分支可回看的详情以及是否还有更早未解析记录。可选 `?limit=N`（1–1000）仅解析并补齐最近 `N` 条未收藏记录及全部已收藏人物所在的画布；省略时解析全部记录。`POST {conversationId,branchId,cardId,viewedAt}` 保存打开的卡片，返回 `{ok:true}`。服务端从本人探索的指定分支验证卡片并取人物标记。在工作室切换段落时沿用上次画布打开的 `viewedAt`，浏览顺序按该时间排序。 |
| `/api/shares` | 登录后 `GET` 返回 `{shares:[{token,title,createdAt}]}`，`GET ?conversationId=…` 返回该探索的 `{revision,snapshot:{title,experiences,turns}}` 供发布前预览。 |
| `/api/shares` | 登录后 `POST {"conversationId":"…","revision":123}` 发布预览版本，返回 `{share:{token,title,createdAt}}`。版本变化返回 409。`DELETE {"token":"…"}` 撤销本人创建的链接，返回 `{ok:true}`。 |
| `/api/shared-canvas` | 公开 `GET ?token=…` 返回 `{snapshot:{title,experiences,turns?},createdAt}`，仅含画布的旧链接省略 `turns`。无效或撤销返回 404，响应不缓存。 |

## NDJSON 事件与恢复

恢复时 `run.start.runId` 是本次执行的新 ID，`resume.runId` 是先前执行的 ID。如果恢复会重试未完成的模型调用，`resume.discardedModelId` 指向先前尝试的模型调用 ID。恢复请求和先前执行在回放中共用 `turnIndex`，管理后台按原提问计一次。

服务端会在安全检查点分段执行较长的探索。每片累计模型输出与恢复执行的工具参数达到 12,000 个 UTF‑16 代码单元、模型上下文与已完成工具结果的 JSON 载荷达到 96 KiB，或模型调用了 `edit_canvas` 时，可在模型调用结束后先保存待执行的工具批次并交接。含 `edit_canvas` 的工具批次完成后再次交接，让画布写入和下一次模型调用分属两片。其他工具批次完成后，如果本片已执行至少两次模型调用或达到上述体积阈值，则在下一次模型调用前交接。模型给出最终正文时直接结束本轮。

`run.handoff {runId, elapsedMs}` 表示本片已正常结束，断点已保存，租约已释放。收到事件后，工作台用同一会话 ID、新的 `operationId` 和 `resume: {runId}` 立即接棒。需要流式详情时继续发送 `streamDetails: true`。下一片的 `run.start.resume.handoff` 为 `true`，沿用此前已推送的画布，直至新的画布更新。累计运行耗时延续到下一片。`run.end`、`run.stopped` 和 `run.error` 结束整轮的当前执行。收到这些事件或 `run.handoff` 时，回放录制可能仍在写入。交接时退出页面可从历史点击「继续」。每账号每 60 秒最多提交 6 个新轮次，校验通过的继续请求使用独立的每 60 秒 40 次限额。每轮最多主动交接 40 次，再次触发交接时返回 `handoff_budget`。

主流程的 `model.start` 事件包含实际发送给模型的请求正文 `input`、本轮请求前的历史消息条数 `historyLength` 和可选的 `contextBytes`。后者记录 `system`、`history`、`user`、`workbench`、`exchange` 和 `tools` 各段的 JSON 字节数，其中 `workbench` 包含本轮用户消息里的画布索引和工具批次后追加的检查点。三者随调用事件一同归档，`historyLength` 用于把上下文装配拆成历史与本轮。

流式模型支持在 `POST /api/probe` 请求中传 `streamDetails: true`。连接会收到 `model.stream`，其中 `id` 对应 `model.start`。`update.kind` 可为 `reasoning`（`text` 增量）、`phase`（`phase` 为 `answer`、`tool_arguments` 或 `finishing`），或 `card_progress`（工具 `index` 和 `progress` 快照）。快照含 `argumentChars`、`groups`、`people` 及可选的 `operation`、`group`、`person`、`section`、`field`。旧录制或旧模型请求恢复时，`operation` 还可能为 `questions`，可带当前 `question` 序号和问题草稿数 `questions`。写 Thought 时 `operation` 为 `thoughts`，可带草稿数 `thoughts`。写实验时 `operation` 为 `experiments`，可带 `experiment`、`experimentField` 和实验草稿数 `experiments`。写整理卡时 `operation` 为 `notes`，可带 `note`、`noteField` 和整理卡草稿数 `notes`。写编排时 `operation` 为 `layout`。序号从 1 开始。普通历史从 `model.finish` 读取完整思考，人物卡录制另外保存实际发布的流式事件。草稿进度统计模型输出，工具执行仍使用完整参数。

`card_progress` 在类别预览变化时可带 `paths`，按工具 `index` 替换该工具的画布草稿快照。类别包含零基 `index`、可选的 `id`、`title` 与 `role`，以及 `people`。人物草稿带零基 `index` 和已写完的 `sourceRef`、`personRef`、`nickname`、`personLabel`、`gender`。`complete` 在整个人物对象闭合时变为 `true`。空数组清除草稿，省略时保留原预览。画布仅将 `experiences.update` 视为已保存的结果。

经历模式返回 `experiences.update`，其中 `conversation` 是包含 `title` 和 `revision` 的会话摘要，`experiences` 为 `{query,revision,groups,items,questions?,experiments?,thoughts?,continuations?,order}`。`groups` 的每项为 `{id,title,role?}`，`items` 的每项含稳定 `id`、所属 `groupId`、`title`、`nickname`、`personLabel`、`gender`、`tags`、`identity`、`summary`、`relevance`、`sections`、可选 `personRef` 和服务端绑定的 `source:{ref,title,author,url,excerpt}`。交互卡都带 `id` 与配置 `version`。提交后的多题问题卡带 `answers` 映射（旧式单题卡带 `answer`），已继续的邀请带与提交快照同结构的 `response`。`GET /api/conversations?id=…` 恢复同一份 `experiences`。画布更新独立保存在状态中，调用事件归档模型和工具的实际输入输出。

## 回放与撤回快照

回放接口返回 `{version:1,runs:[{runId,startedAt,turnIndex,message,frames}]}`。`startedAt` 是请求开始的 Unix 毫秒时间，`turnIndex` 是历史轮次的零基序号。每个帧的 `at` 是从该次请求开始算起的毫秒数。帧类型为 `request`（`body` 为接受的任务参数）、`event`（`event` 为发布的探查事件）或 `stop`（`runId` 为已停止的请求）。同一轮的接力片段共用 `turnIndex`，播放时跳过片间等待。录制覆盖新版接受的人物卡请求，每片最多 4 MiB。超限、写入失败或进程在写入前退出的片段会缺少录制，已保存的结果仍可从普通历史打开。

新轮次在处理画布提交前捕获标题、画布和原始输入。轮前快照按轮次保存在 `conversation_parts` 的 `snapshot` 段，与该轮首条归档同时写入。中途停止、出错或接力继续都使用同一份轮前快照。
