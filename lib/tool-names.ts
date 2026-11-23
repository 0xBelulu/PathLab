export const toolNames = {
  searchZhihu: "search_zhihu",
  readExperiences: "read_experiences",
  editExperiences: "edit_experiences",
  offerContinuation: "offer_continuation",
} as const;

export type ToolName = typeof toolNames[keyof typeof toolNames];
