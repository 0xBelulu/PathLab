"use client";

import { useEffect, useRef, useState, type Ref } from "react";
import { Icon } from "@/components/ui/icons";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";

export function WorkspaceTabs({
  active, startRef, notebook, notebookRef, onNotebook, onSelect, aboutRef, onAbout,
  onTutorial, highlightTutorialEntry, highlightMap, onManageShares, onOpenHelp,
}: {
  active?: "start" | "map" | "about";
  startRef: Ref<HTMLButtonElement>;
  notebook?: "floating" | "full"; notebookRef: Ref<HTMLButtonElement>; onNotebook: () => void;
  onSelect: (section: "start" | "map") => void;
  aboutRef?: Ref<HTMLButtonElement>;
  onAbout?: () => void;
  onTutorial?: () => void;
  highlightTutorialEntry?: boolean;
  highlightMap?: boolean;
  onManageShares?: () => void;
  onOpenHelp?: () => void;
}) {
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const moreButton = useRef<HTMLButtonElement>(null);
  const [moreOpen, setMoreOpen] = useState(false);

  useSlidingIndicator(navRef, indicatorRef, '[aria-current="page"]', `${active}:${notebook}`);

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
      <span className="sliding-tab-indicator workspace-tab-indicator" aria-hidden="true" ref={indicatorRef} />
      <button className="toolbar-button" type="button" ref={startRef}
        aria-current={active === "start" ? "page" : undefined} aria-controls="workbench-main"
        onClick={() => { if (active !== "start") onSelect("start"); }}>
        <Icon name="document" />开始
      </button>
      <button className="toolbar-button" type="button"
        aria-current={active === "map" ? "page" : undefined} aria-controls={active === "map" ? "exploration-atlas" : undefined}
        data-tutorial-highlight={highlightMap ? "target" : undefined}
        onClick={() => { if (active !== "map") onSelect("map"); }}>
        <Icon name="map" />地图
      </button>
      <button className="toolbar-button notebook-tab" type="button" ref={notebookRef}
        aria-current={notebook === "full" ? "page" : undefined} aria-expanded={notebook ? true : undefined}
        aria-controls={notebook === "floating" ? "notebook-preview" : notebook === "full" ? "notebook-page" : undefined}
        onClick={onNotebook}>
        <Icon name="notebook" />手记
      </button>
      {onAbout && <button className="toolbar-button" type="button" ref={aboutRef}
        aria-current={active === "about" ? "page" : undefined}
        aria-controls={active === "about" ? "workbench-about" : undefined} onClick={onAbout}>
        <Icon name="info" />关于
      </button>}
      {(onManageShares || onTutorial || onOpenHelp) && <div className="workspace-more" ref={moreRef} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
      }} onKeyDown={(event) => {
        if (event.key !== "Escape" || !moreOpen) return;
        event.stopPropagation();
        setMoreOpen(false);
        moreButton.current?.focus();
      }}>
        <button className="toolbar-button" type="button" ref={moreButton}
          data-tutorial-highlight={highlightTutorialEntry && !moreOpen ? "target" : undefined}
          aria-expanded={moreOpen} aria-controls="workspace-more-options" onClick={() => setMoreOpen((open) => !open)}>
          更多<Icon name="chevron" size={12} />
        </button>
        <div className="workspace-more-options" id="workspace-more-options" hidden={!moreOpen}>
          {onManageShares && <button className="toolbar-button" type="button" aria-haspopup="dialog" onClick={() => {
            moreButton.current?.focus();
            setMoreOpen(false);
            onManageShares();
          }}><Icon name="link" />分享管理</button>}
          {onTutorial && <button className="toolbar-button" type="button"
            data-tutorial-highlight={highlightTutorialEntry && moreOpen ? "target" : undefined} onClick={() => {
              moreButton.current?.focus();
              setMoreOpen(false);
              onTutorial();
            }}>
            <Icon name="compass" />新手教程
          </button>}
          {onOpenHelp && <button className="toolbar-button" type="button" aria-haspopup="dialog" onClick={() => {
            moreButton.current?.focus();
            setMoreOpen(false);
            onOpenHelp();
          }}>
            <Icon name="question" />常见问题与隐私
          </button>}
        </div>
      </div>}
    </nav>
  );
}
