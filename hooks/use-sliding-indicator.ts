"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * 让容器里的滑块对齐当前选中的标签。
 * layoutKey 变化（选中项、标签文案或尺寸变了）时重新测量；
 * 首帧先落位，下一帧再开启 CSS 过渡，避免滑块从 0 宽度生长。
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  indicatorRef: RefObject<HTMLElement | null>,
  activeSelector: string,
  layoutKey: string,
) {
  useLayoutEffect(() => {
    const place = () => {
      const container = containerRef.current;
      const indicator = indicatorRef.current;
      if (!container || !indicator) return;
      const current = container.querySelector<HTMLElement>(activeSelector);
      if (!current) {
        indicator.dataset.visible = "false";
        return;
      }
      const box = container.getBoundingClientRect();
      const tab = current.getBoundingClientRect();
      indicator.style.width = `${tab.width}px`;
      indicator.style.transform = `translateX(${tab.left - box.left - container.clientLeft}px)`;
      indicator.dataset.visible = "true";
    };
    place();
    const frame = requestAnimationFrame(() => {
      if (indicatorRef.current) indicatorRef.current.dataset.ready = "true";
    });
    const observer = new ResizeObserver(place);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [containerRef, indicatorRef, activeSelector, layoutKey]);
}
