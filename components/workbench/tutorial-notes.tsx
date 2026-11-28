"use client";

import { TutorialNote } from "@/components/ui/tutorial-note";
import type { TutorialCardStep, TutorialThoughtStep } from "@/lib/client/tutorial-lesson";

export type TutorialCue =
  | { kind: "examples" | "model" | "reasoning-trigger" | "reasoning-slider" | "loading" | "first-send" | "watch-first" | "watch-second" |
      "collapse-sidebar" | "expand-sidebar" | "conversation" | "return" | "summary" }
  | TutorialThoughtStep
  | { kind: "card"; step: TutorialCardStep };

const cardCopy = {
  group: ["打开一张类别卡片", "看看这组当事人。"],
  person: ["打开一张人物卡片", "打开完整经历。"],
  "back-to-people": ["读一段完整经历", "读完后点上方高亮的「返回人物卡片」。"],
  "back-to-groups": ["返回总画布", "点上方高亮的「返回类别卡片」。"],
} as const;

function tutorialCopy(cue: TutorialCue): readonly [string, string] {
  switch (cue.kind) {
    case "examples": return ["选一个示例", "点击输入框旁的任意一个示例，问题会自动填好。观摩用量为零。"];
    case "model": return ["认识模型标志", "输入框旁高亮的是 DeepSeek。本次探索会播放用 DeepSeek 录制的示例。"];
    case "reasoning-trigger": return ["打开思考强度", "点输入框旁高亮的「思考强度」。"];
    case "reasoning-slider": return ["把思考强度调到高", "点滑条上标着「高」的刻度，也可以拖动滑块或用方向键选择。「高」兼顾速度和推理质量。"];
    case "loading": return ["正在准备示例", "剧本准备好后，发送箭头会亮起。"];
    case "first-send": return ["发送问题", "点输入框右下方高亮的发送箭头，开始第一轮探索。"];
    case "watch-first": return ["观察第一轮探索", "看看侧栏里的思考过程。画布会出现一张可以选方向的念头卡。"];
    case "watch-second": return ["观察第二轮探索", "看看侧栏如何查找和筛选经历。对应的类别卡会陆续出现在画布上。"];
    case "return": return ["回到引导位置", "点工作台顶栏高亮的「继续引导」，回到刚才的位置。"];
    case "collapse-sidebar": return ["先露出画布", "点侧栏顶部高亮的收起按钮。"];
    case "expand-sidebar": return ["打开侧栏", "想法已暂存。点高亮的「展开侧栏」。"];
    case "conversation": return ["切回探索对话", "点侧栏高亮的「探索对话」，查看待发送的想法。"];
    case "branch": return ["在念头卡选方向", `点高亮的「${cue.branch.label}」。`];
    case "stage": return ["暂存想法", "点高亮的「暂存想法」，把选好的方向放到侧栏。"];
    case "send-second": return ["发送暂存的想法", "点侧栏输入框里高亮的发送箭头，开始第二轮探索。"];
    case "card": {
      const [title, copy] = cardCopy[cue.step.action];
      return [title, cue.step.name ? `点高亮的「${cue.step.name}」。${copy}` : copy];
    }
    case "summary": return ["前两章已完成", "你可以继续在演示里查看画布、地图和手记。结束时点顶栏的「退出演示」。"];
  }
}

export function TutorialInstruction({ chapter, cue, error, onAcknowledge }: {
  chapter: 1 | 2; cue: TutorialCue; error?: string; onAcknowledge: () => void;
}) {
  const [title, copy] = tutorialCopy(cue);
  const acknowledge = cue.kind === "model" || cue.kind === "summary";
  return <TutorialNote title={title} chapter={chapter === 1 ? "第一章 · 发送" : "第二章 · 探索"}
    pageKey={cue.kind === "branch" ? cue.branch.id : cue.kind === "card" ? cue.step.action : cue.kind}
    actions={acknowledge && <button type="button" className="tutorial-action" onClick={onAcknowledge}>我知道了</button>}>
    <p>{copy}</p>
    {error && <p className="call-error" role="alert">{error}</p>}
  </TutorialNote>;
}
