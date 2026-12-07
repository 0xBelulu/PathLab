"use client";

import type { FormEventHandler } from "react";
import { ReasoningPicker } from "@/components/agent/model-pickers";
import { Icon } from "@/components/ui/icons";
import { KanshanGreeting } from "@/components/ui/kanshan";
import { ComposerSendButton, ComposerStaging } from "@/components/workbench/composer-panel";
import { ComposerLetter, ComposerTextarea } from "@/components/workbench/composer-shell";
import type { StagedCanvasItem } from "@/lib/client/canvas-submissions";
import { tutorialModel, tutorialReasoningTarget, type TutorialCue } from "@/lib/client/tutorial-lesson";
import { tutorialTracks, type TutorialTrackId } from "@/lib/client/tutorial";

export function TutorialComposer({
  inResearch, cue, canSend, onSubmit, home, guidedEntry, openingPrompt, staged, unavailableItems, busy, onRemove,
}: {
  inResearch: boolean; cue?: TutorialCue["kind"]; canSend: boolean; onSubmit: FormEventHandler<HTMLFormElement>;
  guidedEntry?: boolean;
  openingPrompt?: string;
  home?: {
    id?: TutorialTrackId;
    level: string;
    canChoose: boolean;
    reasoningEnabled: boolean;
    reasoningOpen: boolean;
    onChoose: (id: TutorialTrackId) => void;
    onAcknowledgeModel?: () => void;
    onReasoningOpen: (open: boolean) => void;
    onLevel: (level: string) => void;
  };
  staged: StagedCanvasItem[]; unavailableItems: ReadonlySet<string>; busy: boolean; onRemove: (id: string) => void;
}) {
  const prompt = openingPrompt ?? tutorialTracks.find(({ id }) => id === home?.id)?.prompt ?? "";
  const homeForm = !inResearch && home ? home : undefined;
  return <>
    {!inResearch && <div className="empty-intro">
      <h1>从你最近在想的事说起</h1>
      <p className="empty-sub">{guidedEntry ? "这次演示使用临时记录。" : home ? "挑一个示例，在本地沙盒里选方向、读经历、整理线索，不消耗正式额度。" : "从顶栏「继续引导」回到刚才的教程步骤。"}</p>
    </div>}
    <section className="compose-area" aria-label="发送消息">
      <ComposerLetter
        inResearch={inResearch}
        reasoningOpen={homeForm?.reasoningOpen}
        onReasoningOpenChange={homeForm?.onReasoningOpen}
        greeting={(paused) => <KanshanGreeting pose="home" active paused={paused} />}
        formClassName={homeForm ? "composer with-model" : "composer"}
        onSubmit={onSubmit}
        staged={inResearch && staged.length > 0 ? <ComposerStaging items={staged} unavailableItems={unavailableItems}
          busy={busy} onRemove={onRemove} /> : undefined}
        input={<ComposerTextarea readOnly value={inResearch ? "" : prompt}
          placeholder={staged.length ? "内容已暂存（正式探索时还能在这里补充说明）"
            : cue === "workspace-split" ? "认清左右分工后，点教程便签上的「开始探索」"
            : inResearch ? "先在画布选一个方向…" : guidedEntry ? "按教程便签继续" : "点下方任一张卡片，自动填入示例"} />}
        options={homeForm ? (open, setOpen) => (
          <div className="composer-options">
            {cue === "model"
              ? <button type="button" className="tutorial-model" data-tutorial-highlight="target"
                  onClick={() => homeForm.onAcknowledgeModel?.()}>
                  {tutorialModel.name}
                </button>
              : <span className="tutorial-model">{tutorialModel.name}</span>}
            <ReasoningPicker options={tutorialModel} value={homeForm.level} disabled={!homeForm.reasoningEnabled}
              open={open} onOpenChange={setOpen} onChange={homeForm.onLevel}
              highlightTrigger={cue === "reasoning-trigger"}
              highlightLevel={cue === "reasoning-slider" ? tutorialReasoningTarget : undefined} />
          </div>
        ) : undefined}
        action={<ComposerSendButton disabled={!canSend} highlightSend={canSend && (Boolean(openingPrompt) || cue === "first-send" || cue === "send")}
          title={canSend ? "发送消息" : cue === "workspace-split" ? "点教程便签上的「开始探索」" : inResearch ? "先在画布暂存想法" : "按教程便签完成发送前准备"} />}
      />
    </section>
    {homeForm && <div className="compose-area tutorial-examples">
      <div className="tutorial-tracks" role="group" aria-label="选择教程示例"
        data-tutorial-highlight={cue === "examples" ? "target" : undefined}>
        {tutorialTracks.map(({ id, prompt, description }) => <button key={id} type="button" className="tutorial-track"
          disabled={!homeForm.canChoose} aria-pressed={id === homeForm.id} onClick={() => homeForm.onChoose(id)}>
          <span><strong>{prompt}</strong><small>{description}</small></span>
          <Icon name={id === homeForm.id ? "check" : "arrow"} size={16} className="arrow-nudge" />
        </button>)}
      </div>
    </div>}
  </>;
}
