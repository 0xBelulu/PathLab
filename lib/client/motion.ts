import { flushSync } from "react-dom";

const fallbackDuration = 320;

let transitionActive = false;
let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

export function afterNextPaint(callback: () => void) {
  let inner = 0;
  const outer = window.requestAnimationFrame(() => {
    inner = window.requestAnimationFrame(callback);
  });
  return () => {
    window.cancelAnimationFrame(outer);
    window.cancelAnimationFrame(inner);
  };
}

/** 在首帧绘制后播放区域入场动效，并在所有有限时长的子动画结束后清理标记。 */
export function startPaperReveal(element: HTMLElement | null | undefined, attribute = "reveal") {
  if (!element?.getAnimations || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  let cancelled = false;
  element.dataset[attribute] = "pending";
  const cancelFrame = afterNextPaint(() => {
    element.dataset[attribute] = "playing";
    const animations = element.getAnimations({ subtree: true }).filter(({ effect }) =>
      effect && Number.isFinite(effect.getComputedTiming().endTime));
    void Promise.allSettled(animations.map(({ finished }) => finished)).then(() => {
      if (!cancelled) delete element.dataset[attribute];
    });
  });
  return () => {
    cancelled = true;
    cancelFrame();
    delete element.dataset[attribute];
  };
}

export function motionAvailable() {
  return typeof document !== "undefined" && Boolean(document.startViewTransition)
    && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function cleanupTransition() {
  delete document.documentElement.dataset.vt;
  transitionActive = false;
}

function fallbackEntrance() {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.motionFallback = "";
  clearTimeout(fallbackTimer);
  fallbackTimer = setTimeout(() => { delete root.dataset.motionFallback; }, fallbackDuration);
}

// 首轮发送只做一个短淡入：旧页面淡出，新工作台淡入。
// ready 表示新快照已经捕获，之后才能启动真实的 probe 流。
export async function runFirstSendTransition(update: () => void): Promise<void> {
  if (typeof document === "undefined") {
    update();
    return;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  if (!document.startViewTransition || transitionActive) {
    update();
    fallbackEntrance();
    return;
  }

  transitionActive = true;
  const root = document.documentElement;
  root.dataset.vt = "";
  let applied = false;
  const apply = () => {
    if (applied) return;
    applied = true;
    flushSync(update);
  };

  try {
    const transition = document.startViewTransition(apply);
    void transition.finished.then(cleanupTransition, cleanupTransition);
    await transition.ready;
    if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("debug")) {
      const oldPseudo = getComputedStyle(document.documentElement, "::view-transition-old(root)");
      const newPseudo = getComputedStyle(document.documentElement, "::view-transition-new(root)");
      console.info("motion-transition",
        "old", oldPseudo.animationName, oldPseudo.animationDuration,
        "new", newPseudo.animationName, newPseudo.animationDuration);
    }
  } catch {
    apply();
    cleanupTransition();
  }
}
