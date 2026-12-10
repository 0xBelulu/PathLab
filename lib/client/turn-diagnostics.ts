import { snapshotMessages, turnSnapshot } from "@/lib/client/agent-context";
import type { AgentTurn } from "@/lib/client/agent-turn";
import { modelResponseParts, record } from "@/lib/client/call-utils";

export function formatTurnDiagnostics(turn: AgentTurn, turnNumber: number) {
  const models = turn.entries.filter((entry) => entry.kind === "model");
  const snapshot = turnSnapshot(turn);
  const requestBody = record(snapshot?.input);
  const input = requestBody && snapshot && snapshotMessages(snapshot).length ? Object.fromEntries(Object.entries(requestBody).filter(([key]) =>
    !["model", "stream", "stream_options"].includes(key))) : null;

  const responses = models.map((call) => {
    const { thought, content, toolCalls, fallbackCalls } = modelResponseParts(call, turn.entries);
    const interrupted = call.interrupted || (turn.status !== "running" && call.durationMs === undefined);
    const output = {
      content,
      tool_calls: toolCalls,
      ...(fallbackCalls.length && { recordedToolCalls: fallbackCalls.map((tool) => ({ id: tool.callId, name: tool.name, input: tool.input })) }),
      ...(interrupted && { interrupted: true }),
      error: call.error,
    };
    return { model: call.name, thinking: thought?.split("\n") ?? null, output };
  });

  const header = ["{", '  "index": {'];
  const guide = "行号从 1 开始，包含首尾。input 是本轮最后一份可用的模型输入。responses 按本轮请求顺序排列。thinking 各行用换行符拼接。";
  const afterIndex = ["    ]", "  },", `  "turn": ${turnNumber},`, `  "guide": ${JSON.stringify(guide)},`];
  const inputLines = JSON.stringify(input, null, 2).split("\n");
  // index.input 和 index.responses 的开头各占一行，每条响应的索引也占一行。
  const inputStart = header.length + 2 + responses.length + afterIndex.length + 1;
  const inputEnd = inputStart + inputLines.length - 1;
  const inputIndex = { request: input && snapshot ? models.indexOf(snapshot) + 1 : null,
    model: input ? snapshot?.name : undefined, ...(input && snapshot?.inputPreview && { preview: true }), lines: [inputStart, inputEnd] };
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
