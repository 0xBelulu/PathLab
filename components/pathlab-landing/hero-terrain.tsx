'use client';

import { useEffect, useRef, useState } from 'react';
import { HeroTerrainBase, HeroTerrainOverlay, heroBands, heroContours, heroMargins } from './cartography';
import { TERRAIN_HEIGHT, TERRAIN_WIDTH, TerrainMotion } from './terrain-motion';

const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const FINE_POINTER = '(hover: hover) and (pointer: fine)';

/**
 * Hero topography with a live contour layer.
 *
 * The static SVG is always rendered (no-JS / reduced motion). Once mounted, a
 * canvas takes over the contour lines and lets the pointer pluck them: each
 * line bends along its normal and a faint survey ring spreads from the touch.
 */
export default function HeroTerrain({ className, canvasClassName }: { className?: string; canvasClassName?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [live, setLive] = useState(false);

  useEffect(() => {
    const canvasNode = canvasRef.current;
    if (!canvasNode) return;
    const canvas: HTMLCanvasElement = canvasNode;
    const mapNode = canvas.parentElement;
    if (!mapNode) return;
    const map: HTMLElement = mapNode;
    const drawing = canvas.getContext('2d');
    if (!drawing) return;
    const context: CanvasRenderingContext2D = drawing;

    const reduced = window.matchMedia(REDUCED_MOTION);
    const fine = window.matchMedia(FINE_POINTER);
    const field = new TerrainMotion({ contours: heroContours, bands: heroBands, margins: heroMargins });
    let width = 0;
    let height = 0;
    let dpr = 1;
    let frame = 0;
    let last = 0;
    let onScreen = true;
    let active = false;
    let lastMoveAt = 0;
    let lastPoint: { x: number; y: number } | undefined;

    function paint() {
      if (width > 0 && height > 0) field.paint(context, width, height, dpr);
    }

    function measure() {
      const rect = canvas.getBoundingClientRect();
      width = Math.max(0, rect.width);
      height = Math.max(0, rect.height);
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const pixelWidth = Math.max(1, Math.round(width * dpr));
      const pixelHeight = Math.max(1, Math.round(height * dpr));
      if (canvas.width !== pixelWidth) canvas.width = pixelWidth;
      if (canvas.height !== pixelHeight) canvas.height = pixelHeight;
      paint();
    }

    function loop(time: number) {
      frame = 0;
      if (!active || !onScreen || document.hidden) return;
      const dt = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
      last = time;
      field.tick(dt);
      paint();
      frame = window.requestAnimationFrame(loop);
    }

    function play() {
      if (frame || !active || !onScreen || document.hidden) return;
      last = 0;
      frame = window.requestAnimationFrame(loop);
    }

    function pause() {
      if (!frame) return;
      window.cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    }

    function viewPoint(event: PointerEvent) {
      const rect = canvas.getBoundingClientRect();
      const scale = Math.max(rect.width / TERRAIN_WIDTH, rect.height / TERRAIN_HEIGHT) || 1;
      const offsetX = (rect.width - TERRAIN_WIDTH * scale) / 2;
      const offsetY = (rect.height - TERRAIN_HEIGHT * scale) / 2;
      return {
        x: (event.clientX - rect.left - offsetX) / scale,
        y: (event.clientY - rect.top - offsetY) / scale,
      };
    }

    function onMove(event: PointerEvent) {
      if (!active || event.pointerType === 'touch') return;
      const point = viewPoint(event);
      field.aim(point.x, point.y);
      const now = performance.now();
      if (lastPoint && now - lastMoveAt > 55) {
        const travel = Math.hypot(point.x - lastPoint.x, point.y - lastPoint.y);
        // Saturating curve: even a slow pass gets a visible pluck, fast swipes stay bounded.
        if (travel > 1) field.poke(point.x, point.y, 1.9 + 1.4 * (1 - Math.exp(-travel / 12)));
        lastMoveAt = now;
      }
      lastPoint = point;
    }

    function onEnter(event: PointerEvent) {
      if (!active || event.pointerType === 'touch') return;
      const point = viewPoint(event);
      field.aim(point.x, point.y);
      field.poke(point.x, point.y, 1.8);
      lastPoint = point;
      lastMoveAt = performance.now();
    }

    function onDown(event: PointerEvent) {
      if (!active) return;
      const point = viewPoint(event);
      field.aim(point.x, point.y);
      field.poke(point.x, point.y, 3);
      lastPoint = point;
      lastMoveAt = performance.now();
    }

    function onLeave() {
      field.release();
      lastPoint = undefined;
    }

    function applyMode() {
      active = !reduced.matches;
      setLive(active);
      if (active) {
        map.dataset.terrain = fine.matches ? 'live' : 'touch';
        measure();
        play();
      } else {
        delete map.dataset.terrain;
        pause();
        field.reset();
        context.clearRect(0, 0, canvas.width, canvas.height);
      }
    }

    function onVisibility() {
      if (document.hidden) pause();
      else {
        measure();
        play();
      }
    }

    let observer: IntersectionObserver | undefined;
    if (typeof IntersectionObserver === 'function') {
      observer = new IntersectionObserver((entries) => {
        const entry = entries[entries.length - 1];
        onScreen = entry?.isIntersecting ?? true;
        // 离开视口时暂停无限脉冲动画，避免合成器在页首之外持续出帧。
        map.toggleAttribute('data-offscreen', !onScreen);
        if (onScreen) play();
        else pause();
      }, { rootMargin: '120px' });
      observer.observe(map);
    }

    const resizeObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => measure())
      : undefined;
    resizeObserver?.observe(map);

    map.addEventListener('pointerenter', onEnter);
    map.addEventListener('pointermove', onMove, { passive: true });
    map.addEventListener('pointerdown', onDown, { passive: true });
    map.addEventListener('pointerleave', onLeave);
    document.addEventListener('visibilitychange', onVisibility);
    reduced.addEventListener('change', applyMode);
    fine.addEventListener('change', applyMode);
    applyMode();

    return () => {
      pause();
      observer?.disconnect();
      resizeObserver?.disconnect();
      map.removeEventListener('pointerenter', onEnter);
      map.removeEventListener('pointermove', onMove);
      map.removeEventListener('pointerdown', onDown);
      map.removeEventListener('pointerleave', onLeave);
      document.removeEventListener('visibilitychange', onVisibility);
      reduced.removeEventListener('change', applyMode);
      fine.removeEventListener('change', applyMode);
      delete map.dataset.terrain;
      field.reset();
    };
  }, []);

  return (
    <>
      <HeroTerrainBase className={className} live={live} />
      <canvas ref={canvasRef} className={canvasClassName} aria-hidden="true" />
      <HeroTerrainOverlay className={className} live={live} />
    </>
  );
}
