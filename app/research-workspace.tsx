"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import type { ConversationSummary } from "@/lib/probe-events";
import type { PendingQuestions, QuestionAnswer, QuestionAnswers } from "@/lib/research-document";
import type { QuestionDraft } from "@/lib/canvas-interactions";
import { Icon } from "./icons";

export function safeLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return (url.protocol === "https:" || url.protocol === "http:") && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function QuestionsForm({ pending, error, submitting, disabled = false, onAnswer, canvas = false, onSkip, draft, onDraftChange }: {
  pending: PendingQuestions; error: string; submitting: boolean; disabled?: boolean; onAnswer: (answers: QuestionAnswers) => void;
  canvas?: boolean; onSkip?: () => void;
  draft?: QuestionDraft; onDraftChange?: (draft: QuestionDraft) => void;
}) {
  const namePrefix = useId();
  const [values, setValues] = useState(() => new Map<string, string | string[]>());
  const [custom, setCustom] = useState(() => new Map<string, string>());
  const controlled = draft !== undefined && onDraftChange !== undefined && pending.questions.length === 1;
  const controlledId = controlled ? pending.questions[0].id : undefined;

  function valueFor(id: string, type: PendingQuestions["questions"][number]["type"]): string | string[] | undefined {
    if (controlled && controlledId === id) {
      if (type === "text") return draft!.custom;
      return type === "single_choice" ? draft!.choices[0] ?? "" : draft!.choices;
    }
    return values.get(id);
  }

  function customFor(id: string) {
    if (controlled && controlledId === id) return draft!.custom;
    return custom.get(id) ?? "";
  }

  function setText(id: string, text: string) {
    if (controlled && controlledId === id) {
      onDraftChange!({ ...draft!, custom: text });
      return;
    }
    setValues((previous) => new Map(previous).set(id, text));
  }

  function setChoice(id: string, option: string, checked?: boolean) {
    if (controlled && controlledId === id) {
      if (checked === undefined) {
        onDraftChange!({ choices: [option], custom: "" });
        return;
      }
      const choices = checked ? [...draft!.choices, option] : draft!.choices.filter((choice) => choice !== option);
      onDraftChange!({ ...draft!, choices });
      return;
    }
    if (checked === undefined) {
      setValues((previous) => new Map(previous).set(id, option));
      setCustom((previous) => new Map(previous).set(id, ""));
      return;
    }
    const currentValue = values.get(id);
    const current = Array.isArray(currentValue) ? currentValue : [];
    setValues((previous) => new Map(previous).set(id, checked ? [...current, option] : current.filter((choice) => choice !== option)));
  }

  function setCustomText(id: string, text: string, single: boolean) {
    if (controlled && controlledId === id) {
      onDraftChange!({ choices: single && text.trim() ? [] : draft!.choices, custom: text });
      return;
    }
    if (single && text.trim()) setValues((previous) => new Map(previous).set(id, ""));
    setCustom((previous) => new Map(previous).set(id, text));
  }

  function answerFor(id: string, type: PendingQuestions["questions"][number]["type"]): QuestionAnswer | undefined {
    const value = valueFor(id, type);
    const text = customFor(id).trim();
    if (type !== "text" && text) return { choices: Array.isArray(value) ? value : [], custom: text };
    if (typeof value === "string") return value.trim() || undefined;
    return value?.length ? value : undefined;
  }

  const answers = pending.questions.flatMap(({ id, type }) => {
    const answer = answerFor(id, type);
    return answer === undefined ? [] : [[id, answer] as const];
  });

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!answers.length || submitting || disabled) return;
    onAnswer(Object.fromEntries(answers));
  }

  const fields = pending.questions.map((item) => {
    const value = valueFor(item.id, item.type);
    return (
      <fieldset key={item.id} disabled={submitting || disabled} className="research-question">
        <legend>{item.question}</legend>
        {item.type === "text" ? <textarea
          aria-label={item.question} value={typeof value === "string" ? value : ""}
          placeholder="填写你的回答，也可暂时留空" maxLength={500} rows={2}
          onChange={(event) => setText(item.id, event.target.value)} />
          : <>
            {item.type === "multiple_choice" && <p className="question-hint">可多选</p>}
            <div className="question-options">
              {item.options.map((option) => <label key={option} className="question-option">
                {item.type === "single_choice"
                  ? <input type="radio" name={`${namePrefix}-${item.id}`} value={option}
                    checked={value === option} onChange={() => setChoice(item.id, option)} />
                  : <input type="checkbox" name={`question-${item.id}`} value={option}
                    checked={Array.isArray(value) && value.includes(option)}
                    onChange={(event) => setChoice(item.id, option, event.target.checked)} />}
                <span>{option}</span>
              </label>)}
            </div>
            <textarea aria-label={`自定义回答 · ${item.question}`} className="question-custom"
              placeholder="补充自己的回答" maxLength={500} rows={canvas ? 1 : 2} value={customFor(item.id)}
              onChange={(event) => setCustomText(item.id, event.target.value, item.type === "single_choice")} />
          </>}
      </fieldset>
    );
  });

  return (
    <form className="call-content questions-form" aria-label="确认问题" onSubmit={submit}>
      {canvas ? <div className="canvas-question-body">{fields}</div> : <>
        <p className="question-hint">可以先回答已知的部分，也可以暂时跳过。</p>{fields}
      </>}
      {error && <p className="call-error" role="alert">{error}</p>}
      <button type="submit" disabled={!answers.length || submitting || disabled}>
        {submitting ? <><span className="spinner" aria-hidden="true" />正在提交…</>
          : <>{canvas ? "提交回答" : "提交已填内容并继续"} <Icon name="arrow" size={14} /></>}
      </button>
      {(!canvas || onSkip) && <button type="button" className="secondary" disabled={submitting || disabled}
        onClick={onSkip ?? (() => onAnswer({}))}>暂时跳过，继续</button>}
    </form>
  );
}

