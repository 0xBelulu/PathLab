import type { CanvasActionBatch } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import type { ConversationSummary, ProbeEvent } from "@/lib/probe-events";
import { reduceChat, type Chat } from "@/lib/client/chat-state";
import type { DebugFrame } from "@/lib/client/debug-probe";

export const tutorialRiemannId = "tutorial-riemann";
export const tutorialAccountId = "pathlab-tutorial";
export type TutorialChapter = "intro" | "interview" | "message" | "group-chat";
export const tutorialTracks = [
  {
    id: tutorialRiemannId,
    prompt: "我花了五年去研究黎曼猜想，结果发现被claude证明了",
    description: "从核对 AI 证明的消息，到把五年的积累整理成一份半年研究计划",
  },
  {
    id: "tutorial-math",
    prompt: "高数到底要怎么学？",
    description: "学生向 · 对照考前经历，再按手头资料排一张四周清单",
  },
  {
    id: "tutorial-passion",
    prompt: "人一定要找到自己热爱的事吗？",
    description: "人生/职场向 · 看别人怎么理解热爱，再做一份三列盘点",
  },
] as const;

export type TutorialTrackId = typeof tutorialTracks[number]["id"];
export const tutorialTimeId = "tutorial-time";
export type TutorialExplorationId = TutorialTrackId | typeof tutorialTimeId;

export function tutorialCompanion(id: TutorialTrackId): TutorialTrackId {
  return id === "tutorial-math" ? "tutorial-passion" : "tutorial-math";
}

const atlasSlots: Record<TutorialExplorationId, number> = {
  "tutorial-math": 0,
  "tutorial-passion": 1,
  [tutorialTimeId]: 2,
  [tutorialRiemannId]: 3,
};

type TutorialPhase = "orient" | "playing" | "awaiting_submission" | "complete";
type TutorialTurn = {
  frames: DebugFrame[];
  submission?: CanvasActionBatch;
};

export type TutorialTrackScript = {
  id: TutorialTrackId;
  title: string;
  starterPrompt: string;
  turns: TutorialTurn[];
};

export async function loadTutorialTrack(id: TutorialTrackId): Promise<TutorialTrackScript> {
  if (id === tutorialRiemannId) return (await import("./tutorial-scripts/riemann.json")).default as TutorialTrackScript;
  const script = id === "tutorial-math"
    ? await import("./tutorial-scripts/math.json")
    : await import("./tutorial-scripts/passion.json");
  return script.default as TutorialTrackScript;
}

export function tutorialTurnMessage(turn: TutorialTurn) {
  const event = turn.frames[0]?.event;
  if (event?.type !== "run.start" || !event.message) throw new Error("示例缺少本轮探索的输入。");
  return event.message;
}

export function tutorialTurnCanvas(turn: TutorialTurn) {
  const frame = turn.frames.findLast(({ event }) => event.type === "experiences.update");
  if (frame?.event.type !== "experiences.update") throw new Error("示例缺少本轮探索的画布。");
  return frame.event.experiences;
}

const receiptCards = {
  respond_thought: "thoughts",
  answer: "questions",
  continue_exploration: "continuations",
  share_experiment: undefined,
} as const;

function applyTutorialReceipts(experiences: ExperienceCollection | undefined, submission: CanvasActionBatch | undefined, next: TutorialTurn) {
  if (!experiences || !submission) return experiences;
  const recorded = tutorialTurnCanvas(next);
  let canvas = experiences;
  for (const { type, id, version } of submission.actions) {
    const field = receiptCards[type];
    if (!field) continue;
    const matches = (card: { id: string; version: number }) => card.id === id && card.version === version;
    const receipt = recorded[field]?.find(matches);
    const cards = canvas[field];
    // 只提前显示已发送卡片的回执，本轮新增内容仍随录制逐步出现。
    if (receipt && cards) canvas = { ...canvas, [field]: cards.map((card) => matches(card) ? receipt : card) };
  }
  return canvas;
}

type TutorialExploration = {
  script?: TutorialTrackScript;
  slot: number;
  phase: TutorialPhase;
  chat: Chat;
  checkpoints: Chat[];
  summary?: ConversationSummary & { atlas: NonNullable<ConversationSummary["atlas"]> };
};

export type TutorialState = {
  activeId?: TutorialExplorationId;
  explorations: Partial<Record<TutorialExplorationId, TutorialExploration>>;
};

export const emptyTutorial: TutorialState = { explorations: {} };

type TutorialAction =
  | { type: "prepare" | "start"; script: TutorialTrackScript }
  | { type: "open-recording"; script: TutorialTrackScript; through: number; at: number }
  | { type: "seed-atlas"; companion?: TutorialTrackScript; at: number }
  | { type: "play"; id: TutorialTrackId; turn: number }
  | { type: "frame"; id: TutorialTrackId; turn: number; event: ProbeEvent }
  | { type: "finish"; id: TutorialTrackId; turn: number; at: number }
  | { type: "revert"; id: TutorialTrackId; at: number }
  | { type: "open" | "delete"; id: TutorialExplorationId }
  | { type: "rename"; id: TutorialExplorationId; title: string; at: number };

function savedExploration(current: TutorialExploration, script: TutorialTrackScript, checkpoints: Chat[], at: number): TutorialExploration {
  const saved = checkpoints.at(-1)!;
  const count = saved.turns.length;
  const revision = saved.experiences?.revision ?? 0;
  return {
    ...current, phase: count < script.turns.length ? "awaiting_submission" : "complete",
    checkpoints, chat: { ...saved, turns: saved.turns.map((turn) => ({
      ...turn, revertible: count > 1 && turn.id === count ? true : undefined,
    })) },
    summary: {
      id: script.id, title: current.summary?.title ?? script.title, updatedAt: at, revision, status: "ready",
      atlas: { slot: current.slot, question: script.starterPrompt },
    },
  };
}

