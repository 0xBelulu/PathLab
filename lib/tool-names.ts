export const toolNames = {
  searchZhihu: "search_zhihu",
  readCanvas: "read_canvas",
  editCanvas: "edit_canvas",
  offerContinuation: "offer_continuation",
} as const;

export type ToolName = typeof toolNames[keyof typeof toolNames];

// Existing checkpoints, event logs, shares and tutorial recordings can carry these names.
export function canonicalToolName(name: string): string {
  if (name === "read_experiences") return toolNames.readCanvas;
  if (name === "edit_experiences") return toolNames.editCanvas;
  return name;
}

export function isCanvasEdit(name: unknown) {
  return typeof name === "string" && canonicalToolName(name) === toolNames.editCanvas;
}
