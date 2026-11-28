"use client";

import { useEffect, useId, useRef } from "react";

export function RevertDialog({ turnIndex, laterTurns, submitting, error, onClose, onConfirm }: {
  turnIndex: number;
  laterTurns: number;
  submitting: boolean;
  error: string;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const heading = useId();
  const description = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    cancelRef.current?.focus();
    return () => dialog?.close();
  }, []);

  return <dialog className="share-dialog revert-dialog paper-surface" ref={dialogRef}
    aria-labelledby={heading} aria-describedby={description} aria-busy={submitting}
    onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={(event) => { event.preventDefault(); if (!submitting) onClose(); }}>
    <header className="share-dialog-heading panel-heading">
      <h2 id={heading}>撤回至此</h2>
    </header>
    <div className="revert-dialog-copy">
      <p id={description}>{laterTurns
        ? <>将撤回到第 {turnIndex + 1} 轮提交前的状态，并清除本轮及其后的 <strong>{laterTurns}</strong> 轮对话与画布改动。此操作不可撤销。</>
        : "将撤回本轮响应与画布修改，并把本轮输入恢复到编辑区，供你修改后重新发送。"}</p>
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
