'use client';

import { useEffect, useRef } from 'react';
import { clampProgress, easeToward, sceneProgress } from './scroll-physics';

const DESKTOP = '(min-width: 920px) and (min-height: 600px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
const ATLAS = '(min-width: 851px) and (min-height: 500px) and (prefers-reduced-motion: no-preference)';
const JOURNEY = '(min-width: 1080px) and (min-height: 620px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
type Scene = { element: HTMLElement; hero: boolean; pinned: boolean; value: number; target: number };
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
    const visuals = Array.from(
      journeyStage?.querySelectorAll<HTMLElement>('[data-journey-view]') ?? [],
      (element): JourneyVisual => ({ element, from: 0, to: 1 }),
    );
    const referenceVisual = visuals.find(({ element }) => element.dataset.journeyView === 'reference');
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

    function updateJourney(progress: number) {
      for (const visual of visuals) {
        const next = Math.min(visual.to, Math.max(visual.from, progress));
        if (next === visual.progress) continue;
        visual.progress = next;
        visual.element.style.setProperty('--pl-scene-p', next.toFixed(5));
      }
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
        const next = immediate ? scene.target : easeToward(scene.value, scene.target, delta, scene.hero ? 82 : 74);
        if (scene.value !== next || immediate) {
          if (scene.element !== journeyStage) scene.element.style.setProperty('--pl-scene-p', next.toFixed(5));
          else if (journey.matches) updateJourney(next);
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
        pinned: element.dataset.plStage === 'hero' || element.dataset.plStage === 'zhihu' || element.dataset.plStage === 'problem' || element.dataset.plStage === 'meet' || element.dataset.plStage === 'journey', value: 0, target: 0,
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
            if (entry.target === root) onLayout();
          }
        });
        observer.observe(root);
        if (canvasPaper) observer.observe(canvasPaper, { box: 'border-box' });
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
      if (journeyStage && journey.matches) {
        for (const visual of visuals) {
          const style = getComputedStyle(visual.element);
          visual.from = Number(style.getPropertyValue('--progress-from') || '0');
          visual.to = Number(style.getPropertyValue('--progress-to') || '1');
        }
        const timings = getComputedStyle(journeyStage);
        referenceRevealEndAt = Number(timings.getPropertyValue('--reference-reveal-end-at'));
        referenceCloseAt = Number(timings.getPropertyValue('--reference-close-at'));
      } else resetJourney();
      // Sample after the layout flags are set so the pin distance is accurate.
      if (desktop.matches || atlas.matches) {
        if (started) onLayout();
        else start();
      } else stop();
    }
    function resetJourney() {
      for (const visual of visuals) {
        visual.element.style.removeProperty('--pl-scene-p');
        visual.progress = undefined;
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
      resetJourney();
      stop();
    };
  }, []);

  return <span ref={anchor} hidden />;
}