const timestamp = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

export function HistoryPanel({ items, activeId, loading, error, disabled, readOnly, notice, onClose, onOpen, onRename, onDelete }: {
  items: ConversationSummary[];
  activeId?: string;
  loading: boolean;
  error: string;
  disabled: boolean;
  readOnly: boolean;
  notice: string;
  onClose: () => void;
  onOpen: (id: string) => void;
  onRename: (id: string, title: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}) {
  const [editing, setEditing] = useState<{ mode: "rename" | "delete"; id: string }>();
  const [title, setTitle] = useState("");
  const [working, setWorking] = useState(false);
  const [actionError, setActionError] = useState("");
  const closeButton = useRef<HTMLButtonElement>(null);
  useEffect(() => { closeButton.current?.focus(); }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing || working || (editing.mode === "rename" && (readOnly || !title.trim()))) return;
    setWorking(true);
    setActionError("");
    try {
      if (editing.mode === "rename") await onRename(editing.id, title.trim());
      else await onDelete(editing.id);
      setEditing(undefined);
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "操作失败，请稍后重试。");
    } finally {
      setWorking(false);
    }
  }

  function edit(mode: "rename" | "delete", item: ConversationSummary) {
    setEditing({ mode, id: item.id });
    setTitle(item.title);
    setActionError("");
  }

  return (
    <aside className="history-panel" id="research-history" aria-labelledby="history-title">
      <div className="panel-heading">
        <div>
          <h2 id="history-title">探索记录</h2>
        </div>
        <button className="icon-button panel-close" type="button" aria-label="关闭探索记录" title="关闭探索记录"
          ref={closeButton} onClick={onClose}><Icon name="close" size={18} /></button>
      </div>
      <div className="history-list">
        {notice && <p className="history-notice" role="status">{notice}</p>}
        {loading && <span className="visually-hidden" role="status">正在读取探索记录…</span>}
        {loading && items.length === 0 && <ul className="history-skeleton" aria-hidden="true">
          {[0, 1, 2, 3].map((item) => <li key={item} />)}
        </ul>}
        {error && <p className="history-notice call-error" role="alert">{error}</p>}
        {!loading && !error && items.length === 0 && <div className="history-empty">
          <span className="empty-mark" aria-hidden="true"><Icon name="history" size={19} /></span>
          <p><strong>还没有探索记录</strong>从一个你最近在想的问题开始。</p>
        </div>}
        <ul>
          {items.map((item) => <li key={item.id} className={item.id === activeId ? "history-item is-current" : "history-item"}>
            {editing?.id === item.id ? (
              <form className="history-edit" onSubmit={submit}>
                {editing.mode === "rename" ? <label>探索名称
                  <input type="text" value={title} maxLength={100} required disabled={working} autoFocus
                    onChange={(event) => setTitle(event.target.value)} />
                </label> : <p>删除「{item.title}」及其导图？</p>}
                {actionError && <p className="call-error" role="alert">{actionError}</p>}
                <div className="history-actions">
                  <button className="secondary" type="button" disabled={working} onClick={() => setEditing(undefined)}>取消</button>
                  <button type="submit" className={editing.mode === "delete" ? "destructive" : "primary"}
                    disabled={working || (editing.mode === "rename" && (readOnly || !title.trim()))}>{editing.mode === "rename" ? "保存" : "确认删除"}</button>
                </div>
              </form>
            ) : <>
              <button className="history-select" type="button" aria-current={item.id === activeId ? "page" : undefined}
                disabled={disabled || working} onClick={() => onOpen(item.id)}>
                <strong>{item.title}</strong>
              </button>
              <div className="history-row-footer">
                <div className="history-meta">
                  <time dateTime={new Date(item.updatedAt).toISOString()}>{timestamp.format(item.updatedAt)}</time>
                  {item.status === "waiting" && <span className="history-state">等待回答</span>}
                  {item.status === "running" && <span className="history-state" data-status="running">探索中</span>}
                </div>
                <div className="history-actions">
                  <button className="history-action" type="button" disabled={readOnly || disabled || working || item.status === "running"}
                    aria-label={`重命名「${item.title}」`} onClick={() => edit("rename", item)}>重命名</button>
                  <button className="history-action" type="button" disabled={working}
                    aria-label={`删除「${item.title}」`} onClick={() => edit("delete", item)}>删除</button>
                </div>
              </div>
            </>}
          </li>)}
        </ul>
      </div>
    </aside>
  );
}
