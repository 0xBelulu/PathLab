"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { SharedCanvas } from "@/components/shares/shared-canvas";
import { Icon } from "@/components/ui/icons";
import type { CanvasSharePreview } from "@/lib/canvas-shares";

type DialogProps = {
  title: string;
  subtitle?: string;
  size?: "wide" | "compact";
  closeLabel?: string;
  closeOnBackdrop?: boolean;
  onClose: () => void;
};

export function ShareDialog({ title, subtitle, size, closeLabel = "关闭分享面板", closeOnBackdrop = true, onClose, children, className, headerStart, headerActions, tutorialScope }: DialogProps & {
  children: ReactNode; className?: string; headerStart?: ReactNode; headerActions?: ReactNode; tutorialScope?: boolean;
}) {
  const heading = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  function close() {
    dialogRef.current?.close();
    onClose();
  }

  const closeButton = (
    <button className="icon-button panel-close" type="button" autoFocus aria-label={closeLabel} title="关闭" onClick={close}>
      <Icon name="close" size={18} />
    </button>
  );

  return <dialog className={`share-dialog paper-surface${className ? " " + className : ""}`} data-size={size} ref={dialogRef}
    data-tutorial-scope={tutorialScope || undefined}
    aria-labelledby={headerStart ? undefined : heading} aria-label={headerStart ? title : undefined}
    onClick={(event) => { if (closeOnBackdrop && event.target === event.currentTarget) close(); }}
    onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
    onCancel={(event) => { event.preventDefault(); close(); }}>
    <header className="share-dialog-heading panel-heading">
      {headerStart || <div className="share-dialog-title panel-heading-copy">
        <h2 id={heading}>{title}</h2>
        {subtitle && <p className="share-dialog-subtitle panel-heading-subtitle">{subtitle}</p>}
      </div>}
      {headerActions ? <div className="share-dialog-actions">
        {headerActions}
        {closeButton}
      </div> : closeButton}
    </header>
    {children}
  </dialog>;
}

export function CanvasPreviewDialog({ preview, label, notice, footer, size = "wide", ...dialog }: DialogProps & {
  preview?: CanvasSharePreview;
  label: string;
  notice?: ReactNode;
  footer?: ReactNode;
}) {
  return <ShareDialog {...dialog} size={size}>
    {preview ? <div className="shared-canvas-preview" aria-label={label}>
      <SharedCanvas key={preview.revision} snapshot={preview.snapshot} spread={size === "compact"} />
    </div> : <div className="share-dialog-notice">
      {notice ?? <p className="share-dialog-loading" role="status"><span className="ink-loader" aria-hidden="true" />正在读取画布预览…</p>}
    </div>}
    {footer && <footer className="share-dialog-footer">{footer}</footer>}
  </ShareDialog>;
}
