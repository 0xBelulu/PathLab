"use client";

import Image from "next/image";
import { useEffect, useState, type FormEvent, type RefObject } from "react";
import type { ModelCatalog, ModelOptions, ModelSelection } from "@/lib/model-options";
import { formatCost, formatK, type UsageSummary } from "@/lib/client/usage-stats";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { AgentComposer } from "@/components/agent/agent-composer";
import { MessageComments } from "@/components/agent/message-comments";
import { examples } from "@/lib/client/examples";
import { canvasItemTitle, isQuestionGroupSubmission, type CanvasItemSubmission } from "@/lib/canvas-interactions";
import type { StagedCanvasItem } from "@/lib/client/canvas-submissions";
import { CanvasItemDetails } from "@/components/canvas/canvas-submission";
import type { MessageQuote } from "@/lib/message-quotes";
import { HomeSticker, HomeStickerShelf } from "@/components/workbench/home-sticker";
import { ShareDialog } from "@/components/shares/canvas-preview-dialog";
import { defaultUserAvatar, useUserAvatar } from "@/components/ui/user-avatar";
import { kanshanAvatarSrc } from "@/lib/person-avatars";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";

const stagedKindLabels: Record<CanvasItemSubmission["type"], string> = {
  thought: "念头",
  question: "问答",
  experiment: "小实验",
  continuation: "继续",
};

export function ComposerStaging({ items, unavailableItems, error, busy, onRemove }: {
  items: StagedCanvasItem[]; unavailableItems: ReadonlySet<string>; error?: string; busy: boolean;
  onRemove: (id: string) => void;
}) {
  return <section className="composer-staged-preview" aria-label="本次发送">
    <div className="composer-staged-heading">
      <h2>本次随同发送</h2>
      <span role="status" className={items.length > 1 ? undefined : "visually-hidden"}>
        {items.length}{items.every(({ preview }) => preview.type === "question") ? " 条回答" : " 项"}
      </span>
    </div>
    <ul className="composer-staged-list">
      {items.map(({ preview }) => {
        const title = canvasItemTitle(preview);
        const questionCountBadge = preview.type === "question" && isQuestionGroupSubmission(preview) && preview.items.length > 1
          ? `已答 ${preview.items.filter((entry) => entry.answer !== undefined && !entry.skipped).length}/${preview.items.length} 题`
          : "";
        return <li className="composer-staged-row" key={preview.id}>
          <div className="composer-staged-item-heading">
            <div className="composer-staged-item-title">
              <h3>{title}</h3>
              <span className="composer-staged-kind">{stagedKindLabels[preview.type]}{questionCountBadge ? ` · ${questionCountBadge}` : ""}</span>
            </div>
            <button type="button" className="composer-staged-remove" aria-label={`移除 · ${title}`} disabled={busy}
              onClick={() => onRemove(preview.id)}>移除</button>
          </div>
          <div className="composer-staged-copy">
            <CanvasItemDetails item={preview} />
            {unavailableItems.has(preview.id) && <p className="call-error">卡片已变化，请移除这项内容或重新暂存。</p>}
          </div>
        </li>;
      })}
    </ul>
    {error && <p className="call-error composer-staged-error" role="alert">{error}</p>}
  </section>;
}

export { ComposerSendButton } from "@/components/agent/agent-composer";

