"use client";

import type { Ref } from "react";
import { TutorialNote } from "@/components/ui/tutorial-note";
import { tutorialRiemannId, type TutorialTrackId } from "@/lib/client/tutorial";
import type { TutorialAtlasStep } from "@/lib/client/tutorial-atlas";
import type { TutorialCheckpoint, TutorialCardNavigation, TutorialSubmissionStep } from "@/lib/client/tutorial-lesson";

type NoteCopy = readonly [string, readonly string[]];

export type TutorialCue =
  | { kind: "intro" | "tutorial-entry" | "examples" | "model" | "reasoning-trigger" | "reasoning-slider" | "loading" | "first-send" |
      "workspace-split" | "canvas-intro" | "riemann-sources" | "results-intro" | "collapse-sidebar" | "expand-sidebar" | "conversation" |
      "return" | "experiment-intro" | "map-entry" }
  | { kind: "watch"; turn: number }
  | { kind: "checkpoint"; checkpoint: TutorialCheckpoint; early?: true }
  | { kind: "notes-intro"; title: string; hasExperiment?: boolean }
  | { kind: "atlas"; progress: TutorialAtlasStep; place: string; companion: string; practice: string; failed: boolean; publicEntry?: boolean }
  | TutorialSubmissionStep
  | { kind: "card"; step: TutorialCardNavigation };

const cardCopy: Record<TutorialCardNavigation["action"], readonly [string, (name?: string) => readonly string[]]> = {
  group: [
    "打开一张类别卡片",
    (name) => [
      `点高亮的「${name}」，看看谁也遇到过这样的难处。`,
    ],
  ],
  person: [
    "打开一张人物卡片",
    (name) => [
      `点高亮的「${name}」读一段经历。悬停时可以先看摘要。`,
    ],
  ],
  "read-pair": [
    "接着读后来的事",
    (name) => [`读完这段后，点高亮的「看看 ${name} 是怎么走出来的」，对照读同一位当事人后来的做法。`],
  ],
  "back-to-people": [
    "读完这段经历，回到画布",
    () => ["先点高亮的「返回人物卡片」。"],
  ],
  "back-to-groups": [
    "回到总画布",
    () => ["点高亮的「返回类别卡片」，接着看看画布底部的邀约。"],
  ],
};

function riemannCheckpointCopy({ checkpoint, early }: Extract<TutorialCue, { kind: "checkpoint" }>): NoteCopy {
  switch (checkpoint) {
    case "thought":
      return ["念头卡帮你选个方向", [
        "一个困惑往往有好几条路可以走。Agent 第一轮通常会给一张念头卡，帮你找到一个想往下探的方向。",
        "这次演示先跟着高亮的选项走，看看从「这五年到底积下了什么」出发，会找到什么。",
      ]];
    case "context":
      return ["这是阿庄当时的处境", ["博士期间，他在一个课题上做了四年，最后被同行抢先发表了。先读读这段，准备好后点「继续」。"]];
    case "compare":
      return early
        ? ["再看看阿庄当时的处境", ["点高亮的卡片，可以再读他后来的做法。对照完了，点「继续」也会回到那一篇。"]]
        : ["这是阿庄后来的做法", [
          "后来带研究组时，他会给慢一些、风险高一些的课题留出位置。",
          "阿庄在两边都有卡片。用你刚才点过的跳转卡，可以来回对照他的处境和后来的做法。看完点「继续」。",
        ]];
    case "questions":
      return ["挑题前，先聊聊你的条件", [
        "你选了和 Agent 一起挑题。为了挑出适合你的题，它准备了三个问题，想了解你做过哪些方向、想交什么成果、还有多少时间。",
        "点「继续」，我们一题一题来。",
      ]];
  }
}

