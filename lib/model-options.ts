export type ReasoningOption = { id: string; label: string };

export type ModelOptions = {
  id: string;
  name: string;
  reasoningLevels: ReasoningOption[];
  defaultReasoningLevel?: string;
};

export type ModelCatalog = { models: ModelOptions[]; defaultId?: string; error?: string; warnings?: string[] };

export type ModelSelection = { modelId: string; reasoningLevel: string | null };

export function defaultReasoning(model: Pick<ModelOptions, "reasoningLevels" | "defaultReasoningLevel">) {
  return model.reasoningLevels.find(({ id }) => id === model.defaultReasoningLevel) ?? model.reasoningLevels[0];
}

export function configuredSelection(model: ModelOptions): ModelSelection {
  return { modelId: model.id, reasoningLevel: defaultReasoning(model)?.id ?? null };
}

export function resolveModelSelection(catalog: ModelCatalog, ...preferences: (ModelSelection | undefined)[]) {
  const preferred = preferences.find((choice) => catalog.models.some(({ id }) => id === choice?.modelId));
  const model = catalog.models.find(({ id }) => id === (preferred?.modelId ?? catalog.defaultId)) ?? catalog.models[0];
  if (!model) return;
  return preferred && model.reasoningLevels.some(({ id }) => id === preferred.reasoningLevel) ? preferred : configuredSelection(model);
}

export function concreteSelection(selection: ModelSelection, models: ModelOptions[]): ModelSelection {
  if (selection.reasoningLevel !== null) return selection;
  const model = models.find(({ id }) => id === selection.modelId);
  return model ? configuredSelection(model) : selection;
}
