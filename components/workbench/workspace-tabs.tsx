"use client";

import { useEffect, useLayoutEffect, useRef, useState, type Ref } from "react";
import { Icon } from "@/components/ui/icons";

export function WorkspaceTabs({ active, startRef, guideMap, notebook, notebookRef, onNotebook, onSelect, onTutorial, onManageShares }: {
  active?: "start" | "map";
  startRef: Ref<HTMLButtonElement>;
  guideMap?: boolean;
  notebook?: "floating" | "full"; notebookRef: Ref<HTMLButtonElement>; onNotebook: () => void;
  onSelect: (section: "start" | "map") => void;
  onTutorial: () => void;
  onManageShares: () => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);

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
  }, [active, notebook]);

  useEffect(() => {
    if (!moreOpen) return;
    function dismiss(event: PointerEvent) {
      if (event.target instanceof Node && !moreRef.current?.contains(event.target)) setMoreOpen(false);
    }
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [moreOpen]);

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
        data-tutorial-ready={guideMap || undefined}
        onClick={() => { if (active !== "map") onSelect("map"); }}>
        <Icon name="map" />地图
      </button>
      <button className="toolbar-button notebook-tab" type="button" ref={notebookRef}
        aria-current={notebook === "full" ? "page" : undefined} aria-expanded={notebook ? true : undefined}
        aria-controls={notebook === "floating" ? "notebook-preview" : notebook === "full" ? "notebook-page" : undefined}
        onClick={onNotebook}>
        <Icon name="notebook" />手记
      </button>
      <div className="workspace-more" ref={moreRef} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
      }} onKeyDown={(event) => {
        if (event.key !== "Escape" || !moreOpen) return;
        event.stopPropagation();
        setMoreOpen(false);
        moreButton.current?.focus();
      }}>
        <button className="toolbar-button" type="button" ref={moreButton}
          aria-expanded={moreOpen} aria-controls="workspace-more-options" onClick={() => setMoreOpen((open) => !open)}>
          更多<Icon name="chevron" size={12} />
        </button>
        <div className="workspace-more-options" id="workspace-more-options" hidden={!moreOpen}>
          <button className="toolbar-button" type="button" aria-haspopup="dialog" onClick={() => {
            moreButton.current?.focus();
            setMoreOpen(false);
            onManageShares();
          }}><Icon name="link" />分享管理</button>
          <button className="toolbar-button" type="button" onClick={() => { setMoreOpen(false); onTutorial(); }}>
            <Icon name="compass" />新手教程
          </button>
        </div>
      </div>
    </nav>
  );
}
