import { formatQuestionResponse, type AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { consultationOpeningMessage, consultationReplayBytes, type ConsultationBranchHead, type ConsultationQuote,
  type ConsultationRecording, type ConsultationReplayTurn } from "@/lib/consultation";

export type ConsultationDrafts = { versions: string[]; current: number; bases?: Record<number, string> };
export type ConsultationTurn = AgentTurn & {
  draftsBefore: ConsultationDrafts; response: AgentQuestionResponse; quotes?: ConsultationQuote[];
  replay?: ConsultationReplayTurn; replayFrom?: number; recordingId?: string; recordingKey?: string;
  receivedDrafts?: string[];
};
export type ConsultationBranch = { id: string; turns: ConsultationTurn[]; drafts: ConsultationDrafts };
export type ConsultationSession = {
  branchId: string;
  archives: ConsultationBranch[];
  turns: ConsultationTurn[];
  drafts: ConsultationDrafts;
  chat: string;
  lastTurnId: number;
};

export function consultationReplayWindow(turns: ConsultationTurn[], nextId: number) {
  const firstId = turns.findLast((turn) => turn.replay)?.replayFrom ?? 0;
  const encoder = new TextEncoder();
  const archived = turns.flatMap(({ status, id, replay }) => status === "done" && replay && id >= firstId
    ? [{ id, replay, bytes: encoder.encode(JSON.stringify(replay)).length + 1 }] : []);
  let bytes = 2 + archived.reduce((total, item) => total + item.bytes, 0);
  let start = 0;
  if (bytes > consultationReplayBytes) {
    // 一次收起一批完整轮次，避免每次发送都移动历史起点。
    while (bytes > consultationReplayBytes * .75 && start < archived.length) bytes -= archived[start++].bytes;
  }
  const retained = archived.slice(start);
  return { replay: retained.map(({ replay }) => replay), replayFrom: retained[0]?.id ?? nextId };
}

type RecordedNode = { parent?: RecordedNode; turn: ConsultationTurn; drafts: ConsultationDrafts };
const emptyDrafts: ConsultationDrafts = { versions: [], current: -1 };

function recordedDrafts(record: ConsultationRecording, previous: ConsultationDrafts): ConsultationDrafts {
  const { draft, draftBase } = record;
  if ((previous.versions[previous.current] ?? "") === draft && draftBase === undefined) return previous;
  const versions = [...previous.versions];
  const existing = versions.lastIndexOf(draft);
  const edited = draftBase === undefined ? -1 : versions.lastIndexOf(draftBase);
  const current = edited >= 0 ? edited : existing >= 0 ? existing : versions.length;
  versions[current] = draft;
  const bases = draftBase === undefined ? previous.bases : { ...previous.bases, [current]: draftBase };
  return { versions, current, bases };
}

function recordedBranch({ id, headId }: ConsultationBranchHead, nodes: Map<string, RecordedNode>): ConsultationBranch {
  const node = headId === null ? undefined : nodes.get(headId);
  const turns: ConsultationTurn[] = [];
  for (let parent = node; parent; parent = parent.parent) turns.push(parent.turn);
  return { id, turns: turns.reverse(), drafts: node?.drafts ?? emptyDrafts };
}

export function restoreRecordedConsultation(recordings: ConsultationRecording[], branches: ConsultationBranchHead[]): ConsultationSession {
  const nodes = new Map<string, RecordedNode>();
  for (const [index, record] of recordings.entries()) {
    const parent = record.previousId ? nodes.get(record.previousId) : undefined;
    const draftsBefore = recordedDrafts(record, parent?.drafts ?? emptyDrafts);
    let drafts = draftsBefore;
    let turn: ConsultationTurn = {
      id: index + 1, recordingId: record.id, draftsBefore, response: record.response, quotes: record.quotes,
      message: formatQuestionResponse(record.response), status: "running", entries: [],
    };
    for (const { event } of record.frames) {
      if (event.type === "consultation.draft.preview") continue;
      if (event.type === "consultation.draft") {
        drafts = { ...drafts, versions: [...drafts.versions, event.body], current: drafts.versions.length };
      } else if (event.type === "consultation.replay") {
        turn = { ...turn, replay: event.turn };
      } else {
        turn = reduceAgentTurn(turn, event);
      }
    }
    const baseIndex = draftsBefore.current;
    if (record.draftBase !== undefined) drafts = { ...drafts, bases: { ...drafts.bases, [baseIndex]: record.draft } };
    nodes.set(record.id, { parent, turn, drafts });
  }
  const [active = { id: "original", turns: [], drafts: emptyDrafts }, ...archives] = branches.map((branch) => recordedBranch(branch, nodes));
  return { branchId: active.id, archives, turns: active.turns, drafts: active.drafts,
    chat: active.turns.length ? "" : consultationOpeningMessage, lastTurnId: recordings.length };
}
