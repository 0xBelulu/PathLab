# PathLab｜路径实验室

## Try a few paths before choosing one.

在做决定之前，先体验几种可能的走法。

PathLab 由 Next.js 静态前端、Cloudflare Pages Functions 和 D1 组成。用个人 key 登录后，输入正在犹豫的决定，或者选「去外地工作，还是留在爱的人身边」作为起点。主 Agent 问清关键条件并提出可行的行动，数量随实际情况确定。点圆点逐条展开下一幕。知乎搜索随展开进行，点开相似经历可查看比较结果。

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
| `LLM_DEEPSEEK_API_KEY` | DeepSeek API Key 原文。 |
| `LLM_SPARK_API_KEY` | 讯飞星火 MaaS API Key 原文。 |
| `ZHIHU_ACCESS_SECRET` | 在知乎开放平台个人中心申请的 Access Secret，填写凭证原文。后端会补齐 Bearer 前缀并生成秒级时间戳。 |

[知乎开放平台个人中心](https://developer.zhihu.com/profile) · [知乎开放平台文档](https://developer.zhihu.com/docs) · [OpenAI Chat Completions 参考](https://developers.openai.com/api/reference/resources/chat)

运行以下命令生成 `SESSION_SECRET`。

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

保存配置，初始化本地数据库并创建账号。

```powershell
npm.cmd exec -- wrangler d1 migrations apply DB --local
npm.cmd run account -- create "本地测试"
npm.cmd run build
npm.cmd run dev -- --ip 127.0.0.1
```

打开 [本地工作台](http://127.0.0.1:8788)，输入创建账号时显示的个人 key。主对话实时显示调用状态，可展开思考和搜索摘要。「Agent 状态」默认跟随最新请求，可选历史轮次或单次请求，查看并复制请求正文、模型响应和工具结果。改动配置后重启 Wrangler，改动前端后重新构建。

预演沿着画布逐步展开。鼠标悬停或键盘聚焦圆点可以查看行动和预告。点击已展开的选择可以跳到那一幕。展开时并行生成场景和查找相关知乎经历。场景或对比回复格式不完整、遇到临时模型错误或生成期间条件变化时，服务端会按具体错误和最新条件自动纠正一次，总生成次数最多两次，调用轨迹记录每次尝试。对比从实际搜索返回的摘录出发，自动补全后仍不完整时会保留已生成的部分，点击「补全对比」可继续生成。发送主对话消息时，后端会附上开局状态、全局笔记和路径大纲。可以在消息里提到具体场景，主 Agent 可用 `read_path` 查看详情。

提示词建议开场和后续场景通常提供三个行动，可按实际可行的走法增减。`choices` 接受任意非空数量的选择，每项需包含非空 `label`，建议提供 `preview` 和 `query`。缺少预告时可直接选择行动，缺少检索词时使用行动内容搜索。重复或缺少行动内容的条目会略过，有效条目保留，画布会提示局部恢复情况。标题缺失时使用场景正文开头，画像缺失时使用用户原话。画像建议 600 字以内，超出时完整保存。开场有一至三个选择时按实际数量横向排列，更多选择使用纵向列表，展开后的场景按相同顺序展示。

旧版研究记录仍使用原来的研究工作台。Agent 用 `read_canvas` 分页查看带 ID 的大纲或带行号的节点正文。用 `edit_canvas` 一次提交正文的按行替换、插入、删除和节点、连线改动。可用的改动会先写入，跳过的内容会在调用详情里显示。按行修改使用同一版正文的行号。同枝也可连线。用户要求整体重做时可用 `rewrite_canvas`。无法匹配检索结果的引用会略过。点击节点打开详情，点击「沿这条继续」以该节点为焦点发起新一轮研究。遇到影响方向的选择时，`ask_user_questions` 会在相应节点旁暂停，选择题也可以填写自定义回答，提交后延续原工具调用。

澄清问题建议每次 1–3 个。问题中的空选项、重复选项和无效条目会局部处理，缺少可用选项时展示为文本题。可提交已填写的部分，或点击「暂时跳过，继续」。未回答的条件以 `null` 传给模型，按未知处理。待答期间也可以在普通输入框补充消息继续，已填写的表单内容可通过表单提交。知乎搜索会略过缺少有效标题的条目并返回 `warnings`，同批有效来源继续使用。

在画布空白处拖拽可平移，鼠标滚轮缩放时以指针位置为中心，触屏可用双指缩放。点「适应画布」显示整张图。用键盘聚焦画布后，可用方向键平移、`+` / `-` 缩放、`0` 适应画布。运行 `npm run test:canvas` 可检查视口计算。

「研究历史」按账号保存。浏览器先从 IndexedDB 读取本机历史，再后台同步 D1。在线打开过的研究保存在本机，缓存好应用后离线重开也可查看。离线时可查看或删除已缓存的对话，删除请求保存在本机，联网后同步到服务端。退出后需用同一账号重新登录才能打开本机历史。新设备登录同一账号可找回服务端历史。

同一对话一次执行一个 Agent 操作，单次展开仍会并行生成场景并搜索知乎。主对话的用户消息、已提交答案、工具记录和可见回复片段先保存到 D1，再通知浏览器。网页断线后服务端继续执行，浏览器恢复连接后按原会话和运行 ID 同步已保存的进度。Cloudflare 的后台执行时限或进程退出仍可能中断运行，运行锁到期后会标记中断并允许继续。

提交请求等待确认最多 20 秒，流式连接连续 75 秒没有更新或总等待达到 210 秒时会退出本次读取并核对已保存进度。收到结束、停止、错误或待答事件时立即结束读取。普通 API 请求限时 15 秒，模型对比请求允许等待 210 秒。本机缓存操作也有限时。同步连续失败三次或等待过久后会显示可重试的错误，并提供「重新同步进度」。问卷只在实际提交答案时显示「正在提交」，离线状态会明确显示。

发送按钮不可用时，输入框下方会说明连接、登录、模型配置或当前操作的具体原因。启动时读取本机账号后需确认服务端登录状态；临时校验失败最多自动尝试三次，也可点击「重新连接」。已确认的登录不会因为一次后台校验的临时错误而禁用发送，明确离线或登录失效时才关闭在线操作。重新连接保留当前草稿和对话，登录失效时提供重新登录入口。

可以在提交、运行、待答和恢复进度期间新建、切换或删除对话。删除会先从本机视图移除，再同步服务端，迟到的请求和缓存结果会被忽略。服务端删除直接撤销运行中的写入权限，同时保留操作去重记录，确保尚未确认的创建请求和迟到的模型结果也无法恢复已删除对话。

「Agent 状态」从每次实际请求计算上下文构成。色条按各条消息对象和工具定义数组的 UTF-8 JSON 字节计算，用户原文与本轮工作台状态按服务端拼接的位置拆分统计。供应商报告的输入 token 总数和缓存命中另行显示。分支、对比和独立的知乎搜索在画布中跟踪进度。

浏览器会记住上次选择的模型和各模型的具体思考档位。已有研究会恢复此前保存的档位或尚未发送的改动。旧记录若只有模型的缺省设置，会显示该模型在 PathLab 中配置的档位。提交提问答案时会延续原轮次。

研究运行时，发送键会变成「停止本轮」。停止请求会中止模型执行并释放运行锁。可见片段已在发送前持久化，停止后可从历史恢复。超时、输出截断和主动停止的轮次都会保留已保存的用户原话、澄清答案、工具结果、错误和半截回复，下一轮主 Agent 会读取这些进度与当前画布。界面和模型上下文都会标记回复未完成。已完成的工具写入继续生效。正常结束的历史继续保留原模型的工具调用与推理结构。

### 多模型配置

[.env.example](.env.example) 已预填 DeepSeek 和讯飞星火，默认选讯飞。`LLM_MODELS` 列出模型别名，`LLM_DEFAULT_MODEL` 可选，省略时默认选第一项。每个别名对应 `LLM_别名大写_` 前缀，必须填写 `API_KEY` 和 `MODEL`，也可填写 `NAME`、`PROFILE`、`BASE_URL`、`TOKEN_LIMIT_FIELD` 和 `REASONING_LEVELS`。留空 `LLM_MODELS` 时，可继续使用单模型配置 `LLM_API_KEY`、`LLM_MODEL` 和其他对应的 `LLM_*` 字段。

各模型独立校验。配置有误的别名会从可用列表略过，并在模型目录的 `warnings` 中说明，其他模型继续可用。默认模型不可用时，默认选择列表中的首个可用模型。显式请求配置有误的别名仍会返回其具体错误。

讯飞 `spark` profile 使用 Bearer API Key 和 `max_completion_tokens`，支持「关闭 / 自动 / 开启」思考模式。地址可填控制台给出的完整 `/chat/completions` 端点。运行中每条消息使用发送时选定的模型。换模型后依然可以追问，其他模型的历史轮次只传用户消息和最终回答。[星火 MaaS Chat API](https://maas.xfyun.cn/doc/guide/3%E3%80%81API%20%E6%8E%A5%E5%8F%A3/3.1%20%E6%98%9F%E7%81%AB%E6%A8%A1%E5%9E%8B%20API/3.1.1%20Chat)

供应商密钥填在被 Git 忽略的 `.dev.vars` 或 Pages Functions 的秘密变量中。

工作台使用 DeepSeek 和讯飞星火时会自动接收流式正文。调用检查器在模型结束后显示拼合后的响应，包括推理内容和工具参数。

## API 冒烟测试

运行 `npm.cmd run smoke:probe -- --simulation --multi`，用本地 Pages、临时 D1 和模拟供应商验收预演、分支串行、待答续跑、截断后换模型续聊、断线继续生成、进程退出后的上下文恢复、主动停止、提交确认前和运行期间删除、迟到结果防恢复、账号隔离及 key 轮换。

运行 `npm.cmd run test:agent` 检查局部字段恢复、长画像、部分作答、模型配置隔离、坏搜索条目、结构化输出纠正、条件变更重生成和对比补全，以及请求超时、终止事件结束读取、取消请求、离线删除队列、登录重连和发送不可用提示。预演冒烟同时覆盖对应的完整接口流程。构建会清理 `.next`，请在构建完成后运行冒烟测试。

保持应用运行，在项目目录的另一个终端执行：

```powershell
npm.cmd run smoke
```

命令从进程环境或 `.env.local` 读取 `PATHLAB_ACCESS_KEY`，会消耗真实的模型和知乎额度。每项都报告 `PASS` 或 `FAIL`，空搜索结果也算连通。

默认地址是 `http://127.0.0.1:8788`。可传入其他应用地址。

运行 `npm.cmd run smoke:probe` 验证旧版研究 API。加 `-- --deepseek` 可验证思考档位和跨轮推理，加 `-- --multi` 可验证两家模型及跨模型追问。先构建，再加 `--serve` 可在测试完成后保留模拟工作台。终端会给出网址及临时个人 key，按 Ctrl+C 退出。

## 后端入口

| 路径 | 调用方式 |
| --- | --- |
| `/api/session` | `POST {"key":"…"}` 登录并签发 Cookie。 `GET` 返回当前账号摘要、模型配置和知乎可用状态。 `DELETE {}` 退出。 |
| `/api/llm` | `POST {"prompt":"…","modelId":"spark"}`，省略 `modelId` 使用默认模型。返回模型名和文本。 |
| `/api/llm` | 请求体加 `"stream":true` 可读取 NDJSON。将各行 `assistant.delta` 的 `text` 依次拼接，成功时以包含 `model` 的 `llm.end` 结束，模型请求失败时以包含 `error` 的 `llm.error` 结束。 |
| `/api/search` | `POST {"scope":"zhihu","query":"…","count":5}`，`scope` 可填 `zhihu` 或 `web`。站内最多 10 条，全网最多 20 条，默认 5 条。 |
| `/api/probe` | `POST {"message":"…","conversationId":"…","modelId":"spark","reasoningLevel":"…","nodeId":"…"}`。新预演传 `mode:"simulation"` 并省略 `conversationId`。沿现有节点追问时提供 `nodeId`。返回 NDJSON 调用事件流，导图通过 `canvas.update` 推送。 |
| `/api/probe` | 以 `run.waiting` 暂停时，提交 `POST {"conversationId":"…","questionId":"…","answers":{"问题 ID":"回答"}}` 继续当前轮次。可只提供已知答案，空对象表示跳过全部，缺失答案规范为 `null`。多选答案使用字符串数组。含自定义回答时使用 `{"choices":[],"custom":"自己的回答"}`，多选可同时提供勾选项。待答期间直接提交 `{"conversationId":"…","message":"补充消息"}` 也会继续原轮次，或在答案请求中同时提供 `message`。 |
| `/api/probe` | `DELETE {"conversationId":"…","runId":"…"}` 停止 `run.start` 对应的请求。结束后会收到 `run.stopped`。 |
| `/api/probe/expand` | `POST {"conversationId":"…","nodeId":"…","choiceId":"…"}` 展开选择。对已展开节点传 `action:"search"` 重试失败的知乎搜索。返回 NDJSON。 |
| `/api/probe/compare` | `POST {"conversationId":"…","nodeId":"…","experienceId":"…"}` 对比该节点下的一条知乎经历。 |
| `/api/conversations` | `GET` 返回当前账号的历史清单和版本号，`GET ?id=…` 返回可回放的详情和对话版本号，`PATCH {"id":"…","title":"…"}` 重命名，`DELETE {"id":"…"}` 可删除运行中或初始化中的对话，重复删除安全。提交确认前也可使用创建请求的 `operationId` 取消该对话的创建。 |

发送请求体时使用 JSON。研究历史、对话、LLM 和搜索都要求登录 Cookie。主对话、展开和对比的 POST 可传 `operationId` 以防同一操作重复执行。启动新对话时，该 ID 也是会话 ID。浏览器的带账号请求还会发送 `X-PathLab-Account`，账号须与 Cookie 一致。

主流程的 `model.start` 事件包含实际发送给模型的请求正文 `input` 和可选的 `contextBytes`。后者记录 `system`、`history`、`user`、`workbench`、`exchange` 和 `tools` 各段的 JSON 字节数。两者随调用事件一同归档。

## 部署给评委

1. 创建 Pages 项目和两份 D1 数据库。在 `wrangler.toml` 填写生产环境的数据库 ID，并用 `[[env.preview.d1_databases]]` 将预览数据库分别绑定为 `DB`。两套环境各自配置 `SESSION_SECRET` 和供应商凭证。
2. 用 `npm.cmd exec -- wrangler d1 migrations apply DB --remote --env preview` 初始化预览库，用 `npm.cmd run account -- create "预览账号" --remote --preview` 发放预览 key。
3. 用 `npm.cmd run build` 生成 `out`，从仓库根目录运行 `npm.cmd exec -- wrangler pages deploy out --project-name pathlab --branch local-first-preview`。在目标用户网络验证页面、登录和长流式请求，再为正式环境执行迁移并部署。静态页面和 API 使用同一个 HTTPS Pages 域名。
4. 用 `npm.cmd run account -- create "评委名称" --remote` 发放正式 key。用 `rotate <账号 ID>` 轮换，用 `disable <账号 ID>` 停用，环境参数与创建命令一致。旧共享访问码和内存历史在切换时退役。

登录会话有效期为 8 小时。D1 历史使用稳定账号 ID，换 key 或重新登录后仍可访问。搜索缓存和限流属于 Pages 实例的临时状态。Cloudflare 免费额度和供应商用量分别计算。 [Pages Functions 额度](https://developers.cloudflare.com/pages/functions/pricing/) · [D1 限额](https://developers.cloudflare.com/d1/platform/limits/)
