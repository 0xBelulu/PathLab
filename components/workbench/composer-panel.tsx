"use client";

import { useState, type FormEvent, type RefObject } from "react";
import type { ModelCatalog, ModelOptions, ModelSelection } from "@/lib/model-options";
import { configuredSelection } from "@/lib/model-options";
import { preferredForModel } from "@/lib/client/model-preferences";
import { formatCost, formatK, type UsageSummary } from "@/lib/client/usage-stats";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { ModelPicker, ReasoningPicker } from "@/components/agent/model-pickers";
import { examples } from "@/lib/client/examples";

export function ComposerPanel({
  inResearch, atlasOpen, opening, readOnly, busy, hasCanvas, pending, connected, checkingConnection,
  connectionError, sessionExpired, loadError, hasConversation, canSend, canStop, visibleStopping,
  sendBlockedReason, composerNotice, preferencesReady, zhihuReady, letterEntering, modelCatalog, model,
  reasoningOptions, reasoningLevel, invalidReasoning, selection, selectionLocked, draft, modelUsage,
  lastContext, inputRef, onDraftChange, onSubmit, onStop, onLetterSettled, onReconcile, onChangeSelection,
  onOpenAgentStatus, onShowCurrentCanvas, onLogout, onReconnect, tutorialReasoning, tutorialHighlight, onTutorialReasoningInteract,
}: {
  inResearch: boolean;
  atlasOpen: boolean;
  opening: boolean;
  readOnly: boolean;
  busy: boolean;
  hasCanvas: boolean;
  pending: boolean;
  connected: boolean;
  checkingConnection: boolean;
  connectionError: string;
  sessionExpired: boolean;
  loadError: string;
  hasConversation: boolean;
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
  reasoningOptions?: ModelOptions;
  reasoningLevel: string | null;
  invalidReasoning: boolean;
  selection?: ModelSelection;
  selectionLocked: boolean;
  draft: string;
  modelUsage: UsageSummary;
  lastContext?: number;
  inputRef: RefObject<HTMLTextAreaElement | null>;
  onDraftChange: (draft: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onStop: () => void;
  onLetterSettled: () => void;
  onReconcile: () => void;
  onChangeSelection: (selection: ModelSelection) => void;
  onOpenAgentStatus: () => void;
  onShowCurrentCanvas: () => void;
  onLogout: () => void;
  onReconnect: () => void;
  tutorialReasoning?: boolean;
  tutorialHighlight?: { reasoning?: boolean; send?: boolean; example?: boolean };
  onTutorialReasoningInteract?: () => void;
}) {
  const [exampleIndex, setExampleIndex] = useState(0);
  return (
    <section className="compose-area" aria-label="发送消息">
      {opening && !inResearch && <p className="load-notice muted" role="status"><span className="ink-loader" aria-hidden="true" />正在打开探索记录…</p>}
      {!readOnly && loadError && (inResearch || !hasCanvas) && <p className="load-notice call-error" role="alert">{loadError}</p>}
      {inResearch && !readOnly && loadError && hasConversation && !busy && <button className="secondary" type="button" disabled={!connected}
        onClick={onReconcile}>重新同步进度</button>}
      {!inResearch && !opening && <div className="empty-intro">
        <h1>最近，有什么事想弄明白？</h1>
        <p className="empty-sub">写下一个问题，看看别人是怎么走过来的。</p>
      </div>}
      {(inResearch || !opening) && <div className={inResearch ? undefined : "home-letter"}
        data-letter-entering={!inResearch && letterEntering ? "true" : undefined}
        onFocusCapture={letterEntering ? onLetterSettled : undefined}
        onPointerDownCapture={letterEntering ? onLetterSettled : undefined}>
        {!inResearch && <div className="home-envelope" aria-hidden="true">
          <div className="home-envelope-flap" />
          <div className="home-envelope-pocket" />
        </div>}
        <form className={modelCatalog.models.length ? "composer with-model" : "composer"} onSubmit={onSubmit}
          onAnimationEnd={letterEntering ? (event) => {
            if (event.target === event.currentTarget) onLetterSettled();
          } : undefined}>
          {!inResearch && <KanshanGreeting pose="home" active={!atlasOpen} />}
          <label className="visually-hidden" htmlFor="idea-message">你的消息</label>
          <textarea id="idea-message" ref={inputRef} value={readOnly ? "" : draft} maxLength={2000} rows={2} required disabled={opening || readOnly}
            onChange={(event) => onDraftChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && event.keyCode !== 229) {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
            placeholder={inResearch ? "补充一个条件，或说说想往哪儿探索…" : "写下你正在想的事…"} />
          {modelCatalog.models.length > 0 && <div className="composer-options" data-preferences-ready={preferencesReady}>
            <ModelPicker models={modelCatalog.models} value={selection?.modelId} disabled={selectionLocked}
              onChange={(id) => {
                const next = modelCatalog.models.find((model) => model.id === id);
                if (next) onChangeSelection(preferredForModel(next));
              }} />
            {reasoningOptions && <ReasoningPicker key={reasoningOptions.id} options={reasoningOptions}
              value={reasoningLevel} disabled={selectionLocked} tutorial={tutorialReasoning}
              tutorialHighlight={tutorialHighlight?.reasoning} onTutorialInteract={onTutorialReasoningInteract}
              onChange={(level) => {
                onTutorialReasoningInteract?.();
                onChangeSelection({ modelId: reasoningOptions.id, reasoningLevel: level });
              }} />}
            {model && !reasoningOptions && invalidReasoning && <button className="secondary" type="button" disabled={selectionLocked}
              onClick={() => onChangeSelection(configuredSelection(model))}>使用当前配置</button>}
          </div>}
          {inResearch && canStop ? <button className="send-button stop-button" type="button" onClick={onStop}
            disabled={visibleStopping || readOnly} aria-label={visibleStopping ? "正在停止" : "停止本轮"} title={visibleStopping ? "正在停止" : "停止本轮"}>
            <Icon name="stop" size={18} />
          </button> : <button className="primary send-button" type="submit" disabled={busy || !canSend || !draft.trim()} aria-label="发送消息"
            data-tutorial-highlight={tutorialHighlight?.send ? "accent" : undefined}
            aria-describedby={sendBlockedReason ? "message-send-status" : undefined} title={sendBlockedReason || (!draft.trim() ? "请输入消息" : "发送消息")}>
            <Icon name="send" size={19} />
          </button>}
        </form>
      </div>}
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
        {(!connected || connectionError) && (sessionExpired
          ? <button className="secondary" type="button" onClick={onLogout}>重新登录</button>
          : <button className="secondary" type="button" disabled={checkingConnection} onClick={onReconnect}>{checkingConnection ? "正在连接…" : "重新连接"}</button>)}
      </div>}
      {!inResearch && !opening && <>
        <div className="example-bar" data-tutorial-highlight={tutorialHighlight?.example ? "sage" : undefined}>
          <button className="example-button" type="button"
            onClick={() => { onDraftChange(examples[exampleIndex].draft); inputRef.current?.focus(); }}>
            <span className="example-label">试试一个例子</span>
            <span className="example-text" aria-live="polite">{examples[exampleIndex].label}</span>
            <Icon name="arrow" size={15} className="arrow-nudge" />
          </button>
          <button className="example-shuffle" type="button" aria-label="换一个例子"
            onClick={() => {
              const next = (exampleIndex + 1) % examples.length;
              onDraftChange(draft === examples[exampleIndex].draft ? examples[next].draft : draft);
              setExampleIndex(next);
            }}>换一换</button>
        </div>
        {hasCanvas && <button className="toolbar-button current-canvas" type="button" onClick={onShowCurrentCanvas}>
          {pending ? "查看当前进度" : "返回当前画布"}<Icon name="arrow" />
        </button>}
      </>}
      {!readOnly && preferencesReady && (!model || invalidReasoning || !zhihuReady) && <p className="muted setup-hint">
        {!model ? modelCatalog.error ?? (modelCatalog.models.length ? "原来的模型已不可用，请手动选择。" : "模型尚未配置。请在服务端填写模型配置。")
          : invalidReasoning ? "原来的思考档位已不可用，请确认新的配置。" : "搜索尚未配置。请在服务端填写知乎凭证。"}
      </p>}
      {!readOnly && model && Boolean(modelCatalog.warnings?.length) && <p className="muted setup-hint">{modelCatalog.warnings?.join(" ")}</p>}
    </section>
  );
}
