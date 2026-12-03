import type { CanvasSnapshot, SharedTurn } from "@/lib/canvas-shares";
import { canvasItemTitle, continuationResponseText, type CanvasItemSubmission } from "@/lib/canvas-interactions";
import { modelThought, record, type ToolCall, type ToolCallView } from "@/lib/client/call-utils";
import { reduceTurn, turnCanvasQuestions, type Turn } from "@/lib/client/chat-state";
import type { ExperienceCollection } from "@/lib/experiences";
import type { ConversationDetail } from "@/lib/probe-events";
import { archivedContinuationTool, toolNames } from "@/lib/tool-names";

function visibleFields(value: unknown, keys: readonly string[]) {
  const row = record(value);
  return Object.fromEntries(keys.flatMap((key) => typeof row?.[key] === "string" ? [[key, row[key]]] : []));
}

function visibleRows(value: unknown, keys: readonly string[]) {
  if (Array.isArray(value)) return value.filter(record).map((row) => visibleFields(row, keys));
}

function visibleChanges(value: unknown) {
  if (Array.isArray(value)) return value.flatMap((raw) => {
    const row = record(raw);
    if (!row) return [];
    return [{ ...visibleFields(row, ["kind", "operation", "status", "label", "message"]),
      fields: Array.isArray(row.fields) ? row.fields.filter((field) => typeof field === "string") : undefined }];
  });
}

function editPreview(output: Record<string, unknown>) {
  return {
    ...visibleFields(output, ["outcome"]),
    valid: typeof output.valid === "boolean" ? output.valid : undefined,
    count: typeof output.count === "number" ? output.count : undefined,
    noteCount: typeof output.noteCount === "number" ? output.noteCount : undefined,
    warnings: Array.isArray(output.warnings) ? output.warnings.filter((warning) => typeof warning === "string") : undefined,
    changes: visibleChanges(output.changes), checks: visibleChanges(output.checks),
    // Older edits only recorded ID lists. The preview uses their lengths.
    added: Array.isArray(output.added) ? output.added.map(() => null) : undefined,
    updated: Array.isArray(output.updated) ? output.updated.map(() => null) : undefined,
    removed: Array.isArray(output.removed) ? output.removed.map(() => null) : undefined,
  };
}

function toolPreview(call: ToolCall, id: string): ToolCallView | undefined {
  const { name, durationMs, error } = call;
  const input = record(call.input);
  const output = record(call.output);
  const base = { kind: "tool" as const, id, name, durationMs, error };
  switch (name) {
    case toolNames.searchZhihu:
    case toolNames.searchWeb:
      return { ...base, input: visibleFields(input, ["query"]), output: output && { items: visibleRows(output.items, ["title", "url", "summary"]) } };
    case toolNames.readCanvas:
      return { ...base, input: undefined, output: output && {
        items: visibleRows(output.items, ["nickname", "title", "personLabel", "groupId", "summary"]),
        groups: visibleRows(output.groups, ["id", "title"]),
        questions: visibleRows(output.questions, ["title", "question"]),
        experiments: visibleRows(output.experiments, ["title"]),
        thoughts: visibleRows(output.thoughts, ["title"]),
        notes: visibleRows(output.notes, ["title"]),
        continuations: visibleRows(output.continuations, ["invitation"]),
        missing: Array.isArray(output.missing) ? output.missing.map(() => null) : undefined,
      } };
    case toolNames.editCanvas:
      return { ...base, input: input?.writeMode === "preview" ? { writeMode: "preview" } : undefined,
        output: output && editPreview(output) };
    case archivedContinuationTool:
      return { ...base, input: undefined, output: visibleFields(output ?? input, ["invitation"]) };
  }
}

function publicCanvasItem<T extends CanvasItemSubmission>(item: T) {
  if (item.type === "continuation" && item.accepted && typeof item.response === "string") {
    return { ...item, response: item.invitation };
  }
  return item;
}

export function restoreShareTurns(history: ConversationDetail["turns"]): Turn[] {
  return history.map(({ message, events }, index) => events.reduce<Turn>(reduceTurn,
    { id: index + 1, status: "running", message, entries: [] }));
}

function shareTurns(turns: readonly Turn[], stopped: boolean): SharedTurn[] {
  return turns.map((turn, index) => {
    const entries: SharedTurn["entries"] = [];
    const visible = turn.entries.filter((entry) => entry.kind === "assistant" || !entry.interrupted);
    for (const [step, entry] of visible.entries()) {
      const id = String(step);
      if (entry.kind === "assistant") entries.push({ kind: "assistant", id, text: entry.text });
      else if (entry.kind === "model") entries.push({
        kind: "model", id, durationMs: entry.durationMs, error: entry.error, streamedThought: modelThought(entry),
      });
      else {
        const preview = toolPreview(entry, id);
        if (preview) entries.push(preview);
      }
    }
    const { canvasSubmission } = turn;
    // The archived user message contains the model-facing request when a direction is accepted.
    const publicSubmission = canvasSubmission?.type === "batch" ? { ...canvasSubmission, items: canvasSubmission.items.map(publicCanvasItem) }
      : canvasSubmission?.type === "questions" || !canvasSubmission ? canvasSubmission : publicCanvasItem(canvasSubmission);
    const items = publicSubmission?.type === "batch" ? publicSubmission.items
      : publicSubmission?.type === "continuation" ? [publicSubmission] : [];
    const publicMessage = items.some((item) => item.type === "continuation" && item.accepted)
      ? [...items.map((item) => item.type === "continuation" ? continuationResponseText(item.response) : canvasItemTitle(item)),
        publicSubmission?.type === "batch" ? publicSubmission.message : undefined].filter(Boolean).join("\n\n")
      : turn.message;
    return {
      message: publicMessage, canvasSubmission: publicSubmission, ...(turn.quotes && { quotes: turn.quotes }),
      entries, elapsedMs: turn.elapsedMs, error: turn.error,
      status: turn.status === "running" && stopped && index === turns.length - 1 ? "stopped" : turn.status,
      questions: turnCanvasQuestions(visible).map(({ question }) => question),
    };
  });
}

export function shareCanvasSnapshot(title: string, collection: ExperienceCollection | undefined, turns: readonly Turn[], stopped = false): CanvasSnapshot {
  const canvas: ExperienceCollection = collection ?? {
    query: turns[0]?.message ?? "", revision: 0, groups: [], items: [], order: [],
  };
  const { query, revision, groups, items, questions, experiments, thoughts, notes, continuations, order } = canvas;
  return { title, experiences: {
    query, revision, groups, items, questions, experiments, thoughts, notes, order,
    continuations: continuations?.map(({ id, version, invitation, directions, request, response }) => ({
      id, version, invitation,
      directions: directions?.map(({ id, label, hint }) => ({ id, label, hint })),
      response: request !== undefined && response === request ? invitation : response,
    })),
  }, turns: shareTurns(turns, stopped) };
}
