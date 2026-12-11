"use client";

import { useEffect, useRef, useState, type ReactNode, type Ref, type RefObject } from "react";
import { Icon } from "@/components/ui/icons";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";
import { useCompactWorkbench } from "@/hooks/use-compact-workbench";

export function WorkspaceHeader({ inert, children, actions }: { inert: boolean; children: ReactNode; actions: ReactNode }) {
  return <header className="workbench-header" inert={inert}>
    <div className="workspace-nav">
      <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
      <span className="wordmark-cn">路径实验室</span>
      <span className="header-divider" aria-hidden="true" />
      {children}
    </div>
    <div className="top-actions">{actions}</div>
  </header>;
}

export function WorkspaceTabs({
  active, startRef, favorites, favoritesRef, favoritesDisabled, mapBadge, studioBadge, onFavorites, onSelect, aboutRef, onAbout,
  onTutorial, tutorialDialog, highlightTutorialEntry, highlightMap, highlightFavorites, onManageShares, onOpenHelp, moreTriggerRef,
  homeStickersVisible, onToggleHomeStickers, mobileDock, inExploration,
}: {
  active?: "start" | "map" | "about";
  startRef: Ref<HTMLButtonElement>;
  favorites?: boolean; favoritesRef?: Ref<HTMLButtonElement>; favoritesDisabled?: boolean;
  mapBadge?: boolean;
  studioBadge?: boolean;
  onFavorites: () => void;
  onSelect: (section: "start" | "map") => void;
  aboutRef?: Ref<HTMLButtonElement>;
  onAbout: () => void;
  onTutorial?: () => void;
  tutorialDialog?: boolean;
  highlightTutorialEntry?: boolean;
  highlightMap?: boolean;
  highlightFavorites?: boolean;
  onManageShares?: () => void;
  onOpenHelp?: () => void;
  homeStickersVisible?: boolean;
  onToggleHomeStickers?: () => void;
  moreTriggerRef?: RefObject<HTMLButtonElement | null>;
  mobileDock?: boolean;
  inExploration?: boolean;
}) {
  const navRef = useRef<HTMLElement>(null);
  const indicatorRef = useRef<HTMLSpanElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  const localMoreButton = useRef<HTMLButtonElement>(null);
  const moreButton = moreTriggerRef ?? localMoreButton;
  const [moreOpen, setMoreOpen] = useState(false);
  const compactDock = useCompactWorkbench() && mobileDock;
  const startCurrent = active === "start" || (compactDock && inExploration);

  useSlidingIndicator(navRef, indicatorRef, '[aria-current="page"]', `${active}:${favorites}:${compactDock}:${startCurrent}`);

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
        aria-current={startCurrent ? "page" : undefined} aria-controls="workbench-main"
        onClick={() => { if (active !== "start") onSelect("start"); }}>
        <Icon name="document" />探索
      </button>
      <button className="toolbar-button" type="button"
        aria-current={active === "map" ? "page" : undefined} aria-controls={active === "map" ? "exploration-atlas" : undefined}
        aria-label={mapBadge ? "地图，有新探索" : undefined}
        data-tutorial-highlight={highlightMap ? "target" : undefined}
        onClick={() => { if (active !== "map") onSelect("map"); }}>
        <Icon name="map" />地图
        <span className="workspace-tab-dot" data-active={mapBadge || undefined} aria-hidden="true" />
      </button>
      <button className="toolbar-button" type="button" ref={favoritesRef} disabled={favoritesDisabled}
        aria-current={favorites ? "page" : undefined} aria-controls={favorites ? "favorites-page" : undefined}
        aria-label={studioBadge ? "工作室，有新内容" : undefined}
        data-tutorial-highlight={highlightFavorites ? "target" : undefined}
        onClick={onFavorites}>
        <Icon name="studio" />工作室
        <span className="workspace-tab-dot" data-active={studioBadge || undefined} aria-hidden="true" />
      </button>
      <span className="workspace-tabs-divider" aria-hidden="true" />
      <button className="toolbar-button workspace-about-tab" type="button" ref={aboutRef}
        aria-current={active === "about" && !compactDock ? "page" : undefined}
        aria-controls={active === "about" ? "workbench-about" : undefined} onClick={onAbout}>
        <Icon name="info" />关于
      </button>
      {(onManageShares || onTutorial || onOpenHelp || onToggleHomeStickers) && <div className="workspace-more" ref={moreRef} onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setMoreOpen(false);
      }} onKeyDown={(event) => {
        if (event.key !== "Escape" || !moreOpen) return;
        event.stopPropagation();
        setMoreOpen(false);
        moreButton.current?.focus();
      }}>
        <button className="toolbar-button" type="button" ref={moreButton}
          data-tutorial-highlight={highlightTutorialEntry && !moreOpen ? "target" : undefined}
          aria-current={compactDock && active === "about" ? "page" : undefined}
          aria-expanded={moreOpen} aria-controls="workspace-more-options" onClick={() => setMoreOpen((open) => !open)}>
          <Icon name="more" className="workspace-more-icon" />更多<Icon name="chevron" className="workspace-more-chevron" size={12} />
        </button>
        <div className="workspace-more-options" id="workspace-more-options" hidden={!moreOpen}>
          {compactDock && <button className="toolbar-button" type="button" onClick={() => {
            moreButton.current?.focus();
            setMoreOpen(false);
            onAbout();
          }}><Icon name="info" />关于</button>}
          {onManageShares && <button className="toolbar-button" type="button" aria-haspopup="dialog" onClick={() => {
            moreButton.current?.focus();
            setMoreOpen(false);
            onManageShares();
          }}><Icon name="link" />分享管理</button>}
          {onToggleHomeStickers && <button className="toolbar-button" type="button" onClick={() => {
            moreButton.current?.focus();
            setMoreOpen(false);
            onToggleHomeStickers();
          }}><Icon name={homeStickersVisible ? "eyeOff" : "eye"} />{homeStickersVisible ? "隐藏首页贴纸" : "显示首页贴纸"}</button>}
          {onTutorial && <button className="toolbar-button" type="button" aria-haspopup={tutorialDialog ? "dialog" : undefined}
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
