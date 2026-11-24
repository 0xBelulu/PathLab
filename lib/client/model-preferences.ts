import { configuredSelection, type ModelOptions, type ModelSelection } from "@/lib/model-options";

const modelKey = "ideaprobe:model";
const levelKey = (id: string) => `ideaprobe:reasoning:${id}`;
const pendingKey = (id: string) => `ideaprobe:pending-model:${id}`;

function read(key: string): unknown {
  try {
    const saved = localStorage.getItem(key);
    return saved === null ? undefined : JSON.parse(saved);
  } catch {
    return undefined;
  }
}

function write(key: string, value: unknown) {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // The open tab still keeps the active choice if browser storage is unavailable.
  }
}

export function preferredModel() {
  const id = read(modelKey);
  if (typeof id !== "string") return undefined;
  const level = read(levelKey(id));
  return { modelId: id, reasoningLevel: typeof level === "string" ? level : null };
}

export function preferredForModel(model: ModelOptions): ModelSelection {
  const saved = read(levelKey(model.id));
  return typeof saved === "string" && model.reasoningLevels.some(({ id }) => id === saved)
    ? { modelId: model.id, reasoningLevel: saved }
    : configuredSelection(model);
}

export function rememberModel(selection: ModelSelection, conversationId?: string) {
  write(levelKey(selection.modelId), selection.reasoningLevel);
  write(modelKey, selection.modelId);
  if (conversationId) write(pendingKey(conversationId), selection);
}

export function pendingModel(conversationId: string): ModelSelection | undefined {
  const value = read(pendingKey(conversationId)) as Partial<ModelSelection> | undefined;
  if (typeof value?.modelId === "string" && (typeof value.reasoningLevel === "string" || value.reasoningLevel === null)) {
    return { modelId: value.modelId, reasoningLevel: value.reasoningLevel };
  }
}

export function clearPendingModel(conversationId: string, accepted?: ModelSelection) {
  if (accepted) {
    const pending = pendingModel(conversationId);
    if (pending?.modelId !== accepted.modelId || pending.reasoningLevel !== accepted.reasoningLevel) return;
  }
  write(pendingKey(conversationId), undefined);
}
