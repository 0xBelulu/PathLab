export const toolNames = {
  searchZhihu: "search_zhihu",
  searchWeb: "search_web",
  readCanvas: "read_canvas",
  editCanvas: "edit_canvas",
} as const;

export const archivedContinuationTool = "offer_continuation";

export function recordedToolName(name: string): string {
  if (name === "read_experiences") return toolNames.readCanvas;
  if (name === "edit_experiences") return toolNames.editCanvas;
  return name;
}
