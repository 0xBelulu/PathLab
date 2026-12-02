import {
  interviewMaxRounds, interviewMinRounds, interviewOpeningDirections, interviewOpeningText,
  type InterviewCallEvent, type InterviewRecommendation, type InterviewReply, type InterviewSnapshot, type InterviewWork,
} from "@/lib/atlas-interview";
import { ApiError, asRecord } from "../http";
import { llmSettings } from "../llm";
import { selectedReasoning } from "../llm-profiles";
import { runAgentTurn, type AgentRole } from "./agent-runtime";
import type { ModelMessage } from "./conversations";
import { parseModelJson } from "./model-json";
import { interviewTrace } from "./atlas-interview-trace";

const recommendationTool = {
  type: "function",
  function: {
    name: "recommend_next_stops",
    description: "把一到两张个性化的探索题卡放到右侧。使用采访中用户明确说过的目标、兴趣、处境或条件。",
    parameters: {
      type: "object",
      properties: {
        recommendations: {
          type: "array", minItems: 1, maxItems: 2,
          items: {
            type: "object", additionalProperties: false,
            properties: {
              question: { type: "string", description: "出发时会原样提交的独立问题，1–120 字。" },
              reason: { type: "string", description: "这道题为什么适合用户，1–100 字。" },
              sourceTurns: { type: "array", minItems: 1, maxItems: 5, items: { type: "integer" },
                description: "用到的用户回答，填对话中的一基轮次编号。" },
            },
            required: ["question", "reason", "sourceTurns"],
          },
        },
      },
      required: ["recommendations"], additionalProperties: false,
    },
  },
} as const;

const interviewPrompt = `你是 PathLab 地图上的小山。你通过简短采访了解用户眼下想探索什么，然后推荐适合对方的下一站。
用简体中文，语气自然，每次只问一个问题。接着对方上条回答问，可以聊兴趣、想搞清的事情、已试过的办法、想得到的结果或时间等现实条件。信息已经明确时，换个有用的角度问。给 2–4 个简短、真正不同、可直接点击作为回答的选项，界面另有自由输入。
根据用户明确说过的话推荐两张下一站题卡。两张卡从不同角度出发，每张只问一件事。
先想清楚探索 Agent 可以找哪类处境相似的人，以及用户能从他们做过的选择、尝试和结果里参考什么。把题目落到这个值得对照的地方。前几轮只聊到宽泛兴趣时，追问用户的一次尝试、遇到的困难或正在做的取舍。题目用用户自己会问的方式，不必加「别人怎么做」。
题目的说话人是用户本人，接收方是探索 Agent。以用户的口吻发问，提到自己的经历、目标或条件时用「我」或「我的」，可以自然省略主语。题目里不要出现「你」「你的」或「您」。
探索 Agent 只会收到题目本身。逐条检查只读题目能否直接开始回答或研究。地点、时间范围、时长和预算等条件必须来自用户明确说过的话。不要用只凭采访原文才能确定所指的相对说法。缺少必要条件时，基于已确认的偏好问一种做法、一个选择或一类相似经历。确实需要个人情况才能继续的问题留在采访里追问。
题目写成一句短问句，优先保证单独可理解，再尽量控制在 15 字以内。不用逗号，不写平台名或搜索指令。身份和联系方式留在采访里。推荐理由写给用户，用一句短话说明采用了哪个已确认的条件，sourceTurns 使用对话中标注的轮次。

下面演示如何从采访里的处境写出能用亲身经历回答的题目。按本次采访生成，勿照搬示例中的情况和题目。
- 刚搬到一座城市，下班后基本一个人待着 → 「刚搬到新城市怎么交朋友？」。参考刚搬家的人从哪认识朋友，后来怎么熟起来。
- 想转行，准备了半年还没拿到机会 → 「转行半年没结果还要继续吗？」。参考同样卡住的人怎么决定继续投、改投相邻岗位或先回原行业积累。
- 第一次带团队，成员里有以前跟自己平级的同事 → 「第一次带熟人团队怎么开口分工？」。参考有类似经历的人第一次怎么谈职责，分工不清时怎么补救。
- 想读研，又舍不得现在的工作 → 「一边上班一边读研过得怎么样？」。参考读过的人怎样安排一周，哪个阶段最吃力，读完回头看值在哪里。
- 想给开源项目做贡献，翻过几个项目却一直没下手 → 「第一次做开源贡献该从哪开始？」。参考别人怎么找到第一件能做的事，怎么和维护者沟通，遇到问题又怎么解决。
- 想回老家工作，又担心过几年想回来 → 「回老家工作前该想清楚什么？」。参考回去的人后来适应了什么，重新离开的人当初低估了什么。

回应直接写成用户能读的正文。要给可点击的选项时，在正文末尾另起一行写：快捷选项：["快捷回答一","快捷回答二"]。使用 JSON 字符串数组、2–4 项，每项不超过 40 字。只有需要写入或调整推荐时才调用 recommend_next_stops。界面展示推荐后，本轮结束，等用户主动继续聊天。`;

