'use client';

import { useEffect, useRef } from 'react';
import { clampProgress, easeToward, sceneProgress } from './scroll-physics';

const DESKTOP = '(min-width: 920px) and (min-height: 600px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
const ATLAS = '(min-width: 851px) and (min-height: 500px) and (prefers-reduced-motion: no-preference)';
const JOURNEY = '(min-width: 1080px) and (min-height: 620px) and (hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)';
type Scene = { element: HTMLElement; hero: boolean; pinned: boolean; value: number; target: number };

export default function ScrollChoreography() {
  const anchor = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = anchor.current?.closest<HTMLElement>('[data-pathlab]');
    if (!root || !window.matchMedia) return;
    const desktop = window.matchMedia(DESKTOP);
    const atlas = window.matchMedia(ATLAS);
    const journey = window.matchMedia(JOURNEY);
    const reference = root.querySelector<HTMLElement>('[data-journey-reference]');
    const referenceStage = reference?.closest<HTMLElement>('[data-pl-stage="journey"]');
    const canvasPaper = referenceStage?.querySelector<HTMLElement>('[data-journey-canvas] [data-paper]');
    let referenceOpenAt = 0;
    let referenceCloseAt = 1;
    let referenceGuideEndAt = 1;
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

    function tick(now: number) {
      frame = 0;
      const delta = lastTime ? now - lastTime : 16;
      lastTime = now;
      const scrollUpdated = dirty;
      if (scrollUpdated) {
        dirty = false;
        const viewport = document.documentElement.clientHeight;
        // Read geometry for every scene before writing any styles.
        for (const scene of scenes) {
          const rect = scene.element.getBoundingClientRect();
          const isJourney = scene.element.dataset.plStage === 'journey';
          const span = isJourney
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
        const referenceInScene = reference && scene.element === referenceStage && journey.matches;
        if (referenceInScene && scrollUpdated) {
          reference.style.setProperty('--reference-scroll-p', scene.target.toFixed(5));
          // Let the page drive the entire sequence even with the pointer over the document.
          reference.toggleAttribute('data-reference-ready', scene.target >= referenceGuideEndAt);
        }
        if (scene.value !== next || immediate) {
          scene.element.style.setProperty('--pl-scene-p', next.toFixed(5));
          if (referenceInScene) {
            reference.inert = next < referenceOpenAt || next >= referenceCloseAt;
          }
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
            if (entry.target === canvasPaper && reference && journey.matches) {
              reference.style.setProperty('--reference-height', `${entry.borderBoxSize[0].blockSize}px`);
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
      reference?.style.removeProperty('--reference-height');
      scenes = [];

      started = false;
    }

    function reconcile() {
      if (!root) return;
      if (desktop.matches) root.dataset.scrollMotion = 'on';
      else delete root.dataset.scrollMotion;
      if (atlas.matches) root.dataset.atlasScroll = 'on';
      else delete root.dataset.atlasScroll;
      if (reference && referenceStage && journey.matches) {
        const timings = getComputedStyle(referenceStage);
        referenceOpenAt = Number(timings.getPropertyValue('--reference-open-at'));
        referenceCloseAt = Number(timings.getPropertyValue('--reference-close-at'));
        referenceGuideEndAt = Number(timings.getPropertyValue('--reference-guide-end-at'));
      } else if (reference) reference.inert = false;
      // Sample after the layout flags are set so the pin distance is accurate.
      if (desktop.matches || atlas.matches) {
        if (started) onLayout();
        else start();
      } else stop();
    }
    reconcile();
    // Align fresh deep links after layout in both the sticky and static versions.
    // Reload and history navigation keep the browser's restored scroll position.
    const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    if (navigation?.type === 'navigate' && window.location.hash) {
      const target = document.getElementById(window.location.hash.slice(1));
      if (target && root.contains(target)) target.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
    desktop.addEventListener('change', reconcile);
    atlas.addEventListener('change', reconcile);
    journey.addEventListener('change', reconcile);
    return () => {
      desktop.removeEventListener('change', reconcile);
      atlas.removeEventListener('change', reconcile);
      journey.removeEventListener('change', reconcile);
      delete root.dataset.scrollMotion;
      delete root.dataset.atlasScroll;
      if (reference) {
        reference.inert = false;
        reference.removeAttribute('data-reference-ready');
        reference.style.removeProperty('--reference-scroll-p');
      }
      stop();
    };
  }, []);

  return <span ref={anchor} hidden />;
}
