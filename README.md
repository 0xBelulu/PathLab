# PathLab｜路径实验室

## An open-ended laboratory for exploring life.

从一个念头开始，换个角度想想，看看别人的经历，或试试另一种可能。

PathLab 由 Next.js 静态前端、Cloudflare Pages Functions 和 D1 组成。用用户名和密码登录后，可以写下实际的困惑、一个好奇的问题，或从示例开始。Agent 根据主题写 Thought、整理可追溯的真实经历、提出关键问题，或组合一个可以亲手试的实验。画布随历史恢复，用户可以在侧栏继续探索。

公开首页 `/` 展示 PathLab 的探索流程和示意内容。点击「进入 PathLab」前往 `/app`，可登录、申请访问或打开已有会话的工作台。旧的 `/?conversation=…` 探索链接会转到 `/app` 并保留探索记录参数。

首次使用、没有探索记录时，「开始」页右下角会浮出一条轻量的导览卡片（「花 1 分钟，带你走一遍？」）。同意开始后，悬浮卡片会按步骤停留在各页面不遮挡主操作的角落（可拖动位置或收起），并用柔和光晕高亮下一步可点击的按钮与便签：第 1 步在信纸里填入一条例题，提示按需调节「思考强度」并发送问题；第 2 步在探索画布旁随 Agent 进度陪伴等待，结果铺开后先鼓励阅读或互动，点「好的」翻页后再引导前往「地图」；第 3 步来到地图左下角并高亮这次留下的探索便签，点开便签或点击「完成引导」即可在地图页收尾。选「不用了」或完成引导后，当前浏览器会按账号记住选择。「更多 → 新手教程」可随时从第 1 步重新打开。

每次回到「开始」页时，写问题的信纸会从打开的信封中轻轻上移。点击或聚焦输入区可以立即开始写，信纸会微微抬起，移开焦点后落回原位。顶部「开始 / 地图」切换时，浅绿胶囊会滑到当前板块，地图以简单淡入出现；载入时纸面上先画出测绘路线、地点依次亮起，打开画布的短提示则用行进的小圆点表示进度。开启系统的减少动态效果设置时，焦点通过边框和阴影提示，板块切换与载入画面都直接呈现最终状态。

参赛版使用知乎黑客松提供的刘看山动图，以及参考官方三视图制作的动作。刘看山站在「开始」页信纸的左上沿，进页和鼠标靠近时都会打一次招呼，随后回到待机。探索进行时，画布的进度提示旁接连播放多轮「电脑」动画，约一分钟后穿插一次短盹，醒来接着工作。两种动作在站姿衔接。开启减少动态效果或暂停任务回放时，角色以静态帧呈现。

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
| `DAILY_MODEL_BUDGET_CNY` | 可选。同一环境的 DeepSeek Flash 每日共享预算，单位为人民币元，默认 `3`。此配置只在服务端使用。 |
| `LLM_SPARK_API_KEY` | 讯飞星火 MaaS API Key。X2.6 暂停启用，已有密钥可保留。 |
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

