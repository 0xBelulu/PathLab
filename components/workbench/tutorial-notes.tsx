"use client";

import type { Ref } from "react";
import { TutorialNote } from "@/components/ui/tutorial-note";
import type { TutorialAtlasStep } from "@/lib/client/tutorial-atlas";
import type { TutorialCardNavigation, TutorialSubmissionStep } from "@/lib/client/tutorial-lesson";

export type TutorialCue =
  | { kind: "intro" | "tutorial-entry" | "examples" | "model" | "reasoning-trigger" | "reasoning-slider" | "loading" | "first-send" |
      "workspace-split" | "canvas-intro" | "riemann-sources" | "results-intro" | "collapse-sidebar" | "expand-sidebar" | "conversation" |
      "return" | "experiment-intro" | "map-entry" }
  | { kind: "watch"; turn: number }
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
    "读一篇带原出处的经历",
    () => [
      "顶部写着为什么找到这段经历。整段经历可以收藏，读到想留的话也可以划词摘录。文末有知乎原文与作者信息。",
      "读完后点高亮的「返回人物卡片」。",
    ],
  ],
  "back-to-groups": [
    "回到总画布",
    () => ["点高亮的「返回类别卡片」，接着看看画布底部的邀约。"],
  ],
};

function tutorialCopy(cue: TutorialCue): readonly [string, readonly string[]] {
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
          "独立机器核验已经通过。截至 2026 年 12 月 1 日，Clay 仍将这道题标为 Active。核对完，再到画布上选一个方向。",
        ],
      ];
    case "results-intro":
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
      const [title, build] = cardCopy[cue.step.action];
      return [title, build(cue.step.name)];
    }
    case "notes-intro":
      return [
        "这轮留了一份参考文档",
        [
          `「${cue.title}」默认是固定高度，可以在卡片里滚动。想摊开对照时，点底部的「展开全部」。`,
          cue.hasExperiment ? "点右上角「收藏整理」，就能稍后在本次演示的「收藏」里打开这份计划。"
            : "卡片下方还有继续探索的邀约。这次示例先走到这里。",
        ],
      ];
    case "experiment-intro":
      return [
        "算算半年有多少时间能用来推导",
        [
          "按每周 40 小时、每月 4.33 周、半年和六成投入算，有 623.5 小时可用于核心推导。",
          "试着拖动「每周可投入」，或聚焦滑条后用方向键，看看结果怎么变。准备好后点「继续」。",
        ],
      ];
    case "map-entry":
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

export function TutorialInstruction({ chapter, cue, error, headingRef, docked, onAcknowledge }: {
  chapter: 0 | 1 | 2 | 3; cue: TutorialCue; error?: string; headingRef?: Ref<HTMLHeadingElement>; docked?: boolean; onAcknowledge: () => void;
}) {
  const [title, paragraphs] = tutorialCopy(cue);
  const complete = cue.kind === "atlas" && cue.progress.kind === "complete";
  const acknowledge = cue.kind === "intro" || cue.kind === "tutorial-entry" || cue.kind === "model" ||
    cue.kind === "workspace-split" || cue.kind === "canvas-intro" || cue.kind === "riemann-sources" || cue.kind === "results-intro" ||
    cue.kind === "notes-intro" || cue.kind === "experiment-intro" || complete ||
    (cue.kind === "atlas" && cue.failed);
  const chapterLabel = ["开场", "第一节 · 发送", "第二节 · 探索", "第三节 · 整理地图"][chapter];
  const actionLabel = cue.kind === "intro" ? "开始教程"
    : cue.kind === "workspace-split" ? "开始探索"
    : cue.kind === "results-intro" || cue.kind === "experiment-intro" ? "继续"
    : complete ? "退出教程"
    : cue.kind === "atlas" && cue.failed ? "重试"
    : "我知道了";
  return <TutorialNote title={title} chapter={chapterLabel} headingRef={headingRef} docked={docked}
    scrollTarget={cue.kind !== "examples"}
    targetSelector={cue.kind === "notes-intro" ? "[data-tutorial-note]" : "[data-tutorial-highlight]:not(:disabled)"}
    pageKey={cue.kind === "branch" ? cue.branch.id : cue.kind === "card" ? cue.step.action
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