function mathExplorationCopy(cue: TutorialCue): NoteCopy | undefined {
  switch (cue.kind) {
    case "workspace-split":
      return ["高数快考试了，第一天该复习什么？", [
        "时间紧，先做什么很重要。右侧可以看 Agent 怎么找考前的真实经历，左侧画布会把这些经历和接下来的复习安排放在一起。",
        "点「开始探索」，先看看你卡在哪儿。",
      ]];
    case "canvas-intro":
      return ["用念头卡选一个卡点", [
        "概念没懂、懂了却写不出题、复习时间不够，都可能让人觉得高数学不下去。Agent 第一轮通常先给一张念头卡，帮你选个方向。",
        "这次演示先跟着高亮走，看看选了「时间不够，只想先过关」以后，Agent 会找到哪些经验。",
      ]];
    case "watch":
      if (cue.turn === 2) return ["看看别人把时间花在哪儿", ["你选了先过关。Agent 正在找同样赶着复习的人，看看他们一开始卡在哪儿，后来怎么分配时间。"]];
      if (cue.turn === 3) return ["先弄清楚这场考试", ["你选了排一张考前清单。Agent 会先问你考哪一场、还剩多久、手上有哪些材料。"]];
      if (cue.turn === 4) return ["按你的回答排四周", ["你要准备期末考，还有一个月以上，手头有课本和平时作业题。Agent 正在按这些条件排复习清单。"]];
      break;
    case "results-intro":
      return ["第二轮，找到了也在赶着复习的人", [
        "你选了「时间不够，只想先过关」。Agent 找到了处境相似的人，也找到了他们后来是怎么复习的。",
        "点「继续」，我们先看看离考试只剩五天的阿米。",
      ]];
    case "checkpoint":
      if (cue.checkpoint === "context") return ["这是阿米当时的处境", [
        "离考试只剩五天，他从教材第一章翻起。一天过去，他弄懂了几个小节，题还一道没做。先读读这段，看完点「继续」。",
      ]];
      if (cue.checkpoint === "compare") return cue.early
        ? ["再看看阿米第一天怎么复习", ["点高亮的卡片，可以再读他后来怎么安排时间。对照完了，点「继续」也会回到那一篇。"]]
        : ["阿米后来把时间留给了什么？", [
          "他用短网课过了一遍重点，接下来把下午留给课后作业，考前还匀出半天做了一套模拟卷。",
          "用高亮的跳转卡，可以来回对照他的两种复习安排。看完点「继续」。",
        ]];
      if (cue.checkpoint === "questions") return ["排清单之前，先把考试条件对齐", [
        "你选了让 Agent 帮你排考前清单。它准备了三个问题，先确认考哪一场、还剩多久、手上有哪些材料。",
        "点「继续」，我们一题一题来。",
      ]];
      break;
    case "card":
      if (cue.step.action === "read-pair") return ["只剩几天，阿米接下来怎么学？", ["点高亮的卡片，看看他后来怎么安排复习。"]];
      if (cue.step.action === "back-to-people") return ["读完阿米的经历，回到画布", ["先点高亮的「返回人物卡片」。"]];
      break;
    case "continuation":
      return ["回到主画布，给自己的考试排个计划", [
        "阿米只剩五天。轮到你排计划时，先看看自己还有多少时间。Agent 在底部留了一张邀请卡，可以接着问。",
        `点高亮的「${cue.label}」，把这个方向暂存到侧栏。`,
      ]];
    case "notes-intro":
      return ["用课本和作业题开始的四周清单", [
        "你选的是期末考，还有一个月以上，手上有课本和平时作业题。Agent 按这些答案排了一份四周清单，第一周就用手头的题摸底，再分题型练，最后做计时模拟。",
      ]];
    case "map-entry":
      return ["第二节的探索快结束了", ["接下来我们去地图。点顶栏高亮的「地图」，看看这场期末复习的探索落在了哪里。"]];
  }
}

