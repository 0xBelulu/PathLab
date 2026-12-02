"use client";

import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { AgentQuestionCard } from "@/components/agent/question-card";
import { AgentToolCall } from "@/components/agent/tool-call";
import { AgentWorkspace } from "@/components/agent/agent-workspace";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { Icon } from "@/components/ui/icons";
import { reduceAgentTurn, type AgentTurn } from "@/lib/client/agent-turn";
import { readAgentTurnResult } from "@/lib/client/client-api";
import { copyText } from "@/lib/client/clipboard";
import { consultationDraftLimit, consultationHistoryLimit, consultationMessage, consultationMessageLimit, consultationPath,
  consultationTimeoutMs, consultationTools, type ConsultationAction, type ConsultationEvent, type ConsultationQuestion,
  type ConsultationTarget } from "@/lib/consultation";
import { resolveModelSelection, type ModelCatalog, type ModelSelection } from "@/lib/model-options";

type Drafts = { versions: string[]; current: number };

function questionOf(value: unknown): ConsultationQuestion | undefined {
  if (value === null || typeof value !== "object" || !("question" in value) || !("options" in value)) return;
  const { question, options } = value;
  if (typeof question === "string" && Array.isArray(options) && options.every((option) => typeof option === "string")) return { question, options };
}

function followup(entry: AgentTurn["entries"][number]) {
  return entry.kind === "tool" && entry.name === consultationTools.ask && !entry.error ? questionOf(entry.output) : undefined;
}