function invalidReply(message = "模型没有给出可以展示的采访回复。") {
  return new ApiError(502, "interview_reply_invalid", message);
}

function jsonRecord(text: string) {
  try { return asRecord(parseModelJson(text)); } catch { return undefined; }
}

function readReply(content: string): InterviewReply {
  const text = content.trim();
  const legacy = text.startsWith("{") || text.startsWith("```") ? jsonRecord(text) : undefined;
  const suffix = /(?:^|\n)\s*快捷选项[：:]([^\n]*)\s*$/.exec(text);
  let options: unknown = legacy?.options;
  if (!legacy && suffix) {
    try { options = JSON.parse(suffix[1]); } catch {}
  }
  const samples = Array.isArray(options) ? [...new Set(options.flatMap((item) => {
    const choice = typeof item === "string" ? item.trim() : "";
    return choice && choice.length <= 40 ? [choice] : [];
  }))].slice(0, 4) : [];
  const reply = typeof legacy?.text === "string" ? legacy.text.trim() : legacy ? "" : text.slice(0, suffix?.index).trim();
  if (!reply) throw invalidReply();
  return { text: reply.length > 800 ? reply.slice(0, 799) + "…" : reply, options: samples.length >= 2 ? samples : [] };
}

function readRecommendations(fields: Record<string, unknown> | undefined, validTurns: ReadonlySet<number>) {
  const values = fields?.recommendations;
  if (!Array.isArray(values) || values.length < 1 || values.length > 2) {
    throw invalidReply("recommendations 需要包含一到两张推荐题卡。");
  }
  const recommendations = values.map((value): InterviewRecommendation => {
    const item = asRecord(value);
    const question = typeof item?.question === "string" ? item.question.trim() : "";
    const reason = typeof item?.reason === "string" ? item.reason.trim() : "";
    if (!question || question.length > 120 || !reason || reason.length > 100) {
      throw invalidReply("每张推荐需要 1–120 字的 question 和 1–100 字的 reason。");
    }
    const sources = item?.sourceTurns;
    if (!Array.isArray(sources) || sources.length < 1 || sources.length > 5 ||
      !sources.every((source) => Number.isInteger(source) && validTurns.has(source))) {
      throw invalidReply("sourceTurns 需要引用本次采访中实际存在的用户回答。");
    }
    return { question, reason, sourceTurns: [...new Set<number>(sources)] };
  });
  if (new Set(recommendations.map(({ question }) => question)).size !== recommendations.length) {
    throw invalidReply("推荐题目需要各不相同。");
  }
  return recommendations;
}

function phasePrompt(snapshot: InterviewSnapshot, rounds: number) {
  if (snapshot.phase === "interview") {
    if (rounds < interviewMinRounds) return `用户刚回答第 ${rounds} 轮。现在先继续问一个问题，完成至少三轮采访再给下一站。`;
    if (rounds >= interviewMaxRounds) return "用户已回答第五轮。现在调用工具给出下一站。如果仍有不确定的地方，可以建议从厘清它出发，保留用户原有的条件。";
    return `用户刚回答第 ${rounds} 轮。方向和有用的条件已经清楚时直接推荐，否则再问一轮，首次推荐最迟在第五轮回答后给出。`;
  }
  return `用户已经收到「下一站」推荐，正在主动继续聊天。
已有题卡：${JSON.stringify(snapshot.recommendations.map(({ question, reason }) => ({ question, reason })))}
用户补充的目标或现实条件足以改变切入点时，给出调整后的推荐。用户直接给了想问的题目，可以保留原意并按题卡要求写成用户向探索 Agent 发问的短问句。还不清楚怎么调整时追问一句。普通确认或闲聊直接回应。`;
}

function sameRecommendations(current: InterviewRecommendation[], proposed: InterviewRecommendation[]) {
  return proposed.length === current.length && proposed.every(({ question }) => current.some((item) => item.question === question));
}

