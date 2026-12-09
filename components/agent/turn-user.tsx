"use client";

import { useRef, type ReactNode } from "react";
import { Icon } from "@/components/ui/icons";
import { UserAvatar, useUserAvatar } from "@/components/ui/user-avatar";
import type { TurnVersions } from "@/lib/probe-events";
import type { TurnBranch } from "@/lib/turn-branches";

function TurnUser({ actionsOpen, onToggleActions, children }: {
  actionsOpen?: boolean; onToggleActions?: () => void; children: ReactNode;
}) {
  return <div className="turn-user" data-actions-open={actionsOpen ? "true" : undefined}
    onPointerUp={onToggleActions && ((event) => {
      if (event.pointerType === "touch" && event.target instanceof Element &&
          !event.target.closest(".turn-actions, .turn-edit, .message-quote-disclosure")) {
        onToggleActions();
      }
    })}>
    {children}
  </div>;
}

type TurnRevertProps = { enabled: boolean; hint?: string; onRevert: () => void };

function TurnRevertButton({ enabled, hint = "撤回至此", onRevert }: TurnRevertProps) {
  return <button className="turn-revert" type="button" aria-haspopup="dialog" aria-label="撤回至此"
    aria-disabled={!enabled} aria-description={enabled ? undefined : hint} title={hint}
    onClick={enabled ? onRevert : undefined}><Icon name="undo" size={18} /></button>;
}

export type TurnEdit = {
  draft: string; error: string; canSubmit: boolean; busy: boolean; maxLength: number;
  onChange: (value: string) => void; onCancel: () => void; onSubmit: () => void;
};

export type TurnMessageControls = {
  editing?: TurnEdit;
  edit?: { enabled: boolean; hint?: string; onEdit: () => void };
  revert?: TurnRevertProps;
  versions?: { value: TurnVersions; enabled: boolean; onSelect: (id: string) => void };
};

export function TurnMessage({ message, children, context, controls, actionsOpen, onToggleActions }: {
  message: string; children?: ReactNode; context?: ReactNode; controls?: TurnMessageControls;
  actionsOpen?: boolean; onToggleActions?: () => void;
}) {
  const { editing, edit, revert, versions } = controls ?? {};
  const avatar = useUserAvatar();
  const canSubmit = Boolean(editing?.canSubmit && !editing.busy && editing.draft.trim() && editing.draft.trim() !== message.trim());

  const body = editing ? (
    <form className="turn-edit" onSubmit={(event) => { event.preventDefault(); if (canSubmit) editing.onSubmit(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          if (!editing.busy) editing.onCancel();
        }
        if (event.key === "Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing && event.keyCode !== 229) {
          event.preventDefault();
          if (canSubmit) editing.onSubmit();
        }
      }}>
      <textarea autoFocus aria-label="编辑消息" rows={3} maxLength={editing.maxLength} value={editing.draft} disabled={editing.busy}
        onChange={(event) => editing.onChange(event.target.value)} />
      <div className="turn-edit-actions">
        <button type="button" aria-label="取消编辑" title="取消编辑" disabled={editing.busy} onClick={editing.onCancel}>
          <Icon name="close" size={17} />
        </button>
        <button type="submit" aria-label="发送为新版本" title="发送为新版本" disabled={!canSubmit}>
          <Icon name="send" size={17} />
        </button>
      </div>
      {editing.error && <p className="call-error" role="alert">{editing.error}</p>}
    </form>
  ) : children ?? (message && <p className="user-message">{message}</p>);

  return <TurnUser actionsOpen={actionsOpen} onToggleActions={controls && onToggleActions}>
    {context}
    {avatar && body ? <div className="turn-user-line">
      {body}
      <UserAvatar variant={avatar} />
    </div> : body}
    {!editing && (edit || revert || versions) && <div className="turn-actions" role="group" aria-label="消息操作">
      {versions && <div className="turn-versions" role="group" aria-label={`消息版本 ${versions.value.index + 1}/${versions.value.ids.length}`}>
        {([-1, 1] as const).map((step) => {
          const { index, ids } = versions.value;
          const id = ids[index + step];
          const label = step < 0 ? "上一个版本" : "下一个版本";
          return <button type="button" key={step} aria-label={label} aria-disabled={!versions.enabled || !id}
            title={`${label}（${index + 1}/${ids.length}）`}
            onClick={versions.enabled && id ? () => versions.onSelect(id) : undefined}>
            <Icon name="chevron" size={15} className={step < 0 ? "turn-prev" : undefined} />
          </button>;
        })}
      </div>}
      {edit && <button type="button" aria-label="编辑消息" title="编辑消息" aria-disabled={!edit.enabled}
        aria-description={edit.enabled ? undefined : edit.hint}
        onClick={edit.enabled ? edit.onEdit : undefined}><Icon name="edit" size={16} /></button>}
      {revert && <TurnRevertButton {...revert} />}
    </div>}
  </TurnUser>;
}

export function TurnBranchMenu({ branches, disabled, onSelect }: {
  branches?: readonly TurnBranch[]; disabled?: boolean; onSelect: (id: string) => void;
}) {
  const menu = useRef<HTMLDetailsElement>(null);
  if (!branches?.length) return null;
  return <details className="branch-menu" ref={menu}>
    <summary className="icon-button" aria-label="切换其他分支" title="切换其他分支"><Icon name="branch" size={17} /></summary>
    <div className="branch-menu-options paper-surface" aria-label="其他分支">
      {branches.map(({ id, title }, index) => <button key={id} type="button" className="paper-action" disabled={disabled} onClick={() => {
        if (menu.current) menu.current.open = false;
        onSelect(id);
      }}>{title}{branches.some((branch, i) => i !== index && branch.title === title) ? ` · ${index + 1}` : ""}</button>)}
    </div>
  </details>;
}
