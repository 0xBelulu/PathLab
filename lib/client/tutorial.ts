export type Tutorial =
  | { step: "send"; reasoningTouched?: boolean }
  | { step: "canvas"; turnId?: number; id?: string; page?: "read" | "map" }
  | { step: "map" | "done"; id: string };