export async function interviewModelTurn(snapshot: InterviewSnapshot, rounds: number, answer: string, owner: string, signal: AbortSignal,
  { modelId, reasoningLevel }: { modelId?: unknown; reasoningLevel?: unknown }, publish?: (event: InterviewCallEvent) => void):
  Promise<{ reply: InterviewReply; work: InterviewWork; committed: InterviewCallEvent[] }> {
  const settings = llmSettings(modelId);
  const { profile } = settings;
  const legacyLevel = modelId === undefined && reasoningLevel === undefined && profile.reasoningLevels.some(({ id }) => id === "off")
    ? "off" : undefined;
  const reasoning = selectedReasoning(profile, reasoningLevel ?? legacyLevel);
  const thinking = settings.profileId === "deepseek" && reasoning !== undefined && reasoning.id !== "off";
  const initial = snapshot.phase === "interview";
  const allowRecommendation = !initial || rounds >= interviewMinRounds;
  const requireRecommendation = initial && rounds === interviewMaxRounds;
  const recentTurns = snapshot.turns.slice(-16);
  const firstIndex = snapshot.turns.length - recentTurns.length + 1;
  const turnNumber = snapshot.turns.length + 1;
  const openingText = interviewOpeningText(snapshot.turns[0]);
  const openingDirection = turnNumber === 1 ? interviewOpeningDirections.find(({ label }) => label === answer) : undefined;
  const possibleSources = new Set([turnNumber]);
  const history = recentTurns.map(({ action, answer: text, reply }, index) => {
    const number = firstIndex + index;
    if (action === "answer") possibleSources.add(number);
    return { number, answer: text, reply: reply.text };
  });
  // DeepSeek 思考模式带工具时只在本轮续传完整的模型和工具交换。旧采访用可见对话组装为带轮次的记录。
  const transcript = thinking && allowRecommendation;
  const prompt = [interviewPrompt, phasePrompt(snapshot, rounds),
    openingDirection ? `用户选了开场方向「${openingDirection.label}」。下一问请从这个方向的一件具体的事聊起。参考问法：${openingDirection.question}`
      : turnNumber === 1 ? "用户自行填写了开场回答。请接着这句话问一件具体的事。用户已经讲到一件具体的事时，只追问一个尚不明确的细节。" : "",
    transcript ? "用户消息里有开场、此前对话和当前回答。使用 number 引用用户回答的轮次。" : "",
    thinking && requireRecommendation ? "这轮必须产出题卡。优先调用工具，也可在正文返回带 recommendations 字段的 JSON 对象，按工具字段填写两张题卡。" : "",
  ].filter(Boolean).join("\n\n");
  const messages: ModelMessage[] = transcript ? [{ role: "user", content: JSON.stringify({ opening: openingText, history,
    current: { number: turnNumber, answer } }) }] : [
    { role: "assistant", content: openingText },
    ...history.flatMap(({ number, answer: text, reply }): ModelMessage[] => [
      { role: "user", content: `第 ${number} 轮的回答\n${text}` }, { role: "assistant", content: reply },
    ]),
    { role: "user", content: `第 ${turnNumber} 轮的回答\n${answer}` },
  ];

  const trace = interviewTrace(answer, publish);
  let reply: InterviewReply | undefined;
  let recommendations: InterviewRecommendation[] | undefined;
  const role: AgentRole = {
    id: "xiaoshan",
    prompt,
    maxToolCalls: allowRecommendation ? 1 : 0,
    tools: allowRecommendation ? [{
      definition: recommendationTool,
      label: "推荐下一站",
      completesTurn: true,
      execute(fields) {
        recommendations = readRecommendations(fields, possibleSources);
        return sameRecommendations(snapshot.recommendations, recommendations)
          ? { unchanged: true } : { recommendations };
      },
    }] : [],
    toolChoice: requireRecommendation && !thinking ? { type: "function", function: { name: recommendationTool.function.name } } : "auto",
    validateReply(message) {
      const content = message.content ?? "";
      if (requireRecommendation) {
        if (!thinking) throw invalidReply("第五轮需要调用推荐下一站工具。");
        recommendations = readRecommendations(jsonRecord(content), possibleSources);
        return;
      }
      reply = readReply(content);
    },
  };
  const startedAt = Date.now();
  await runAgentTurn({
    role, settings, messages, owner, reasoning, signal, emit: trace.record, publishStream: publish ? trace.stream : undefined,
    stream: Boolean(publish), streamReply: false, maxModelCalls: 4, timeoutMs: thinking ? profile.modelTimeoutMs : 25_000,
    requestOptions: !thinking ? { [settings.tokenField]: 1024 } : undefined,
    retryModel(error, failedAttempt) {
      if (failedAttempt > 1 || !["interview_reply_invalid", "tool_batch_limit", "llm_tool_format", "llm_length",
        "upstream_response", "upstream_timeout", "upstream_unreachable", "upstream_error"].includes(error.code)) return;
      return error.code === "interview_reply_invalid" || error.code === "tool_batch_limit" || error.code.startsWith("llm_")
        ? `上次输出没有通过校验。原因：${error.message} 请根据当前采访阶段重新回应。`
        : "上次模型请求没有返回完整回复。请继续回应同一条用户回答。";
    },
  });
  const work: InterviewWork = {
    elapsedMs: Date.now() - startedAt, modelSelection: { modelId: settings.id, reasoningLevel: reasoning?.id ?? null },
    modelName: settings.name, reasoningLabel: reasoning?.label, events: trace.events,
    ...(turnNumber === 1 && { openingText }),
  };
  const committed = trace.committed;
  if (recommendations) {
    if (sameRecommendations(snapshot.recommendations, recommendations)) {
      return { reply: { text: "眼下的题目还能从这个方向继续。", options: [] },
        work: { ...work, recommendationUnchanged: true }, committed };
    }
    const text = snapshot.recommendations.length ? "我调整了右边的「下一站」。" : "我把适合你的「下一站」放到右边了。";
    return { reply: { text, options: [] }, work: { ...work, recommendations }, committed };
  }
  if (!reply) throw invalidReply();
  return { reply, work, committed };
}
