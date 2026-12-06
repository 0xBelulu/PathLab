import { interviewQuestionGroup, type InterviewCallEvent, type InterviewTurn, type InterviewWork } from "@/lib/atlas-interview";
import type { AgentActivityEvent } from "@/lib/client/agent-turn";
import { responseMessage, thinkingText } from "@/lib/client/call-utils";
import type { DebugFrame } from "@/lib/client/debug-probe";

export type TutorialNoteCopy = {
  title: string;
  paragraphs: readonly string[];
};

type InterviewTutorialTurn = InterviewTurn & {
  work: InterviewWork & { events: InterviewCallEvent[] };
  guide: {
    choose: TutorialNoteCopy;
    send: TutorialNoteCopy;
    reply: TutorialNoteCopy;
  };
};

// 思考正文和工具回执来自 D1 的采访录制，调用标识换成教程标识。
export const interviewTutorialTurns: readonly InterviewTutorialTurn[] = [
  {
    id: "tutorial-interview-1", action: "answer", answer: "我接下来想试的事",
    guide: {
      choose: {
        title: "先定一个聊天的切口",
        paragraphs: [
          "刚开场不用硬憋问题，小山在输入框上方放了四个聊天切口（正式使用时也能直接自己写近况）。",
          "跟着示例，点高亮的「我接下来想试的事」。",
        ],
      },
      send: {
        title: "把这个切口发给小山",
        paragraphs: [
          "选中后不会立刻发送，平时还能在下方补充几句。",
          "点输入框旁高亮的「发送回答」，看小山怎么顺着「想试的事」继续追问。",
        ],
      },
      reply: {
        title: "小山先帮「想试的事」缩范围",
        paragraphs: [
          "可以留意对话里的「正在思考」。「想试的事」还太宽，小山会先把它收成几个离日常更近的小切口。",
        ],
      },
    },
    reply: {
      text: "「想试的事」范围挺大，先挑一个离你最近的切入面。\n\n有没有哪件事你已经想过几次，最近想先试上一小步？",
      options: ["一项想了很久还没学的手艺", "把囤着的想法做成一个小作品", "先动手改善作息或身体状态", "去接触一批平时碰不到的人"],
    },
    work: {
      elapsedMs: 3551,
      events: [
        {"type":"model.start","id":"tutorial-interview-1-model-1","model":"deepseek-flash","reasoning":{"id":"high","label":"高"},"role":"main","input":null},
        {"type":"model.finish","id":"tutorial-interview-1-model-1","durationMs":3549,"httpStatus":200,"finishReason":"stop","output":{"choices":[{"message":{"reasoning_content":"用户第1轮回答是选了开场方向「我接下来想试的事」。我需要继续采访，问一个问题。按提示，下一问从这个方向的一件具体的事聊起，参考问法：有没有一件事，你已经想了几次，最近想试上一小步？\n\n给 2-4 个可点击选项，真正不同、可点击作为回答。用简体中文，自然，只问一个问题。\n\n先想选项：能把精力用在哪些类事情上？既然用户说「我接下来想试的事」，可以给几个常见类别：学个手艺/技能、做点小副业、身体/运动、创作类产出（写作、拍视频）、出去走走/社交新圈子。\n\n但要简短、不超40字，可直接点击作为回答。\n\n写正文：一句话承接，然后问一个问题。末尾快捷选项。\n\n例如：\n「想试的事」范围挺大，先挑一件具体点的。\n有没有哪件事你已经想过几次，最近想先试一小步？\n\n选项：\n- \"学一门能马上用起来的手艺\"\n- \"把囤了很久的东西做成一个小作品\"\n- \"先改善作息或身体状态\"\n- \"去见一些不常接触的人\"\n\n嗯，这些是类别，不是\"具体的事\"。但问题就是让人选一类。也可以更具体些的选项形如「想了很久的手艺/技能，一直没开始」。保持 4 项，简短。\n\n好，输出。不用调用 search，因为还没明确类别。也就不用 recommend。本轮只问。簡洁。","content":"「想试的事」范围挺大，先挑一个离你最近的切入面。\n\n有没有哪件事你已经想过几次，最近想先试上一小步？\n\n快捷选项：[\"一项想了很久还没学的手艺\",\"把囤着的想法做成一个小作品\",\"先动手改善作息或身体状态\",\"去接触一批平时碰不到的人\"]"}}]}},
      ],
    },
  },
  {
    id: "tutorial-interview-2", action: "answer", answer: "去接触一批平时碰不到的人",
    guide: {
      choose: {
        title: "从生活切片里挑一件具体的",
        paragraphs: [
          "上一句还偏宽，小山顺着它问「最近想先试上一小步的事」，列出了四个更具体的切片。",
          "点高亮的「去接触一批平时碰不到的人」，看看只有一个大方向时小山会怎么做。",
        ],
      },
      send: {
        title: "发出方向，看小山先搜一轮",
        paragraphs: [
          "你想接触平时碰不到的人，但还没想好去哪儿、怎么试。遇到这种情况，小山会先上网搜一遍可上手的做法。",
          "点高亮的「发送回答」。",
        ],
      },
      reply: {
        title: "小山正带着这个问题去搜做法",
        paragraphs: [
          "留意过程里的「搜索可尝试的方向」：小山搜完会整理出三种不同门槛的办法，每种都附带一件能先试的小事。",
        ],
      },
    },
    reply: {
      text: [
        "「接触平时碰不到的人」可以落成几种不太一样的做法，各自花的时间也不多：",
        "**① 兴趣现场**——挑一个你本来就有兴趣的活动（徒步、桌游、书法都行），报名去一次本地活动。上手的事：到场一次，主动和 3 个人各聊两句，算不上熟也没关系。",
        "**② 借助熟人认识新朋友**——让一位朋友带你去他的聚会，或者自己凑个小组，两三个人，每人再带一个新朋友。上手的事：办一次“朋友的朋友局”。",
        "**③ 深度交流局**——去一次读书会或主题分享会，带上一本想推荐的书或一个自己的看法。上手的事：在一次分享会上开口说一次。",
        "这三类需要的时间和舒适度不太一样：①靠兴趣本身托着，最容易开口；②有熟人介绍，破冰最快；③聊得最深，但要准备一点东西。",
        "你更想先试哪一类？",
      ].join("\n\n"),
      options: ["先试兴趣活动，去一次现场", "靠朋友带，办一次小聚会", "去一次读书会，我开口分享", "换一批方向"],
    },
    work: {
      elapsedMs: 6151,
      events: [
        {"type":"model.start","id":"tutorial-interview-2-model-1","model":"deepseek-flash","reasoning":{"id":"high","label":"高"},"role":"main","input":null},
        {"type":"model.finish","id":"tutorial-interview-2-model-1","durationMs":1416,"httpStatus":200,"finishReason":"tool_calls","output":{"choices":[{"message":{"reasoning_content":"用户第二轮回答：想接触一批平时碰不到的人。已经是第三轮采访（需要至少三轮），现在应该问第三个问题。这属于「想把精力用在某一类事情」——大类是人际/接触新圈子，但还没选具体切入点。按规则，用户明确想把精力用在一类事、还没选具体切入点，就调用 search_web 搜一轮，然后给出 2–3 个方向供挑选，问用户哪项有兴趣。\n\n搜索词用公开主题：比如「如何认识不同圈子的人 线下活动 入门」。\n\n搜索一次。","content":"","tool_calls":[{"id":"tutorial-interview-2-call-1","type":"function","function":{"name":"search_web","arguments":"{\"query\": \"认识不同圈子的人 线下活动 入门 方法\"}"}}]}}]}},
        {"type":"tool.start","id":"tutorial-interview-2-search","modelId":"tutorial-interview-2-model-1","callId":"tutorial-interview-2-call-1","name":"search_web","label":"搜索可尝试的方向","input":{"query":"认识不同圈子的人 线下活动 入门 方法"}},
        {"type":"tool.finish","id":"tutorial-interview-2-search","durationMs":866,"output":{"scope":"web","items":[{"title":"怎么才能进入圈子或者找到圈子呢? - 知乎","url":"https://www.zhihu.com/question/1947472267962463725/answer/1990448681019786284?utm_medium=openapi_platform&utm_source=b38f6831b176","summary":"他发现，中国有大量优质工厂，产品质量好但缺乏设计和海外渠道；而海外有广阔的零售市场，却找不到高性价比的产品。于是他以名创优品为枢纽，一边整合国内 200 多家优质工厂，形成 “工厂直供联盟”；一边对接全球的零售渠道商、购物中心资源，搭建海外扩张网络。\n比如，他通过创投圈认识了东南亚的零售大佬，把名创优品的模式复制到东南亚；通过设计师圈子，链接了全球顶尖的产品设计师，提升产品竞争力；通过供应链圈子，推动工厂升级生产线，实现规模化生产。\n如今，名创优品在全球 100 多个国家和地区有超过 5000 家门店，而叶国富也从当初的草根创业者，变成了零售行业的核心枢纽 —— 工厂想找海外渠道，会找他；海外渠道想找优质产品，会找他；设计师想找落地平台，会找他；投资人想找优质零售项目，也会找他。\n他不再是 “求着进圈子”，而是成为了圈子的核心组织者，所有资源都主动向他聚集。这背后，是他持续为不同圈子创造价值的结果 —— 他让工厂赚到钱，让渠道商盈利，让设计师实现价值，让投资人获得回报，最终形成了共赢的生态。\n叶国富的案例告诉我们：圈子的价值，从来不是单向索取，而是双向成就。普通人进圈子，不用一开始就想着 “抱大腿”，而是要先打造自己的价值，再通过精准对接，让自己成为圈子里 “不可或缺的人”，最后慢慢从 “参与者” 变成 “整合者”。\n五、最后想说：圈子的本质，是让优秀的人相互成就\n很多人觉得 “找"},{"title":"最绅士认识女生:第四课:如何从社群友邻圈中,与心仪的异性建立链接  - 知乎","url":"https://zhuanlan.zhihu.com/p/2009099443081877246?utm_medium=openapi_platform&utm_source=b38f6831b176","summary":"最绅士认识女生：第四课：如何从社群友邻圈中，与心仪的异性建立链接 🎯\n在本节课中，我们将要学习如何通过“社群友邻圈”这一线上与线下结合的途径，结识心仪的异性并建立有效链接。我们将探讨圈子的重要性、寻找与筛选社群的方法，以及如何在社群中脱颖而出，吸引对方的注意。\n认识异性的六大途径\n大家好，欢迎来到认识异性六大途径的系列课程。我是李叔干。上节课我们介绍了几个线上社交途径，包括如何借助平台认识异性，以及如何规避这些平台的风险。\n那么，有朋友会问，结识异性的途径除了线上和线下，是否还有其他更好的方式？本节课我将分享一个结合线上与线下的途径：社群友邻圈。要玩转社群友邻圈，有一个前置条件：圈子。\n社交始于圈子\n首先，请大家树立一个认知：绝大多数爱情始于同一个圈子中的交集。这句话有两个关键词：一是“圈子”，另一个是“交集”。\n“同圈”意味着你们需要在同一个三维空间里。“交集”则是指人群中那会心的一笑，或是相见恨晚的侃侃而谈。\n然而，我们需要面对一个现实：为什么在北上广深谈恋爱比在十八线城镇找对象要难得多？为什么中学生早恋现象普遍，而进入社会后找个暧昧对象都难上加难？\n因为在十八线城镇或学生时代，人们有着共同的人际关系特征，圈子很小，交集很深。小圈子内的深交集，最容易迸发出深厚的友谊与坚定的爱情。\n许多人结识不到靠谱的异性，问题不在于认识的人太少，而在于处于同一个圈子并且深入交流的人太少了。所"},{"title":"如何扩大自己的社交圈? - 知乎","url":"https://zhuanlan.zhihu.com/p/2027733142673310468?utm_medium=openapi_platform&utm_source=b38f6831b176","summary":"扩大社交圈的核心是主动走进高频互动场景+真诚维系弱关系，结合不同人群的适配性，分享一套易操作、低压力的方法，分为「线下破圈」「线上搭桥」「关系维系」三个步骤：\n一、线下破圈：从「低门槛场景」切入，降低社交压力\n1.依托兴趣找同频人\n・选1-2个你真正喜欢的爱好（比如徒步、书法、烘焙、摄影），报名本地社群活动或兴趣班。这类场景里的人有共同话题，不用刻意找话聊，比如一起徒步时聊路线、一起练字时聊笔法，自然就能熟起来。\n・渠道：本地生活公众号、小红书搜「城市+兴趣」（如「本地徒步群」）、豆瓣同城、社区活动室/老年大学（适合想认识不同年龄层的人）。\n1.借力现有关系「裂变」\n・接受朋友、同事的聚会邀请，哪怕是「朋友的朋友局」。熟人背书会让陌生感降低一半，聚会时主动和不认识的人搭话：「你也是XX的朋友吗？你们怎么认识的呀？」\n・主动组织小型聚会，比如周末约2-3个朋友来家里吃火锅，让每个人带1个新朋友，低成本扩大社交半径。\n1.绑定「日常场景」拓展人脉\n・把通勤、买菜、健身这些日常事变成社交机会：比如常去的咖啡店和店员聊两句、健身房和同时间段锻炼的人打招呼、小区遛弯时和邻居聊聊花草/宠物。\n・职场/副业场景：参加行业交流会、农产品电商相关的小型分享会，既能拓展人脉，还能对接资源（比如和其他农产品商家交流带货经验）。\n二、线上搭桥：从「弱连接」到「强连接」\n1.精准关注垂直社群\n・加入和你职业"},{"title":"2026 年人气线下交友下单,新玩法等你来探索 - 知乎","url":"https://zhuanlan.zhihu.com/p/2050017160773251507?utm_medium=openapi_platform&utm_source=b38f6831b176","summary":"深度同频交流：除了脱单，更多人追求价值观、兴趣上的深度共鸣，因此读书会、艺术沙龙、思想分享会等深度交流局备受欢迎。\n🎲 热门玩法盘点\n🎯 快速破冰 & 游戏社交\n适合人群：社恐、i人，或不善言辞者。\n玩法特点：在游戏吧、社交空间等场所，通过桌游、互动游戏、剧本杀等“任务式”玩法，在合作与竞争中自然破冰，告别尬聊。\n如何参与：在本地生活平台或微信小程序搜索“游戏社交”、“homebar”、“桌游社交”等关键词。\n🎵 音乐现场 & 微醺派对\n适合人群：喜欢音乐、氛围感，想在轻松环境中聊天的人。\n玩法特点：在Livehouse、音乐酒馆等场所，通过全场大合唱、点歌互动等方式，与邻座快速打开话题。部分活动还结合露营、市集，提供无醇特调饮品，氛围更轻松。\n如何参与：关注本地Livehouse、音乐酒吧的“主题夜”活动，或在社交平台搜索“音乐社交”、“微醺派对”。\n🏕️ 户外露营 & 城市漫游\n适合人群：喜欢大自然、拍照，希望边走边聊的人。\n玩法特点：组织方将露营、飞盘、City Walk、Color Walk等活动与交友结合。通过分组打卡、小组任务等形式，在协作中增进了解，节奏更慢，压力更小。\n如何参与：在主流社交平台搜索“露营交友”、“城市漫游”、“户外社交”等关键词。\n🎨 兴趣沙龙 & 深度交流\n适合人群：注重精神交流，希望找到“聊得来”的伙伴。\n玩法特点：举办读书会、艺术沙龙"},{"title":"2026年线下交友神器:这3个小程序让你遇见真实圈子 - 知乎","url":"https://zhuanlan.zhihu.com/p/2050013930542608737?utm_medium=openapi_platform&utm_source=b38f6831b176","summary":"数据显示，超过70%的年轻用户在传统社交软件上花了大量时间却从未成功线下见面。滴个搭子从一开始就解决了这个低效痛点。用户来自真实同城，身份信息经过基础核验，用户可根据“散步逛街、探店干饭、看电影逛展、运动健身、情绪倾听”等具体需求精准筛选搭子。\n实操建议：\n精准设置兴趣标签： 别只写“吃饭逛街”，具体到“周末想打卡城西烤肉店”，或“周五下班想找人看脱口秀”。标签越具体，匹配质量越高。\n主动发起需求帖： 小程序内可直接发布“寻找陪你一起学游泳的搭子”或“周末爬山想找两个人拼车”，当天就能收到同好反馈。\n利用线上预沟通机制： 下单前可私聊确认行程细节、双方边界，避免线下尴尬。全程平台有风控，违规行为会处罚。\n真实案例： 上班族小王，周末以前只能宅家刷视频。通过滴个搭子精准匹配到同城同样喜欢探店爬山的搭子，提前沟通行程，线下结伴游玩，全程轻松愉快，如今已经解锁了超过20次周末快乐出行。\n我的观点： 滴个搭子解决了传统社交最大问题——真实落地。用户不需要“假装社交”或“维持泛泛之交”，可以明确表达找人陪的需求，模式清晰效率高。特别适合那些性格偏内向、想要轻松陪伴又不想有压力的年轻人。         \n2. 豆瓣同城：文艺青年的线下乌托邦\n核心优势： 基于豆瓣社区兴趣内容建立，用户黏性高，活动形式以兴趣小组为主。\n豆瓣同城小程序整合了全国各大城市的线下活动，从书友会、电影放映会、到城市行走"},{"title":"怎样才能在线下认识新的人(上班族,工作渠道除外)? - 知乎","url":"https://www.zhihu.com/question/2101341411794862424/answer/2101386934820005594?utm_medium=openapi_platform&utm_source=b38f6831b176","summary":"去找兴趣爱好圈子，健身房，羽毛球馆，读书会，心理兴趣沙龙，书法，很多兴趣爱好都会有线下活动与组织，先找到兴趣爱好，加入组织，慢慢在组织里就会结识新人，而且本身就爱好相同，更有话题聊，更容易发展为朋友，志同道合"}]}},
        {"type":"model.start","id":"tutorial-interview-2-model-2","model":"deepseek-flash","reasoning":{"id":"high","label":"高"},"role":"main","input":null},
        {"type":"model.finish","id":"tutorial-interview-2-model-2","durationMs":3869,"httpStatus":200,"finishReason":"stop","output":{"choices":[{"message":{"reasoning_content":"现在给出 2–3 个不同的方向，每个含一件上手能试的小事或产物，然后问哪项有兴趣，快捷选项放末行。\n\n方向设计（不同角度，容易小规模试做）：\n1. 兴趣型社群：报名一次本地兴趣活动（徒步/桌游/书法），一次到场即可。产物：参加一场活动并和 3 个人聊上话。\n2. 熟人裂变：请一位朋友带你去他的朋友圈聚会，或自己组 2 人小局各带 1 个新朋友。产物：一次「朋友的朋友局」。\n3. 深度交流局/读书会：去一次读书会或分享会，需要准备一个自己的观点/推荐一本书。产物：一次发言/分享。\n\n问一个问题：哪类更想先试？并给快捷选项。\n\n保持简短。","content":"「接触平时碰不到的人」可以落成几种不太一样的做法，各自花的时间也不多：\n\n**① 兴趣现场**——挑一个你本来就有兴趣的活动（徒步、桌游、书法都行），报名去一次本地活动。上手的事：到场一次，主动和 3 个人各聊两句，算不上熟也没关系。\n\n**② 借助熟人认识新朋友**——让一位朋友带你去他的聚会，或者自己凑个小组，两三个人，每人再带一个新朋友。上手的事：办一次“朋友的朋友局”。\n\n**③ 深度交流局**——去一次读书会或主题分享会，带上一本想推荐的书或一个自己的看法。上手的事：在一次分享会上开口说一次。\n\n这三类需要的时间和舒适度不太一样：①靠兴趣本身托着，最容易开口；②有熟人介绍，破冰最快；③聊得最深，但要准备一点东西。\n\n你更想先试哪一类？\n\n快捷选项：[\"先试兴趣活动，去一次现场\",\"靠朋友带，办一次小聚会\",\"去一次读书会，我开口分享\",\"都行，帮我看哪个最适合起步\"]"}}]}},
      ],
    },
  },
  {
    id: "tutorial-interview-3", action: "answer", answer: "先试兴趣活动，去一次现场",
    guide: {
      choose: {
        title: "对照刚搜出的三种起步方式",
        paragraphs: [
          "小山刚搜完资料（展开「已工作」能看搜索来源），拆出兴趣现场、熟人局、读书会三种走法，还标出了哪种最容易开口。",
          "这次先选门槛最低的第一种：点高亮的「先试兴趣活动，去一次现场」。",
        ],
      },
      send: {
        title: "定下做法，再对齐现实条件",
        paragraphs: [
          "具体试法选好了，不过去现场图什么、想要什么结果会决定后面怎么提问。",
          "点高亮的「发送回答」，小山还会确认一次你的实际期待。",
        ],
      },
      reply: {
        title: "小山在确认你最想带走什么",
        paragraphs: [
          "方向已经够具体了。小山通常至少聊满三轮、摸清你在意的结果，才会按这些条件拿出「下一站」。",
        ],
      },
    },
    reply: {
      text: "去现场这一步有了。再问一句，好把下一站定得更准。\n\n第一次去这种兴趣活动，你更希望带走什么？",
      options: ["先熟悉气氛，不勉强说话", "认识一两个能再联系的人", "找到愿意长期混的圈子"],
    },
    work: {
      elapsedMs: 5542,
      events: [
        {"type":"model.start","id":"tutorial-interview-3-model-1","model":"deepseek-flash","reasoning":{"id":"high","label":"高"},"role":"main","input":null},
        {"type":"model.finish","id":"tutorial-interview-3-model-1","durationMs":5542,"httpStatus":200,"finishReason":"stop","output":{"choices":[{"message":{"reasoning_content":"The user chose \"先试兴趣活动，去一次现场\". Now I should either ask one more question or recommend. The user has a clear direction: 兴趣活动，去一次现场. Conditions: didn't specify which interest, or timeframe. Need one question that affects the choice — e.g., 你更愿意靠什么兴趣去？或者：你希望这场活动是能聊天多的还是以做事为主？\n\nActually maybe better: ask about which interest they already have or whether they'd prefer a low-pressure activity. But we need conditions from user's own words for the card. The card should be answerable by others. Hmm.\n\nLet me ask one question: \"第一次去现场，你更想挑哪种门槛的活动？\" Options: 本来就会一点的兴趣 / 完全没接触过的新鲜事 / 一个人也能待得自在的活动.\n\nThat's a useful angle. Then next turn recommend two cards.\n\nActually, could we recommend now? The guidance: \"用户已确定具体方向且条件足够时直接推荐，否则继续问一个问题。\" Conditions: we know they want to try an interest-based local event once. That's a fairly specific direction. But a card like「一个人去兴趣活动怎么开口搭话？」would be answerable. We could recommend two cards from different angles: one about 一个人去陌生活动现场怎么破冰, another about 怎么挑第一场活动不至于白去. Hmm, but they lack a specific interest—but the card doesn't need it.\n\nBut the interview prompt says \"用户刚选定一个具体方向。围绕这个选择继续采访或给出下一站。\" Both allowed. I think one more question is good to refine — whether they'll go alone, and what kind of activity. Actually asking whether alone vs with someone affects the card.\n\nI'll ask one question: 这次去现场，你是打算一个人去，还是拉个人一起？Options: 一个人去 / 拉个朋友一起 / 还没定 看活动.\n\nHmm, \"还没定\" is a bit weak. Let's do: [\"一个人去，自在些\",\"拉个熟人一起壮胆\",\"看活动类型再定\"].\n\nThat's a genuinely different angle affecting advice. I'll ask that.\n\nActually, maybe better angle: what they hope to get out of the first time — 只想先熟悉气氛 / 想真的认识一两个人 / 想找到能长期去的圈子. That affects the card too. Hmm. Both useful.\n\nI think the \"一个人去还是一起去\" is more concrete and affects practical tips. But the desire-outcome affects more. Let me pick: \"第一次去，你更希望带走什么？\" Options: 先熟悉气氛，不勉强说话 / 认识一两个能再联系的人 / 找到愿意长期去的圈子.\n\nHmm, but them saying \"先熟悉气氛\" is likely. I'll go with this outcome question since it changes the recommendation materially.\n\nActually the guidance for interviews: \"可以聊兴趣、想搞清的事情、已试过的办法、想得到的结果或时间等现实条件\". Outcome is fine. Let's ask about outcome + it's one question.\n\nI'll keep it brief.","content":"去现场这一步有了。再问一句，好把下一站定得更准。\n\n第一次去这种兴趣活动，你更希望带走什么？\n\n快捷选项：[\"先熟悉气氛，不勉强说话\",\"认识一两个能再联系的人\",\"找到愿意长期混的圈子\"]"}}]}},
      ],
    },
  },
  {
    id: "tutorial-interview-4", action: "answer", answer: "认识一两个能再联系的人",
    guide: {
      choose: {
        title: "补上这次去现场的期待",
        paragraphs: [
          "只想先逛逛气氛，还是想认识一两个能再联系的人，接下来要找的经验完全不同。",
          "点高亮的「认识一两个能再联系的人」，把最后这个条件告诉小山。",
        ],
      },
      send: {
        title: "条件对齐了，收出两张「下一站」",
        paragraphs: [
          "方向和期待都已经够清楚。点高亮的「发送回答」，看小山把这四轮聊天落成两道出发题卡。",
        ],
      },
      reply: {
        title: "正在把近况拆成两道出发题",
        paragraphs: [
          "小山正在调用「推荐下一站」，把你的场景和期待拆成两道能直接交给探索 Agent 找知乎亲历的问题。",
        ],
      },
    },
    reply: { text: "我把适合你的「下一站」放到右边了。", options: [] },
    work: {
      elapsedMs: 2764,
      events: [
        {"type":"model.start","id":"tutorial-interview-4-model-1","model":"deepseek-flash","reasoning":{"id":"high","label":"高"},"role":"main","input":null},
        {"type":"model.finish","id":"tutorial-interview-4-model-1","durationMs":2763,"httpStatus":200,"finishReason":"tool_calls","output":{"choices":[{"message":{"reasoning_content":"用户明确：兴趣活动，第一次去现场，目标认识一两个能再联系的人。条件够了 → 直接推荐两张题卡。\n\n题卡要求：用户口吻，不用「你」「您」，一句短问句，优先 15 字以内，独立可理解。\n\n卡1：第一次去兴趣活动怎么认识人能再联系？——「第一次去兴趣活动怎么认识人？」13字。参考第一次去现场的人怎么开口、怎么留下联系方式、后续怎么联系。\n\n卡2：从不同角度——活动结束后怎么把新认识的人变成能再联系的关系？「活动结束后怎么联系新认识的人？」或「加了好友之后怎么再约出来？」。也可以从「怎么开口不尴尬」角度。\n\n卡1：认识人 → 「第一次去兴趣活动怎么开口搭话？」13字。\n卡2：后续联系 → 「活动上加的人之后怎么再约？」13字。\n\n理由各一句短话，sourceTurns 用 2、3、4。\n\n不过题卡只问一件事，且要落到探索 Agent 能找相似处境的人。合理。","content":"","tool_calls":[{"id":"tutorial-interview-4-call-1","type":"function","function":{"name":"recommend_next_stops","arguments":"{\"recommendations\": [{\"question\": \"第一次去兴趣活动怎么开口搭话？\", \"reason\": \"按你选的兴趣活动首次到场的场景，参考同样第一次去的人怎么破冰。\", \"sourceTurns\": [2, 3, 4]}, {\"question\": \"活动上加的人之后怎么再约？\", \"reason\": \"你想认识一两个能再联系的人，这道题看别人怎么把一面之缘接下去。\", \"sourceTurns\": [4]}]}"}}]}}]}},
        {"type":"tool.start","id":"tutorial-interview-4-recommendation","modelId":"tutorial-interview-4-model-1","callId":"tutorial-interview-4-call-1","name":"recommend_next_stops","label":"推荐下一站","input":{"recommendations":[{"question":"第一次去兴趣活动怎么开口搭话？","reason":"按你选的兴趣活动首次到场的场景，参考同样第一次去的人怎么破冰。","sourceTurns":[2,3,4]},{"question":"活动上加的人之后怎么再约？","reason":"你想认识一两个能再联系的人，这道题看别人怎么把一面之缘接下去。","sourceTurns":[4]}]}},
        {"type":"tool.finish","id":"tutorial-interview-4-recommendation","durationMs":0,"output":{"recommendations":[{"question":"第一次去兴趣活动怎么开口搭话？","reason":"按你选的兴趣活动首次到场的场景，参考同样第一次去的人怎么破冰。","sourceTurns":[2,3,4]},{"question":"活动上加的人之后怎么再约？","reason":"你想认识一两个能再联系的人，这道题看别人怎么把一面之缘接下去。","sourceTurns":[4]}]}},
      ],
      recommendations: [
        { question: "第一次去兴趣活动怎么开口搭话？", reason: "按你选的兴趣活动首次到场的场景，参考同样第一次去的人怎么破冰。", sourceTurns: [2, 3, 4] },
        { question: "活动上加的人之后怎么再约？", reason: "你想认识一两个能再联系的人，这道题看别人怎么把一面之缘接下去。", sourceTurns: [4] },
      ],
    },
  },
];

