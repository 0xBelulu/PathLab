import {
  interviewAnswerLimit, interviewAnswerTimeoutMs, interviewProgress, type InterviewActivity, type InterviewEvent,
  type InterviewSnapshot, type InterviewTurn,
} from "@/lib/atlas-interview";
import { agentQuestionReplyExtra, formatQuestionResponse } from "@/lib/agent-questions";
import { readQuestionResponse } from "../agent/ask-user-question";
import { interviewModelTurn } from "../agent/atlas-interview";
import { AtlasInterviewStore, interviewChanged } from "../atlas-interview-store";
import { serverEnvironment } from "../environment";
import { ApiError, errorResponse, guard, json, ndjson, readJson, requiredText } from "../http";
import { limit } from "../rate-limit";
import { requireAccount, requireSession } from "../session";
import { recordPublicSearch } from "../daily-budget";

function revisionOf(input: Record<string, unknown>) {
  const { revision } = input;
  if (typeof revision !== "number" || !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER) {
    throw new ApiError(400, "invalid_input", "采访版本无效，请重新打开采访。");
  }
  return revision;
}

function store(owner: string) {
  return new AtlasInterviewStore(serverEnvironment().DB, owner);
}

function streamTurn(request: Request, run: (signal: AbortSignal, publish: (event: InterviewActivity) => void) => Promise<InterviewSnapshot>) {
  const cancelled = new AbortController();
  const deadline = AbortSignal.timeout(interviewAnswerTimeoutMs - 5_000);
  const connection = AbortSignal.any([request.signal, cancelled.signal]);
  const signal = AbortSignal.any([connection, deadline]);
  const encoder = new TextEncoder();
  return ndjson(new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event?: InterviewEvent) => {
        if (!connection.aborted) controller.enqueue(encoder.encode(event ? `${JSON.stringify(event)}\n` : "\n"));
      };
      const keepalive = setInterval(() => emit(), 10_000);
      try {
        emit();
        const snapshot = await run(signal, emit);
        emit({ type: "interview.end", snapshot });
      } catch (error) {
        if (!connection.aborted) {
          const response = errorResponse(deadline.aborted
            ? new ApiError(504, "interview_timeout", "采访等待超时，请重试。") : error);
          const { error: detail } = await response.json() as { error: Extract<InterviewEvent, { type: "interview.error" }>["error"] };
          emit({ type: "interview.error", status: response.status, error: detail });
        }
      } finally {
        clearInterval(keepalive);
        if (!cancelled.signal.aborted) controller.close();
      }
    },
    cancel() { cancelled.abort(); },
  }));
}

export function GET(request: Request) {
  return guard(async () => json(await store(await requireSession(request)).snapshot()));
}

export function POST(request: Request) {
  return guard(async () => {
    const { id: owner, publicExperience } = await requireAccount(request);
    const input = await readJson(request, 16 * 1024);
    const revision = revisionOf(input);
    const requestedAction = input.action;
    const interviews = store(owner);
    if (requestedAction === "revert") {
      return json(await interviews.revert(revision, requiredText(input.targetTurnId, 64, "轮次编号")));
    }
    if (requestedAction === "switch_branch") {
      return json(await interviews.switchBranch(revision, requiredText(input.branchId, 64, "消息版本")));
    }
    const id = requiredText(input.operationId, 64, "操作编号");
    if (requestedAction !== "answer") {
      throw new ApiError(400, "invalid_input", "请选择采访操作。");
    }
    const snapshot = await interviews.snapshot();
    if (snapshot.turns.some((turn) => turn.id === id)) return json(snapshot);
    if (snapshot.revision !== revision) throw interviewChanged();
    const targetTurnId = input.targetTurnId === undefined ? undefined : requiredText(input.targetTurnId, 64, "轮次编号");
    const editIndex = targetTurnId === undefined ? undefined : snapshot.turns.findIndex(({ id }) => id === targetTurnId);
    const target = editIndex === undefined ? undefined : snapshot.turns[editIndex];
    if (editIndex !== undefined && target?.action !== "answer") throw new ApiError(404, "interview_turn_missing", "找不到要编辑的回答。");
    const response = readQuestionResponse(input.text, input.answers,
      interviewAnswerLimit + (input.answers === undefined ? agentQuestionReplyExtra : 0), "回答");
    const answer = formatQuestionResponse(response);
    if (target?.answer.trim() === answer) throw new ApiError(400, "invalid_input", "请修改回答后再发送。");
    const prefix = editIndex === undefined ? snapshot.turns : snapshot.turns.slice(0, editIndex);
    const before = editIndex === undefined ? snapshot : { ...interviewProgress(prefix), revision, turns: prefix };
    const token = await interviews.claim(revision);
    async function run(signal: AbortSignal, publish?: (event: InterviewActivity) => void) {
      try {
        limit(`atlas-interview:${owner}`, 16, 60);
        const rounds = before.rounds + Number(before.phase === "interview");
        const { reply, work, committed } = await interviewModelTurn(before, rounds, response, owner, signal, input, publish,
          publicExperience ? recordPublicSearch : undefined);
        const turn: InterviewTurn = { id, action: "answer", answer, ...(response.answers && { response }), reply, work };
        signal.throwIfAborted();
        const next = await interviews.save(snapshot, token, turn, editIndex);
        for (const event of committed) publish?.(event);
        return next;
      } catch (error) {
        await interviews.release(token).catch((releaseError) => console.error("interview claim release failed", releaseError));
        throw error;
      }
    }
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(interviewAnswerTimeoutMs - 5_000)]);
    return input.stream === true ? streamTurn(request, run) : json(await run(signal));
  });
}

export function DELETE(request: Request) {
  return guard(async () => {
    const owner = await requireSession(request);
    return json(await store(owner).reset(revisionOf(await readJson(request))));
  });
}
