import { useCallback, useEffect, useRef, useState } from "react";
import { interviewPath, type InterviewAction, type InterviewActivity, type InterviewSnapshot } from "@/lib/atlas-interview";
import { formatQuestionResponse, type AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { ApiRequestError, api, readInterviewAnswer } from "@/lib/client/client-api";
import { interviewTopics, readInterviewTopics, writeInterviewTopics } from "@/lib/client/interview-turn";

const refreshIntervalMs = 30_000;

function interviewError(error: unknown, fallback: string) {
  return error instanceof ApiRequestError ? error.message : fallback;
}

type InterviewHistoryAction = { action: "reset"; revision: number }
  | { action: "revert"; revision: number; targetTurnId: string }
  | { action: "switch_branch"; revision: number; branchId: string };

export function useAtlasInterview(accountId: string, connected: boolean, visible: boolean, onModelUse: () => void) {
  const [{ snapshot, placedQuestions }, setResult] = useState<{
    snapshot?: InterviewSnapshot;
    placedQuestions?: ReadonlySet<string>;
  }>({});
  const [cachedTopics] = useState(() => readInterviewTopics(accountId));
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [activeTurn, setActiveTurn] = useState<AgentTurn & { response: AgentQuestionResponse }>();
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const loading = useRef<{ controller: AbortController; request: Promise<InterviewSnapshot | undefined> }>(null);
  const lastSyncedAt = useRef<number>(-Infinity);

  const apply = useCallback((next: InterviewSnapshot, answerId?: string) => {
    setResult((current) => {
      const revision = current.snapshot?.revision ?? -1;
      if (revision > next.revision) return current;
      if (revision === next.revision) return { ...current, snapshot: next };

      const latest = next.turns.at(-1);
      if (latest?.id !== answerId || !latest?.work?.recommendations?.length) return { snapshot: next };
      const previous = next.turns.slice(0, -1).findLast(({ work }) => work?.recommendations?.length)?.work?.recommendations;
      const previousQuestions = new Set(previous?.map(({ question }) => question));
      const questions = next.recommendations.map(({ question }) => question).filter((question) => !previousQuestions.has(question));
      return { snapshot: next, placedQuestions: new Set(questions) };
    });
    lastSyncedAt.current = Date.now();
    setLoadError("");
  }, []);

  const cancelRefresh = useCallback(() => {
    loading.current?.controller.abort();
    loading.current = null;
  }, []);

  const refresh = useCallback(({ force = false, answerId }: { force?: boolean; answerId?: string } = {}) => {
    if (!connected) return;
    if (loading.current) return loading.current.request;
    if (!force && (busy.current || Date.now() - lastSyncedAt.current < refreshIntervalMs)) return;

    const controller = new AbortController();
    setLoadError("");
    const request = api<InterviewSnapshot>(interviewPath, undefined, "GET", accountId, { signal: controller.signal })
      .then((next) => {
        if (controller.signal.aborted) return;
        apply(next, answerId);
        return next;
      }).catch((failure) => {
        if (!controller.signal.aborted) setLoadError(interviewError(failure, "未能读取采访记录，请重试。"));
        return undefined;
      }).finally(() => {
        if (loading.current?.controller === controller) loading.current = null;
      });
    loading.current = { controller, request };
    return request;
  }, [accountId, apply, connected]);

  useEffect(() => {
    if (!connected) lastSyncedAt.current = -Infinity;
    return cancelRefresh;
  }, [cancelRefresh, connected]);

  useEffect(() => {
    if (visible) void refresh();
  }, [refresh, visible]);

  useEffect(() => {
    if (snapshot) writeInterviewTopics(accountId, interviewTopics(snapshot));
  }, [accountId, snapshot]);

  function showActivity(event: InterviewActivity) {
    setActiveTurn((current) => current && reduceAgentTurn(current, event));
  }

  async function submit(action: InterviewAction | InterviewHistoryAction): Promise<InterviewSnapshot | undefined> {
    if (!snapshot || !connected || busy.current) return;
    const answering = action.action === "answer";
    const resetting = action.action === "reset";
    const reverting = action.action === "revert";
    const switching = action.action === "switch_branch";
    const edit = answering ? action.edit : undefined;
    const revision = answering ? edit?.revision ?? snapshot.revision : action.revision;
    const operationId = answering ? crypto.randomUUID() : undefined;
    const retained = reverting ? snapshot.turns.findIndex(({ id }) => id === action.targetTurnId) : -1;
    const editIndex = edit ? snapshot.turns.findIndex(({ id }) => id === edit.targetTurnId) : -1;
    if (edit && (revision !== snapshot.revision || editIndex < 0)) {
      setError("采访已更新，请重新选择要编辑的回答。");
      return;
    }
    cancelRefresh();
    busy.current = true;
    setWorking(true);
    setError("");
    if (answering) setActiveTurn({
      id: (edit ? editIndex : snapshot.turns.length) + 1, status: "running", entries: [],
      message: formatQuestionResponse(action), response: { text: action.text, answers: action.answers },
    });
    try {
      const next = answering ? await readInterviewAnswer({ action: "answer", text: action.text, answers: action.answers, modelId: action.modelId,
        reasoningLevel: action.reasoningLevel, revision, operationId, targetTurnId: edit?.targetTurnId }, accountId, showActivity)
        : await api<InterviewSnapshot>(interviewPath, action, resetting ? "DELETE" : "POST", accountId);
      apply(next, operationId);
      setActiveTurn(undefined);
      return next;
    } catch (failure) {
      if (!(failure instanceof ApiRequestError) || failure.status === 409 || failure.status === 408 || failure.status >= 500) {
        const current = await refresh({ force: true, answerId: operationId });
        if (current && (resetting ? current.revision > revision && !current.turns.length
          : switching ? (current.branchId ?? "original") === action.branchId
          : reverting ? !(failure instanceof ApiRequestError && failure.status === 409) &&
            current.revision === revision + 1 && current.turns.length === retained &&
              current.turns.every((turn, index) => turn.id === snapshot.turns[index]?.id)
            : current.turns.some((turn) => turn.id === operationId))) {
          setActiveTurn(undefined);
          return current;
        }
      }
      const message = interviewError(failure, resetting ? "未能清空采访，请重试。" : reverting ? "暂时无法撤回，请重试。"
        : switching ? "暂时无法切换版本，请重试。" : "回答发送失败，请重试。");
      if (!answering || edit) {
        setError(message);
        if (edit) setActiveTurn(undefined);
      }
      else setActiveTurn((turn) => turn && reduceAgentTurn(turn, { type: "run.error",
        error: { message, code: failure instanceof ApiRequestError ? failure.code : "interview_response" } }));
    } finally {
      if (answering) onModelUse();
      busy.current = false;
      setWorking(false);
    }
  }

  const topics = snapshot ? interviewTopics(snapshot) : cachedTopics;
  return { snapshot, topics, placedQuestions, activeTurn, working, error, loadError, refresh, submit, clearError: () => setError("") };
}
