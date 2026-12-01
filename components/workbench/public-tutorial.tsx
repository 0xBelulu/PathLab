"use client";

import { TutorialWorkbench } from "@/components/workbench/tutorial-workbench";
import { rememberPublicTutorialCompletion } from "@/lib/client/tutorial-preferences";

export function PublicTutorial() {
  return <TutorialWorkbench accountId="public-tutorial" publicEntry
    onComplete={rememberPublicTutorialCompletion}
    onExit={() => window.location.replace("/app")} />;
}
