import type { CanvasActionBatch } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import type { ConversationSummary, ProbeEvent } from "@/lib/probe-events";
import { reduceChat, type Chat } from "@/lib/client/chat-state";
import type { DebugFrame } from "@/lib/client/debug-probe";

export const tutorialTracks = [
  {
    id: "tutorial-math",
    prompt: "高数到底要怎么学？",
    description: "学生向 · 看考前复习卡在哪儿，再读阿渡后来怎么过关",
  },
  {
    id: "tutorial-passion",
    prompt: "人一定要找到自己热爱的事吗？",
    description: "人生/职场向 · 看热爱变成工作后的难处，也看看别人怎么选",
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
};

type TutorialPhase = "orient_workspace" | "playing_turn0" | "stage_turn1" | "playing_turn1" | "explore";
export type TutorialTrackScript = {
  id: TutorialTrackId;
  title: string;
  starterPrompt: string;
  recommendedSubmission: CanvasActionBatch;
  turn0Frames: DebugFrame[];
  turn1Frames: DebugFrame[];
  turn0Experiences: ExperienceCollection;
  turn1Experiences: ExperienceCollection;
};

export async function loadTutorialTrack(id: TutorialTrackId): Promise<TutorialTrackScript> {
  const script = id === "tutorial-math"
    ? await import("./tutorial-scripts/math.json")
    : await import("./tutorial-scripts/passion.json");
  return script.default as TutorialTrackScript;
}

export function tutorialSecondMessage(script: TutorialTrackScript) {
  const event = script.turn1Frames[0]?.event;
  return event?.type === "run.start" ? event.message ?? "画布念头" : "画布念头";
}

type TutorialSummary = ConversationSummary & {
  atlas: NonNullable<ConversationSummary["atlas"]> & { turn: 1 | 2 };
};

type TutorialExploration = {
  script?: TutorialTrackScript;
  slot: number;
  phase: TutorialPhase;
  chat: Chat;
  firstTurn?: Chat;
  summary?: TutorialSummary;
};

type TutorialState = {
  activeId?: TutorialExplorationId;
  explorations: Partial<Record<TutorialExplorationId, TutorialExploration>>;
};

export const emptyTutorial: TutorialState = { explorations: {} };

type TutorialAction =
  | { type: "prepare" | "start"; script: TutorialTrackScript }
  | { type: "seed-atlas"; companion?: TutorialTrackScript; at: number }
  | { type: "second"; id: TutorialTrackId; message: string }
  | { type: "frame"; id: TutorialTrackId; turn: 1 | 2; event: ProbeEvent }
  | { type: "finish" | "revert"; id: TutorialTrackId; at: number }
  | { type: "open" | "delete"; id: TutorialExplorationId }
  | { type: "rename"; id: TutorialExplorationId; title: string; at: number };

function finishedExploration(current: TutorialExploration, script: TutorialTrackScript, at: number): TutorialExploration {
  const { chat, firstTurn, phase, slot, summary } = current;
  const isFirst = phase === "playing_turn0";
  const completed = isFirst ? chat : { ...chat, turns: chat.turns.map((turn) => turn.id === 2 ? { ...turn, revertible: true } : turn) };
  return {
    ...current, phase: isFirst ? "stage_turn1" : "explore",
    chat: completed, firstTurn: isFirst ? chat : firstTurn,
    summary: {
      id: script.id, title: summary?.title ?? script.title, updatedAt: at, revision: chat.experiences?.revision ?? 0, status: "ready",
      atlas: { slot, turn: isFirst ? 1 : 2, question: script.starterPrompt },
    },
  };
}

function recordedTurn(chat: Chat, id: number, message: string, frames: readonly DebugFrame[]) {
  return frames.reduce((current, { event }) => reduceChat(current, { type: "event", id, event }),
    reduceChat(chat, { type: "submit", id, message }));
}

function recordedExploration(script: TutorialTrackScript, at: number): TutorialExploration {
  const firstTurn = recordedTurn({ turns: [] }, 1, script.starterPrompt, script.turn0Frames);
  const chat = recordedTurn(firstTurn, 2, tutorialSecondMessage(script), script.turn1Frames);
  return finishedExploration({ script, slot: atlasSlots[script.id], phase: "playing_turn1", chat, firstTurn }, script, at);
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
    slot, phase: "explore",
    chat: {
      conversationId: tutorialTimeId, experiences,
      turns: [{ id: 1, message: question, status: "done", entries: [
        { kind: "assistant", id: "time-summary", text: "这个示例选择先留两小时练习，余下一小时用来休息。" },
      ] }],
    },
    summary: { id: tutorialTimeId, title: "多出的三小时怎么用", updatedAt: at, revision: experiences.revision, status: "ready",
      atlas: { slot, turn: 1, question } },
  };
}

export function reduceTutorial(state: TutorialState, action: TutorialAction): TutorialState {
  if (action.type === "seed-atlas") {
    const { companion, at } = action;
    const explorations = { ...state.explorations };
    if (companion && explorations[companion.id]?.phase !== "explore") {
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
      script, slot, phase: action.type === "prepare" ? "orient_workspace" : "playing_turn0",
      chat: reduceChat({ turns: [] }, { type: "submit", id: 1, message: script.starterPrompt }),
    } } };
  }

  const { id } = action;
  const current = state.explorations[id];
  if (!current) return state;
  const update = (exploration: TutorialExploration): TutorialState => ({
    ...state, explorations: { ...state.explorations, [id]: exploration },
  });
  const { chat, firstTurn, phase, script, summary } = current;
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
    case "second":
      return phase === "stage_turn1" ? update({ ...current, phase: "playing_turn1",
        chat: reduceChat(chat, { type: "submit", id: 2, message: action.message }) }) : state;
    case "frame":
      return phase === (action.turn === 1 ? "playing_turn0" : "playing_turn1")
        ? update({ ...current, chat: reduceChat(chat, { type: "event", id: action.turn, event: action.event }) })
        : state;
    case "finish":
      return script && (phase === "playing_turn0" || phase === "playing_turn1")
        ? update(finishedExploration(current, script, action.at)) : state;
    case "revert":
      return firstTurn && phase === "explore" && summary ? update({
        ...current, phase: "stage_turn1", chat: { ...firstTurn, revertedAtRevision: action.at },
        summary: { ...summary, updatedAt: action.at, revision: firstTurn.experiences?.revision ?? 0, atlas: { ...summary.atlas, turn: 1 } },
      }) : state;
  }
}