export function interviewTutorialFrames(turn: InterviewTutorialTurn, reducedMotion: boolean): DebugFrame<AgentActivityEvent>[] {
  const frames: DebugFrame<AgentActivityEvent>[] = [];
  const reply = interviewQuestionGroup(turn.reply).text;
  const replyChunks = reducedMotion ? [reply].filter(Boolean) : reply.match(/.{1,12}/gsu) ?? [];
  const lastCallEvent = turn.work.events.at(-1);
  let at = 0;
  function playReply(id: string) {
    for (const text of replyChunks) {
      frames.push({ at, event: { type: "assistant.delta", id, text } });
      at += 70;
    }
  }

  for (const event of turn.work.events) {
    if (event.type === "model.finish") {
      const thought = thinkingText(responseMessage(event.output));
      if (thought) {
        // 采访只归档完整回执。均匀分段，让长思考和短思考都能在几秒内播完。
        const chunkSize = Math.max(14, Math.ceil(thought.length / 32));
        const chunks = reducedMotion ? [thought] : thought.match(new RegExp(`.{1,${chunkSize}}`, "gsu")) ?? [];
        const duration = reducedMotion ? 400 : Math.min(2200, Math.max(650, event.durationMs * .55));
        const interval = duration / chunks.length;
        chunks.forEach((text, index) => frames.push({ at: at + index * interval,
          event: { type: "model.stream", id: event.id, update: { kind: "reasoning", text } } }));
        at += duration;
      }
      if (event === lastCallEvent && replyChunks.length) {
        frames.push({ at, event: { type: "model.stream", id: event.id, update: { kind: "phase", phase: "answer" } } });
        at += 90;
        playReply(event.id);
      }
    }
    if (event.type === "tool.finish" && !reducedMotion) at += Math.min(700, Math.round(event.durationMs * .55));
    frames.push({ at, event });
    at += 120;
  }
  if (lastCallEvent?.type !== "model.finish") playReply(turn.id);
  return frames;
}
