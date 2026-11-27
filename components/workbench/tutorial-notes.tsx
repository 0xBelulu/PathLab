"use client";

import type { ModelOptions } from "@/lib/model-options";
import type { Tutorial } from "@/lib/client/tutorial";
import { Icon } from "@/components/ui/icons";
import { TutorialNote } from "@/components/ui/tutorial-note";

type SendTutorial = Extract<Tutorial, { step: "send" }>;
type CanvasTutorial = Extract<Tutorial, { step: "canvas" }>;

/** 开始页的引导便签：邀请开始，或逐步提示发出第一个问题。 */
export function StartTutorialNote({
  invite, tutorialSend, opening, draft, reasoningOptions, recommendedReasoning,
  onBegin, onDismiss, onClose,
}: {
  invite: boolean;
  tutorialSend?: SendTutorial;
  opening: boolean;
  draft: string;
  reasoningOptions?: ModelOptions;
  recommendedReasoning?: ModelOptions["reasoningLevels"][number];
  onBegin: (retryDraft?: string) => void;
  onDismiss: () => void;
  onClose: () => void;
}) {
  if (invite) {
    return <TutorialNote placement="start" badge="导览" title="花 1 分钟，带你走一遍？" collapsible={false}
      onClose={onDismiss}
      actions={<>
        <button type="button" className="tutorial-action" onClick={() => onBegin()}>
          带我走一遍<Icon name="arrow" size={15} className="arrow-nudge" />
        </button>
        <button type="button" className="tutorial-action quiet" onClick={onDismiss}>不用了</button>
      </>}>
      <p>写下一个问题，看看别人的真实经历，再把这次探索留在地图上。</p>
    </TutorialNote>;
  }
  if (!tutorialSend || opening) return null;
  return <TutorialNote placement="start" step={1} title="发出第一个问题" onClose={onClose}>
    <p>{!draft.trim()
      ? "在信纸上写下你想弄明白的事，点击右下角红色按钮发出。"
      : reasoningOptions && reasoningOptions.reasoningLevels.length > 1
        ? recommendedReasoning
          ? "我先替你填了一个例题，可以直接修改。右侧「思考强度」可按需调高（推荐「高」），准备好就点发送。"
          : "我先替你填了一个例题，可以直接修改。也可以按需调整「思考强度」，准备好就点发送。"
        : "我先替你填了一个例题，可以直接修改。准备好后，点击右下角发送按钮。"}</p>
  </TutorialNote>;
}

/** 画布页的三步引导：等待铺开、失败重试、读卡片与去地图。 */
export function CanvasTutorialNote({
  tutorial, pending, hasCards, activity, failed, page, mapId, canvasView, hasGroups, retryDraft,
  onClose, onBegin, onShowMap, onPage,
}: {
  tutorial?: CanvasTutorial;
  pending: boolean;
  hasCards: boolean;
  activity?: string;
  failed: boolean;
  page: "read" | "map";
  mapId?: string;
  canvasView: "overview" | "group" | "detail";
  hasGroups: boolean;
  retryDraft?: string;
  onClose: () => void;
  onBegin: (retryDraft?: string) => void;
  onShowMap: () => void;
  onPage: (tutorial: CanvasTutorial, page: "read" | "map") => void;
}) {
  if (!tutorial) return null;
  if (pending) {
    return <TutorialNote placement="canvas" step={2}
      title={hasCards ? "画布正在陆续铺开" : activity || "Agent 正在探索"}
      onClose={onClose}>
      <p>{hasCards
        ? "部分内容已经放上来了，可以先浏览一下；在「探索对话」里也能看到 Agent 的实时思路。"
        : "稍等片刻，结果会陆续铺在画布上；打开「探索对话」可以看到 Agent 是怎么搜索和思考的。"}</p>
    </TutorialNote>;
  }
  if (failed) {
    return <TutorialNote placement="canvas" step={2} title="这次没能顺利铺开结果" onClose={onClose}
      actions={<button type="button" className="tutorial-action" onClick={() => onBegin(retryDraft)}>回到开始再试</button>}>
      <p>可以在「探索对话」里看看原因或继续追问，也可以回到开始换个问法再试。</p>
    </TutorialNote>;
  }
  if (page === "map") {
    return <TutorialNote placement="canvas" step={2} page={{ current: 2, total: 2 }} pageKey="map"
      title="接下来，去地图看看" onClose={onClose}
      actions={<>
        <button type="button" className="tutorial-action" onClick={onShowMap}>
          去地图看看<Icon name="arrow" size={15} className="arrow-nudge" />
        </button>
        <button type="button" className="tutorial-action quiet" onClick={() => onPage(tutorial, "read")}>返回</button>
      </>}>
      <p>每次探索都会自动留在「地图」上，方便以后随时找回。点击「去地图看看」或顶部「地图」，看看刚才的问题落在了哪里。</p>
    </TutorialNote>;
  }
  return <TutorialNote placement="canvas" step={2} page={mapId ? { current: 1, total: 2 } : undefined} pageKey="read"
    title={!hasCards ? "这一轮已经回复完毕" : canvasView === "detail" ? "慢慢读一读这段经历" : canvasView === "group" ? "挑一位当事人进去看看" : "画布已经铺好了"}
    onClose={onClose}
    actions={mapId
      ? <button type="button" className="tutorial-action" onClick={() => onPage(tutorial, "map")}>好的</button>
      : <button type="button" className="tutorial-action" onClick={() => onBegin()}>回到开始</button>}>
    <p>{!hasCards
      ? "可以在「探索对话」里读一读回复，或者继续补充条件追问。"
      : canvasView === "detail"
        ? "每篇背后都是真实的知乎分享，底部还能点开原链接。读完后随时可以返回画布。"
        : canvasView === "group"
          ? "悬停或长按明信片能先看摘要，点进去是完整故事。"
          : hasGroups
            ? "先随便读一读：经历卡可以点进去看别人的故事，念头、问题和小实验能在卡片上直接互动，也能在「探索对话」继续追问。"
            : "先读一读画布上的卡片——可以直接在卡片上选方向或做实验，也能在「探索对话」里继续追问。"}</p>
  </TutorialNote>;
}
