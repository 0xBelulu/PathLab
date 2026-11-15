import "server-only";
import { randomUUID } from "node:crypto";
import type { ToolCall } from "./conversations";

const marker = String.raw`(?:[|｜]\s*)+DSML\s*(?:[|｜]\s*)+`;
const opening = new RegExp(String.raw`(?:^|\n)[ \t]*<${marker}(tool_calls|calls)>`);
const block = new RegExp(String.raw`${opening.source}([\s\S]*?)</${marker}\1>\s*(?:<｜end▁of▁sentence｜>)?\s*$`);
const invokes = new RegExp(String.raw`<${marker}invoke\s+name="(edit_canvas)">([\s\S]*?)</${marker}invoke>`, "g");
const parameters = new RegExp(String.raw`<${marker}parameter\s+name="(ops|revision)"\s+string="(true|false)">([\s\S]*?)</${marker}parameter>`, "g");

const unfinishedMarker = /^(?:(?:[|｜]\s*)+(?:D(?:S(?:M(?:L\s*)?)?)?)?)?$/;
const leadingMarker = new RegExp(`^${marker}`);

export function deepSeekVisibleLength(content: string) {
  const start = opening.exec(content);
  if (start) return content.slice(0, start.index).trimEnd().length;
  // Keep a possible opening tag and the whitespace before it until the next chunk.
  const candidate = /(?:^|\n)[ \t]*<([^<]*)$/.exec(content);
  if (candidate) {
    const tail = candidate[1];
    const prefix = leadingMarker.exec(tail);
    if (unfinishedMarker.test(tail) || (prefix &&
      ["tool_calls>", "calls>"].some((tag) => tag.startsWith(tail.slice(prefix[0].length))))) {
      return content.slice(0, candidate.index).trimEnd().length;
    }
  }
  return content.trimEnd().length;
}

export function recoverDeepSeekCanvasCalls(content: string) {
  const start = opening.exec(content);
  if (!start) return;
  const prefix = content.slice(0, start.index).trimEnd();
  const match = block.exec(content);
  const toolCalls: ToolCall[] = [];
  if (!match || match[2].replace(invokes, "").trim()) return { prefix, toolCalls };
  for (const [, name, fields] of match[2].matchAll(invokes)) {
    const args: Record<string, unknown> = {};
    if (fields.replace(parameters, "").trim()) return { prefix, toolCalls: [] };
    for (const [, key, string, value] of fields.matchAll(parameters)) {
      if (Object.hasOwn(args, key)) return { prefix, toolCalls: [] };
      try {
        args[key] = string === "true" ? value : JSON.parse(value);
      } catch {
        return { prefix, toolCalls: [] };
      }
    }
    if (!Object.hasOwn(args, "ops") || toolCalls.length === 16) return { prefix, toolCalls: [] };
    toolCalls.push({ id: `call_${randomUUID().replaceAll("-", "")}`, type: "function",
      function: { name, arguments: JSON.stringify(args) } });
  }
  return { prefix, toolCalls };
}