function passionExplorationCopy(cue: TutorialCue): NoteCopy | undefined {
  switch (cue.kind) {
    case "workspace-split":
      return ["一想到就想去做，真做起来还愿意继续吗？", [
        "带着这个问题看看别人的尝试。右侧能看到 Agent 找经历的过程，左侧画布会放上找到的经历。",
        "点「开始探索」，先想想你说的热爱是什么样。",
      ]];
    case "canvas-intro":
      return ["用念头卡想想你要的热爱", [
        "「热爱」可以是一想到就想做，也可以是一件做久了舍不得放下的事。Agent 第一轮通常会给一张念头卡，帮你从一个角度开始。",
        "这次先跟着高亮展开「我想要的『热爱』具体长什么样」，再选里面的两个方向。",
      ]];
    case "watch":
      if (cue.turn === 2) return ["带着两条线索找经历", ["你选了「想到就想去做的冲动」和「被它占掉大把时间也不后悔」。Agent 正在找别人怎么发现自己愿意把时间花在哪些事上。"]];
      if (cue.turn === 3) return ["从自己做过的小事里找线索", ["你选了先盘点自己不烦和受不了的事。Agent 会把这个方向整理成一份可以照着想的清单。"]];
      break;
    case "results-intro":
      return ["第二轮，看看别人从哪儿找线索", [
        "你选了「想到就想去做的冲动」和「被它占掉大把时间也不后悔」。Agent 找到了一直在找那种心动的人，也找到了从下班后的一点小事慢慢做起来的人。",
        "点「继续」，我们先看看阿砚是怎么试的。",
      ]];
    case "checkpoint":
      if (cue.checkpoint === "context") return ["阿砚每周留了五个小时试试", [
        "工作变得重复后，阿砚也想找一件能让自己提起劲的事。他试过陶艺，也试着写文章。读读看，做哪件事时他忘了时间？",
        "看完点「继续」。",
      ]];
      break;
    case "card":
      if (cue.step.action === "back-to-people") return ["读完阿砚的经历，回到画布", ["先点高亮的「返回人物卡片」。"]];
      break;
    case "continuation":
      return ["回到主画布，找找你自己的线索", [
        "阿砚是从亲手试过的小事里找到线索的。Agent 在底部留了一张邀请卡，你也可以先想想平时做过的事。",
        `点高亮的「${cue.label}」，把这个方向暂存到侧栏。`,
      ]];
    case "notes-intro":
      return ["哪些小事值得再试一次？", [
        "你选了先盘点自己不烦和受不了的事。Agent 把它整理成三列：做着不烦的、做完有点小得意的、绝对受不了的。",
        "先想一个具体动作，比如把一堆乱记录理顺。你会把它放在哪一列？",
      ]];
    case "map-entry":
      return ["第二节的探索快结束了", ["接下来我们去地图。点顶栏高亮的「地图」，看看这条从寻找热爱走到三列盘点的探索落在了哪里。"]];
  }
}