function recordedTurn(chat: Chat, id: number, message: string, frames: readonly DebugFrame[]) {
  return frames.reduce((current, { event }) => reduceChat(current, { type: "event", id, event }),
    reduceChat(chat, { type: "submit", id, message }));
}

function recordedExploration(script: TutorialTrackScript, at: number, through = script.turns.length): TutorialExploration {
  let chat: Chat = { turns: [] };
  const checkpoints = script.turns.slice(0, through).map((turn, index) => {
    chat = recordedTurn(chat, index + 1, tutorialTurnMessage(turn), turn.frames);
    return chat;
  });
  return savedExploration({ script, slot: atlasSlots[script.id], phase: "complete", chat, checkpoints }, script, checkpoints, at);
}

function timeExploration(at: number): TutorialExploration {
  const question = "如果每周多出三个小时，我会怎么用？";
  const slot = atlasSlots[tutorialTimeId];
  const thought = {
    id: "plan-three-hours", version: 1, title: "先留一段时间给搁置的事",
    intro: "多出来的三个小时，可以先留一段给一直想做的事，再把剩下的时间分给休息和见朋友。",
    branches: [{ id: "practice", label: "留两小时练习" }, { id: "rest", label: "先留时间休息" }],
    response: { choices: ["practice"] },
  };
  const experiences: ExperienceCollection = { query: question, revision: 1, groups: [], items: [], thoughts: [thought], order: [`thought:${thought.id}`] };
  return {
    slot, phase: "complete", checkpoints: [],
    chat: {
      conversationId: tutorialTimeId, experiences,
      turns: [{ id: 1, message: question, status: "done", entries: [
        { kind: "assistant", id: "time-summary", text: "这个示例选择先留两小时练习，余下一小时用来休息。" },
      ] }],
    },
    summary: { id: tutorialTimeId, title: "多出的三小时怎么用", updatedAt: at, revision: experiences.revision, status: "ready",
      atlas: { slot, question } },
  };
}

export function reduceTutorial(state: TutorialState, action: TutorialAction): TutorialState {
  if (action.type === "open-recording") {
    const { script, at, through } = action;
    const opening = recordedExploration({ ...script, title: script.starterPrompt }, at, through);
    return { activeId: script.id, explorations: { ...state.explorations, [script.id]: opening } };
  }
  if (action.type === "seed-atlas") {
    const { companion, at } = action;
    const explorations = { ...state.explorations };
    if (companion && explorations[companion.id]?.phase !== "complete") {
      explorations[companion.id] = recordedExploration(companion, at);
    }
    explorations[tutorialTimeId] ??= timeExploration(at);
    for (const { id } of tutorialTracks) {
      const entry = explorations[id];
      if (!entry?.summary) continue;
      const slot = atlasSlots[id];
      explorations[id] = { ...entry, slot, summary: { ...entry.summary, atlas: { ...entry.summary.atlas, slot } } };
    }
    return { ...state, explorations };
  }
  if ("script" in action) {
    const { script } = action;
    const previous = state.explorations[script.id];
    const slot = previous?.slot ?? (state.explorations[tutorialTimeId] ? atlasSlots[script.id]
      : Object.values(state.explorations).some((item) => item.slot === 0) ? 1 : 0);
    return { activeId: script.id, explorations: { ...state.explorations, [script.id]: {
      script, slot, phase: action.type === "prepare" ? "orient" : "playing", checkpoints: [],
      chat: reduceChat({ turns: [] }, { type: "submit", id: 1, message: script.starterPrompt }),
    } } };
  }

  const { id } = action;
  const current = state.explorations[id];
  if (!current) return state;
  const update = (exploration: TutorialExploration): TutorialState => ({
    ...state, explorations: { ...state.explorations, [id]: exploration },
  });
  const { chat, checkpoints, phase, script, summary } = current;
  const turn = chat.turns.length;
  switch (action.type) {
    case "open":
      return { ...state, activeId: id };
    case "delete": {
      const explorations = { ...state.explorations };
      delete explorations[id];
      return { explorations, activeId: state.activeId === id ? undefined : state.activeId };
    }
    case "rename":
      return summary ? update({ ...current, summary: { ...summary, title: action.title, updatedAt: action.at } }) : state;
    case "play": {
      if (!script || phase !== "awaiting_submission" || action.turn !== turn + 1) return state;
      const next = script.turns[turn];
      if (!next) return state;
      const experiences = applyTutorialReceipts(chat.experiences, script.turns[turn - 1]?.submission, next);
      return update({ ...current, phase: "playing",
        chat: reduceChat({ ...chat, experiences }, { type: "submit", id: action.turn, message: tutorialTurnMessage(next) }) });
    }
    case "frame":
      return phase === "playing" && action.turn === turn
        ? update({ ...current, chat: reduceChat(chat, { type: "event", id: action.turn, event: action.event }) })
        : state;
    case "finish":
      return script && phase === "playing" && action.turn === turn && chat.turns.at(-1)?.status === "done"
        ? update(savedExploration(current, script, [...checkpoints, chat], action.at)) : state;
    case "revert": {
      if (!script || phase === "playing" || checkpoints.length < 2) return state;
      const restored = savedExploration(current, script, checkpoints.slice(0, -1), action.at);
      return update({ ...restored, chat: { ...restored.chat, revertedAtRevision: action.at } });
    }
  }
}
