import type { ConversationDetail, ProbeEvent } from "@/lib/probe-events";
import { asRecord } from "../http";
import type { Conversation, ModelMessage, Turn } from "./conversations";

function interruptedMessages({ message, events }: ConversationDetail["turns"][number]): ModelMessage[] {
  const messages: ModelMessage[] = [{ role: "user", content: message }];
  const tools = new Map<string, Extract<ProbeEvent, { type: "tool.start" }>>();
  for (const event of events) {
    if (event.type === "assistant.delta") {
      const last = messages.at(-1);
      if (last?.role === "assistant") last.content = (last.content ?? "") + event.text;
      else messages.push({ role: "assistant", content: "【本轮未完成的回复】\n" + event.text });
    } else if (event.type === "tool.start") {
      tools.set(event.id, event);
    } else if (event.type === "tool.finish") {
      const tool = tools.get(event.id);
      tools.delete(event.id);
      const output = asRecord(event.output);
      const answers = output?.answers;
      messages.push({ role: "user", content: answers
        ? "【用户已提交的澄清答案】\n" + JSON.stringify({ questions: output?.questions ?? asRecord(tool?.input)?.questions, answers, message: output?.message })
        : "【上轮工具执行记录】\n" + JSON.stringify({ name: tool?.name, input: tool?.input,
          ...(event.error ? { error: event.error } : { output: event.output }) }) });
    } else if (event.type === "model.finish" && event.error) {
      messages.push({ role: "user", content: "【上轮模型调用错误】\n" + JSON.stringify(event.error) });
    }
  }
  for (const { name, input } of tools.values()) {
    messages.push({ role: "user", content: "【工具结果尚未确认】\n" + JSON.stringify({ name, input }) +
      "\n执行在返回结果前中断，继续前先核对当前人物卡片、画布或笔记。" });
  }
  const terminal = events.at(-1);
  messages.push({ role: "user", content: "【上轮运行未完成】\n" + JSON.stringify(terminal) +
    "\n以上是已保存的对话进度。保留用户已提交的条件和答案，结合当前人物卡片或旧版画布、画像及工具执行记录继续。回复可能停在半句，完成的写入已生效。" });
  return messages;
}

export function conversationHistory(conversation: Conversation): Turn[] {
  // Older checkpoints stored completed turns without their transcript position.
  const completed = conversation.history.flatMap(({ events }, index) => events.at(-1)?.type === "run.end" ? [index] : []);
  const indexed = conversation.turns.filter((turn): turn is Turn & { historyIndex: number } => turn.historyIndex !== undefined);
  const legacy = conversation.turns.filter((turn) => turn.historyIndex === undefined);
  const firstIndexed = Math.min(...indexed.map((turn) => turn.historyIndex));
  const legacyIndices = completed.filter((index) => index < firstIndexed).slice(-legacy.length);
  const stored = new Map(legacy.map((turn, index) => [legacyIndices[index], turn]));
  for (const turn of indexed) stored.set(turn.historyIndex, turn);
  return conversation.history.slice(0, -1).flatMap((archive, index): Turn[] => {
    const turn = stored.get(index);
    const terminal = archive.events.at(-1)?.type;
    if (turn && terminal === "run.end") return [turn];
    if (terminal !== "run.error" && terminal !== "run.stopped") return [];
    return [{ modelId: "interrupted", messages: interruptedMessages(archive), historyIndex: index }];
  });
}
