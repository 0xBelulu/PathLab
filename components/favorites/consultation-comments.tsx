"use client";

import { useRef } from "react";
import { Icon } from "@/components/ui/icons";
import { useConsultationPopover } from "@/hooks/use-consultation-popover";
import type { ConsultationQuote } from "@/lib/consultation";
import { splitGraphemes } from "@/lib/text-graphemes";

function QuotePreview({ text }: { text: string }) {
  const line = text.replace(/\s+/g, " ").trim();
  const characters = splitGraphemes(line);
  const start = 46;
  const end = 24;
  if (characters.length <= start + end + 2) return <p>{line}</p>;
  return <p>{characters.slice(0, start).join("").trimEnd()}
    <span className="consultation-comment-ellipsis" aria-hidden="true">……</span>
    <span className="visually-hidden">中间省略</span>
    {characters.slice(-end).join("").trimStart()}</p>;
}

export function ConsultationComments({ quotes, disabled, onRemove, panelGroup }: {
  quotes: ConsultationQuote[];
  disabled?: boolean; onRemove: (index?: number) => void; panelGroup: string;
}) {
  const container = useRef<HTMLDivElement>(null);
  const { panel, preview, hoverProps } = useConsultationPopover(container);

  return <div className="consultation-comments" ref={container} {...hoverProps}>
    <div className="consultation-comment-chip">
      <details ref={panel} name={panelGroup}>
        <summary><Icon name="comment" size={14} /><span role="status">{quotes.length} 条评论</span></summary>
        <div className="consultation-comment-preview" ref={preview}>
          <ol aria-label="本轮待发送的评论">
            {quotes.map((quote, index) => <li key={JSON.stringify([quote, index])}>
              <span className="consultation-comment-number" aria-hidden="true">{index + 1}.</span>
              <div className="consultation-comment-body">
                <p className="consultation-comment-label">所选文本</p>
                <QuotePreview text={quote.text} />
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