function tutorialCopy(cue: TutorialCue, riemann: boolean): NoteCopy {
  switch (cue.kind) {
    case "intro":
      return [
        "欢迎来到 PathLab",
        [
          "遇到生活或学业里的选择时，最让人安心的往往不是「标准答案」，而是走过相似路的人当时怎么想、后来怎样了。",
          "PathLab 会先把你的困惑拆成可探索的岔路口，再去真实经历里按路数归类，方便你对照着读、顺手摘录触动你的片段。",
        ],
      ];
    case "tutorial-entry":
      return [
        "随时可以再打开教程",
        ["退出演示后，点顶栏的「更多」，再选「新手教程」，就能重新打开。"],
      ];
    case "examples":
      return [
        "选一个示例开始",
        [
          "点输入框下方任一张例题卡，问题会自动填好。",
          "这里是本地录制的沙盒。可以定方向、读经历，再把线索整理成一份清单，不消耗真实额度。",
        ],
      ];
    case "model":
      return [
        "先认一下模型入口",
        ["左下角高亮的是当前模型 DeepSeek，这条演示就是用它实际跑出来的。点一下「DeepSeek」或「我知道了」继续。"],
      ];
    case "reasoning-trigger":
      return [
        "按问题调整思考强度",
        [
          "点输入框旁高亮的「思考强度」。",
          "它决定 Agent 花多少功夫拆解你的处境、检索并归类经历；较复杂的问题通常值得调高一档。",
        ],
      ];
    case "reasoning-slider":
      return [
        "把思考强度调到「高」",
        [
          "点刻度「高」（也可以拖动滑块或用方向键选择）。",
          "档位越高，分析岔路口和筛选经历越细致，耗时也略长；「高」能在推理深度和响应速度间取得平衡。",
        ],
      ];
    case "loading":
      return [
        "正在载入录制剧本",
        ["正在读取这条真实探索的录制片段，稍等片刻，右下角发送箭头就会亮起。"],
      ];
    case "first-send":
      return [
        "发出第一轮提问",
        [
          "点右下角高亮的发送箭头。",
          "发出后工作台会先为你展开双栏探索页，认清左右分工后再启动第一轮探索。",
        ],
      ];
    case "workspace-split":
      if (riemann) return ["做了五年的题被别人先解了，接下来怎么办？", [
        "这次我们一起看看，这五年攒下的东西还能用在哪儿。右侧可以看 Agent 怎么找线索，左侧画布会放上它找到的东西。",
        "点「开始探索」，看看第一轮会给出哪些方向。",
      ]];
      return [
        "先看一眼探索页的左右分工",
        [
          "接下来的研究都在这对「画布 + Agent 侧栏」工作台里推进；右侧负责想办法与检索，左侧负责把思路和真实经历铺成可点选的卡片。",
          "认清两侧职责后，点下方「开始探索」启动第一轮（这张便签也可以随时拖开）。",
        ],
      ];
    case "watch":
      return cue.turn === 1 ? ["先看 Agent 怎么拆题", ["留意右侧的思考过程，左侧会铺开一张念头卡。"]]
        : cue.turn === 2 ? ["看看这个方向上的经历", ["Agent 正沿着你选的方向检索，把相似处境和应对办法铺到画布上。"]]
        : ["顺着刚才的选择往下走", ["留意右侧的进度，新卡片会接在画布底部。"]];
    case "canvas-intro":
      return [
        "画布上出现卡片了",
        [
          "左侧画布上的内容，是右侧 Agent 刚刚完成工作后的产出。",
          "这些卡片都可以直接在画布上点击交互，顺着你的问题继续探索。",
        ],
      ];
    case "riemann-sources":
      return [
        "先核对这条消息",
        [
          "「我做了五年」是教程的情境设定。2026 年 11 月 20 日，Levent Alpöge 公布了与 Claude 合作的黎曼猜想 Lean 证明。",
          "独立机器核验已经通过。截至 2026 年 12 月 1 日，Clay 仍将这道题标为 Active。",
        ],
      ];
    case "checkpoint":
      return riemannCheckpointCopy(cue);
    case "results-intro":
      if (riemann) return ["第二轮，找到了处境相似的人", [
        "Agent 顺着你刚才选的方向，找到了处境相似的人，也找到了他们后来是怎么走出来的。",
        "点「继续」，我们先看看其中一位的经历。",
      ]];
      return [
        "相似的处境和走出来的做法",
        [
          "上面是素纸便签，收着处境相似的人。下面是彩色明信片，写着有人走出来的做法。",
          "点「继续」，翻开一张看看。",
        ],
      ];
    case "return":
      return [
        "你暂时离开了引导步骤",
        ["自由查看完其他页面后，点顶栏高亮的「继续引导」，就能立刻回到刚才那一步。"],
      ];
    case "collapse-sidebar":
      return [
        "收起侧栏，把视野留给画布",
        [
          "点侧栏顶部高亮的「收起侧栏」按钮。",
          "看画布或对比卡片时都可以先收起它；右侧边条随时能再展开，对话与进度都会保留。",
        ],
      ];
    case "expand-sidebar":
      return [
        "打开侧栏确认待发内容",
        [
          "选好的内容已暂存。点右侧高亮的「展开侧栏」，就能在输入框上方核对并发送。",
        ],
      ];
    case "conversation":
      return [
        "切回「探索对话」查看输入框",
        [
          "点侧栏顶部高亮的「探索对话」。",
          "「Agent 状态」用来查看每次模型调用与上下文开销；真正与 Agent 交流、补充想法或发送暂存卡片都在「探索对话」里。",
        ],
      ];
    case "branch":
      return [
        "在念头卡上选出切入点",
        [
          cue.branch.children?.length ? `点高亮的「${cue.branch.label}」，展开下面的几个方向。` : `点高亮的「${cue.branch.label}」。`,
        ],
      ];
    case "stage":
      return cue.card === "question" ? ["暂存这几道回答", ["点高亮的「暂存回答」，把三道题一起放进侧栏。"]]
        : [
        "先「暂存想法」，再统一发送",
        [
          "点高亮的「暂存想法」。",
          "画布上的选择不会立刻发送，而是先收进侧栏待发区；正式探索时，你可以回应完多张卡片再一并交给 Agent。",
        ],
      ];
    case "continuation":
      if (riemann) return ["回到主画布，接着看看还有哪些题", [
        "Agent 在画布底部留了一张邀请卡，帮你接着往下探。换个题的话，这五年攒下的东西还能用在哪儿？",
        `点高亮的「${cue.label}」，把这个方向暂存到侧栏。`,
      ]];
      return ["选一个方向接着探", [`点画布底部高亮的「${cue.label}」。点选后会直接暂存到侧栏。`]];
    case "question-choice":
      return ["先把条件对齐", [`点高亮的「${cue.option}」。`,
        cue.multiple ? "这道题可以多选。" : "选好后，卡片会滑到下一题。"]];
    case "send":
      return [
        cue.nextTurn === 2 ? "带着选定方向开始第二轮" : "把暂存内容发给 Agent",
        ["在侧栏核对刚才暂存的内容，再点高亮的发送箭头。"],
      ];
    case "card": {
      if (riemann && cue.step.action === "read-pair") return ["想知道他是怎么走出来的吗？", ["点高亮的卡片一探究竟。"]];
      if (riemann && cue.step.action === "back-to-people") return ["读完阿庄的经历，回到画布", ["先点高亮的「返回人物卡片」。"]];
      const [title, build] = cardCopy[cue.step.action];
      return [title, build(cue.step.name)];
    }
    case "notes-intro":
      if (riemann) return ["接下来半年，可以做出什么？", [
        "在你回答了问题后，Agent 给你准备了一份参考文档。里面有四条可以考虑的研究路线，还有一张半年时间表。",
      ]];
      return [
        "这轮留了一份参考文档",
        [
          `「${cue.title}」默认是固定高度，可以在卡片里滚动。想摊开对照时，点底部的「展开全部」。`,
          cue.hasExperiment ? "点右上角「收藏整理」，就能稍后在本次演示的「收藏」里打开这份计划。"
            : "卡片下方还有继续探索的邀约。这次示例先走到这里。",
        ],
      ];
    case "experiment-intro":
      if (riemann) return ["试算半年能用来推导的时间", [
        "Agent 也给你准备了一个实验。如果每周能投入的时间少一点，半年还剩多少小时可以用来做核心推导？",
        "试着拖动「每周可投入」，也可以聚焦滑条后按方向键。看完变化，点「继续」。",
      ]];
      return [
        "算算半年有多少时间能用来推导",
        [
          "按每周 40 小时、每月 4.33 周、半年和六成投入算，有 623.5 小时可用于核心推导。",
          "试着拖动「每周可投入」，或聚焦滑条后用方向键，看看结果怎么变。准备好后点「继续」。",
        ],
      ];
    case "map-entry":
      if (riemann) return ["第二节的探索快结束了", ["接下来我们去地图。点顶栏高亮的「地图」，看看刚才做出的半年研究计划落在了哪里。"]];
      return ["去地图整理这条探索", ["点顶栏高亮的「地图」，看看这条探索落在了哪里。"]];
    case "atlas":
      return tutorialAtlasCopy(cue);
  }
}

