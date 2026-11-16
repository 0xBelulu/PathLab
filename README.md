# PathLab｜路径实验室

## Try a few paths before choosing one.

在做决定之前，先体验几种可能的走法。

Next.js 全栈项目。用评委访问码登录后，输入正在犹豫的决定，或者选「去外地工作，还是留在爱的人身边」作为起点。主 Agent 问清关键条件并提出三个行动。点圆点展开下一幕，可以同时试多个走法。知乎搜索随展开进行，点开一条相似经历就能看到它能怎么参考。供应商凭证由 Node.js 后端读取。

## 本地启动

使用 Node.js 22 或更高版本。在项目根目录用 PowerShell 执行：

```powershell
npm.cmd ci
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local }
notepad .env.local
```

| 变量 | 填写内容 |
| --- | --- |
| `DEMO_ACCESS_CODE` | 你发给评委的访问码，12–128 个字符。可以用下面的命令生成。 |
| `SESSION_SECRET` | 用于签发登录会话的随机密钥，至少 32 个字符。 |
| `LLM_DEEPSEEK_API_KEY` | DeepSeek API Key 原文。 |
| `LLM_SPARK_API_KEY` | 讯飞星火 MaaS API Key 原文。 |
| `ZHIHU_ACCESS_SECRET` | 在知乎开放平台个人中心申请的 Access Secret，填写凭证原文。后端会补齐 Bearer 前缀并生成秒级时间戳。 |

