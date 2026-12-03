"use client";

import { useEffect, useRef } from "react";
import { Icon } from "@/components/ui/icons";
import type { ConsultationQuote } from "@/lib/consultation";

export function ConsultationComments({ quotes, disabled, onRemove }: {
  quotes: ConsultationQuote[];
  disabled?: boolean; onRemove: (index?: number) => void;
}) {
  const panel = useRef<HTMLDetailsElement>(null);
  const preview = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const dialog = panel.current?.closest("dialog");
    function dismiss(event: KeyboardEvent) {
      const details = panel.current;
      if (event.key !== "Escape" || event.isComposing || !details?.open) return;
      event.preventDefault();
      event.stopPropagation();
      const restoreFocus = details.contains(document.activeElement);
      details.open = false;
      if (restoreFocus) details.querySelector("summary")?.focus({ preventScroll: true });
    }
    dialog?.addEventListener("keydown", dismiss, true);
    return () => dialog?.removeEventListener("keydown", dismiss, true);
  }, [panel]);

  return <div className="consultation-comments"
    onPointerEnter={(event) => {
      if (event.pointerType !== "mouse" || !panel.current) return;
      panel.current.open = true;
      // 键盘焦点可以让预览保持展开，鼠标再次进入时也从头播放。
      const reveal = preview.current?.getAnimations().find((animation) =>
        animation instanceof CSSAnimation && animation.animationName === "fade-up");
      if (reveal) {
        reveal.currentTime = 0;
        reveal.play();
      }
    }}
    onPointerLeave={(event) => {
      if (event.pointerType === "mouse" && panel.current && !event.currentTarget.contains(document.activeElement)) {
        panel.current.open = false;
      }
    }}
    onBlur={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget) && panel.current) panel.current.open = false;
    }}>
    <div className="consultation-comment-chip">
      <details ref={panel}>
        <summary><Icon name="comment" size={14} /><span role="status">{quotes.length} 条评论</span></summary>
        <div className="consultation-comment-preview" ref={preview}>
          <ol aria-label="本轮待发送的评论">
            {quotes.map((quote, index) => <li key={JSON.stringify([quote, index])}>
              <span className="consultation-comment-number" aria-hidden="true">{index + 1}.</span>
              <div className="consultation-comment-body">
                <p className="consultation-comment-label">所选文本</p>
                <p>{quote.text}</p>
                {quote.comment && <p className="consultation-comment-note">{quote.comment}</p>}
              </div>
              <button className="icon-button consultation-comment-remove" type="button" aria-label={`移除第 ${index + 1} 条评论`}
                title="移除这条评论" disabled={disabled} onClick={() => {
                  if (quotes.length > 1) panel.current?.querySelector("summary")?.focus({ preventScroll: true });
                  onRemove(index);
                }}><Icon name="trash" size={16} /></button>
            </li>)}
          </ol>
        </div>
      </details>
      <button className="icon-button consultation-comments-clear" type="button" aria-label="清除全部待发送评论"
        title="清除全部评论" disabled={disabled} onClick={() => onRemove()}><Icon name="close" size={13} /></button>
    </div>
  </div>;
}
