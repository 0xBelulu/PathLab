import { toolNames } from "@/lib/tool-names";
import { record, type ToolCall } from "@/lib/client/call-utils";

/** 从 edit_experiences 的回执里还原已写入画布的问题。 */
export function writtenCanvasQuestions(call: ToolCall) {
  const output = record(call.output);
  if (call.name !== toolNames.editExperiences) return [];
  const questions = new Map<string, string>();
  for (const raw of Array.isArray(output?.changes) ? output.changes : []) {
    const row = record(raw);
    if (row?.kind !== "question" || row.status !== "success" || typeof row.id !== "string") continue;
    if (row.operation === "remove") questions.delete(row.id);
    else if ((row.operation === "add" || (row.operation === "update" && (Array.isArray(row.fields) ? row.fields.length : 0))) && typeof row.label === "string") {
      questions.set(row.id, row.label);
    }
  }
  return Array.from(questions, ([id, question]) => ({ key: `${call.id}/${id}`, canvasId: id, question }));
}
