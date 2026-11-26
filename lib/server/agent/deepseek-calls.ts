const marker = String.raw`(?:[|｜]\s*)+DSML\s*(?:[|｜]\s*)+`;
const opening = new RegExp(String.raw`(?:^|\n)[ \t]*<${marker}(tool_calls|calls)>`);
const block = new RegExp(String.raw`${opening.source}([\s\S]*?)</${marker}\1>\s*(?:<｜end▁of▁sentence｜>)?\s*$`);

const unfinishedMarker = /^(?:(?:[|｜]\s*)+(?:D(?:S(?:M(?:L\s*)?)?)?)?)?$/;
const leadingMarker = new RegExp(`^${marker}`);

export function deepSeekVisibleLength(content: string) {
  const firstLt = content.indexOf("<");
  if (firstLt < 0) return content.trimEnd().length;
  const openLineStart = content.lastIndexOf("\n", firstLt) + 1;
  const start = opening.exec(content.slice(openLineStart));
  if (start) return content.slice(0, openLineStart + start.index).trimEnd().length;
  // Keep a possible opening tag and the whitespace before it until the next chunk.
  const lastLt = content.lastIndexOf("<");
  const candLineStart = content.lastIndexOf("\n", lastLt) + 1;
  const candidate = /(?:^|\n)[ \t]*<([^<]*)$/.exec(content.slice(candLineStart));
  if (candidate) {
    const tail = candidate[1];
    const prefix = leadingMarker.exec(tail);
    if (unfinishedMarker.test(tail) || (prefix &&
      ["tool_calls>", "calls>"].some((tag) => tag.startsWith(tail.slice(prefix[0].length))))) {
      return content.slice(0, candLineStart + candidate.index).trimEnd().length;
    }
  }
  return content.trimEnd().length;
}

// DeepSeek 偶尔把工具调用写成 DSML 正文。返回剥离标记后的可见前缀，
// 正文携带标记时本轮以 llm_tool_format 拒绝并提示模型改用正式工具调用。
export function deepSeekToolMarkup(content: string) {
  const start = opening.exec(content);
  if (!start) return;
  return { prefix: content.slice(0, start.index).trimEnd() };
}
