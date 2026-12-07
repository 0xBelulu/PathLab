import { turnSnapshot } from "@/lib/client/agent-context";
import type { AgentTurn } from "@/lib/client/agent-turn";
import { modelThought, record, responseMessage, type ToolCall } from "@/lib/client/call-utils";

export function formatTurnDiagnostics(turn: AgentTurn, turnNumber: number) {
  const replyText = new Map<string, string>();
  const recordedCalls = new Map<string, ToolCall[]>();
  for (const entry of turn.entries) {
    if (entry.kind === "assistant") replyText.set(entry.id, (replyText.get(entry.id) ?? "") + entry.text);
    if (entry.kind === "tool") {
      const calls = recordedCalls.get(entry.modelId) ?? [];
      calls.push(entry);
      recordedCalls.set(entry.modelId, calls);
    }
  }

  const models = turn.entries.filter((entry) => entry.kind === "model");
  const snapshot = turnSnapshot(turn);
  const requestBody = record(snapshot?.input);
  const input = requestBody ? Object.fromEntries(Object.entries(requestBody).filter(([key]) =>
    !["model", "stream", "stream_options"].includes(key))) : null;

  const responses = models.map((call) => {
    const message = responseMessage(call.output);
    const toolCalls = message?.tool_calls;
    const outputIds = new Set(Array.isArray(toolCalls) ? toolCalls.map((tool) => record(tool)?.id) : []);
    // 部分历史记录只保存了工具执行事件，用其中的调用信息补齐模型输出。
    const fallbackCalls = recordedCalls.get(call.id)?.filter((tool) => !outputIds.has(tool.callId));
    const content = typeof message?.content === "string" && message.content ? message.content : replyText.get(call.id);
    const interrupted = call.interrupted || (turn.status !== "running" && call.durationMs === undefined);
    const output = {
      content,
      tool_calls: toolCalls ?? undefined,
      ...(fallbackCalls?.length && { recordedToolCalls: fallbackCalls.map((tool) => ({ id: tool.callId, name: tool.name, input: tool.input })) }),
      ...(interrupted && { interrupted: true }),
      error: call.error,
    };
    return { model: call.name, thinking: modelThought(call)?.split("\n") ?? null, output };
  });

  const header = ["{", '  "index": {'];
  const guide = "行号从 1 开始，包含首尾。input 是本轮最后一份可用的模型输入。responses 按本轮请求顺序排列。thinking 各行用换行符拼接。";
  const afterIndex = ["    ]", "  },", `  "turn": ${turnNumber},`, `  "guide": ${JSON.stringify(guide)},`];
  const inputLines = JSON.stringify(input, null, 2).split("\n");
  // index.input 和 index.responses 的开头各占一行，每条响应的索引也占一行。
  const inputStart = header.length + 2 + responses.length + afterIndex.length + 1;
  const inputEnd = inputStart + inputLines.length - 1;
  const inputIndex = { request: input && snapshot ? models.indexOf(snapshot) + 1 : null,
    model: input ? snapshot?.name : undefined, lines: [inputStart, inputEnd] };
  const responseIndex: string[] = [];
  let nextLine = inputEnd + 2;
  const body = responses.map(({ model, ...sections }, order) => {
    nextLine += 1; // 响应对象的开头
    const ranges: Record<string, [number, number]> = {};
    const fields = Object.entries(sections).map(([name, value]) => {
      const lines = JSON.stringify(value, null, 2).split("\n");
      const start = nextLine;
      nextLine += lines.length;
      ranges[name] = [start, nextLine - 1];
      return `      "${name}": ${lines.join("\n      ")}`;
    });
    nextLine += 1; // 响应对象的结尾
    responseIndex.push(`      ${JSON.stringify({ request: order + 1, model, ...ranges })}`);
    return `    {\n${fields.join(",\n")}\n    }`;
  });
  return [...header, `    "input": ${JSON.stringify(inputIndex)},`, '    "responses": [',
    ...(responseIndex.length ? [responseIndex.join(",\n")] : []), ...afterIndex,
    `  "input": ${inputLines.join("\n  ")},`, '  "responses": [',
    ...(body.length ? [body.join(",\n")] : []), "  ]", "}"].join("\n");
}
