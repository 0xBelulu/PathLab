"use client";

import type { CanvasSnapshot } from "@/lib/canvas-shares";
import { ExperienceGallery } from "@/components/experiences/experience-gallery";

export function SharedCanvas({ snapshot }: { snapshot: CanvasSnapshot }) {
  return <ExperienceGallery title={snapshot.title} collection={snapshot.experiences}
    shared finished failed={false} paused canInteract={false} submitting={false}
    interactionError="" onSubmit={() => {}} />;
}