function tutorialAtlasCopy({ progress, place, companion, practice, failed, publicEntry }: Extract<TutorialCue, { kind: "atlas" }>): readonly [string, readonly string[]] {
  switch (progress.kind) {
    case "setup":
      return failed ? ["示例地图还没准备好", ["点「重试」，继续整理探索。"]]
        : ["正在准备示例地图", ["刚才的探索会和另外两条示例一起出现在地图上。"]];
    case "move":
      return ["先挪一张探索便签", [
        "地图上的每张便签都对应一张探索画布。",
        `拖动任意一张便签，松手后就能继续。试试高亮的「${place}」，挪一小段或把它拖到地图边缘。`,
      ]];
    case "group":
      return ["把两条探索叠成文件夹", [
        `把「${place}」拖到「${companion}」上。看到「合并为新文件夹」时松手。`,
      ]];
    case "rename":
      return ["给文件夹起个名字", [
        `点开「${progress.title}」，再点「重命名」。在详情卡片里输入你喜欢的名字，比如「我的探索」，点「完成」保存。`,
      ]];
    case "add":
      return ["再收进一条探索", [
        `把「${practice}」拖到「${progress.title}」上。看到收纳提示时松手，文件夹里就有三条探索了。`,
      ]];
    case "extract":
      return ["把一条探索拖回地图", [
        `点开「${progress.title}」。按住「${place}」左侧的拖动柄，把它拖到地图空白处。`,
        "文件夹里还留着两条探索。",
      ]];
    case "complete":
      return ["三节教程已完成", [publicEntry ? "点击「退出教程」回到入口页。想换个案例，可以再点「免登录看流程」。" : "点击「退出教程」，回到正式工作台的「开始」页。"]];
  }
}

const splitZoneCopy = {
  canvas: {
    badge: "探索画布",
    role: "画布的职责",
    heading: "把问题铺成可点选的卡片桌面",
    body: "念头、经历、对齐问题和整理清单都会落在这一侧。你可以点选方向、翻看细节，把想继续的内容暂存到侧栏。",
  },
  agent: {
    badge: "Agent 侧栏",
    role: "Agent 的职责",
    heading: "负责拆题、检索与汇报进度",
    body: "会决定先拆哪些切入点、去搜什么经历，并实时写下判断；在「探索对话」补充沟通，也能切去「Agent 状态」看调用与开销。",
  },
} as const;

