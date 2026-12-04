'use client';

import { useEffect, useRef } from 'react';
import { createLetterSelection } from './letter-selection';
import { clampProgress, easeToward, sceneProgress } from './scroll-physics';

const DESKTOP = '(min-width: 920px) and (min-height: 600px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
const ATLAS = '(min-width: 851px) and (min-height: 500px) and (prefers-reduced-motion: no-preference)';
const JOURNEY = '(min-width: 1080px) and (min-height: 620px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
/** 原本就 pin 住的章节；新章节在标记上写 data-pl-pin 即可。 */
const PINNED = new Set(['hero', 'zhihu', 'problem', 'journey']);
type Scene = { element: HTMLElement; hero: boolean; pinned: boolean; dialogue: boolean; value: number; target: number };
type JourneyVisual = { element: HTMLElement; from: number; to: number; progress?: number };

export default function ScrollChoreography() {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = anchor.current?.closest<HTMLElement>('[data-pathlab]');
    if (!root || !window.matchMedia) return;
    const desktop = window.matchMedia(DESKTOP);
    const atlas = window.matchMedia(ATLAS);
    const journey = window.matchMedia(JOURNEY);
    const journeyStage = root.querySelector<HTMLElement>('[data-pl-stage="journey"]');
    const letterStage = root.querySelector<HTMLElement>('[data-pl-stage="letter"]');
    const letterSelection = letterStage && createLetterSelection(letterStage);
    // 每个带多步视觉的章节各自一组，journey 用 data-journey-view，新章节用 data-pl-view。
    const visualsByStage = new Map<HTMLElement, JourneyVisual[]>();
    for (const element of root.querySelectorAll<HTMLElement>('[data-journey-view], [data-pl-view]')) {
      const stage = element.closest<HTMLElement>('[data-pl-stage]');
      if (!stage) continue;
      const list = visualsByStage.get(stage) ?? [];
      list.push({ element, from: 0, to: 1 });
      visualsByStage.set(stage, list);
    }
    const referenceVisual = (journeyStage && visualsByStage.get(journeyStage))
      ?.find(({ element }) => element.dataset.journeyView === 'reference');
    const reference = referenceVisual?.element.querySelector<HTMLElement>('[data-journey-reference]');
    const canvasPaper = journeyStage?.querySelector<HTMLElement>('[data-journey-canvas] [data-paper]');
    let referenceRevealEndAt = 0;
    let referenceCloseAt = 1;
    let referenceReadable: boolean | undefined;
    let canvasHeight: number | undefined;
    let referenceHeight: number | undefined;
    let scenes: Scene[] = [];
    let frame = 0;
    let lastTime = 0;
    let dirty = false;
    let immediate = true;
    let started = false;
    let observer: ResizeObserver | undefined;

    function invalidate(jump = false) {
      dirty = true;
      immediate ||= jump;
      if (!frame) frame = window.requestAnimationFrame(tick);
    }
    const onScroll = () => invalidate();
    const onLayout = () => invalidate(true);
    const onVisibility = () => { if (!document.hidden) onLayout(); };

    function syncReferenceHeight() {
      if (!reference || !referenceVisual || canvasHeight === undefined || canvasHeight === referenceHeight) return;
      const { progress, from, to } = referenceVisual;
      if (progress === undefined || progress <= from || progress >= to) return;
      reference.style.setProperty('--reference-height', `${canvasHeight}px`);
      referenceHeight = canvasHeight;
    }

    function updateStage(stage: HTMLElement, progress: number) {
      for (const visual of visualsByStage.get(stage) ?? []) {
        const next = Math.min(visual.to, Math.max(visual.from, progress));
        if (next === visual.progress) continue;
        visual.progress = next;
        visual.element.style.setProperty('--pl-scene-p', next.toFixed(5));
      }
      if (stage === letterStage) letterSelection?.update(progress);
      if (stage !== journeyStage) return;
      // The reference paper can use the latest measured height as soon as it fades in.
      syncReferenceHeight();
      const readable = progress >= referenceRevealEndAt && progress < referenceCloseAt;
      if (reference && readable !== referenceReadable) {
        referenceReadable = readable;
        reference.toggleAttribute('data-reference-readable', readable);
        reference.inert = !readable;
      }
    }

    function tick(now: number) {
      frame = 0;
      const delta = lastTime ? now - lastTime : 16;
      lastTime = now;
      if (dirty) {
        dirty = false;
        const viewport = document.documentElement.clientHeight;
        // Read geometry for every scene before writing any styles.
        for (const scene of scenes) {
          const rect = scene.element.getBoundingClientRect();
          const span = scene.element === journeyStage
            ? Math.max(0, rect.height - viewport)
            : scene.pinned ? rect.height - (scene.element.firstElementChild?.clientHeight ?? rect.height) : 0;
          scene.target = scene.pinned && span > 0
            ? clampProgress(-rect.top / span)
            : scene.hero ? 0 : sceneProgress(rect.top, viewport);
        }
      }
      let needsAnotherFrame = false;
      for (const scene of scenes) {
        // 对话输出取当前滚动位置，快速滚动或回看时与对话框同步。
        const next = immediate || scene.dialogue
          ? scene.target
          : easeToward(scene.value, scene.target, delta, scene.hero ? 82 : 74);
        if (scene.value !== next || immediate) {
          if (visualsByStage.has(scene.element)) {
            if (journey.matches) updateStage(scene.element, next);
          } else scene.element.style.setProperty('--pl-scene-p', next.toFixed(5));
          scene.value = next;
        }
        needsAnotherFrame ||= next !== scene.target;
      }
      immediate = false;
      if (needsAnotherFrame) frame = window.requestAnimationFrame(tick);
      else lastTime = 0;
    }

    function start() {
      if (!root || started) return;
      scenes = Array.from(root.querySelectorAll<HTMLElement>('[data-pl-stage]'), element => ({
        element, hero: element.dataset.plStage === 'hero',
        pinned: PINNED.has(element.dataset.plStage ?? '') || element.hasAttribute('data-pl-pin'),
        dialogue: element.hasAttribute('data-pl-dialogue'), value: 0, target: 0,
      }));
      immediate = dirty = true;
      tick(performance.now());
      window.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onLayout, { passive: true });
      window.addEventListener('pageshow', onLayout);
      document.addEventListener('visibilitychange', onVisibility);
      if (typeof ResizeObserver !== 'undefined') {
        observer = new ResizeObserver((entries) => {
          for (const entry of entries) {
            if (entry.target === canvasPaper) {
              canvasHeight = entry.borderBoxSize?.[0]?.blockSize;
              syncReferenceHeight();
            }
            if (entry.target === root || entry.target === letterSelection?.paragraph) onLayout();
          }
        });
        observer.observe(root);
        if (canvasPaper) observer.observe(canvasPaper, { box: 'border-box' });
        if (letterSelection) observer.observe(letterSelection.paragraph);
      }
      started = true;
    }

    function stop() {
      if (!started) return;
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onLayout);
      window.removeEventListener('pageshow', onLayout);
      document.removeEventListener('visibilitychange', onVisibility);
      observer?.disconnect();
      observer = undefined;
      if (frame) cancelAnimationFrame(frame);
      frame = lastTime = 0;
      for (const { element } of scenes) element.style.removeProperty('--pl-scene-p');
      canvasHeight = undefined;
      scenes = [];

      started = false;
    }

    function reconcile() {
      if (!root) return;
      if (desktop.matches) root.dataset.scrollMotion = 'on';
      else delete root.dataset.scrollMotion;
      if (atlas.matches) root.dataset.atlasScroll = 'on';
      else delete root.dataset.atlasScroll;
      // 多步章节的 sticky 与进度写入共用同一套门控，避免 sticky 生效而进度不动。
      if (journey.matches) root.dataset.stageScroll = 'on';
      else delete root.dataset.stageScroll;
      if (journey.matches) {
        for (const list of visualsByStage.values()) {
          for (const visual of list) {
            const style = getComputedStyle(visual.element);
            visual.from = Number(style.getPropertyValue('--progress-from') || '0');
            visual.to = Number(style.getPropertyValue('--progress-to') || '1');
          }
        }
        if (journeyStage) {
          const timings = getComputedStyle(journeyStage);
          referenceRevealEndAt = Number(timings.getPropertyValue('--reference-reveal-end-at'));
          referenceCloseAt = Number(timings.getPropertyValue('--reference-close-at'));
        }
      } else resetStages();
      // Sample after the layout flags are set so the pin distance is accurate.
      if (desktop.matches || atlas.matches) {
        if (started) onLayout();
        else start();
      } else stop();
    }
    function resetStages() {
      letterSelection?.reset();
      for (const list of visualsByStage.values()) {
        for (const visual of list) {
          visual.element.style.removeProperty('--pl-scene-p');
          visual.progress = undefined;
        }
      }
      referenceReadable = referenceHeight = undefined;
      if (!reference) return;
      reference.inert = false;
      reference.removeAttribute('data-reference-readable');
      reference.style.removeProperty('--reference-height');
    }
    reconcile();
    // Align fresh deep links after layout in both the sticky and static versions.
    // Reload and history navigation keep the browser's restored scroll position.
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const initialHash = window.location.hash;
    let deepLinkFrame = 0;
    if (navigation?.type === 'navigate' && initialHash) {
      const target = document.getElementById(initialHash.slice(1));
      if (target && root.contains(target)) {
        if (journey.matches && journeyStage?.contains(target)) {
          // Let the new sticky grid render once before correcting the native fragment scroll.
          deepLinkFrame = window.requestAnimationFrame(() => {
            deepLinkFrame = window.requestAnimationFrame(() => {
              deepLinkFrame = 0;
              if (window.location.hash !== initialHash) return;
              target.scrollIntoView({ block: 'start', behavior: 'instant' });
              if (started) onLayout();
            });
          });
        } else target.scrollIntoView({ block: 'start', behavior: 'instant' });
      }
    }
    desktop.addEventListener('change', reconcile);
    atlas.addEventListener('change', reconcile);
    journey.addEventListener('change', reconcile);
    return () => {
      desktop.removeEventListener('change', reconcile);
      atlas.removeEventListener('change', reconcile);
      journey.removeEventListener('change', reconcile);
      if (deepLinkFrame) window.cancelAnimationFrame(deepLinkFrame);
      delete root.dataset.scrollMotion;
      delete root.dataset.atlasScroll;
      delete root.dataset.stageScroll;
      resetStages();
      stop();
    };
  }, []);

  return <span ref={anchor} hidden />;
}