export function ComposerPanel({
  accountId, inResearch, atlasOpen, opening, readOnly, busy, hasCanvas, homeCanvas, homeDraftTools, homeStickersVisible, connected, checkingConnection,
  connectionError, loadError, hasConversation, recovering, canSend, canStop, visibleStopping,
  sendBlockedReason, composerNotice, preferencesReady, zhihuReady, letterEntering, modelCatalog, model,
  invalidReasoning, selection, selectionLocked, draft, stagedItems, unavailableItems, canvasSendError, modelUsage,
  lastContext, inputRef, onDraftChange, onSubmit, onStop, onLetterSettled, onReconcile, onRetry, onResume, onResend, onChangeSelection,
  onOpenAgentStatus, onShowCurrentCanvas, onOpenNextStops, onOpenAvatar, onReconnect, onRemoveItem, quotes, onRemoveQuote,
}: {
  accountId: string;
  inResearch: boolean;
  atlasOpen: boolean;
  opening: boolean;
  readOnly: boolean;
  busy: boolean;
  hasCanvas: boolean;
  homeCanvas?: { title: string; pending: boolean };
  homeDraftTools?: { saved: string; save: () => boolean; clear: () => boolean };
  homeStickersVisible: boolean;
  connected: boolean;
  checkingConnection: boolean;
  connectionError: string;
  loadError: string;
  hasConversation: boolean;
  recovering: boolean;
  canSend: boolean;
  canStop: boolean;
  visibleStopping?: boolean;
  sendBlockedReason: string;
  composerNotice: string;
  preferencesReady: boolean;
  zhihuReady: boolean;
  letterEntering: boolean;
  modelCatalog: ModelCatalog;
  model?: ModelOptions;
  invalidReasoning: boolean;
  selection?: ModelSelection;
  selectionLocked: boolean;
  draft: string;
  stagedItems: StagedCanvasItem[];
  unavailableItems: ReadonlySet<string>;
  canvasSendError: string;
  modelUsage: UsageSummary;
  lastContext?: number;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onDraftChange: (draft: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onStop: () => void;
  onLetterSettled: () => void;
  onReconcile: () => void;
  onRetry?: () => void;
  onResume?: () => void;
  onResend?: () => void;
  onChangeSelection: (selection: ModelSelection) => void;
  onOpenAgentStatus: () => void;
  onShowCurrentCanvas: () => void;
  onOpenNextStops: () => void;
  onOpenAvatar?: (trigger: HTMLButtonElement) => void;
  onReconnect: () => void;
  onRemoveItem: (id: string) => void;
  quotes: MessageQuote[];
  onRemoveQuote: (index?: number) => void;
}) {
  const compact = useCompactWorkbench();
  const [exampleIndex, setExampleIndex] = useState(0);
  const [draftSaveFeedback, setDraftSaveFeedback] = useState<{ text: string; ok: boolean }>();
  const [confirmDraftRestore, setConfirmDraftRestore] = useState(false);
  const avatar = useUserAvatar() ?? defaultUserAvatar;
  const example = examples[exampleIndex];
  const hasStaged = !readOnly && inResearch && stagedItems.length > 0;
  const hasQuotes = !readOnly && inResearch && quotes.length > 0;
  const hasAttachments = hasStaged || hasQuotes;
  const draftHasText = Boolean(draft.trim());
  const hasContent = hasAttachments || draftHasText;
  const savedDraft = homeDraftTools?.saved ?? "";
  const draftSaved = draftHasText && draft === savedDraft;
  const showDraftReceipt = draftSaved && draftSaveFeedback?.ok && draftSaveFeedback.text === draft;
  const unavailable = hasStaged && unavailableItems.size > 0;
  const showProgressAction = inResearch && !readOnly && Boolean(loadError) && (hasConversation || onResend) && (recovering || !busy);
  const progressAction = !connected
    ? { label: checkingConnection ? "正在连接…" : "重新连接", click: onReconnect, disabled: checkingConnection }
    : !busy && onResend ? { label: "重新发送", click: onResend }
      : onRetry ? { label: "立刻重试", click: onRetry }
        : !busy && onResume ? { label: "继续本轮", click: onResume }
          : { label: "检查进度", click: onReconcile };

  useEffect(() => {
    if (!draftSaveFeedback?.ok) return;
    const timer = window.setTimeout(() => setDraftSaveFeedback(undefined), 1_600);
    return () => window.clearTimeout(timer);
  }, [draftSaveFeedback]);

  function restoreHomeDraft() {
    setConfirmDraftRestore(false);
    setDraftSaveFeedback(undefined);
    onDraftChange(savedDraft);
    window.requestAnimationFrame(() => inputRef.current?.focus());
  }

  const composer = (inResearch || !opening) && <AgentComposer
    letter={{ inResearch, entering: letterEntering, onSettled: onLetterSettled,
      greeting: (paused) => <KanshanGreeting pose="home" active={!atlasOpen} paused={paused} />,
      staged: hasStaged ? <ComposerStaging items={stagedItems} unavailableItems={unavailableItems} busy={busy}
        error={canvasSendError} onRemove={(id) => {
          onRemoveItem(id);
          inputRef.current?.focus({ preventScroll: true });
        }} /> : undefined }}
    onSubmit={onSubmit}
    leading={hasQuotes && <div className="composer-message-attachments">
      <MessageComments quotes={quotes} disabled={busy} onRemove={onRemoveQuote} />
    </div>}
    draft={readOnly ? "" : draft} inputRef={inputRef} inputDisabled={opening || readOnly}
    inputRequired={!hasAttachments} onDraftChange={onDraftChange}
    placeholder={hasAttachments ? "补充一句（选填）" : inResearch ? "接着说，或换个话题…" : "可以从发生了什么写起…"}
    models={modelCatalog.models} selection={selection} preferencesReady={preferencesReady}
    selectionLocked={selectionLocked} onChangeSelection={onChangeSelection}
    toolbarStart={homeDraftTools && !readOnly && <div className="home-draft-control">
      <button className="paper-action is-quiet home-draft-save" type="button" data-empty={!draftHasText || undefined}
        aria-disabled={draftSaved || undefined}
        onClick={() => { if (!draftSaved) setDraftSaveFeedback({ text: draft, ok: homeDraftTools.save() }); }}>
        <Icon name="arrowDown" size={16} />
        {savedDraft ? "更新草稿" : "存草稿"}
      </button>
      <span className="home-draft-receipt" role="status">{showDraftReceipt ? "已保存" : ""}</span>
    </div>}
    action={inResearch && canStop ? <button className="send-button stop-button" type="button" onClick={onStop}
      disabled={visibleStopping || readOnly} aria-label={visibleStopping ? "正在停止" : "停止本轮"} title={visibleStopping ? "正在停止" : "停止本轮"}>
      <Icon name="stop" size={18} />
    </button> : undefined}
    sendDisabled={busy || !canSend || !hasContent || unavailable}
    sendDescription={sendBlockedReason ? "message-send-status" : undefined}
    disabledReason={sendBlockedReason || (unavailable ? "请先处理已变化的卡片" : !hasContent ? "请输入消息" : "发送消息")}
  />;
  return <>
    {!inResearch && !opening && <div className="empty-intro">
      <h1>从你最近在想的事说起</h1>
      <p className="empty-sub">每次探索从这里出发，借真实亲历对照自己的处境。</p>
    </div>}
    <section className={inResearch ? "compose-area" : "compose-area home-compose-area"} aria-label="发送消息">
      {opening && !inResearch && <p className="load-notice muted" role="status"><span className="ink-loader" aria-hidden="true" />正在打开探索记录…</p>}
      {!readOnly && loadError && (inResearch || !hasCanvas) && <p className="load-notice call-error" role={recovering ? "status" : "alert"}>{loadError}</p>}
      {hasQuotes && !hasStaged && canvasSendError && <p className="load-notice call-error" role="alert">{canvasSendError}</p>}
      {showProgressAction &&
        <button className="secondary" type="button" disabled={progressAction.disabled} onClick={progressAction.click}>
          {progressAction.label}
        </button>}
      {composer}
      {homeDraftTools && draftHasText && !draftSaved && draftSaveFeedback?.ok === false &&
        <p className="composer-status call-error" role="alert">没能保存到此浏览器，文字还在输入框里。</p>}
      {!readOnly && !(!inResearch && opening) && <div className="composer-hint">
        <span className="keyboard-hint">Enter 发送 · Shift + Enter 换行</span>
        {inResearch && <button className="composer-usage" type="button" aria-controls="agent-status-panel"
          title="模型费用与最近有用量的请求上下文" onClick={onOpenAgentStatus}>
          <span>{modelUsage.cost === undefined ? "费用 —" : `${modelUsage.missingCost ? "已计 " : ""}${formatCost(modelUsage.cost)}`}</span>
          <span>上下文 {formatK(lastContext)}</span>
        </button>}
        {!readOnly && draft.length > 1600 && <span className="count">{draft.length} / 2000</span>}
      </div>}
      {composerNotice && <div className="composer-status">
        <p id="message-send-status" role="status">{composerNotice}</p>
        {(!connected || connectionError) && (!showProgressAction || connected) && (
          <button className="secondary" type="button" disabled={checkingConnection} onClick={onReconnect}>{checkingConnection ? "正在连接…" : "重新连接"}</button>)}
      </div>}
      {!inResearch && !opening && compact && homeCanvas && <button className="home-recent paper-action" type="button" onClick={onShowCurrentCanvas}>
        <Icon name="history" size={20} />
        <span><small>{homeCanvas.pending ? "查看进度" : "上次探索"}</small><strong>{homeCanvas.title}</strong></span>
        <Icon name="chevron" size={16} />
      </button>}
      {!inResearch && !opening &&
        <div className="home-shortcuts">
          <div className="example-bar">
            <button className="example-button" type="button"
              onClick={() => { onDraftChange(example); inputRef.current?.focus(); }}>
              <span className="example-label">试试一个例子</span>
              <span className="example-text" aria-live="polite">{example}</span>
              <Icon name="arrow" size={15} className="arrow-nudge" />
            </button>
            <button className="example-shuffle" type="button" aria-label="换一个例子"
              onClick={() => {
                const next = (exampleIndex + 1) % examples.length;
                if (draft === example) onDraftChange(examples[next]);
                setExampleIndex(next);
              }}>换一换</button>
          </div>
          <span className="home-shortcut-connector">或者</span>
          <button className="next-stop-entry" type="button" onClick={onOpenNextStops}>
            <Icon name="star" size={17} />
            <span>让小山帮你找下一站</span>
            <Icon name="arrow" size={15} className="arrow-nudge" />
          </button>
        </div>}
      {!readOnly && preferencesReady && (!model || invalidReasoning || !zhihuReady) && <p className="muted setup-hint">
        {!model ? modelCatalog.error ?? (modelCatalog.models.length ? "原来的模型已不可用，请手动选择。" : "模型尚未配置。请在服务端填写模型配置。")
          : invalidReasoning ? "原来的思考档位已不可用，请确认新的配置。" : "搜索尚未配置。请在服务端填写知乎凭证。"}
      </p>}
      {!readOnly && model && Boolean(modelCatalog.warnings?.length) && <p className="muted setup-hint">{modelCatalog.warnings?.join(" ")}</p>}
      {!opening && !inResearch && (onOpenAvatar || homeDraftTools) &&
        <HomeStickerShelf visible={homeStickersVisible}>
          {onOpenAvatar && <HomeSticker storageKey={`pathlab:home-avatar-position:${accountId}`} label="我的小像" onOpen={onOpenAvatar}>
            <Image className="home-sticker-photo" src={kanshanAvatarSrc(avatar)} alt="" width={256} height={256} unoptimized draggable={false} />
          </HomeSticker>}
          {!compact && homeCanvas && <HomeSticker storageKey={`pathlab:home-canvas-position:${accountId}`} title={homeCanvas.title}
            label={homeCanvas.pending ? "查看进度" : "上次探索"} onOpen={onShowCurrentCanvas}>
            <span className="home-sticker-canvas">
              <Icon name="document" size={13} />
              <span className="home-sticker-canvas-title">{homeCanvas.title}</span>
            </span>
          </HomeSticker>}
          {homeDraftTools && <HomeSticker
            storageKey={`pathlab:home-draft-position:${accountId}`} label="我的草稿" visible={Boolean(savedDraft)}
            onClear={() => {
              if (!homeDraftTools.clear()) return false;
              setDraftSaveFeedback(undefined);
              inputRef.current?.focus({ preventScroll: true });
              return true;
            }}
            onOpen={() => {
              if (draftHasText && !draftSaved) setConfirmDraftRestore(true);
              else restoreHomeDraft();
            }}>
            <span className="home-sticker-draft">
              <Icon name="edit" size={13} />
              <span className="home-sticker-draft-text">{savedDraft.trim().replace(/\s+/g, " ").slice(0, 96)}</span>
            </span>
          </HomeSticker>}
        </HomeStickerShelf>}
    </section>
    {confirmDraftRestore && savedDraft && <ShareDialog title="打开草稿" closeLabel="关闭草稿提示" className="revert-dialog"
      onClose={() => setConfirmDraftRestore(false)}>
      <div className="revert-dialog-copy"><p>打开已保存的草稿会替换输入框里这段未保存的文字。</p></div>
      <footer className="share-dialog-footer revert-dialog-actions">
        <button className="paper-action" type="button" onClick={() => setConfirmDraftRestore(false)}>保留当前文字</button>
        <button className="paper-action is-primary" type="button" onClick={restoreHomeDraft}>打开草稿</button>
      </footer>
    </ShareDialog>}
  </>;
}