[知乎开放平台个人中心](https://developer.zhihu.com/profile) · [知乎开放平台文档](https://developer.zhihu.com/docs) · [OpenAI Chat Completions 参考](https://developers.openai.com/api/reference/resources/chat)

运行两次下面的命令，分别生成访问码和会话密钥：

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

保存后执行：

```powershell
npm.cmd run dev -- --hostname 127.0.0.1
```

打开 [本地工作台](http://127.0.0.1:3000)，用 `DEMO_ACCESS_CODE` 登录。主对话实时显示调用状态，可展开思考和搜索摘要。右上角「Agent 状态」在同一个侧栏位打开主对话 Agent 的上下文和调用轨迹。默认跟随最新请求，可选历史轮次或点开单次请求，查看并复制完整的请求正文、模型响应和工具结果。选择支持 Chat Completions 工具调用的模型。改动环境变量后重启服务。Next.js 会展开 `.env.local` 中的美元符号，值中有字面 `$` 时在文件里写作 `\$`。

预演沿着画布逐步展开。鼠标悬停或键盘聚焦圆点可以查看行动和预告。点击已展开的选择可以跳到那一幕。每次展开只请求一次分支模型，并查找相关知乎经历。对比从实际搜索返回的摘录出发。发送主对话消息时，后端会附上开局状态、全局笔记和路径大纲。可以在消息里提到具体场景，主 Agent 可用 `read_path` 查看详情。

旧版研究记录仍使用原来的研究工作台。Agent 用 `read_canvas` 分页查看带 ID 的大纲或带行号的节点正文。用 `edit_canvas` 一次提交正文的按行替换、插入、删除和节点、连线改动。可用的改动会先写入，跳过的内容会在调用详情里显示。按行修改使用同一版正文的行号。同枝也可连线。用户要求整体重做时可用 `rewrite_canvas`。无法匹配检索结果的引用会略过。点击节点打开详情，点击「沿这条继续」以该节点为焦点发起新一轮研究。遇到影响方向的选择时，`ask_user_questions` 会在相应节点旁暂停，选择题也可以填写自定义回答，提交后延续原工具调用。

在画布空白处拖拽可平移，鼠标滚轮缩放时以指针位置为中心，触屏可用双指缩放。点「适应画布」显示整张图。用键盘聚焦画布后，可用方向键平移、`+` / `-` 缩放、`0` 适应画布。运行 `npm run test:canvas` 可检查视口计算。

「研究历史」可以打开、重命名或删除当前登录会话的研究。刷新后可恢复导图、对话、调用轨迹和待答问题。历史在当前服务进程内保留，服务重启或重新登录后无法访问原会话。主 Agent 按顺序追加预演对话历史。旧版研究继续使用最近四轮和当前导图。

「Agent 状态」从每次实际请求计算上下文构成。色条按各条消息对象和工具定义数组的 UTF-8 JSON 字节计算，用户原文与本轮工作台状态按服务端拼接的位置拆分统计。供应商报告的输入 token 总数和缓存命中另行显示。分支、对比和独立的知乎搜索在画布中跟踪进度。

浏览器会记住上次选择的模型和各模型的具体思考档位。已有研究会恢复此前保存的档位或尚未发送的改动。旧记录若只有模型的缺省设置，会显示该模型在 PathLab 中配置的档位。提交提问答案时会延续原轮次。

研究运行时，发送键会变成「停止本轮」。停止后可以继续发送消息。已输出的对话和已提交的导图修改保留。下一轮模型读取已完成的对话历史和画布当前状态。

### 多模型配置

[.env.example](.env.example) 已预填 DeepSeek 和讯飞星火，默认选讯飞。`LLM_MODELS` 列出模型别名，`LLM_DEFAULT_MODEL` 可选，省略时默认选第一项。每个别名对应 `LLM_别名大写_` 前缀，必须填写 `API_KEY` 和 `MODEL`，也可填写 `NAME`、`PROFILE`、`BASE_URL`、`TOKEN_LIMIT_FIELD` 和 `REASONING_LEVELS`。留空 `LLM_MODELS` 时，可继续使用单模型配置 `LLM_API_KEY`、`LLM_MODEL` 和其他对应的 `LLM_*` 字段。

讯飞 `spark` profile 使用 Bearer API Key 和 `max_completion_tokens`，支持「关闭 / 自动 / 开启」思考模式。地址可填控制台给出的完整 `/chat/completions` 端点。运行中每条消息使用发送时选定的模型。换模型后依然可以追问，其他模型的历史轮次只传用户消息和最终回答。[星火 MaaS Chat API](https://maas.xfyun.cn/doc/guide/3%E3%80%81API%20%E6%8E%A5%E5%8F%A3/3.1%20%E6%98%9F%E7%81%AB%E6%A8%A1%E5%9E%8B%20API/3.1.1%20Chat)

真实密钥只填入 `.env.local` 或线上平台的服务端环境变量。`.env.local` 已加入 Git 忽略规则。

工作台使用 DeepSeek 和讯飞星火时会自动接收流式正文。调用检查器在模型结束后显示拼合后的响应，包括推理内容和工具参数。

## API 冒烟测试

运行 `npm.cmd run smoke:probe -- --simulation --multi`，用模拟模型和知乎搜索验收预演。测试会走通异地 offer 的开局提问、并行分叉、知乎超时重试和更新用户情况后的重新对比。

保持应用运行，在项目目录的另一个终端执行：

```powershell
npm.cmd run smoke
```

命令从本地环境读取 `DEMO_ACCESS_CODE`，登录后通过应用后端发送一次 LLM 请求、一次知乎站内搜索和一次全网搜索。两种搜索跳过应用缓存，因此会实际调用知乎。每项都报告 `PASS` 或 `FAIL`，空搜索结果也算连通。任一项失败时退出码为 1。

默认地址是 `http://127.0.0.1:3000`。端口不同时可以传入应用地址，例如 `npm.cmd run smoke -- http://127.0.0.1:3001`。

运行 `npm.cmd run smoke:probe` 可以使用模拟模型和搜索验证正常搜索、追问、超时，以及导图更新、跨枝关系、自定义回答和从节点继续研究。加 `-- --deepseek` 可验证各思考档位和跨轮推理上下文。加 `-- --multi` 可验证多模型选择、讯飞适配和跨模型追问。测试会把检查器的请求与响应逐项比对模拟端点的数据。加 `-- --serve` 可在验证完成后保留本地模拟工作台，终端会给出网址和临时访问码，按 Ctrl+C 退出。

## 后端入口

| 路径 | 调用方式 |
| --- | --- |
| `/api/session` | `POST {"code":"…"}` 登录。 `DELETE {}` 退出。 |
| `/api/llm` | `POST {"prompt":"…","modelId":"spark"}`，省略 `modelId` 使用默认模型。返回模型名和文本。 |
| `/api/llm` | 请求体加 `"stream":true` 可读取 NDJSON。将各行 `assistant.delta` 的 `text` 依次拼接，成功时以包含 `model` 的 `llm.end` 结束，模型请求失败时以包含 `error` 的 `llm.error` 结束。 |
| `/api/search` | `POST {"scope":"zhihu","query":"…","count":5}`，`scope` 可填 `zhihu` 或 `web`。站内最多 10 条，全网最多 20 条，默认 5 条。 |
| `/api/probe` | `POST {"message":"…","conversationId":"…","modelId":"spark","reasoningLevel":"…","nodeId":"…"}`。新预演传 `mode:"simulation"` 并省略 `conversationId`。沿现有节点追问时提供 `nodeId`。返回 NDJSON 调用事件流，导图通过 `canvas.update` 推送。 |
| `/api/probe` | 以 `run.waiting` 暂停时，提交 `POST {"conversationId":"…","questionId":"…","answers":{"问题 ID":"回答"}}` 继续当前轮次。多选答案使用字符串数组。含自定义回答时使用 `{"choices":[],"custom":"自己的回答"}`，多选可同时提供勾选项。 |
| `/api/probe` | `DELETE {"conversationId":"…","runId":"…"}` 停止 `run.start` 对应的请求。结束后会收到 `run.stopped`。 |
| `/api/probe/expand` | `POST {"conversationId":"…","nodeId":"…","choiceId":"…"}` 展开选择。对已展开节点传 `action:"search"` 重试失败的知乎搜索。返回 NDJSON。 |
| `/api/probe/compare` | `POST {"conversationId":"…","nodeId":"…","experienceId":"…"}` 对比该节点下的一条知乎经历。 |
| `/api/conversations` | `GET` 列出历史，`GET ?id=…` 返回详情，`PATCH {"id":"…","title":"…"}` 重命名，`DELETE {"id":"…"}` 删除。 |

发送请求体时使用 JSON。研究历史、对话、LLM 和搜索都要求登录 Cookie。

主流程的 `model.start` 事件包含实际发送给模型的请求正文 `input` 和可选的 `contextBytes`。后者记录 `system`、`history`、`user`、`workbench`、`exchange` 和 `tools` 各段的 JSON 字节数。两者随调用事件一同归档。

## 部署给评委

使用支持 Next.js 的 Node.js 运行环境，配置同名的服务端环境变量，运行 `npm ci`、`npm run build`、`npm start`，通过 HTTPS 提供访问，生产会话 Cookie 启用了 `Secure`。把线上 URL 和 `DEMO_ACCESS_CODE` 提供给评委即可。

默认采用共享访问码和 8 小时会话。限流和 5 分钟搜索缓存存于单个 Node.js 进程，重启会清空，多实例各自计数。知乎用量由凭证所属账号承担。赛事 FAQ 提及 AiWorks 支持部分 Node 全栈项目，该项目尚未在 AiWorks 上部署验证。[赛事官方 FAQ](https://hackathon-s3.event.zhihu.com/#faq)
