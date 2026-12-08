"use client";

import { useLayoutEffect, type RefObject } from "react";

/**
 * 让容器里的滑块对齐当前选中的标签。
 * layoutKey 变化（选中项、标签文案或尺寸变了）时重新测量；
 * 首帧先落位，下一帧再开启 CSS 过渡，避免滑块从 0 宽度生长。
 * orientation 为 "vertical" 时用于纵向目录，滑块随选中项上下移动。
 */
export function useSlidingIndicator(
  containerRef: RefObject<HTMLElement | null>,
  indicatorRef: RefObject<HTMLElement | null>,
  activeSelector: string,
  layoutKey: string,
  orientation: "horizontal" | "vertical" = "horizontal",
) {
  useLayoutEffect(() => {
    let readyFrame = 0;
    const markReady = () => {
      if (readyFrame) return;
      readyFrame = requestAnimationFrame(() => {
        readyFrame = 0;
        const indicator = indicatorRef.current;
        if (indicator?.dataset.visible === "true") indicator.dataset.ready = "true";
      });
    };
    const place = () => {
      const container = containerRef.current;
      const indicator = indicatorRef.current;
      if (!container || !indicator) return;
      const current = container.querySelector<HTMLElement>(activeSelector);
      if (!current) {
        indicator.dataset.visible = "false";
        indicator.dataset.ready = "false";
        return;
      }
      const box = container.getBoundingClientRect();
      const tab = current.getBoundingClientRect();
      if (tab.width === 0 || tab.height === 0) {
        indicator.dataset.visible = "false";
        indicator.dataset.ready = "false";
        return;
      }
      const x = tab.left - box.left - container.clientLeft + container.scrollLeft;
      const y = tab.top - box.top - container.clientTop + container.scrollTop;
      indicator.style.width = `${tab.width}px`;
      if (orientation === "vertical") {
        indicator.style.height = `${tab.height}px`;
        indicator.style.transform = `translate(${x}px, ${y}px)`;
      } else {
        indicator.style.height = "";
        indicator.style.transform = `translateX(${x}px)`;
      }
      indicator.dataset.visible = "true";
      markReady();
    };
    place();
    const observer = new ResizeObserver(place);
    if (containerRef.current) observer.observe(containerRef.current);
    window.addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => {
      cancelAnimationFrame(readyFrame);
      observer.disconnect();
      window.removeEventListener("resize", place);
    };
  }, [containerRef, indicatorRef, activeSelector, layoutKey, orientation]);
}
