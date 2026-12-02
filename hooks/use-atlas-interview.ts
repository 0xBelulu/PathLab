import { useCallback, useEffect, useRef, useState } from "react";
import { interviewPath, type InterviewAction, type InterviewActivity, type InterviewSnapshot } from "@/lib/atlas-interview";
import { formatQuestionResponse, type AgentQuestionResponse } from "@/lib/agent-questions";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { ApiRequestError, api, readInterviewAnswer } from "@/lib/client/client-api";

function interviewError(error: unknown, fallback: string) {
  return error instanceof ApiRequestError ? error.message : fallback;
}

type InterviewHistoryAction = { action: "reset"; revision: number }
  | { action: "revert"; revision: number; targetTurnId: string }
  | { action: "switch_branch"; revision: number; branchId: string };

export function useAtlasInterview(accountId: string, connected: boolean, onModelUse: () => void) {
  const [snapshot, setSnapshot] = useState<InterviewSnapshot>();
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [activeTurn, setActiveTurn] = useState<AgentTurn & { response: AgentQuestionResponse }>();
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const loading = useRef<AbortController>(null);

  const apply = useCallback((next: InterviewSnapshot) => {
    setSnapshot((current) => current && current.revision > next.revision ? current : next);
  }, []);

  const refresh = useCallback(async () => {
    if (!connected) return;
    loading.current?.abort();
    const controller = new AbortController();
    loading.current = controller;
    setLoadError("");
    try {
      const next = await api<InterviewSnapshot>(interviewPath, undefined, "GET", accountId, { signal: controller.signal });
      if (controller.signal.aborted) return;
      apply(next);
      return next;
    } catch (failure) {
      if (!controller.signal.aborted) setLoadError(interviewError(failure, "未能读取采访记录，请重试。"));
    }
  }, [accountId, apply, connected]);

  useEffect(() => {
    void refresh();
    return () => loading.current?.abort();
  }, [refresh]);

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
      apply(next);
      setActiveTurn(undefined);
      return next;
    } catch (failure) {
      if (!(failure instanceof ApiRequestError) || failure.status === 409 || failure.status === 408 || failure.status >= 500) {
        const current = await refresh();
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

  return { snapshot, activeTurn, working, error, loadError, refresh, submit, clearError: () => setError("") };
}