打开本地工作台并用命令输出的用户名和密码登录。「探索对话」实时显示模型思考、搜索摘要和画布改动回执。人物卡片、提问和实验的生成进度显示在本轮已输出的正文下面。本轮正常完成并有最终正文时，工作过程自动收起，最终正文和画布提问仍直接显示。点击「已工作…」可重新查看过程。拖动右侧栏的左边缘可调整宽度，聚焦分隔线后也可用左右方向键调整。浏览器会记住上次调整的宽度，窄窗口会按可用空间限制显示宽度。完整输入输出及复制功能在右侧栏顶部切换的「Agent 状态」中（也可点击输入框下方的费用与上下文摘要进入），可以切换历史轮次和请求。改动配置后重启 Wrangler，改动前端后重新构建。[本地首页](http://127.0.0.1:8788) · [本地工作台](http://127.0.0.1:8788/app)

### 访问申请与管理后台

队友在 `/app` 点击「申请访问」，填写队内称呼、用户名和密码，提交后可以在群里提醒管理员。用户名使用 3–32 位英文字母、数字、短横线或下划线，以字母或数字开头，登录时忽略大小写。密码须有 8–128 个字符，常见弱密码和与用户名相同的密码会被拒绝。审批结果会在申请人输入正确凭证时显示。只有已开通的账号能获得登录会话。

同一用户名连续输错 5 次后需等 1 分钟。冷却结束后每输错一次，等待时间依次升到 2、4、8、15 分钟，单次最多 15 分钟。冷却期间的请求不会延长等待，登录成功或 24 小时没有新的失败后重新计数。服务端同时保留按 IP 的登录限流。

后台入口为 `/admin`。在本机生成密钥，填入 `.dev.vars` 的 `ADMIN_ACCESS_KEY` 后重启 Wrangler。在线上将同名配置保存为 Pages Function Secret。后台用这一串密钥登录，签发独立会话，退出后台只清除后台 Cookie。

```powershell
npm.cmd run --silent admin:key
```

持有密钥的人都可以通过、拒绝或停用账号，也可以删除已停用的账号，并查看用量。删除会一并清除该账号的对话和用量记录，无法恢复。新审核记录显示为「后台密钥」。更换 `ADMIN_ACCESS_KEY` 并应用到部署后，原后台会话失效。评委账号和密码重置通过本地命令完成，命令生成随机密码。

```powershell
npm.cmd run account -- create judge-01 "评委一"
npm.cmd run account -- reset judge-01
```

「用量统计」按北京时间显示今天、近 7 天或近 30 天的数据。活跃会话是所选日期内有新提问的去重会话数，提问按提交操作计数，模型调用按上游请求计数。后台从初始化统计的迁移开始记录，删除或重放会话不会修改已记录的用量。输入、输出 Token 来自供应商响应，人民币费用按调用发生时适用的 DeepSeek Flash 价格估算。缺少用量或适用价格时标记为「未计价」。后台汇总只包含账号和用量字段。

### 公开版每日共享额度

现有账号与新开通账号共用同一环境的每日额度，北京时间 00:00 恢复。工作台右上角账号胶囊显示剩余百分比，点开可查看当前账号、恢复时间或退出登录。额度用完后暂停需要 DeepSeek Flash 的新探索、追问、画布提交、恢复和直调模型请求。历史、画布和录制仍可查看，途中暂停的轮次可在额度恢复后继续。

每次 DeepSeek Flash 上游请求先原子预留最多 ¥0.10，完成后沿用现有的 Token 估价结算到请求发起当天。缺少可计价用量时保留预留额。若已发出的请求结算额高于预留额，日总额可能超过预算，后续请求将被拦截。迁移会纳入当天已有的已计价用量，删除账号或对话不会退回公共额度。额度只计 DeepSeek Flash 的模型请求。

## 类别卡与人物经历

新探索由一个 Agent 完成，使用 `search_zhihu`、`read_experiences`、`edit_experiences` 和 `offer_continuation`。经历模式每轮最多 20 个模型步骤，第 20 个只收尾。恢复时重试未完成的模型步骤会按实际调用记录用量。单次调用采用模型供应商的默认生成预算。供应商返回长度截断时，本轮结束并保留已写入画布的内容和已输出的正文，用户可以从侧栏发出追问。

画布状态以只追加的检查点进入模型上下文：新一轮在版本或标题变化时把一份紧凑索引并入用户消息，工具批次改变画布后再追加独立检查点，同一版本不重复注入。索引包含标题、类别、人物、问题、实验、Thought 和阅读顺序，不带摘要、标签和来源正文；详情仍由 `read_experiences` 读取。检查点随轮次归档且不改写，同模型的旧检查点保留在原位，便于供应商复用请求前缀的提示缓存。

Agent 的正文显示在「探索对话」，通过工具写好的卡片在画布上可直接阅读。写好卡片后，最终回复先接住用户这轮明确说过的一件事。有必要时用一句话说明如何勾选并提交，或在对话里继续聊。需要说两件事时分成两小段。卡片内容留在画布，用户明确要求看细节、分析、总结或比较时按问题展开。Thought 的勾选表示想继续看的方向，用户的立场以明确表达为准。

Agent 按用户的意图选择探索方式。开放性话题可以先写一张 Thought 观点专栏，由用户决定往哪里聊。亲历能提供新视角时可以检索。画布问题用来核实会改变方向的事实、限制或偏好，实验用来亲手试一种设定。展开分支、勾选和试调参数留在本地，侧栏消息和明确提交的内容才进入 Agent 上下文。

Agent 第一次写画布时一并生成简短的探索标题，画布抬头、地图上的地点和「管理记录」列表使用同一个名字。标题生成前，地图用原始问题标记地点，画布和记录列表显示「新探索」。在地图地点详情里点「重命名」后，地点卡片就地变成输入框，详情保持展开且按钮变为「完成」；点「完成」保存，点其他地方取消。「管理记录」也能重命名。地点标签和画布抬头会同步更新。

发送后，首批内容出现前，画布用三张浅色预览卡介绍可能出现的念头、经历、实验、问题和继续邀请。卡上的图标与文字随轻脉冲明暗变化，文案每三秒淡换一张，上方显示当前进度，刘看山在横线右端随探索进度出现。任务回放暂停时停止动画，开启减少动态效果时静态列出五种内容。第一张卡片出现后，横线和预览收起，刘看山以原尺寸移到卡片上方的状态行右端，继续当前的动作。已有卡片的探索继续运行时直接用这个位置。本轮正常完成并留有卡片时，刘看山合上电脑，坐在首排卡片的右上沿，平时偶尔招手，鼠标停在它身上时会更频繁。经历模式的思考详情默认收起，可在对话中展开。窄屏首次发送后先显示画布，点「探索对话」即可查看消息和过程。

选择查找亲历时，一次模型调用可以发起多条并行搜索，每条最多取 8 条。DeepSeek 的流式调用在连续 60 秒没有模型输出时中止，思考、正文或工具参数继续到达时重新计时。主 Agent 可以持续运行到本轮结束。Agent 先阅读一批候选亲历，再从实际材料中选出明显不同的类别。首屏以 3–5 类为目标，材料少时少展示。每类有 1–3 位当事人，优先保留有补充细节或不同后续的人；每段经历只出现在一个类别。

经历类别直接作为明信片排在探索画布里。每张是一句日常话、人数和本组人物的线描小头像，例如「去了外地，但每周见面」。卡片底部的入口随人数显示「Ta走过的路」或「Ta们走过的路」。鼠标悬停或键盘聚焦类别卡时，卡片轻抬、底部箭头微移，头像区原位显示最多两条人物线索；触屏按住类别卡也会先显示线索，松开后的点按进入分类页。选择类别会在工作台主区进入独立的分类页，陈列该类的人物明信片。

人物卡面显示线描头像、阅读昵称、处境说明和事实标签；鼠标悬停或键盘聚焦时可读短摘要，触屏按住卡片也会先显示摘要。选择人物后阅读保存的完整经历和知乎出处。逐级返回时恢复各页的位置和焦点。阅读昵称是代称，原网名在详情页署名。头像是预先准备的虚拟线描素材，按来源和可选的性别标记匹配，未知时使用中性头像。浏览直接读取已保存的数据。

流式写卡时，类别标题先出现在画布上，类别卡保持显示。已写出昵称并有检索来源的人物以纸片形式悬停在类别卡上方，写完整份人物草稿后从上沿滑入，留下头像。同一类别内，上一张收好后，下一张隔一小拍再浮现。类别校验并保存后即可打开，问答、实验和阅读顺序随保存结果更新。任务回放重现同样的过程。旧录制如果保留了写卡进度和完整工具参数，也能还原入袋时刻。

打开探索记录时先显示已保存的结果。有录制的探索可从画布右上角进入「任务回放」，按顺序查看消息、已提交的问答和实验分享、Agent 响应、画布状态更新及主动停止。每轮按原节奏播放，轮次之间最多等待 600 毫秒。展开时拖动标题，收起时拖动回放按钮，均可移动控件，松手后贴着右缘（约 160px 内）停靠的随侧栏开合移动，其余位置固定不动。拖动进度条并松开即可跳转。收起控件会保留播放状态，退出后返回保存的结果。首次联网读取后，可在同一浏览器离线回放。

`read_experiences({})` 返回探索标题 `title`（未命名时为 `null`）、类别列表、人物大纲、问答、Thought 标题及已提交的回应、实验标题、继续邀请、已保存的阅读顺序 `order` 和画布版本。人物大纲只保留定位与复用所需的字段（ID、类别、title、nickname、personLabel、tags、summary、来源引用），`identity` 与 `gender` 属于详情内容，按需读取。传 `ids` 可读取指定卡片的完整内容及人物来源，来源摘录返回约 200 字节选，全文保留在检索结果与服务端存储中；未命中项通过 `missing` 返回。运行时的画布索引只在版本或标题变化时进入上下文：新一轮并入用户消息，工具批次改变画布后追加独立检查点；检查点随轮次归档且不改写。

`edit_experiences` 支持一起提交多种改动。

- `title` 为整条探索命名，填写一行不超过 20 字的短标题。Agent 只为未命名的探索设置标题。
- `groups` 按类别提交人物。例如 `{"groups":[{"title":"去了外地，但每周见面","people":[人物对象]}]}`。新类别至少有一张成功写入的人物卡才会保存。对已有类别传 `id`，并按需传 `title` 改名、传 `people` 补人；同名提交复用已有类别。
- 新人物对象包含 `sourceRef`、`title`、`nickname`、`personLabel`、`tags`、`summary`、`relevance` 和非空的 `sections:[{heading,text}]`。可选字段有 `gender` 和 `identity`。标签最多三个，未知性别归一为 `unknown`。同一篇材料明确写了多位当事人时，额外的人可以用同一 `sourceRef` 和不同的 `personRef` 分别保存。`personRef` 是最多 80 字的来源内标记，同一类别重试沿用原标记（或继续省略）会保留原人物 ID。
- `update` 按人物 `id` 局部修改。给出目标类别的 `groupId` 可以移动人物，每类最多三人。
- `questions` 放置问题。新建时填写 `question`，无选项默认文字题，提供 `options` 默认单选，多选填写 `type:"multiple_choice"`。选择题需有 2–6 个不同的选项。修改未答的问题时传原 `id` 和要改的字段。省略 `type` 和 `options` 会沿用原有选择题的类型和选项，改成文字题时传 `type:"text"`。
- `thoughts` 放置观点专栏。新建时填写 `title` 和 `intro`，可选 `branches`。分支含卡内唯一的 `id` 和 `label`。`question` 和 `children` 各自可选，第三层叶子也能只写追问，例如 `{"id":"time","label":"留一点时间","question":"你愿意先从哪一天开始？"}`。每层同级分支最多三个，总共最多三层。没有子选项时可省略 `children` 或传 `[]`。分支校验提示会定位到零起算的字段路径，例如 `thoughts[0].branches[1].children[0].id`。修改未提交的 Thought 时传正式 `id` 和要改的字段，传 `branches:[]` 清空分支。新建时可用 `ref` 参与编排。
- `experiments` 添加或修改实验。新建时省略 `id`，修改时传原 `id` 和变化的字段。传入新的 `inputs` 或 `outputs` 会替换对应列表。
- `layout` 按顺序放置指定的卡片和分段。可以与新内容在同一次调用里提交。
- `remove` 接受人物、类别、未答问题、未提交的 Thought、实验或分段的 ID。删除类别会一并删除其中的人物，移走或删除最后一人后也会自动移除空类别。删除分段会接起前后的卡片。

可用 `writeMode` 控制一次调用的写入方式。省略时等同于 `"partial"`，有效项会保存，无效项逐项跳过。`"preview"` 使用同一套写入逻辑试运行，返回 `outcome: "preview"`、整体 `valid`、逐项 `checks` 和必要的 `warnings`，画布和探索标题均无改动。`"atomic"` 有任何 `warnings` 时整批未写入，返回 `outcome: "rejected"` 和相同格式的检查结果。检查项状态为 `valid` 或 `skipped`，正式写入后才会返回可复用的卡片 ID。例如标题和 Thought 需要一起生效时，可以在一次调用中传 `{"writeMode":"atomic","title":"给热爱留空间","thoughts":[{"title":"热爱放在哪里？","intro":"喜欢的事也可以留在日常。"}]}`。

实际写入的 `changes` 记录操作、名称、成功或跳过状态、变更字段或失败原因。类别、问题、Thought、实验、分段与编排记录分别带 `kind:"group"`、`"question"`、`"thought"`、`"experiment"`、`"section"` 与 `"layout"`。来源必须来自实际知乎检索，作者、链接和摘录由服务端绑定。知乎返回的 `ContentText` 完整保留，可能是原文的一部分。画布内容、来源和调用轨迹随 D1 历史及本机缓存恢复。

如果新问题或实验误把本次编排的简称填进 `id`，服务端可将未匹配到已有卡片的非 UUID 简称当作 `ref`，前提是 `ref` 省略或与简称一致。回执返回新分配的正式 ID。

## 画布问题、Thought、实验与继续邀请

问答、Thought、实验和继续邀请都可以暂存到对话输入框上方的「本次发送」。每项预览显示实际会发送的内容。可以逐项移除，或在原卡编辑后点击「更新暂存」。暂存保留在当前对话页面中。点击对话的发送按钮后，所有暂存内容和输入框中的补充消息（选填）一起开启一轮对话。

「整理画布」成功写入的提问会出现在本轮回复末尾。收起时只显示问题，展开后可以选选项或填写自己的回答。对话与画布上的同一道题共用一份草稿，支持 `text`、`single_choice` 和 `multiple_choice`。「暂存回答」保存题目和当前答案的预览。已提交的问答显示为只读。

Thought 用短标题点题，引子默认只用一句短话，从用户明确说过的处境出发，给出一个值得想的假设、观察或问题。有不同方向值得继续时，可以附上分支。勾选方向后会显示该方向的追问或子选项，也可以在任一层停下或只写文字。「暂存想法」预览选中的完整路径和补写的文字。发送后，这些内容以只读形式留在原卡上，可以在侧栏补充新的看法。

实验围绕一个适合试调的实际取舍，采用少量输入，每个输出回答一个不同的问题。例如调午休时长和往返时间，看看还剩多久能待在图书馆。新增实验要有 `title`、`inputs` 和 `outputs`，可提供 `description` 说明玩法和数字假设。

- 每个输入含 `id`、`label`、`kind`、`initial`。滑块另含 `min`、`max`，可选 `step` 和 `unit`。省略 `step` 或传 `step:"any"` 时连续滑动。若指定步长无法从下限走到上限或范围内的初值，服务端保留原范围和初值，改用连续滑动。选择另含 `options:[{label,value}]`。
- 每个输出含 `id`、`label`、`operation`、`values`，可选 `unit`、`meterMax` 和按阈值显示的 `feedback:[{atLeast,text}]`。参数可以是数字常量、输入 ID 或排列在前的输出 ID。白名单计算支持 `sum`、`difference`、`product`、`ratio`、`min` 和 `max`。

服务端校验配置。前端本地实时计算输出，数值跟随控件更新，有量程的结果条平滑过渡。「暂存结果」预览当时的参数和输出。继续试调时，点击「更新暂存」可替换预览中的这一项。发送时服务端根据暂存参数复算结果，实验仍可继续试调和再次暂存。

`offer_continuation({request})` 在画布末尾追加一张继续卡。Agent 从用户明确表达过的兴趣里挑一个具体、可执行的下一步。`request`（最多 500 字）是接受时发送的请求。需要更短的卡面文案时，可另填含义相同的 `invitation`（最多 160 字）。每轮最多新增一张。尚未回应的卡跨轮保留，可以点击「暂存邀请」预览接受时发送的请求，也可以在卡内写自己的想法后点「暂存想法」。清单为空时，从侧栏发送简短确认仍会接受最近创建且尚未回应的邀请。自定义内容作为用户消息，邀请随上下文传给 Agent。已提交的卡显示「已继续」和实际发送的内容。

上述内容在新一轮的用户消息处合并为一张只读卡，按暂存顺序显示每项内容，补充消息单独一段。原提问收为「已回答」。卡片随历史、离线缓存和任务回放恢复，缺少提交快照的旧消息仍显示文字气泡。

### 画布编排

画布内容按保存的阅读顺序从左到右、逐行排在同一个网格。宽屏最多三列，画布变窄时自动减列。Thought 自成一段，纸面通栏。空间足够时，引子与分支并排，窄屏则上下排。卡片高度随内容变化，展开时下方的行顺延。画布在 Thought 与相邻卡片之间补无标题分隔，已有的分段直接沿用，后续追加的经历卡从新段开始排。实验在自己的阅读位置通栏展示。继续卡在自己的阅读位置占一格，沿用所在分段。问题内容太长时，卡片正文可以纵向滚动，提交按钮留在底部。

省略 `layout` 时，已有卡片保持相对顺序，新卡追加在末尾。同一次调用默认依次追加类别、问题、实验和 Thought，每种内容保留请求中的顺序。需要跨类型安排先后时，用 `layout.place` 列出要放置的卡片。引用格式为 `question:<id>`、`path:<id>`、`experiment:<id>`、`thought:<id>` 和 `continuation:<id>`，同一次写入的新卡可以用其 `ref` 替代 ID。

例如 `{"layout":{"after":"path:category-id","place":["question:care",{"section":"试排一周的时间"},"experiment:week"]}}` 会在该类别后放置问题和实验，并在两者之间另起一段。省略 `after` 会把所列内容放到末尾，`after:null` 插到开头。用 `{"section":""}` 可以只放分隔线。分段需要在两张卡之间，删除卡片后产生的空段会自动收起。编排会跳过不存在或重复的卡片引用，继续放置能定位的卡片；`after` 的锚点无效时，保留默认顺序和已写入的内容。旧版 `rows` 也可转换成阅读顺序，其中 `paths` 代表尚未单独列出的类别。编排回执和画布大纲里的 `order` 使用正式卡片 ID，分段则保存为 `{id,section}`。

## 手记

探索时，顶栏「手记」打开浮在工作台上的小手记，画布和对话可继续使用。拖动标题栏移动窗口，拖右下角调整大小。聚焦相应把手后也可用方向键操作。本机按账号记住窗口的位置和大小。点「从画布选卡」后，可以连点类别、人物、Thought、问题、实验或继续邀请，把整张卡收进手记。点「完成」恢复阅读。窄屏选卡时小手记停靠在底部，卡片仍可滚动浏览。收卡时会有纸片飞入手记的反馈，开启系统减少动态效果后直接显示结果。

完整手记的左侧列出已保存的手记和每本的条目数，点名称在右侧打开，也可以新建、重命名或删除。删除需确认，会移除该本手记及其中所有条目；删除当前手记后会打开列表里仍存在的第一本。小手记保留新建与下拉切换。旧版收录的内容都在「随手记」，本机会按账号记住上次打开的手记。

在人物经历正文或已完成的 Agent 回复中选中文字，点选区旁的「摘到手记」即可原样保存到当前手记。同一内容可以收入多本手记，每本各自去重。卡片保留收录时的纸色、头像或卡面要点，摘录直接排成文字。新条目自动落在留白处。点中条目可以回到来源或移除，长摘录和卡片的完整摘要可在「查看全文」里阅读。原探索删除后，已同步的手记仍保留当时保存的内容。

小窗口和完整手记共用一张纸面。拖动空白处可平移，右下角可缩放或放全。卡片可以直接拖动和叠放。点一下摘录即可拖动工具条上的把手，正文仍可选中文字。点「编排」可按住摘录正文来拖动。拖动时，条目左上角吸附到纸面的点阵。方向键每次移动一格，按住 Shift 移动四格，拖动途中按 Esc 取消。新收录的内容也会对齐点阵，已保存的位置会在下一次移动时对齐。浏览器分别记住小窗和全页的视野。首次升级到纸面布局时，旧内容按新到旧先排成两列。

手记及其条目、卡面和摆放位置按账号保存在本机 IndexedDB 和云端 D1。离线时仍可管理手记、收录本机已有的内容和编排条目，联网后补发。打开手记、回到页面或同步连接恢复后会读取云端改动。手记属于私人账号数据，公开探索链接中没有手记条目。

## 历史与运行状态

登录后进入「开始」，从信纸写下问题。顶栏的「开始」和「地图」可随时切换。点「开始」会回到信纸首页，当前探索仍可从首页的「返回当前画布」或「查看当前进度」打开。点「地图」可回顾已保存的探索。每次探索在首条消息保存后获得一个地点。切到地图时，已记录的地点按探索先后一个个落到纸上，坐标点随纸签一起落下并荡开一圈涟漪。点击地点在附近展开详情，可查看原始问题的两行预览、最近更新时间、内容数量，以及按画布顺序排列的前两张已保存卡片标题。地点详情直接提供「打开画布」「分享探索」「重命名」「删除」四个操作。离线时可查看已缓存的详情。地图右上角的「管理记录」也可按最近更新时间浏览记录。

拖动空白处可平移整张画布，纸纹、色晕和等高线随之移动，在新露出的区域连续铺开。拖动地点卡片可调整位置，展开的详情随卡片一起移动。手动平移后的视图和已保存地点的位置会按账号记在当前浏览器里，刷新或再次打开地图时恢复。续聊、改名和删除不会挪动其他地点，新地点仍按探索先后落位。「回到起点」会把视图移回并记住初始位置。拖动画布、拖动地点和回到起点时都会轻缓地停下，开启系统的减少动态效果设置时直接到达目标位置。聚焦画布后可用方向键平移，聚焦卡片后可按住 Shift 再用方向键移动卡片。

空地图中央有一句出发提示。地图右侧的「下一站」从五个精选问题中显示最多两张卡片，刘看山拿着折叠地图站在栏底部，进页和鼠标靠近时会招手。窄屏时「下一站」排在地图上方，刘看山放在栏标题右侧。还有更多可选问题时，可以点「换一换」。鼠标悬停或键盘聚焦题卡时，右侧箭头轻移。点击题卡时，地图在下一个位置显示临时地点，并在旁边展开确认卡：坐标点先落下并荡开一圈涟漪，问题纸签随后展开，确认卡最后铺开，等待期间坐标点缓慢呼吸。换题时旧卡退场、新卡接上。点「开始探索」才会用当前浏览器的新探索模型发送该问题。点击地图页的空白处可收起地点详情或待确认的临时地点，确认卡退场、纸签收起、坐标点消失，已存档的地点仍留在地图上。问题存档后会从推荐中移除。如果确认时离线或发送条件未就绪，问题会留在信纸中，恢复后可手动发送。地图可从本机缓存打开，旧缓存需要联网同步一次才会显示已保存探索的位置。

探索记录按账号保存。浏览器先从 IndexedDB 读取本机历史，再后台同步 D1。旧版导图与预演时代的记录不再列出，直接打开会返回「已不再支持」。在线打开过的探索保存在本机，缓存好应用后离线重开也可查看。离线时可查看已缓存的对话，也可从「管理记录」删除。删除请求保存在本机，联网后同步到服务端。退出后需用同一账号重新登录才能打开本机历史。新设备登录同一账号可找回服务端历史。

窄屏打开已保存的探索时优先显示画布，运行中的探索仍会打开对话侧栏。在画布标题下或地图地点详情点击「分享探索」，先预览已保存的版本，再点「生成链接并复制」。任何拿到链接的人都能免登录打开 `/share?token=…`。新链接统一包含只读画布、探索对话和可展开的执行过程。过程显示已保存的思考、搜索结果、画布读取和编辑回执等可见内容。桌面并排显示画布与对话，窄屏可切换两个视图。访客可展开卡片和在当前页试调实验。快照不包含继续对话、任务回放、Agent 状态的原始请求或账号用量。读取快照不会调用模型。预览期间如果探索有更新，需重新预览后发布。

同一存档版本重复分享会复用探索快照链接。仅含画布的旧链接保留发布时的内容。同一探索可以生成一条包含对话和过程的新链接。在顶栏「更多 → 分享管理」可以按生成时间查看公开页、复制链接或撤销。撤销后链接失效，原探索从服务端删除时也会同时撤销所有链接。

同一对话一次执行一个 Agent 操作。人物卡写入、用户消息、顺序工具记录先保存到 D1，再通知浏览器；同一批并行知乎搜索在启动前合并落库一次，各条搜索完成后立即直推浏览器展示（不被慢搜索阻塞），整批结束后再合并落库一次；流式正文实时推送并在本步模型调用完成或异常收尾时持久化。主 Agent 每 15 秒检查运行锁并按需续期（每次 60 秒；刚完成保存时跳过冗余检查）。网页断线后，Cloudflare 的 `waitUntil()` 最多为断线后的执行保留 30 秒，服务端会在约 24 秒前主动保存断点并释放锁；若运行被强制中断，运行锁到期后也允许从保存的上下文继续。 [Workers 运行时限](https://developers.cloudflare.com/workers/platform/limits/#duration)

停止最近一轮或遇到可恢复的连接故障后，若服务端已有可用的检查点，对话会显示「继续」。点击后在原提问下继续，沿用原模型和思考档位。未完成的模型请求使用保存的同一份请求正文重新发起，半截思考、正文和工具参数只用于查看当时的调用。已提交的模型响应、工具结果和画布写入直接复用，完整回复已经保存时直接结束本轮。仍在运行的请求通过同步取回进度。旧记录可继续用普通追问。

主 Agent 的流式连接每 10 秒发出 NDJSON 保活空行。浏览器在断线、60 秒未收到提交确认或连接数据，或收到网关超时及非 API 格式的 5xx 响应时，核对已保存进度。同步期间先以轻量状态接口（`?status=1`）渐进轮询，仅在版本变化或结束时拉取完整详情，可恢复时自动续接一次。收到结束、停止或错误事件时立即结束读取。普通 API 请求限时 15 秒。本机缓存操作也有限时。同步遇到临时错误时会逐步延长重试间隔，连续失败六次后提供「重新同步进度」。问卷只在实际提交答案时显示「正在提交」，离线状态会明确显示。

地图地点预览只读取画布和轮次数，打开画布时再读取调用记录。流式断开或运行错误会自动把连接元数据（错误码、耗时、`CF-Ray`、D1 查询次数，不含对话正文）写入 D1，在 `/admin` 的「断连日志」中可查看最近记录；同时浏览器控制台的「PathLab 探索流中断」也会输出本地连接元数据便于实时排障。 [Pages 日志](https://developers.cloudflare.com/pages/functions/debugging-and-logging/)

发送按钮不可用时，输入框下方会说明连接、登录、模型配置或当前操作的具体原因。启动时读取本机账号后需确认服务端登录状态；临时校验失败最多自动尝试三次，也可点击「重新连接」。已确认的登录不会因为一次后台校验的临时错误而禁用发送，明确离线或登录失效时才关闭在线操作。重新连接保留当前草稿和对话，登录失效时提供重新登录入口。

可以在提交、运行和恢复进度期间新建、切换或删除对话。删除会先从本机视图移除，再同步服务端，迟到的请求和缓存结果会被忽略。服务端删除直接撤销运行中的写入权限，同时保留操作去重记录，确保尚未确认的创建请求和迟到的模型结果也无法恢复已删除对话。

输入框下方显示本对话累计估算模型费用和最近有完整用量的聊天请求的上下文占用，以 K 表示千 token。点开「Agent 状态」上方是对话的「用量汇总」，以及按消息列出输入、输出、缓存命中和费用的「消息用量明细」表格（包括文字消息和画布提交，工具调用产生的用量计入触发它的那条消息）。中间可以切换轮次，包括第 0 轮的初始提示词与工具定义，查看该轮最后一次模型请求的「上下文装配」：按 messages 顺序列出系统提示词、历史消息、用户原文、继续邀请、画布索引、工具调用与结果、模型回复和工具定义，并标出相对上一轮新增的段落；历史消息默认折叠，展开装配条目可核对原始消息。不再单独显示调用流水。累计命中率按报告缓存数据的请求计算。上下文占用用供应商返回的输入与输出 token 相加，Flash 窗口为 1,048,576 token。
服务端随 `model.finish` 归档 Flash 的估算费用 `cost`，其中 `units` 是人民币元的一亿分之一，`at` 是请求时间（Unix 毫秒），`period` 和 `rates` 记录使用的时段及人民币元／百万 token 单价。空闲价的命中输入、未命中输入和输出依次为 ¥0.02、¥1、¥4，高峰价依次为 ¥0.04、¥2、¥8。按北京时间周一至周五 09:00–12:00、14:00–18:00 计算高峰，周末和法定假期用空闲价。假期表已录入 2026、2027 年，未录入年份的潜在高峰请求会显示费用缺失。历史响应若保留 Flash 型号、时间和完整用量，可按适用费率回填。停止或供应商未返回完整用量时，对话显示部分统计。费用仅涵盖已估算的模型请求。 [DeepSeek 价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)

浏览器会记住上次选择的模型和各模型的具体思考档位。已有研究会恢复此前保存的档位或尚未发送的改动。旧记录若只有模型的缺省设置，会显示该模型在 PathLab 中配置的档位。

研究运行时，发送键会变成「停止本轮」。停止请求会中止模型执行并释放运行锁。可见片段已在发送前持久化，停止后可从历史恢复。超时、输出截断和主动停止的轮次都会保留已保存的用户原话、澄清答案、工具结果、错误和半截回复，下一轮主 Agent 会读取这些进度与当前画布。界面和模型上下文都会标记回复未完成。已完成的工具写入继续生效。正常结束的历史继续保留原模型的工具调用与推理结构。

### 多模型配置

[.env.example](.env.example) 只启用 DeepSeek，并将其设为默认模型。讯飞星火 X2.6 暂停启用，已有 `LLM_SPARK_*` 配置和密钥可以保留。已有环境可把 `LLM_MODELS` 和 `LLM_DEFAULT_MODEL` 都设为 `deepseek`。本地修改 `.dev.vars` 后重启 Wrangler，线上在 Pages 生产和预览环境分别更新变量。

`LLM_MODELS` 列出启用的模型别名，只有列出的模型可以选择和调用。`LLM_DEFAULT_MODEL` 可选，省略时默认选第一项。每个别名对应 `LLM_别名大写_` 前缀，必须填写 `API_KEY` 和 `MODEL`，也可填写 `NAME`、`PROFILE`、`BASE_URL`、`TOKEN_LIMIT_FIELD` 和 `REASONING_LEVELS`。留空 `LLM_MODELS` 时，可继续使用单模型配置 `LLM_API_KEY`、`LLM_MODEL` 和其他对应的 `LLM_*` 字段。

各模型独立校验。配置有误的别名会从可用列表略过，并在模型目录的 `warnings` 中说明，其他模型继续可用。默认模型不可用时，默认选择列表中的首个可用模型。显式请求配置有误的别名仍会返回其具体错误。

讯飞 `spark` profile 使用 Bearer API Key 和 `max_completion_tokens`，支持「关闭 / 自动 / 开启」思考模式。地址可填控制台给出的完整 `/chat/completions` 端点。运行中每条消息使用发送时选定的模型。换模型后依然可以追问，其他模型的历史轮次只传用户消息和最终回答。[星火 MaaS Chat API](https://maas.xfyun.cn/doc/guide/3%E3%80%81API%20%E6%8E%A5%E5%8F%A3/3.1%20%E6%98%9F%E7%81%AB%E6%A8%A1%E5%9E%8B%20API/3.1.1%20Chat)

供应商密钥填在被 Git 忽略的 `.dev.vars` 或 Pages Functions 的秘密变量中。

工作台实时接收 DeepSeek 的正文和思考。收到首段思考时自动展开，退出思考时自动收起，之后可以手动展开。思考、搜索和卡片工具回执使用同一套折叠布局，内容过长时在各自的面板内滚动。轮次过程使用相同的开合过渡。写人物卡片时显示正在生成的字段、已闭合的草稿数和参数字符数。实际卡片改动以工具回执为准。完整模型响应和工具参数可在 Agent 状态中查看。

## API 冒烟测试

运行 `npm.cmd run smoke:probe -- --multi` 验收当前人物卡流程：工具列表、分批提交、无效来源隔离、超过 1,600 字的来源全文保留、详情与调用轨迹保存、读取大纲与详情（来源返回节选）、增删改、两家模型切换、进程重启恢复、账号隔离和空结果。先构建，再加 `--serve` 可保留模拟卡片工作台；模型和搜索均为本地模拟，不消耗真实额度。

反复检查动画时，先构建，再加 `--serve` 可保留一个可直接播放的模拟探索工作台，每次启动使用独立的临时 D1，模型和知乎调用次数均为零。

### 本地调试首轮发送动画

在地址后加 `?debug=1` 打开调试模式。此时发送第一条消息只在前端播放一段固定的事件（搜索、工具回执、卡片和流式回复），不会请求 `/api/probe`、模型或知乎，也不会写入 D1，适合反复调发送后的转场。首轮发送使用统一的简单淡入淡出，不做缩放、模糊或跨屏位移；左下角可点「慢放 ×6」放慢转场，点「重播」回到首页再次发送。调试模式只模拟首轮，发送后的追问和画布提交会被禁用。

单元测试按四层组织，全部使用 Node 内置的 `node:test`，通过真实文件路径编译加载 TypeScript，覆盖率行号可回溯到源码：

- `npm.cmd run test:agent`：Agent 业务逻辑与 UI 行为（人物卡 CRUD、来源绑定、部分作答、坏搜索条目、草稿进度），连接韧性（超时、取消、离线删除队列、登录重连），以及模型档位与请求参数。
- `npm.cmd run test:server`（包含在 `test:agent` 中）：服务端纯函数——HTTP 请求校验与 CSRF、上游状态映射与超时、会话签名与 Cookie、限流窗口、模型档位与请求参数。
- `npm.cmd run test:routes`（包含在 `test:agent` 中）：路由层的鉴权、参数校验、成功/失败响应与 NDJSON 流式输出，外部服务通过依赖注入替换为测试替身。

`npm.cmd run test` 聚合以上全部单元测试。`npm.cmd run check` 依次执行 `typecheck` 与 `test`，是提交前的完整本地门禁；GitHub Actions（`.github/workflows/test.yml`）在 main 分支推送和所有 PR 上运行：`check` 任务额外执行一次真实的前端构建（`npm run build`），`smoke` 任务在 Ubuntu 和 Windows 双平台执行 `--multi` 冒烟。

`npm.cmd run test:smoke` 一次执行带 `--multi` 的完整本地冒烟，使用本地 Pages、临时 D1 和模拟供应商，不消耗真实额度。首次运行会把迁移后的空 D1 缓存在 `node_modules/.cache/pathlab-smoke-d1`（键包含迁移文件与 Wrangler 版本），之后重复运行跳过迁移；设置 `SMOKE_TIMING=1` 可打印各阶段耗时。

运行 `npm.cmd run coverage` 用 c8 收集上述单元测试的覆盖率：终端输出摘要，并在 `coverage/` 下生成 HTML 与 lcov 报告（该目录已被 Git 忽略）。c8 的包含范围与报告格式在 `package.json` 的 `c8` 字段配置；测试以真实文件路径编译加载，覆盖率行号可回溯到 `.ts`/`.tsx` 源码。整体与各目录的当前行覆盖率以 `npm.cmd run coverage` 的输出为准（手写数字会随代码演化失真）。冒烟测试同时覆盖对应的完整接口流程。构建会清理 `.next`，请在构建完成后运行冒烟测试。

保持应用运行，在项目目录的另一个终端执行：

```powershell
npm.cmd run smoke
```

命令从进程环境或 `.env.local` 读取 `PATHLAB_USERNAME` 和 `PATHLAB_PASSWORD`，会消耗真实的模型和知乎额度。每项都报告 `PASS` 或 `FAIL`，空搜索结果也算连通。

默认地址是 `http://127.0.0.1:8788`。可传入其他应用地址。

`npm.cmd run smoke:probe` 默认使用 generic 单模型跑同一套人物卡验收，加 `-- --deepseek` 可验证 DeepSeek 思考档位，加 `-- --multi` 可验证两家模型、跨模型追问和管理后台验收。先构建，再加 `--serve` 可保留模拟卡片工作台。终端会给出网址及临时用户名和密码，按 Ctrl+C 退出。

## 后端入口

| 路径 | 调用方式 |
| --- | --- |
| `/api/session` | `POST {"username":"…","password":"…"}` 为已开通账号签发 Cookie。冷却时返回 `429`、`login_cooldown` 和 `Retry-After` 秒数。 `GET` 返回当前账号摘要、模型配置和知乎可用状态。 `DELETE {}` 退出。 |
| `/api/quota` | 登录后 `GET` 返回共享额度的 `remainingPercent`、北京时间下次零点的 `resetAt`（Unix 毫秒）和 `status`（`available`、`busy` 或 `exhausted`）。 |
| `/api/applications` | `POST {"username":"…","password":"…","name":"队内称呼"}` 创建待审核申请，返回 `201`。 |
| `/api/admin/session` | `POST {"key":"…"}` 签发后台 Cookie，`GET` 校验会话，`DELETE {}` 退出后台。 |
| `/api/admin/accounts` | 管理员 `GET` 获取账号清单，`POST {"id":"…","action":"approve"}` 审核，另支持 `reject`、`disable`，以及删除已停用账号的 `delete`。 |
| `/api/admin/usage` | 管理员 `GET ?range=7d` 获取总计与账号明细。范围可用 `today`、`7d`、`30d`。金额单位为一亿分之一元。 |
| `/api/admin/diagnostics` | 管理员 `GET` 返回最近 50 条断连与运行异常诊断记录（不含对话内容）。 |
| `/api/diagnostics` | 登录后 `POST` 上报浏览器端捕获的探索流断连元数据（错误码、状态码、`CF-Ray`、耗时）。 |
| `/api/llm` | `POST {"prompt":"…","modelId":"spark"}`，省略 `modelId` 使用默认模型。提示词最多 1500 字，每账号每分钟 8 次、全实例每小时 120 次。返回模型名和文本。 |
| `/api/llm` | 请求体加 `"stream":true` 可读取 NDJSON。将各行 `assistant.delta` 的 `text` 依次拼接，成功时以包含 `model` 的 `llm.end` 结束，模型请求失败时以包含 `error` 的 `llm.error` 结束。 |
| `/api/search` | `POST {"scope":"zhihu","query":"…","count":5}`，`scope` 可填 `zhihu` 或 `web`。站内最多 10 条，全网最多 20 条，默认 5 条。每账号每分钟 20 次。请求头带 `Cache-Control: no-cache` 可绕过缓存，且不并入进行中的相同查询。 |
| `/api/probe` | `POST {"message":"…","conversationId":"…","modelId":"spark","reasoningLevel":"…"}`。新探索传 `mode:"experiences"` 并省略 `conversationId`。返回 NDJSON 调用事件流，画布通过 `experiences.update` 推送。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"submit_canvas","actions":[{"type":"answer","id":"问题 ID","version":1,"answer":"回答"},{"type":"share_experiment","id":"实验 ID","version":1,"values":{"输入 ID":4}}],"message":"补充消息"}}` 在同一轮提交一项或多项画布内容。`actions` 可混合 `answer`、`respond_thought`、`share_experiment` 和 `continue_exploration`，每张卡只出现一次。`message` 可省略，最多 2,000 字。服务端先校验整批，任一卡片过期时返回 409，页面保留清单供调整。旧的单卡操作和 `answer_questions`（`answers` 为 `{id,version,answer}` 数组）仍支持。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"respond_thought","id":"Thought ID","version":1,"choices":["方向 ID","子选项 ID"],"note":"补充想法"}}` 提交 Thought。子选项要带齐上级 ID，只写文字时传 `choices:[]`，可省略 `note`。版本变化或已提交时返回 409。服务端保存回应后开启新轮，`run.start.message` 带选中的完整路径和文字。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"continue_exploration","id":"继续卡 ID","version":1}}` 接受继续邀请。可在 `canvasAction` 中传 `text` 提交自己的想法，最多 500 字。服务端保存消息并开启新一轮，`run.start.message` 带实际发送的内容。已处理或过期时返回 409。 |
| `/api/probe` | `POST {"conversationId":"…","canvasAction":{"type":"share_experiment","id":"实验 ID","version":1,"values":{"输入 ID":4}}}` 分享实验。按控件 ID 提交全部当前数值，新轮的 `run.start.message` 带服务端生成的消息。实验过期时返回 409。 |
| `/api/probe` | `POST {"conversationId":"…","resume":{"runId":"…"}}` 继续最近一轮，`resume.runId` 取流末帧 `run.handoff.runId` 或详情的 `resumableRunId`。继续时沿用原模型配置，省略 `message`、`canvasAction`、`modelId`、`reasoningLevel` 和 `mode`。两个标签同时提交时只有一个会获得执行租约。原运行仍在执行或状态已变化时返回 409。 |
| `/api/probe` | `DELETE {"conversationId":"…","runId":"…"}` 停止 `run.start` 对应的请求或等待接力的断点。`run.stopped` 可从该请求的流或已保存的历史读取。 |
| `/api/conversations` | `GET` 返回当前账号的历史清单和版本号。已保存首条消息的记录带 `atlas: {slot, question}`，分别是账号内的地点槽位和首条用户原文。 `GET ?id=…` 返回保存的结果、调用摘要和对话版本。最近一轮可恢复时带 `resumableRunId`。有录制时带 `hasReplay: true`，`GET ?id=…&replay=1` 按需读取录制。 |
| `/api/conversations` | `GET ?id=…&preview=1` 返回 `{conversation:{revision,experiences,turnCount}}`，供地图地点读取画布预览；`GET ?id=…&status=1` 返回 `{conversation:{status,revision,activeRunId?}}` 供轻量状态同步。 |
| `/api/conversations` | `PATCH {"id":"…","title":"…"}` 重命名，`DELETE {"id":"…"}` 删除探索及其录制，包括正在运行或初始化的对话。重复删除安全。提交确认前也可用创建请求的 `operationId` 取消创建。 |
| `/api/notebook` | 登录后 `GET` 返回 `{version,books,entries}`，条目带 `notebookId` 和 `placement`。`POST {id,notebookId,conversationId,exploration,target,kind,title,text,createdAt,face?,placement?}` 保存本人探索的卡片或摘录，可附卡面快照和建议落点 `{x,y}`。省略 `notebookId` 时存入 `default`（随手记）。`kind` 为 `card` 或 `quote`，`target` 包含来源类型和稳定 ID，如 `person:…`、`thought:…` 或 `reply:…`。摘录最多 2,400 字。`PATCH {id,notebookId,placement:{x,y,editedAt,editId}}` 移动条目并更新叠放顺序，按时间和 UUID 判定最新编辑。`DELETE {id}` 移除条目，重复请求及延迟到达的同 ID 保存都安全。 |
| `/api/notebook/books` | 登录后 `POST {id,title,createdAt}` 新建一本手记，`PATCH {id,title}` 重命名，`DELETE {id}` 删除整本及其中条目。标题最多 40 字。重复删除安全，迟到的建本或收录请求无法恢复已删除的手记。 |
| `/api/shares` | 登录后 `GET` 返回 `{shares:[{token,title,createdAt}]}`，`GET ?conversationId=…` 返回该探索的 `{revision,snapshot:{title,experiences,turns}}` 供发布前预览。 |
| `/api/shares` | 登录后 `POST {"conversationId":"…","revision":123}` 发布预览版本，返回 `{share:{token,title,createdAt}}`。版本变化返回 409。`DELETE {"token":"…"}` 撤销本人创建的链接，返回 `{ok:true}`。 |
| `/api/shared-canvas` | 公开 `GET ?token=…` 返回 `{snapshot:{title,experiences,turns?},createdAt}`，仅含画布的旧链接省略 `turns`。无效或撤销返回 404，响应不缓存。 |

DeepSeek Flash 请求在开始前遇到共享额度不足时返回 `429` 和 `Retry-After`，错误码为 `daily_quota_exhausted` 或 `daily_quota_busy`。流已打开后，探索通过 `run.error`、直调通过 `llm.error` 报告相同错误码。

发送请求体时使用 JSON。探索记录、对话、LLM 和搜索都要求登录 Cookie。主对话的 POST 可传 `operationId` 以防同一操作重复执行。启动新对话时，该 ID 也是会话 ID。浏览器的带账号请求还会发送 `X-PathLab-Account`，账号须与 Cookie 一致。

画布提交开启新轮时，`run.start` 带 `message` 文本和可选的 `canvasSubmission` 快照。`submit_canvas` 的快照类型为 `batch`，包含按发送顺序排列的 `items`（单卡快照数组）和可选的 `message`（补充消息）。旧的批量问答快照类型为 `questions`，用 `answers` 保存问答列表。批次的 `run.start.operationId` 与请求的操作 ID 一致，可用于恢复发送确认。单卡快照含原卡 `id`、`version` 和 `type`。`question` 带 `question`、`questionType` 和已校验的 `answer`。`thought` 带 `title`、选中的 `branches`（节点含 `id`、`label` 和可选 `children`）及可选 `note`。`experiment` 带 `title`、`settings`（`id`、`label`、格式化后的 `value`）和 `results`（`id`、`label`、数值或 `null` 的 `value`、可选 `unit`、`meterMax` 和 `feedback`）。`continuation` 带 `invitation`、实际发送的 `response` 和表示是否接受邀请的 `accepted`。开场事件在普通历史和录制中保留这份快照。

恢复时 `run.start.runId` 是本次执行的新 ID，`resume.runId` 是先前执行的 ID。如果恢复会重试未完成的模型调用，`resume.discardedModelId` 指向先前尝试的模型调用 ID。恢复请求和先前执行在回放中共用 `turnIndex`，管理后台按原提问计一次。

服务端会在安全检查点分段执行较长的探索。每片累计模型输出与恢复执行的工具参数达到 12,000 个 UTF‑16 代码单元、模型上下文与已完成工具结果的 JSON 载荷达到 96 KiB，或模型调用了 `edit_experiences` 时，可在模型调用结束后先保存待执行的工具批次并交接。工具批次完成后，如果本片已执行至少两次模型调用或达到上述体积阈值，则在下一次模型调用前交接。模型给出最终正文时直接结束本轮。

`run.handoff {runId, elapsedMs}` 表示本次 HTTP 流已正常结束，断点已保存，租约已释放。工作台用同一会话 ID、新的 `operationId` 和 `resume: {runId}` 立即接棒，并在需要流式详情时继续发送 `streamDetails: true`。下一片的 `run.start.resume.handoff` 为 `true`，沿用此前已推送的画布，直至新的画布更新。累计运行耗时延续到下一片。`run.end`、`run.stopped` 和 `run.error` 结束整轮的当前执行，交接时退出页面可从历史点击「继续」。每账号每 60 秒最多提交 6 个新轮次，校验通过的继续请求使用独立的每 60 秒 40 次限额。每轮最多主动交接 40 次，再次触发交接时返回 `handoff_budget`。

主流程的 `model.start` 事件包含实际发送给模型的请求正文 `input`、本轮请求前的历史消息条数 `historyLength` 和可选的 `contextBytes`。后者记录 `system`、`history`、`user`、`workbench`、`exchange` 和 `tools` 各段的 JSON 字节数，其中 `workbench` 包含本轮用户消息里的画布索引和工具批次后追加的检查点。三者随调用事件一同归档，`historyLength` 用于把上下文装配拆成历史与本轮。

流式模型支持在 `POST /api/probe` 请求中传 `streamDetails: true`。连接会收到 `model.stream`，其中 `id` 对应 `model.start`。`update.kind` 可为 `reasoning`（`text` 增量）、`phase`（`phase` 为 `answer`、`tool_arguments` 或 `finishing`），或 `card_progress`（工具 `index` 和 `progress` 快照）。快照含 `argumentChars`、`groups`、`people` 及可选的 `operation`、`group`、`person`、`section`、`field`。写问题时 `operation` 为 `questions`，可带当前 `question` 序号和问题草稿数 `questions`。写 Thought 时 `operation` 为 `thoughts`，可带草稿数 `thoughts`。写实验时 `operation` 为 `experiments`，可带 `experiment`、`experimentField` 和实验草稿数 `experiments`。写编排时 `operation` 为 `layout`。序号从 1 开始。普通历史从 `model.finish` 读取完整思考，人物卡录制另外保存实际发布的流式事件。草稿进度统计模型输出，工具执行仍使用完整参数。

回放接口返回 `{version:1,runs:[{runId,startedAt,turnIndex,message,frames}]}`。`startedAt` 是请求开始的 Unix 毫秒时间，`turnIndex` 是历史轮次的零基序号。每个帧的 `at` 是从该次请求开始算起的毫秒数。帧类型为 `request`（`body` 为接受的任务参数）、`event`（`event` 为发布的探查事件）或 `stop`（`runId` 为已停止的请求）。同一轮的接力片段共用 `turnIndex`，播放时跳过片间等待。录制覆盖新版接受的人物卡请求，每片最多 4 MiB。超限、写入失败或进程在写入前退出的片段会缺少录制，已保存的结果仍可从普通历史打开。

`card_progress` 在类别预览变化时可带 `paths`，按工具 `index` 替换该工具的画布草稿快照。类别包含零基 `index`、可选的 `id` 与 `title`，以及 `people`。人物草稿带零基 `index` 和已写完的 `sourceRef`、`personRef`、`nickname`、`personLabel`、`gender`。`complete` 在整个人物对象闭合时变为 `true`。空数组清除草稿，省略时保留原预览。画布仅将 `experiences.update` 视为已保存的结果。

经历模式返回 `experiences.update`，其中 `conversation` 是包含 `title` 和 `revision` 的会话摘要，`experiences` 为 `{query,revision,groups,items,questions?,experiments?,thoughts?,continuations?,order}`。`groups` 的每项为 `{id,title}`，`items` 的每项含稳定 `id`、所属 `groupId`、`title`、`nickname`、`personLabel`、`gender`、`tags`、`identity`、`summary`、`relevance`、`sections`、可选 `personRef` 和服务端绑定的 `source:{ref,title,author,url,excerpt}`。交互卡都带 `id` 与配置 `version`。提交后的问题带 `answer`，已继续的邀请带 `response`。`GET /api/conversations?id=…` 恢复同一份 `experiences`。画布更新独立保存在状态中，调用事件归档模型和工具的实际输入输出。

同一个 Pages 实例内，知乎站内搜索和全网搜索共用 500 毫秒的发送间隔（可用 `ZHIHU_SEARCH_INTERVAL_MS` 覆盖）。上一条请求还在等待响应时，下一条到点就可以发出。缓存命中直接返回，相同的进行中请求合并，已经取消的请求会退出等待。带 `Cache-Control: no-cache` 的刷新会绕过缓存，并发起独立查询。

收到知乎频率限制（业务码 `30001` 或 HTTP 429）后，同一实例的待发搜索一起冷却。优先使用 `Retry-After`，缺省时冷却 1 秒再加最多 300 毫秒的随机等待。单条搜索最多自动重试一次，预计冷却超过 3 秒时直接返回 `zhihu_rate_limited`。直调 `/api/search` 时返回 HTTP 429，冷却尚未结束时附带 `Retry-After`。Agent 只收到该次工具调用的最终结果。

## 部署给评委

1. 创建 Pages 项目和两份 D1 数据库（生产 + 预览）。先 `npm.cmd exec -- wrangler d1 create pathlab`、`npm.cmd exec -- wrangler d1 create pathlab-preview`，把返回的 database_id 分别填入 `wrangler.toml` 顶层（生产）和 `[[env.preview.d1_databases]]`（预览）。两套环境各自配置 `SESSION_SECRET`（≥ 32 字符）、`ADMIN_ACCESS_KEY` 和供应商凭证，生产与预览分别生成各自的会话密钥与后台密钥。完整清单见 `.env.example` 与 `npm.cmd run deploy:check` 的输出。填完后运行 `npm.cmd run deploy:check` 自检，确认没有残留占位符。
2. 用 `npm.cmd exec -- wrangler d1 migrations apply DB --remote --env preview` 初始化预览库。部署预览后直接到预览域名的 `/admin`，使用该环境的后台密钥登录。
3. 用 `npm.cmd run build` 生成 `out`，从仓库根目录运行 `npm.cmd exec -- wrangler pages deploy out --project-name pathlab --branch local-first-preview`。wrangler 4.x 的 `pages deploy` 会委派到新版 Workers 平台，如遇兼容问题可按提示加 `--force` 回退旧直传，部署前先在预览分支实跑一遍。在目标用户网络验证页面、登录和长流式请求，再为正式环境执行迁移并部署。静态页面和 API 使用同一个 HTTPS Pages 域名。
4. 在正式环境部署前运行 `npm.cmd exec -- wrangler d1 migrations apply DB --remote` 更新生产 D1。若 GitHub 推送会触发部署，先执行这条命令再推送。到正式域名的 `/admin` 使用生产后台密钥登录。用 `npm.cmd run account -- create judge-01 "评委一" --remote` 创建已开通的评委账号。每位评委用独立用户名和由命令生成的密码。密码重置用 `reset <用户名>`，评审结束后可在后台停用账号。旧个人 key 在账号迁移中退役。

登录会话有效期为 8 小时，停用账号或重置密码后旧会话失效。D1 历史使用稳定账号 ID，重置密码后仍可访问。密码使用随机盐与 scrypt（N=16,384，r=8，p=5），申请和登录由 D1 跨实例限速。部署建议使用 Workers Paid，Free 的 10 ms CPU 上限可能中断密码校验，请先在目标 Cloudflare 套餐的预览环境实测登录与申请。搜索缓存和原有模型限流继续按 isolate 计数。service worker 缓存公共 shell。重新部署后新访客立即拿到新版本，已打开的页面在下次导航时通过 `skipWaiting` 接管新缓存。`/_next/static/*` 的长缓存与基础安全头由 `public/_headers` 配置。 [Workers CPU 限额](https://developers.cloudflare.com/workers/platform/limits/#cpu-time) · [D1 限额](https://developers.cloudflare.com/d1/platform/limits/)