/** 首次进入探索工作台时在画布与侧栏各自居中展示的职责说明。 */
export function TutorialSplitPane({ zone, question }: { zone: "canvas" | "agent"; question?: string }) {
  const { badge, role, heading, body } = splitZoneCopy[zone];
  const stage = (
    <div className="tutorial-split-stage">
      <div className="tutorial-split-frame" data-zone={zone}>
        <span className="tutorial-split-badge">{badge}</span>
        <p className="tutorial-split-role">{role}</p>
        <h2 className="tutorial-split-heading">{heading}</h2>
        <p className="tutorial-split-copy">{body}</p>
      </div>
    </div>
  );
  if (zone === "canvas") return stage;
  return (
    <div className="tutorial-split-agent">
      {question && <div className="tutorial-split-query"><p className="user-message">{question}</p></div>}
      {stage}
    </div>
  );
}

export function TutorialInstruction({ chapter, cue, track, error, headingRef, docked, onAcknowledge }: {
  chapter: 0 | 1 | 2 | 3; cue: TutorialCue; track?: TutorialTrackId; error?: string; headingRef?: Ref<HTMLHeadingElement>; docked?: boolean; onAcknowledge: () => void;
}) {
  const exampleCopy = track === "tutorial-math" ? mathExplorationCopy(cue)
    : track === "tutorial-passion" ? passionExplorationCopy(cue) : undefined;
  const [title, paragraphs] = exampleCopy ?? tutorialCopy(cue, track === tutorialRiemannId);
  const complete = cue.kind === "atlas" && cue.progress.kind === "complete";
  const acknowledge = cue.kind === "intro" || cue.kind === "tutorial-entry" || cue.kind === "model" ||
    cue.kind === "workspace-split" || cue.kind === "canvas-intro" || cue.kind === "riemann-sources" || cue.kind === "results-intro" ||
    cue.kind === "notes-intro" || cue.kind === "experiment-intro" || cue.kind === "checkpoint" || complete ||
    (cue.kind === "atlas" && cue.failed);
  const chapterLabel = ["开场", "第一节 · 发送", "第二节 · 探索", "第三节 · 整理地图"][chapter];
  const actionLabel = cue.kind === "intro" ? "开始教程"
    : cue.kind === "workspace-split" ? "开始探索"
    : cue.kind === "results-intro" || cue.kind === "experiment-intro" || cue.kind === "checkpoint" ||
      (track && cue.kind === "notes-intro") ? "继续"
    : complete ? "退出教程"
    : cue.kind === "atlas" && cue.failed ? "重试"
    : "我知道了";
  return <TutorialNote title={title} chapter={chapterLabel} headingRef={headingRef} docked={docked}
    scrollTarget={cue.kind !== "examples"}
    targetSelector={cue.kind === "notes-intro" ? "[data-tutorial-note]" : "[data-tutorial-highlight]:not(:disabled)"}
    pageKey={cue.kind === "branch" ? cue.branch.id : cue.kind === "card" ? cue.step.action
      : cue.kind === "checkpoint" ? cue.checkpoint
      : cue.kind === "question-choice" ? `${cue.itemId}:${cue.option}`
      : cue.kind === "atlas" ? cue.failed ? "atlas-retry" : cue.progress.kind : cue.kind}
    actions={acknowledge && <button type="button" className="tutorial-action" onClick={onAcknowledge}>{actionLabel}</button>}>
    {paragraphs.map((text, index) => <p key={index}>{text}</p>)}
    {cue.kind === "riemann-sources" && <ul className="tutorial-source-links" aria-label="黎曼猜想公开来源">
      <li><a href="https://alpo.ge/remark.pdf" target="_blank" rel="noreferrer">原始发布</a></li>
      <li><a href="https://math.mit.edu/~drew/grh/" target="_blank" rel="noreferrer">独立核验</a></li>
      <li><a href="https://www.claymath.org/millennium/riemann-hypothesis/" target="_blank" rel="noreferrer">Clay 状态</a></li>
    </ul>}
    {error && <p className="call-error" role="alert">{error}</p>}
  </TutorialNote>;
}
