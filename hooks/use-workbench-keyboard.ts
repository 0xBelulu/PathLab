"use client";

import { useEffect, type RefObject } from "react";

export function useWorkbenchKeyboard(root: RefObject<HTMLElement | null>, compact: boolean) {
  useEffect(() => {
    const workbench = root.current;
    const viewport = window.visualViewport;
    if (!compact || !workbench || !viewport) return;
    let frame = 0;
    let revealFrame = 0;

    function clear() {
      workbench?.style.removeProperty("--workbench-visible-height");
      if (workbench) delete workbench.dataset.keyboardOpen;
    }

    function update() {
      const input = document.activeElement;
      const editing = input instanceof HTMLElement && workbench?.contains(input) &&
        !input.matches(":disabled, [readonly]") &&
        input.matches("textarea, input:not([type]), input:is([type=text], [type=search], [type=email], [type=password], [type=url], [type=tel], [type=number]), [contenteditable=true]");
      if (!workbench || !viewport || !editing || Math.abs(viewport.scale - 1) > .02 ||
        window.innerHeight - viewport.height < 120) {
        clear();
        return;
      }
      workbench.style.setProperty("--workbench-visible-height", `${Math.floor(viewport.height)}px`);
      workbench.dataset.keyboardOpen = "";
      const form = input.closest(".home-letter > .composer");
      if (form) {
        cancelAnimationFrame(revealFrame);
        revealFrame = requestAnimationFrame(() => {
          if (input === document.activeElement && workbench.hasAttribute("data-keyboard-open")) {
            form.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
          }
        });
      }
    }

    function scheduleUpdate() {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(revealFrame);
      frame = requestAnimationFrame(update);
    }

    viewport.addEventListener("resize", scheduleUpdate);
    workbench.addEventListener("focusin", scheduleUpdate);
    workbench.addEventListener("focusout", scheduleUpdate);
    scheduleUpdate();
    return () => {
      cancelAnimationFrame(frame);
      viewport.removeEventListener("resize", scheduleUpdate);
      workbench.removeEventListener("focusin", scheduleUpdate);
      workbench.removeEventListener("focusout", scheduleUpdate);
      clear();
    };
  }, [root, compact]);
}
