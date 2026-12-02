"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export function RevertDialog({ turnIndex, laterTurns, submitting, error, description, onClose, onConfirm }: {
  turnIndex: number;
  laterTurns: number;
  submitting: boolean;
  error: string;
  description?: ReactNode;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const heading = useId();
  const descriptionId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    cancelRef.current?.focus();
    return () => dialog?.close();
  }, []);

  return <dialog className="share-dialog revert-dialog paper-surface" ref={dialogRef}
    aria-labelledby={heading} aria-describedby={descriptionId} aria-busy={submitting}
    onKeyDown={(event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (!submitting) onClose();
    }}
    onCancel={(event) => { event.preventDefault(); event.stopPropagation(); if (!submitting) onClose(); }}>
    <header className="share-dialog-heading panel-heading">
      <h2 id={heading}>撤回至此</h2>
    </header>
    <div className="revert-dialog-copy">
      <p id={descriptionId}>{description ?? (laterTurns
        ? <>当前分支会回到第 {turnIndex + 1} 轮提交前，并清除本轮及之后的 <strong>{laterTurns}</strong> 轮对话与画布改动。原消息会回到底部输入框。</>
        : "将撤回当前分支的本轮响应与画布改动，并将原消息放回底部输入框。")}</p>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
    <footer className="share-dialog-footer revert-dialog-actions">
      <button ref={cancelRef} className="paper-action" type="button" disabled={submitting} onClick={onClose}>取消</button>
      <button className="paper-action is-danger" type="button" disabled={submitting} onClick={onConfirm}>
        {submitting ? "正在撤回…" : "确认撤回"}
      </button>
    </footer>
  </dialog>;
}
