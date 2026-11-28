import type { CanvasActionBatch } from "@/lib/canvas-interactions";
import type { ExperienceCollection } from "@/lib/experiences";
import type { ConversationSummary, ProbeEvent } from "@/lib/probe-events";
import { reduceChat, type Chat } from "@/lib/client/chat-state";
import type { DebugFrame } from "@/lib/client/debug-probe";

export const tutorialTracks = [
  {
    id: "tutorial-math",
    prompt: "高数到底要怎么学？",
    description: "学生向 · 先拆卡点，再看同类人与考前时间小实验",
  },
  {
    id: "tutorial-passion",
    prompt: "人一定要找到自己热爱的事吗？",
    description: "人生/职场向 · 先分清「热爱与必须」，再看四类真实抉择",
  },
] as const;

export type TutorialTrackId = typeof tutorialTracks[number]["id"];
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

type TutorialSummary = ConversationSummary & {
  atlas: NonNullable<ConversationSummary["atlas"]> & { turn: 1 | 2 };
};

type TutorialExploration = {
  script: TutorialTrackScript;
  slot: number;
  phase: TutorialPhase;
  chat: Chat;
  firstTurn?: Chat;
  summary?: TutorialSummary;
};

type TutorialState = {
  activeId?: TutorialTrackId;
  explorations: Partial<Record<TutorialTrackId, TutorialExploration>>;
};

export const emptyTutorial: TutorialState = { explorations: {} };

type TutorialAction =
  | { type: "prepare" | "start"; script: TutorialTrackScript }
  | { type: "second"; id: TutorialTrackId; message: string }
  | { type: "frame"; id: TutorialTrackId; turn: 1 | 2; event: ProbeEvent }
  | { type: "finish" | "revert"; id: TutorialTrackId; at: number }
  | { type: "open" | "delete"; id: TutorialTrackId }
  | { type: "rename"; id: TutorialTrackId; title: string; at: number };

export function reduceTutorial(state: TutorialState, action: TutorialAction): TutorialState {
  if ("script" in action) {
    const { script } = action;
    const previous = state.explorations[script.id];
    const slot = previous?.slot ?? (Object.values(state.explorations).some((item) => item.slot === 0) ? 1 : 0);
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
  const { chat, firstTurn, phase, script, slot, summary } = current;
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
    case "finish": {
      if (phase !== "playing_turn0" && phase !== "playing_turn1") return state;
      const isFirst = phase === "playing_turn0";
      const completed = isFirst ? chat : { ...chat, turns: chat.turns.map((turn) => turn.id === 2 ? { ...turn, revertible: true } : turn) };
      return update({
        ...current, phase: isFirst ? "stage_turn1" : "explore",
        chat: completed, firstTurn: isFirst ? chat : firstTurn,
        summary: {
          id, title: summary?.title ?? script.title, updatedAt: action.at, revision: chat.experiences?.revision ?? 0, status: "ready",
          atlas: { slot, turn: isFirst ? 1 : 2, question: script.starterPrompt },
        },
      });
    }
    case "revert":
      return firstTurn && phase === "explore" && summary ? update({
        ...current, phase: "stage_turn1", chat: { ...firstTurn, revertedAtRevision: action.at },
        summary: { ...summary, updatedAt: action.at, revision: firstTurn.experiences?.revision ?? 0, atlas: { ...summary.atlas, turn: 1 } },
      }) : state;
  }
}
