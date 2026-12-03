import { interviewQuestionGroup, type InterviewTurn } from "@/lib/atlas-interview";
import type { AgentActivityEvent } from "@/lib/client/agent-turn";
import type { DebugFrame } from "@/lib/client/debug-probe";

// 从录制中提取问答、思考摘录、耗时和推荐，使用教程专用标识。
export const interviewTutorialTurns: readonly (InterviewTurn & { guide: { choose: string; reply: string } })[] = [
  {
    id: "tutorial-interview-1", action: "answer", answer: "我接下来想试的事",
    guide: { choose: "选一件想聊的事", reply: "看看小山怎么把「想试的事」问得更具体。" },
    reply: {
      text: "「想试的事」范围挺大，先挑一个离你最近的切入面。\n\n有没有哪件事你已经想过几次，最近想先试上一小步？",
      options: ["一项想了很久还没学的手艺", "把囤着的想法做成一个小作品", "先动手改善作息或身体状态", "去接触一批平时碰不到的人"],
    },
    work: {
      elapsedMs: 3551, modelName: "DeepSeek", reasoningLabel: "高",
      reasoningText: "用户第1轮回答是选了开场方向「我接下来想试的事」。我需要继续采访，问一个问题。\n\n先想选项：能把精力用在哪些类事情上？既然用户说「我接下来想试的事」，可以给几个常见类别：学个手艺/技能、做点小副业、身体/运动、创作类产出（写作、拍视频）、出去走走/社交新圈子。",
    },
  },
  {
    id: "tutorial-interview-2", action: "answer", answer: "去接触一批平时碰不到的人",
    guide: { choose: "说清你想试什么", reply: "小山会给出几种认识新朋友的办法。看看哪种适合先试一次。" },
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
      elapsedMs: 6151, modelName: "DeepSeek", reasoningLabel: "高",
      reasoningText: "用户第二轮回答：想接触一批平时碰不到的人。现在给出 2–3 个不同的方向，每个含一件上手能试的小事或产物，然后问哪项有兴趣。\n\n方向设计（不同角度，容易小规模试做）：兴趣型社群，报名一次本地兴趣活动。熟人小聚会，请一位朋友带你去他的朋友圈聚会。深度交流局，去一次读书会或分享会。",
    },
  },
  {
    id: "tutorial-interview-3", action: "answer", answer: "先试兴趣活动，去一次现场",
    guide: { choose: "挑一个想先试的办法", reply: "你选了兴趣活动。小山接下来会问你希望这次去现场有什么收获。" },
    reply: {
      text: "去现场这一步有了。再问一句，好把下一站定得更准。\n\n第一次去这种兴趣活动，你更希望带走什么？",
      options: ["先熟悉气氛，不勉强说话", "认识一两个能再联系的人", "找到愿意长期混的圈子"],
    },
    work: {
      elapsedMs: 5542, modelName: "DeepSeek", reasoningLabel: "高",
      reasoningText: "用户已经选定了具体方向：去一次兴趣活动现场。可以问他第一次去希望得到什么：只想先熟悉气氛，想认识一两个人，还是想找到能长期去的圈子。\n\n这会实质影响推荐。就问这一件事，保持简短。",
    },
  },
  {
    id: "tutorial-interview-4", action: "answer", answer: "认识一两个能再联系的人",
    guide: { choose: "说说这次想有什么收获", reply: "小山会根据你选的活动和目标，给出两张「下一站」题卡。" },
    reply: { text: "我把适合你的「下一站」放到右边了。", options: [] },
    work: {
      elapsedMs: 2764, modelName: "DeepSeek", reasoningLabel: "高",
      reasoningText: "用户明确：兴趣活动，第一次去现场，目标认识一两个能再联系的人。条件够了，直接推荐两张题卡。\n\n卡1：认识人 →「第一次去兴趣活动怎么开口搭话？」\n卡2：后续联系 →「活动上加的人之后怎么再约？」\n\n题卡只问一件事，要落到探索时能找到处境相似的人。",
      recommendations: [
        { question: "第一次去兴趣活动怎么开口搭话？", reason: "按你选的兴趣活动首次到场的场景，参考同样第一次去的人怎么破冰。", sourceTurns: [2, 3, 4] },
        { question: "活动上加的人之后怎么再约？", reason: "你想认识一两个能再联系的人，这道题看别人怎么把一面之缘接下去。", sourceTurns: [4] },
      ],
    },
  },
];

export function interviewTutorialFrames(turn: InterviewTurn, reducedMotion: boolean): DebugFrame<AgentActivityEvent>[] {
  const id = turn.id;
  const thought = turn.work?.reasoningText ?? "";
  const reply = interviewQuestionGroup(turn.reply).text;
  const label = turn.work?.reasoningLabel;
  const thoughtChunks = reducedMotion ? [thought].filter(Boolean) : thought.match(/[\s\S]{1,14}/gu) ?? [];
  const replyChunks = reducedMotion ? [reply].filter(Boolean) : reply.match(/[\s\S]{1,12}/gu) ?? [];
  const replyAt = 160 + Math.max(1000, thoughtChunks.length * 105 + 370);
  return [
    { at: 0, event: { type: "model.start", id, model: turn.work?.modelName ?? "采访", input: undefined,
      reasoning: label ? { id: "", label } : undefined } },
    ...thoughtChunks.map((text, index): DebugFrame<AgentActivityEvent> => ({
      at: 160 + index * 105, event: { type: "model.stream", id, update: { kind: "reasoning", text } },
    })),
    { at: replyAt, event: { type: "model.stream", id, update: { kind: "phase", phase: "answer" } } },
    ...replyChunks.map((text, index): DebugFrame<AgentActivityEvent> => ({
      at: replyAt + 90 + index * 70, event: { type: "assistant.delta", id, text },
    })),
  ];
}
