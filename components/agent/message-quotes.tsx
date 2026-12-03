import { Icon } from "@/components/ui/icons";
import type { ConsultationQuote } from "@/lib/consultation";

function quoteSourceLabel(source: ConsultationQuote["source"]) {
  return source === "draft" ? "草稿" : source.startsWith("person:") ? "人物经历" :
    source.startsWith("note:") ? "整理卡" : "探索回复";
}

export function MessageQuoteDisclosure({ quotes }: { quotes: ConsultationQuote[] }) {
  if (!quotes.length) return null;

  return <details className="message-quote-disclosure">
    <summary><Icon name="comment" size={14} />{quotes.length} 条评论</summary>
    <MessageQuotes quotes={quotes} fullText />
  </details>;
}

export function MessageQuotes({ quotes, fullText = false }: { quotes: ConsultationQuote[]; fullText?: boolean }) {
  return <section className="message-quotes" aria-label="消息引用和评论" tabIndex={fullText ? 0 : undefined}>
    <ol>
      {quotes.map((quote, index) => <li key={index}>
        <div className="message-quote-heading">
          <span className="message-quote-number"><span className="visually-hidden">引用 </span>{index + 1}</span>
          <span>{quoteSourceLabel(quote.source)}</span>
        </div>
        {fullText ? <blockquote className="message-quote-text">{quote.text}</blockquote> : <details className="message-quote-excerpt">
          <summary><span>{quote.text}</span></summary>
        </details>}
        {quote.comment && <p className="message-quote-comment"><span>评论</span>{quote.comment}</p>}
      </li>)}
    </ol>
  </section>;
}
