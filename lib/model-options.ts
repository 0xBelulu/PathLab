export type ReasoningOption = { id: string; label: string };

export type ModelOptions = {
  id: string;
  name: string;
  reasoningLevels: ReasoningOption[];
  defaultReasoningLevel?: string;
};

export type ModelCatalog = { models: ModelOptions[]; defaultId?: string; error?: string };

export type ModelSelection = { modelId: string; reasoningLevel: string | null };

export function configuredSelection(model: ModelOptions): ModelSelection {
  const levels = model.reasoningLevels;
  const level = levels.find(({ id }) => id === model.defaultReasoningLevel) ?? levels[0];
  return { modelId: model.id, reasoningLevel: level?.id ?? null };
}
