"use client";

import { useEffect, useRef, type FocusEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";

function closePopover(details: HTMLDetailsElement, restoreFocus: boolean) {
  if (!details.open) return;
  if (restoreFocus && details.contains(document.activeElement)) {
    details.querySelector("summary")?.focus({ preventScroll: true });
  }
  details.open = false;
}

export function useComposerPopover(container?: RefObject<HTMLElement | null>) {
  const panel = useRef<HTMLDetailsElement>(null);
  const preview = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const details = panel.current;
    if (!details) return;
    const boundary = container?.current ?? details;
    const surface = details.closest("dialog") ?? document;
    function dismiss(event: Event) {
      if (!(event instanceof KeyboardEvent) || event.key !== "Escape" || event.isComposing || !details?.open) return;
      event.preventDefault();
      event.stopPropagation();
      closePopover(details, true);
    }
    function outside(event: Event) {
      if (details && event.target instanceof Node && !boundary.contains(event.target)) closePopover(details, false);
    }
    surface.addEventListener("keydown", dismiss, true);
    surface.addEventListener("pointerdown", outside);
    return () => {
      surface.removeEventListener("keydown", dismiss, true);
      surface.removeEventListener("pointerdown", outside);
    };
  }, [container]);

  return {
    panel,
    preview,
    hoverProps: {
      onPointerEnter(event: ReactPointerEvent<HTMLElement>) {
        if (event.pointerType !== "mouse" || !panel.current) return;
        panel.current.open = true;
        const reveal = preview.current?.getAnimations().find((animation) =>
          animation instanceof CSSAnimation && animation.animationName === "fade-up");
        if (reveal) {
          reveal.currentTime = 0;
          reveal.play();
        }
      },
      onPointerLeave(event: ReactPointerEvent<HTMLElement>) {
        if (event.pointerType === "mouse" && panel.current) closePopover(panel.current, true);
      },
      onBlur(event: FocusEvent<HTMLElement>) {
        if (panel.current && !event.currentTarget.contains(event.relatedTarget) && !event.currentTarget.matches(":hover")) {
          closePopover(panel.current, false);
        }
      },
    },
  };
}
