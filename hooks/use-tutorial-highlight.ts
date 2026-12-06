"use client";

import { useLayoutEffect, type RefObject } from "react";

const scopeSelector = "[data-tutorial-scope]";
const targetSelector = '[data-tutorial-highlight]:not(:disabled, [data-tutorial-highlight="tick"], [data-tutorial-highlight="group"], .tutorial-tracks, .postcard, .letter-pair, .question-option, .conversation-rail *, .atlas-place-label)';
const hiddenSelector = "[hidden], [inert], [data-detail-exiting] .atlas-place-detail";
const visibleThreshold = .98;

function effectiveOpacity(target: HTMLElement, scope: Element): number {
  let opacity = 1;
  for (let element: Element | null = target; element && element !== scope; element = element.parentElement) {
    const value = Number.parseFloat(getComputedStyle(element).opacity);
    if (Number.isFinite(value)) opacity *= value;
    if (opacity <= 0) return 0;
  }
  return opacity;
}

function isTargetAnimating(target: HTMLElement, scope: Element): boolean {
  for (let element: Element | null = target; element && element !== scope; element = element.parentElement) {
    if (element instanceof HTMLElement && (element.dataset.reveal !== undefined || element.dataset.revisitReveal !== undefined)) {
      return true;
    }
    const animations = element.getAnimations?.();
    if (animations?.some(({ playState, pending, effect }) =>
      (playState === "running" || pending) &&
      Boolean(effect && Number.isFinite(effect.getComputedTiming().endTime)))) {
      return true;
    }
  }
  return false;
}

export function useTutorialHighlight(note: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const scope = note.current?.closest(scopeSelector);
    if (!scope) return;

    // 在工作台或当前弹窗里画框，避开控件与滚动区的溢出裁切。
    const layer = document.createElement("div");
    layer.className = "tutorial-highlight-layer";
    layer.setAttribute("aria-hidden", "true");
    scope.append(layer);

    const rings = new Map<HTMLElement, HTMLSpanElement>();
    const visibility = new Map<Element, boolean>();
    let frame = 0;
    let settleUntil = 0;
    const schedule = () => { if (!frame) frame = requestAnimationFrame(draw); };
    const followLayout = () => { settleUntil = performance.now() + 400; schedule(); };
    const resize = new ResizeObserver(schedule);
    const intersection = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target instanceof HTMLElement && rings.has(entry.target)) {
          visibility.set(entry.target, entry.isIntersecting && entry.intersectionRatio >= visibleThreshold);
        }
      }
      schedule();
    }, { threshold: visibleThreshold });

    function draw(time: number) {
      frame = 0;
      if (!rings.size || !scope) return;
      const bounds = layer.getBoundingClientRect();
      if (!bounds.width || !bounds.height) return;
      let animating = time < settleUntil;
      for (const [target, ring] of rings) {
        const targetAnimating = isTargetAnimating(target, scope);
        if (targetAnimating) animating = true;
        const rect = target.getBoundingClientRect();
        const opacity = effectiveOpacity(target, scope);
        const visible = !!visibility.get(target) && !!rect.width && !!rect.height && opacity > .01;
        ring.hidden = !visible;
        if (!visible) continue;
        const style = getComputedStyle(target);
        const keyboardFocus = target.matches(":focus-visible") && style.outlineStyle !== "none";
        ring.toggleAttribute("data-keyboard-focus", keyboardFocus);
        ring.toggleAttribute("data-settling", targetAnimating || opacity < .995);
        ring.style.opacity = opacity < .995 ? opacity.toFixed(3) : "";
        ring.style.left = `${(rect.left - bounds.left) / bounds.width * 100}%`;
        ring.style.top = `${(rect.top - bounds.top) / bounds.height * 100}%`;
        ring.style.width = `${rect.width / bounds.width * 100}%`;
        ring.style.height = `${rect.height / bounds.height * 100}%`;
        ring.style.borderRadius = style.borderRadius;
      }
      if (animating) schedule();
    }

    const syncTargets = () => {
      const targets = new Set(Array.from(scope.querySelectorAll<HTMLElement>(targetSelector)).filter((target) =>
        target.closest(scopeSelector) === scope && !target.closest(hiddenSelector)));
      for (const [target, ring] of rings) {
        if (targets.has(target)) continue;
        intersection.unobserve(target);
        resize.unobserve(target);
        visibility.delete(target);
        rings.delete(target);
        ring.remove();
      }
      for (const target of targets) {
        if (rings.has(target)) continue;
        const ring = document.createElement("span");
        ring.className = "tutorial-highlight-ring";
        ring.toggleAttribute("data-fade-pulse", target.classList.contains("agent-composer-question-option"));
        ring.hidden = true;
        layer.append(ring);
        rings.set(target, ring);
        intersection.observe(target);
        resize.observe(target);
        followLayout();
      }
      schedule();
    };

    function followMotion(event: Event) {
      const element = event.target;
      if (!(element instanceof Element) || !Array.from(rings.keys()).some((target) => element.contains(target))) return;
      followLayout();
    }

    const observer = new MutationObserver((records) => {
      const changes = records.filter(({ target }) => !layer.contains(target));
      if (changes.some(({ attributeName }) =>
        attributeName !== "style" && attributeName !== "data-reveal" && attributeName !== "data-revisit-reveal")) {
        syncTargets();
      } else if (changes.length && rings.size) {
        followLayout();
      }
    });
    observer.observe(scope, { subtree: true, childList: true, attributes: true,
      attributeFilter: ["data-tutorial-highlight", "data-detail-exiting", "data-reveal", "data-revisit-reveal",
        "open", "hidden", "inert", "disabled", "class", "style"] });
    resize.observe(scope);
    const motionEvents = ["transitionrun", "transitionend", "animationstart", "animationend"];
    motionEvents.forEach((name) => scope.addEventListener(name, followMotion));
    scope.addEventListener("focusin", schedule);
    scope.addEventListener("focusout", schedule);
    window.addEventListener("scroll", schedule, { capture: true, passive: true });
    window.addEventListener("resize", schedule);
    syncTargets();
    return () => {
      observer.disconnect();
      intersection.disconnect();
      resize.disconnect();
      motionEvents.forEach((name) => scope.removeEventListener(name, followMotion));
      scope.removeEventListener("focusin", schedule);
      scope.removeEventListener("focusout", schedule);
      window.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
      layer.remove();
    };
  }, [note]);
}
