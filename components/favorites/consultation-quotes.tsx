import type { ConsultationQuote } from "@/lib/consultation";

function quoteSourceLabel(source: ConsultationQuote["source"]) {
  return source === "draft" ? "草稿" : source.startsWith("person:") ? "人物经历" :
    source.startsWith("note:") ? "整理卡" : "探索回复";
}

export function ConsultationQuotes({ quotes }: { quotes: ConsultationQuote[] }) {
  return <section className="consultation-quotes" aria-label="消息引用和评论">
    <ol>
      {quotes.map((quote, index) => <li key={index}>
        <div className="consultation-quote-heading">
          <span className="consultation-quote-number"><span className="visually-hidden">引用 </span>{index + 1}</span>
          <span>{quoteSourceLabel(quote.source)}</span>
        </div>
        <details className="consultation-quote-excerpt">
          <summary><span>{quote.text}</span></summary>
        </details>
        {quote.comment && <p className="consultation-quote-comment"><span>评论</span>{quote.comment}</p>}
      </li>)}
    </ol>
  </section>;
}
