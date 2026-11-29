import type { AtlasChange, AtlasMergeTarget } from "@/lib/atlas";
import { tutorialCompanion, tutorialTimeId, type TutorialTrackId } from "@/lib/client/tutorial";

export type TutorialAtlasStep =
  | { kind: "setup" | "move" | "group" }
  | { kind: "rename" | "add" | "extract"; folderId: string; title: string }
  | { kind: "complete" };

function canMerge(step: TutorialAtlasStep, id: TutorialTrackId, sourceId: string, target: AtlasMergeTarget) {
  if (step.kind === "group" && target.kind === "place") {
    const companion = tutorialCompanion(id);
    return (sourceId === id && target.id === companion) || (sourceId === companion && target.id === id);
  }
  return step.kind === "add" && sourceId === tutorialTimeId && target.kind === "folder" && target.id === step.folderId;
}

export function tutorialAtlasTargets(step: TutorialAtlasStep, id: TutorialTrackId) {
  const places = step.kind === "group" ? [id, tutorialCompanion(id)]
    : step.kind === "add" ? [tutorialTimeId]
    : step.kind === "move" ? [id] : undefined;
  const action = step.kind === "rename" || step.kind === "extract" ? step.kind : undefined;
  return {
    places,
    keepPlaceInView: step.kind === "move",
    folder: "folderId" in step ? { id: step.folderId, action, itemId: step.kind === "extract" ? id : undefined } : undefined,
    canMerge: (sourceId: string, target: AtlasMergeTarget) => canMerge(step, id, sourceId, target),
  };
}

export function applyTutorialAtlasChange(step: TutorialAtlasStep, id: TutorialTrackId, change: AtlasChange): TutorialAtlasStep | undefined {
  if (change.action === "moveFolder") return step;
  if (change.action === "movePlace") {
    return step.kind === "move" ? { kind: "group" } : step;
  }
  if (change.action === "createFolder") {
    const { items, id: folderId, title } = change.folder;
    return items.length === 2 && canMerge(step, id, items[1], { kind: "place", id: items[0] })
      ? { kind: "rename", folderId, title } : undefined;
  }
  if (!("folderId" in step) || change.folderId !== step.folderId) return;

  if (change.action === "renameFolder") {
    return step.kind === "rename" && change.title !== step.title
      ? { ...step, kind: "add", title: change.title } : { ...step, title: change.title };
  }
  if (change.action === "addToFolder" && canMerge(step, id, change.conversationId, { kind: "folder", id: change.folderId })) {
    return { ...step, kind: "extract" };
  }
  if (change.action === "removeFromFolder" && step.kind === "extract" && change.conversationId === id) {
    return { kind: "complete" };
  }
}
