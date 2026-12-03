"use client";

import { consultationCommentLimit } from "@/lib/consultation";

export function QuoteCommentForm({ initialComment, autoFocus = true, onAdd, onCancel }: {
  initialComment?: string; autoFocus?: boolean; onAdd: (comment?: string) => void; onCancel: () => void;
}) {
  return <form className="quote-comment-form" onSubmit={(event) => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("comment");
    onAdd(typeof value === "string" ? value.trim() || undefined : undefined);
  }} onKeyDown={(event) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      onCancel();
    }
    if (event.key === "Enter" && !event.shiftKey && event.target instanceof HTMLTextAreaElement) {
      event.preventDefault();
      event.currentTarget.requestSubmit();
    }
  }}>
    <textarea autoFocus={autoFocus} name="comment" rows={2} defaultValue={initialComment} maxLength={consultationCommentLimit}
      placeholder="添加评论（可选）" aria-label="添加评论（可选）" />
    <div className="quote-comment-actions">
      <button className="paper-action is-quiet" type="button" onClick={onCancel}>取消</button>
      <button className="paper-action is-primary" type="submit">保存</button>
    </div>
  </form>;
}