export function ConsultationDialog({ target, author, sourceUrl, open, connected, accountId, modelCatalog, defaultSelection, onClose, onModelUse }: {
  target: ConsultationTarget; author: string; sourceUrl: string; open: boolean; connected: boolean; accountId: string;
  modelCatalog: ModelCatalog; defaultSelection?: ModelSelection;
  onClose: () => void; onModelUse?: () => void;
}) {
  const [turns, setTurns] = useState<AgentTurn[]>([]);
  const [chat, setChat] = useState("");
  const [drafts, setDrafts] = useState<Drafts>({ versions: [], current: -1 });
  const [draftPreview, setDraftPreview] = useState<string>();
  const [copyStatus, setCopyStatus] = useState("");
  const [modelChoice, setModelChoice] = useState<ModelSelection>();
  const draftId = useId();
  const draftInput = useRef<HTMLTextAreaElement>(null);
  const followDraft = useRef(true);
  const active = useRef<AbortController | undefined>(undefined);
  const started = useRef(false);
  const editRevision = useRef(0);
  const draft = drafts.versions[drafts.current] ?? "";
  const selection = resolveModelSelection(modelCatalog, modelChoice, defaultSelection);
  const canSend = connected && Boolean(selection);
  const disabledReason = !connected ? "联网后可以继续请教。" : !selection ? modelCatalog.error ?? "模型尚未配置。" : "";
  const latest = turns.at(-1);
  const busy = latest?.status === "running";
  const pendingQuestion = latest?.status === "done" ? latest.entries.findLast((entry) => Boolean(followup(entry)))?.id : undefined;

  useLayoutEffect(() => {
    const input = draftInput.current;
    if (draftPreview !== undefined && input && followDraft.current) input.scrollTop = input.scrollHeight;
  }, [draftPreview]);

  function updateTurn(id: number, event: Parameters<typeof reduceAgentTurn>[1]) {
    setTurns((previous) => previous.map((turn) => turn.id === id ? reduceAgentTurn(turn, event) : turn));
  }

  async function send(action: ConsultationAction, text?: string) {
    if (!connected || !selection || active.current) return;
    const message = consultationMessage(action, text?.trim());
    if (!message) return;
    const controller = new AbortController();
    active.current = controller;
    started.current = true;
    followDraft.current = true;
    const editAtStart = editRevision.current;
    const id = (latest?.id ?? 0) + 1;
    const history = turns.filter((turn) => turn.status === "done").slice(-consultationHistoryLimit)
      .map((turn) => ({
        message: turn.message,
        reply: turn.entries.filter((entry) => entry.kind === "assistant").map(({ text }) => text).join("\n").trim().slice(0, 900) || undefined,
        question: turn.entries.map(followup).findLast(Boolean)?.question,
      }));
    setChat("");
    setCopyStatus("");
    setTurns((previous) => [...previous, { id, message, status: "running", entries: [] }]);
    try {
      await readAgentTurnResult<ConsultationEvent, true>(consultationPath, {
        ...target, action, message, history, draft: draft.trim(), modelId: selection.modelId,
        reasoningLevel: selection.reasoningLevel ?? undefined,
      }, accountId, {
        signal: controller.signal, timeoutMs: consultationTimeoutMs, errorPrefix: "consultation",
        onEvent(event) {
          if (active.current !== controller) return true;
          if (event.type === "consultation.draft.preview") {
            if (editRevision.current === editAtStart) setDraftPreview(event.body);
            return;
          }
          if (event.type === "consultation.draft") {
            setDraftPreview(undefined);
            const keepEdit = editRevision.current !== editAtStart;
            setDrafts((previous) => {
              const versions = [...previous.versions, event.body];
              return { versions, current: keepEdit ? previous.current : versions.length - 1 };
            });
            setCopyStatus(keepEdit ? "已写好新一版，可切换查看。" : "");
            return;
          }
          if (event.type === "model.start" || event.type === "run.end" || event.type === "run.error" ||
              ((event.type === "tool.finish" || event.type === "model.finish") && event.error)) setDraftPreview(undefined);
          updateTurn(id, event);
          if (event.type === "run.error" && action === "chat") setChat(message);
          if (event.type === "run.end" || event.type === "run.error") return true;
        },
      });
    } catch (error) {
      if (active.current !== controller) return;
      setDraftPreview(undefined);
      updateTurn(id, { type: "run.error", error: { code: "consultation_request_failed",
        message: error instanceof Error ? error.message : "暂时无法继续请教，请重试。" } });
      if (action === "chat") setChat(message);
    } finally {
      if (active.current === controller) {
        active.current = undefined;
        onModelUse?.();
      }
    }
  }

  const start = useEffectEvent(() => { void send("open"); });
  useEffect(() => {
    if (!open || !canSend || started.current) return;
    const timer = window.setTimeout(start, 0);
    return () => window.clearTimeout(timer);
  }, [open, canSend]);
  useEffect(() => () => {
    active.current?.abort();
    active.current = undefined;
  }, []);

  function close() {
    setDraftPreview(undefined);
    if (active.current) {
      active.current.abort();
      active.current = undefined;
      if (latest?.status === "running") updateTurn(latest.id, { type: "run.stopped" });
      onModelUse?.();
    }
    onClose();
  }

  function edit(text: string) {
    editRevision.current++;
    setCopyStatus("");
    setDraftPreview(undefined);
    setDrafts(({ versions, current }) => {
      if (draftPreview !== undefined) return { versions: [...versions, text], current: versions.length };
      const index = Math.max(0, current);
      const next = [...versions];
      next[index] = text;
      return { versions: next, current: index };
    });
  }

  function showVersion(change: number) {
    editRevision.current++;
    setCopyStatus("");
    setDraftPreview(undefined);
    setDrafts((previous) => ({ ...previous, current: previous.current + change }));
  }

  if (!open) return null;
  return <ShareDialog title={`向${author}请教`} size="wide" className="consultation-dialog" closeLabel="关闭请教" onClose={close}>
    <div className="consultation-layout">
      <section className="consultation-paper" aria-label="请教草稿" aria-busy={busy}>
        <header className="consultation-paper-head">
          <label htmlFor={draftId}>请教草稿</label>
          {drafts.versions.length > 1 && <div className="consultation-versions" role="group" aria-label="草稿版本">
            <button type="button" className="icon-button" aria-label="上一版草稿" disabled={drafts.current <= 0} onClick={() => showVersion(-1)}>
              <Icon name="chevron" size={15} />
            </button>
            <span aria-live="polite">{drafts.current + 1} / {drafts.versions.length}</span>
            <button type="button" className="icon-button" aria-label="下一版草稿" disabled={drafts.current >= drafts.versions.length - 1} onClick={() => showVersion(1)}>
              <Icon name="chevron" size={15} />
            </button>
          </div>}
        </header>
        <textarea id={draftId} ref={draftInput} value={draftPreview ?? draft} onChange={(event) => edit(event.currentTarget.value)}
          onScroll={(event) => {
            const { scrollHeight, scrollTop, clientHeight } = event.currentTarget;
            followDraft.current = scrollHeight - scrollTop - clientHeight <= 12;
          }}
          maxLength={consultationDraftLimit} placeholder={busy ? "正在准备草稿…" : "草稿会写在这里，也可以直接编辑。"} />
        <footer className="consultation-paper-footer">
          <div className="consultation-paper-actions">
            <button type="button" className="paper-action consultation-copy" disabled={draftPreview !== undefined || !draft.trim()} onClick={async () => {
              const copied = await copyText(draft);
              setCopyStatus(copied ? "已复制草稿" : "复制失败，可以选中草稿文字手动复制。");
            }}>复制草稿</button>
            <a className="text-button" href={sourceUrl} target="_blank" rel="noreferrer"><Icon name="external" size={14} />查看知乎原文</a>
          </div>
          <p className="consultation-copy-status" role="status">{draftPreview !== undefined ? "正在写草稿…" : copyStatus}</p>
        </footer>
      </section>
      <AgentWorkspace turns={turns}
        notice={disabledReason && <p className="consultation-offline" role="status">{disabledReason}</p>}
        renderTool={(call, { ended }) => {
          if (call.name === consultationTools.write) {
            return <AgentToolCall call={call} ended={ended} icon="edit"
              result={call.error ? null : <p className="tool-result-note">{call.output ? "已写入左侧草稿。" :
                ended ? "写稿中断。" : "正在写入草稿…"}</p>} />;
          }
          const question = followup(call);
          if (!question) return;
          const card = call.id === pendingQuestion && <AgentQuestionCard title={question.question}
            alwaysOpen state="idle" disabled={!canSend || busy}
            onSubmit={(event) => event.preventDefault()} fields={<div className="agent-quick-replies">
              {question.options.map((option) => <button className="paper-action" type="button" key={option}
                onClick={() => { void send("chat", option); }}>{option}</button>)}
            </div>} actions={null} />;
          return <AgentToolCall call={call} ended={ended} icon="question"
            result={<p className="tool-result-note">{question.question}</p>} after={card} />;
        }}
        composerProps={{
          draft: chat, onDraftChange: setChat, onSubmitText: (text) => { void send("chat", text); },
          models: modelCatalog.models, selection, onChangeSelection: setModelChoice, busy, disabled: !canSend,
          maxLength: consultationMessageLimit, disabledReason, placeholder: "想问什么，或想怎么改？",
          quickReplies: !busy ? [{ label: pendingQuestion || !draft.trim() ? "先写一版" : "再写一版",
            onClick: () => { void send("draft"); } }] : undefined,
        }} />
    </div>
  </ShareDialog>;
}
