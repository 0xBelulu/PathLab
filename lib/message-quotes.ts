import type { FavoriteTarget } from "./favorites";

export const messageQuoteCount = 3;
export const messageQuoteLimit = 1_200;
export const messageCommentLimit = 300;

export type MessageQuote = { source: FavoriteTarget; text: string; comment?: string };

export function quotedMessage(message: string, quotes?: MessageQuote[]) {
  if (!quotes?.length) return message;
  const reference = "【本轮引用和评论】\n" + JSON.stringify(quotes);
  return message ? message + "\n\n" + reference : reference;
}
