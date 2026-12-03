import { consultationDraftLimit, type ConsultationQuote } from "@/lib/consultation";
import { favoriteTargetPattern, type FavoriteTarget } from "@/lib/favorites";
import { messageCommentLimit, messageQuoteCount, messageQuoteLimit, type MessageQuote } from "@/lib/message-quotes";
import { ApiError, asRecord, requiredText } from "./http";

export function readMessageQuotes(input: unknown): MessageQuote[] | undefined;
export function readMessageQuotes(input: unknown, allowDraft: true): ConsultationQuote[] | undefined;
export function readMessageQuotes(input: unknown, allowDraft = false): ConsultationQuote[] | undefined {
  if (input === undefined) return;
  if (!Array.isArray(input) || input.length > messageQuoteCount) {
    throw new ApiError(400, "invalid_input", `每轮最多添加 ${messageQuoteCount} 段引用。`);
  }
  return input.length ? input.map((value) => {
    const quote = asRecord(value);
    const source = quote?.source;
    const text = requiredText(quote?.text, messageQuoteLimit, "引用");
    const comment = quote?.comment === undefined || quote.comment === "" ? undefined : requiredText(quote.comment, messageCommentLimit, "评论");
    if (allowDraft && source === "draft" && typeof quote?.start === "number" && Number.isInteger(quote.start) &&
        quote.start >= 0 && quote.start + text.length <= consultationDraftLimit) {
      return { source, start: quote.start, text, comment };
    }
    if (typeof source === "string" && favoriteTargetPattern.test(source) && !source.startsWith("exploration:")) {
      return { source: source as FavoriteTarget, text, comment };
    }
    throw new ApiError(400, "invalid_input", "引用位置无效。");
  }) : undefined;
}
