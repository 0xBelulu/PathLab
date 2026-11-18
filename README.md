# PathLab｜路径实验室

## Someone has been here before.

找到走过相似处境的人，读读他们真实的选择和经历。

PathLab 由 Next.js 静态前端、Cloudflare Pages Functions 和 D1 组成。用个人 key 登录后，输入正在犹豫的决定，或者点示例旁的「换一换」挑一个处境作为起点。一个主 Agent 直接检索知乎，寻找值得对照的亲历，分批整理成人物明信片。点击卡片即可阅读已保存的经历详情、来源摘录和原文链接，不会再次调用模型。新研究不再使用预演分支、经历对比或开场问卷；旧版预演和导图历史仍可打开。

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

打开 [本地工作台](http://127.0.0.1:8788)，输入创建账号时显示的个人 key。「寻找记录」实时显示模型和工具调用，可展开思考和搜索摘要。卡片整理展开后按人物列出新建、修改、删除及是否成功，修改附实际变更的字段，失败项说明原因；读取展示人物称呼和简短摘要。执行中或没有回执的操作不会标为成功。当前三个工具的展开内容不展示原始 JSON，完整输入输出及复制功能在「Agent 状态」中。首批人物卡出现后自动收起寻找记录，可随时重新展开。「Agent 状态」默认跟随最新请求，可选历史轮次或单次请求，查看并复制请求正文、模型响应和工具结果。改动配置后重启 Wrangler，改动前端后重新构建。

## 人物卡与经历

新研究由一个经历寻找 Agent 完成，只有 `search_zhihu`、`read_experiences` 和 `edit_experiences` 三个工具。检索每次最多取 8 条，材料不足可换词补搜。优先筛选明确的亲历，不将作者昵称套给其转述的他人，不按同名合并人物，不预设固定数量或固定选择方向。

人物名片保留明信片纸感、三色配色、双层细边、衬线字和轻微错落。卡片顶部左侧为淡色 `FIELD NOTES`，右侧为小号编号；“整理自知乎”集中在卡片组上方展示一次。首层展示线描头像、LLM 生成的简短阅读昵称 `nickname`、一句处境说明 `personLabel` 和最多三个 `tags`。阅读昵称与原作者网名分开；原网名只在详情的「原文作者」署名中展示。鼠标悬浮或键盘聚焦时，在原卡固定区域内切换为短摘要，整张卡片的大小与排布不变；移开或按 Escape 可收起。点击或按 Enter 阅读完整经历。触屏第一次轻触预览，第二次打开详情。返回名片保留原滚动位置与焦点。

`read_experiences({})` 返回当前卡片大纲（`id`、故事标题、阅读昵称、处境说明、`gender`、标签、背景、摘要、`sourceRef`）及集合版本。传 `ids:["卡片 ID"]` 返回指定卡片、完整经历段落和来源材料，未命中项在 `missing` 中返回。后续请求的工作台状态也包含昵称与稳定 ID，用户说「再看看阿舟」时模型可以定位原卡；昵称默认沿用，不无故重命名，不同来源避免重名，不能按昵称合并人物。

`edit_experiences` 支持 `add`、`update`、`remove` 三个数组，可分批写入。新增每项包含 `sourceRef`、`title`、`nickname`、`personLabel`、`tags`、可选的 `gender` / `identity`、`summary`、`relevance` 和非空的 `sections:[{heading,text}]`。`nickname` 通常 2–4 个汉字，如「阿舟」「小禾」「阿岚」，是阅读代称，不是作者网名或真实姓名。`title` 是详情页的故事标题；`personLabel` 是 LLM 根据来源概括的 6–14 字处境说明，如「工作七年后辞职读研」，不必写成「xxx 的人」。`tags` 只选原文明确的事实，通常两个、最多三个；信息不足可传空数组，空白和重复标签会规范化。`summary` 建议 45–80 个汉字，只抓一个具体细节或转折，完整经过留在详情中。旧数据缺少昵称时回退到处境说明或故事标题，缺少标签时不补造，不需要调用模型才能打开历史。

名片字段示例（省略了工具调用中其余必需的经历和来源字段，示例事实不可照抄）：

```json
{"nickname":"阿舟","personLabel":"新婚后每月往返两座城","gender":"unknown","tags":["每月见面","两地工作"]}
```

`gender` 只用于匹配插画，推荐 `male` / `female` / `unknown`。LLM 可依据来源对当事人本人的可靠描述判断，不从网名、阅读昵称、职业或伴侣性别猜测。它不是必填项；省略时保留已有值，新卡默认 `unknown`。显式空字符串、`null`、「不清楚」「不知道」及其他未识别值均规范为 `unknown`，不会因头像提示缺失而拒绝卡片。部分更新和省略昵称或性别的旧形状重复新增均保留已存的昵称与性别。

修改项必须提供 `id`，只需传变更字段；删除为 ID 数组。ID 由服务端生成；重复新增同一来源会更新原卡并保留 ID。一个来源只对应一张卡，修改不能与另一张卡的来源重复。无效项略过并返回 `warnings`，同批有效操作保留；数组格式错误则整批不执行。返回的 `changes` 逐项记录实际 `operation`（`add` / `update` / `remove`）、`status`（`success` / `skipped`）、操作当时的 `label`，以及成功项的 `id`、修改项实际变化的 `fields` 或跳过原因 `message`。重复新增按实际修改记录；删除仍保留原处境称呼。回执随调用事件保存，旧回执仅有 ID 列表时显示可确认的成功数量，不猜测 ID 与输入项的对应关系。旧形状的有效新增仍可恢复保存，展示使用兼容回退。

头像是预先准备的虚拟线描素材：`male` 在两张短发插画中按来源 ref 稳定分配，`female` 使用齐肩发插画，未知或旧数据缺少性别时使用中性 SVG。头像不代表本人长相，也不为悬浮或点击增加模型请求。素材及生成说明在 `public/avatars/`；PNG 与 SVG 均包含在离线公开壳缓存中。名片旁统一标明「昵称为代称，头像为插画」。

来源必须是实际知乎检索注册的 `ref`，且包含来源材料。作者、链接和摘录由服务端绑定。卡片和详情一起保存，点击只打开已有内容；返回卡片保留阅读前的位置。来源中的年龄、性别、职业、地点和后续不完整时不补造。搜索返回的 `ContentText` 不再本地截断，完整保留接口实际返回的内容；它未必是原文全文，详情只能整理已有材料。已保存的卡片、来源和调用轨迹随 D1 历史和本机缓存恢复。增删改只改变展示卡片，不删除已检索来源。

## 旧版预演与导图兼容

预演沿着画布逐步展开。鼠标悬停或键盘聚焦圆点可以查看行动和预告。点击已展开的选择可以跳到那一幕。展开时并行生成场景和查找相关知乎经历。场景或对比回复格式不完整、遇到临时模型错误或生成期间条件变化时，服务端会按具体错误和最新条件自动纠正一次，总生成次数最多两次，调用轨迹记录每次尝试。对比从实际搜索返回的摘录出发，自动补全后仍不完整时会保留已生成的部分，点击「补全对比」可继续生成。发送主对话消息时，后端会附上开局状态、全局笔记和路径大纲。可以在消息里提到具体场景，主 Agent 可用 `read_path` 查看详情。

提示词建议开场和后续场景通常提供三个行动，可按实际可行的走法增减。`choices` 接受任意非空数量的选择，每项需包含非空 `label`，建议提供 `preview` 和 `query`。缺少预告时可直接选择行动，缺少检索词时使用行动内容搜索。重复或缺少行动内容的条目会略过，有效条目保留，画布会提示局部恢复情况。标题缺失时使用场景正文开头，画像缺失时使用用户原话。画像建议 600 字以内，超出时完整保存。开场有一至三个选择时按实际数量横向排列，更多选择使用纵向列表，展开后的场景按相同顺序展示。

旧版研究记录仍使用原来的研究工作台。Agent 用 `read_canvas` 分页查看带 ID 的大纲或带行号的节点正文。用 `edit_canvas` 一次提交正文的按行替换、插入、删除和节点、连线改动。可用的改动会先写入，跳过的内容会在调用详情里显示。按行修改使用同一版正文的行号。同枝也可连线。用户要求整体重做时可用 `rewrite_canvas`。无法匹配检索结果的引用会略过。点击节点打开详情，点击「沿这条继续」以该节点为焦点发起新一轮研究。遇到影响方向的选择时，`ask_user_questions` 会在相应节点旁暂停，选择题也可以填写自定义回答，提交后延续原工具调用。

澄清问题建议每次 1–3 个。问题中的空选项、重复选项和无效条目会局部处理，缺少可用选项时展示为文本题。可提交已填写的部分，或点击「暂时跳过，继续」。未回答的条件以 `null` 传给模型，按未知处理。待答期间也可以在普通输入框补充消息继续，已填写的表单内容可通过表单提交。知乎搜索会略过缺少有效标题的条目并返回 `warnings`，同批有效来源继续使用。

在画布空白处拖拽可平移，鼠标滚轮缩放时以指针位置为中心，触屏可用双指缩放。点「适应画布」显示整张图。用键盘聚焦画布后，可用方向键平移、`+` / `-` 缩放、`0` 适应画布。运行 `npm run test:canvas` 可检查视口计算。

## 历史与运行状态

「研究历史」按账号保存。浏览器先从 IndexedDB 读取本机历史，再后台同步 D1。在线打开过的研究保存在本机，缓存好应用后离线重开也可查看。离线时可查看或删除已缓存的对话，删除请求保存在本机，联网后同步到服务端。退出后需用同一账号重新登录才能打开本机历史。新设备登录同一账号可找回服务端历史。

同一对话一次执行一个 Agent 操作。人物卡写入、用户消息、工具记录和可见回复片段先保存到 D1，再通知浏览器；旧预演的单次展开仍会并行生成场景并搜索知乎。网页断线后服务端继续执行，浏览器恢复连接后按原会话和运行 ID 同步已保存的进度。Cloudflare 的后台执行时限或进程退出仍可能中断运行，运行锁到期后会标记中断并允许继续。

提交请求等待确认最多 20 秒，流式连接连续 75 秒没有更新或总等待达到 210 秒时会退出本次读取并核对已保存进度。收到结束、停止、错误或待答事件时立即结束读取。普通 API 请求限时 15 秒，模型对比请求允许等待 210 秒。本机缓存操作也有限时。同步连续失败三次或等待过久后会显示可重试的错误，并提供「重新同步进度」。问卷只在实际提交答案时显示「正在提交」，离线状态会明确显示。

发送按钮不可用时，输入框下方会说明连接、登录、模型配置或当前操作的具体原因。启动时读取本机账号后需确认服务端登录状态；临时校验失败最多自动尝试三次，也可点击「重新连接」。已确认的登录不会因为一次后台校验的临时错误而禁用发送，明确离线或登录失效时才关闭在线操作。重新连接保留当前草稿和对话，登录失效时提供重新登录入口。

可以在提交、运行、待答和恢复进度期间新建、切换或删除对话。删除会先从本机视图移除，再同步服务端，迟到的请求和缓存结果会被忽略。服务端删除直接撤销运行中的写入权限，同时保留操作去重记录，确保尚未确认的创建请求和迟到的模型结果也无法恢复已删除对话。

「Agent 状态」从每次实际请求计算上下文构成。色条按各条消息对象和工具定义数组的 UTF-8 JSON 字节计算，用户原文与本轮工作台状态按服务端拼接的位置拆分统计。供应商报告的输入 token 总数和缓存命中另行显示。当前人物卡流程的搜索、读取、增删改和模型请求均在同一调用轨迹中展示；旧预演的分支和对比仅保存简要记录，不接入主对话检查器。

浏览器会记住上次选择的模型和各模型的具体思考档位。已有研究会恢复此前保存的档位或尚未发送的改动。旧记录若只有模型的缺省设置，会显示该模型在 PathLab 中配置的档位。提交提问答案时会延续原轮次。

研究运行时，发送键会变成「停止本轮」。停止请求会中止模型执行并释放运行锁。可见片段已在发送前持久化，停止后可从历史恢复。超时、输出截断和主动停止的轮次都会保留已保存的用户原话、澄清答案、工具结果、错误和半截回复，下一轮主 Agent 会读取这些进度与当前画布。界面和模型上下文都会标记回复未完成。已完成的工具写入继续生效。正常结束的历史继续保留原模型的工具调用与推理结构。

### 多模型配置

[.env.example](.env.example) 已预填 DeepSeek 和讯飞星火，默认选讯飞。`LLM_MODELS` 列出模型别名，`LLM_DEFAULT_MODEL` 可选，省略时默认选第一项。每个别名对应 `LLM_别名大写_` 前缀，必须填写 `API_KEY` 和 `MODEL`，也可填写 `NAME`、`PROFILE`、`BASE_URL`、`TOKEN_LIMIT_FIELD` 和 `REASONING_LEVELS`。留空 `LLM_MODELS` 时，可继续使用单模型配置 `LLM_API_KEY`、`LLM_MODEL` 和其他对应的 `LLM_*` 字段。

各模型独立校验。配置有误的别名会从可用列表略过，并在模型目录的 `warnings` 中说明，其他模型继续可用。默认模型不可用时，默认选择列表中的首个可用模型。显式请求配置有误的别名仍会返回其具体错误。

讯飞 `spark` profile 使用 Bearer API Key 和 `max_completion_tokens`，支持「关闭 / 自动 / 开启」思考模式。地址可填控制台给出的完整 `/chat/completions` 端点。运行中每条消息使用发送时选定的模型。换模型后依然可以追问，其他模型的历史轮次只传用户消息和最终回答。[星火 MaaS Chat API](https://maas.xfyun.cn/doc/guide/3%E3%80%81API%20%E6%8E%A5%E5%8F%A3/3.1%20%E6%98%9F%E7%81%AB%E6%A8%A1%E5%9E%8B%20API/3.1.1%20Chat)

供应商密钥填在被 Git 忽略的 `.dev.vars` 或 Pages Functions 的秘密变量中。

工作台使用 DeepSeek 和讯飞星火时会自动接收流式正文。调用检查器在模型结束后显示拼合后的响应，包括推理内容和工具参数。

## API 冒烟测试

运行 `npm.cmd run smoke:probe -- --experiences --multi` 验收当前人物卡流程：工具列表、分批提交、无效来源隔离、超过 1,600 字的来源保留、详情与调用轨迹保存、读取大纲与完整详情、增删改、两家模型切换、进程重启恢复、账号隔离和空结果。先构建，再加 `--serve` 可保留模拟卡片工作台；模型和搜索均为本地模拟，不消耗真实额度。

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
| `/api/probe` | `POST {"message":"…","conversationId":"…","modelId":"spark","reasoningLevel":"…"}`。新人物卡研究传 `mode:"experiences"` 并省略 `conversationId`。返回 NDJSON 调用事件流，卡片集合通过 `experiences.update` 推送。兼容 `mode:"simulation"` 的旧预演；省略 mode 创建旧导图研究。旧导图沿节点追问时可传 `nodeId`。 |
| `/api/probe` | 以 `run.waiting` 暂停时，提交 `POST {"conversationId":"…","questionId":"…","answers":{"问题 ID":"回答"}}` 继续当前轮次。可只提供已知答案，空对象表示跳过全部，缺失答案规范为 `null`。多选答案使用字符串数组。含自定义回答时使用 `{"choices":[],"custom":"自己的回答"}`，多选可同时提供勾选项。待答期间直接提交 `{"conversationId":"…","message":"补充消息"}` 也会继续原轮次，或在答案请求中同时提供 `message`。 |
| `/api/probe` | `DELETE {"conversationId":"…","runId":"…"}` 停止 `run.start` 对应的请求。结束后会收到 `run.stopped`。 |
| `/api/probe/expand` | `POST {"conversationId":"…","nodeId":"…","choiceId":"…"}` 展开选择。对已展开节点传 `action:"search"` 重试失败的知乎搜索。返回 NDJSON。 |
| `/api/probe/compare` | `POST {"conversationId":"…","nodeId":"…","experienceId":"…"}` 对比该节点下的一条知乎经历。 |
| `/api/conversations` | `GET` 返回当前账号的历史清单和版本号，`GET ?id=…` 返回可回放的详情和对话版本号，`PATCH {"id":"…","title":"…"}` 重命名，`DELETE {"id":"…"}` 可删除运行中或初始化中的对话，重复删除安全。提交确认前也可使用创建请求的 `operationId` 取消该对话的创建。 |

发送请求体时使用 JSON。研究历史、对话、LLM 和搜索都要求登录 Cookie。主对话、展开和对比的 POST 可传 `operationId` 以防同一操作重复执行。启动新对话时，该 ID 也是会话 ID。浏览器的带账号请求还会发送 `X-PathLab-Account`，账号须与 Cookie 一致。

主流程的 `model.start` 事件包含实际发送给模型的请求正文 `input` 和可选的 `contextBytes`。后者记录 `system`、`history`、`user`、`workbench`、`exchange` 和 `tools` 各段的 JSON 字节数。两者随调用事件一同归档。

人物卡模式返回 `experiences.update`，其 `experiences` 为 `{query,revision,items}`。每项含稳定 `id`、`title`、新名片的 `nickname` / `personLabel` / `gender` / `tags`、`identity`、`summary`、`relevance`、`sections` 和服务端绑定的 `source:{ref,title,author,url,excerpt}`。旧数据可能缺少这些名片字段。`GET /api/conversations?id=…` 的详情同样包含 `experiences`，用于历史与离线恢复。集合更新独立保存在状态中，不重复归档到调用事件；模型和工具的实际输入输出全部归档。继续同一研究只传 `conversationId` 与消息，无需重传 mode。

## 部署给评委

1. 创建 Pages 项目和两份 D1 数据库。在 `wrangler.toml` 填写生产环境的数据库 ID，并用 `[[env.preview.d1_databases]]` 将预览数据库分别绑定为 `DB`。两套环境各自配置 `SESSION_SECRET` 和供应商凭证。
2. 用 `npm.cmd exec -- wrangler d1 migrations apply DB --remote --env preview` 初始化预览库，用 `npm.cmd run account -- create "预览账号" --remote --preview` 发放预览 key。
3. 用 `npm.cmd run build` 生成 `out`，从仓库根目录运行 `npm.cmd exec -- wrangler pages deploy out --project-name pathlab --branch local-first-preview`。在目标用户网络验证页面、登录和长流式请求，再为正式环境执行迁移并部署。静态页面和 API 使用同一个 HTTPS Pages 域名。
4. 用 `npm.cmd run account -- create "评委名称" --remote` 发放正式 key。用 `rotate <账号 ID>` 轮换，用 `disable <账号 ID>` 停用，环境参数与创建命令一致。旧共享访问码和内存历史在切换时退役。

登录会话有效期为 8 小时。D1 历史使用稳定账号 ID，换 key 或重新登录后仍可访问。搜索缓存和限流属于 Pages 实例的临时状态。Cloudflare 免费额度和供应商用量分别计算。 [Pages Functions 额度](https://developers.cloudflare.com/pages/functions/pricing/) · [D1 限额](https://developers.cloudflare.com/d1/platform/limits/)
