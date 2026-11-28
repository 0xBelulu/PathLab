"use client";

import type { FormEventHandler } from "react";
import { ReasoningPicker } from "@/components/agent/model-pickers";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { ComposerSendButton, ComposerStaging } from "@/components/workbench/composer-panel";
import type { TutorialCue } from "@/components/workbench/tutorial-notes";
import type { StagedCanvasItem } from "@/lib/client/canvas-submissions";
import { tutorialModel, tutorialReasoningTarget } from "@/lib/client/tutorial-lesson";
import { tutorialTracks, type TutorialTrackId } from "@/lib/client/tutorial";

export function TutorialComposer({
  inResearch, cue, canSend, onSubmit, home, staged, unavailableItems, busy, onRemove,
}: {
  inResearch: boolean; cue?: TutorialCue["kind"]; canSend: boolean; onSubmit: FormEventHandler<HTMLFormElement>;
  home?: {
    id?: TutorialTrackId;
    level: string;
    canChoose: boolean;
    reasoningEnabled: boolean;
    reasoningOpen: boolean;
    onChoose: (id: TutorialTrackId) => void;
    onReasoningOpen: (open: boolean) => void;
    onLevel: (level: string) => void;
  };
  staged: StagedCanvasItem[]; unavailableItems: ReadonlySet<string>; busy: boolean; onRemove: (id: string) => void;
}) {
  const prompt = tutorialTracks.find(({ id }) => id === home?.id)?.prompt ?? "";
  const homeForm = !inResearch && home;
  return <section className="compose-area" aria-label="发送消息">
    {!inResearch && <div className="empty-intro">
      <h1>最近，有什么事想弄明白？</h1>
      <p className="empty-sub">{home ? "选一个示例，看看别人是怎么走过来的。" : "从顶栏继续当前的观摩。"}</p>
    </div>}
    <div className={inResearch ? "composer-dock" : "home-letter"}>
      {!inResearch && <div className="home-envelope" aria-hidden="true">
        <div className="home-envelope-flap" /><div className="home-envelope-pocket" />
      </div>}
      {inResearch && staged.length > 0 && <ComposerStaging items={staged} unavailableItems={unavailableItems} busy={busy} onRemove={onRemove} />}
      <form className={homeForm ? "composer with-model" : "composer"} onSubmit={onSubmit}>
        {!inResearch && <KanshanGreeting pose="home" active />}
        <label className="visually-hidden" htmlFor="idea-message">你的消息</label>
        <textarea id="idea-message" rows={2} readOnly value={inResearch ? "" : prompt}
          placeholder={staged.length ? "想法已暂存" : inResearch ? "在画布选一个方向…" : "选择示例后会自动填入问题"} />
        {homeForm && <div className="composer-options">
          <span className="tutorial-model" data-tutorial-highlight={cue === "model" ? "target" : undefined}>
            {tutorialModel.name}
          </span>
          <ReasoningPicker options={tutorialModel} value={homeForm.level} disabled={!homeForm.reasoningEnabled}
            open={homeForm.reasoningOpen} onOpenChange={homeForm.onReasoningOpen} onChange={homeForm.onLevel}
            commitOnRelease highlightTrigger={cue === "reasoning-trigger"}
            highlightLevel={cue === "reasoning-slider" ? tutorialReasoningTarget : undefined} />
        </div>}
        <ComposerSendButton disabled={!canSend} highlightSend={cue === "first-send" || cue === "send-second"}
          title={canSend ? "发送消息" : inResearch ? "暂存想法后发送" : "完成引导步骤后发送"} />
      </form>
    </div>
    {homeForm && <div className="tutorial-tracks" role="group" aria-label="选择演示问题"
      data-tutorial-highlight={cue === "examples" ? "target" : undefined}>
      {tutorialTracks.map(({ id, prompt, description }) => <button key={id} type="button" className="tutorial-track"
        disabled={!homeForm.canChoose} aria-pressed={id === homeForm.id} onClick={() => homeForm.onChoose(id)}>
        <span><strong>{prompt}</strong><small>{description}</small></span>
        <Icon name={id === homeForm.id ? "check" : "arrow"} size={16} className="arrow-nudge" />
      </button>)}
    </div>}
  </section>;
}
