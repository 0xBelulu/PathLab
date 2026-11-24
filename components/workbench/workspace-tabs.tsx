"use client";

import { useLayoutEffect, useRef, type Ref } from "react";
import { Icon } from "@/components/ui/icons";

export function WorkspaceTabs({ active, startRef, onSelect }: {
  active?: "start" | "map";
  startRef: Ref<HTMLButtonElement>;
  onSelect: (section: "start" | "map") => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const place = () => {
      const nav = navRef.current;
      const indicator = indicatorRef.current;
      if (!nav || !indicator) return;
      const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (!current) {
        indicator.dataset.visible = "false";
        return;
      }
      indicator.style.width = `${current.offsetWidth}px`;
      indicator.style.transform = `translateX(${current.offsetLeft}px)`;
      indicator.dataset.visible = "true";
    };
    place();
    // 首帧落位后再开启过渡，避免初次加载时胶囊从 0 宽度生长。
    const frame = requestAnimationFrame(() => {
      if (indicatorRef.current) indicatorRef.current.dataset.ready = "true";
    });
    window.addEventListener("resize", place);
    void document.fonts?.ready.then(place);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", place);
    };
  }, [active]);

  return (
    <nav className="workspace-sections" aria-label="工作台板块" ref={navRef}>
      <span className="workspace-tab-indicator" aria-hidden="true" ref={indicatorRef} />
      <button className="toolbar-button" type="button" ref={startRef}
        aria-current={active === "start" ? "page" : undefined} aria-controls="workbench-main"
        onClick={() => { if (active !== "start") onSelect("start"); }}>
        <Icon name="document" />开始
      </button>
      <button className="toolbar-button" type="button"
        aria-current={active === "map" ? "page" : undefined} aria-controls={active === "map" ? "exploration-atlas" : undefined}
        onClick={() => { if (active !== "map") onSelect("map"); }}>
        <Icon name="map" />地图
      </button>
    </nav>
  );
}
