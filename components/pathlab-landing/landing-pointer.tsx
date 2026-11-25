'use client';

import { useEffect } from 'react';

const FINE_POINTER = '(hover: hover) and (pointer: fine)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

function unit(value: number) {
  return Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000;
}

function signed(value: number) {
  return Math.round(Math.max(-1, Math.min(1, value)) * 10000) / 10000;
}

/**
 * Shared pointer field for the landing page.
 *
 * One passive listener feeds two sets of CSS variables:
 * - `--pl-sx/--pl-sy` on the nearest `[data-paper]`, for the paper sheen;
 * - `--pl-px/--pl-py` on the nearest `[data-depth-field]`, for layered parallax.
 *
 * It only runs for fine pointers without reduced-motion, so touch, keyboard and
 * reduced-motion users keep the untouched static page.
 */
export default function LandingPointer() {
  useEffect(() => {
    const rootNode = document.querySelector<HTMLElement>('[data-pathlab]');
    if (!rootNode || typeof window.matchMedia !== 'function') return;
    const root: HTMLElement = rootNode;
    const fine = window.matchMedia(FINE_POINTER);
    const reduced = window.matchMedia(REDUCED_MOTION);
    let frame = 0;
    let pending: PointerEvent | null = null;
    let paper: HTMLElement | null = null;
    let field: HTMLElement | null = null;

    function clearPaper(node: HTMLElement | null) {
      node?.style.removeProperty('--pl-sx');
      node?.style.removeProperty('--pl-sy');
    }

    function clearField(node: HTMLElement | null) {
      node?.style.removeProperty('--pl-px');
      node?.style.removeProperty('--pl-py');
    }

    function reset() {
      clearPaper(paper);
      paper = null;
      clearField(field);
      field = null;
    }

    function read() {
      frame = 0;
      const event = pending;
      pending = null;
      if (!event) return;
      const target = event.target instanceof Element ? event.target : null;

      const nextPaper = target?.closest<HTMLElement>('[data-paper]') ?? null;
      if (nextPaper !== paper) {
        clearPaper(paper);
        paper = nextPaper;
      }
      if (paper) {
        const rect = paper.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          paper.style.setProperty('--pl-sx', String(unit((event.clientX - rect.left) / rect.width)));
          paper.style.setProperty('--pl-sy', String(unit((event.clientY - rect.top) / rect.height)));
        }
      }

      const nextField = target?.closest<HTMLElement>('[data-depth-field]') ?? null;
      if (nextField !== field) {
        clearField(field);
        field = nextField;
      }
      if (field) {
        const rect = field.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          const x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
          const y = ((event.clientY - rect.top) / rect.height) * 2 - 1;
          field.style.setProperty('--pl-px', String(signed(x)));
          field.style.setProperty('--pl-py', String(signed(y)));
        }
      }
    }

    function onMove(event: PointerEvent) {
      if (event.pointerType === 'touch') return;
      pending = event;
      if (!frame) frame = window.requestAnimationFrame(read);
    }

    function onLeave() {
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      pending = null;
      reset();
    }

    let listening = false;

    function listen() {
      if (listening) return;
      listening = true;
      root.dataset.deskPointer = 'on';
      root.addEventListener('pointermove', onMove, { passive: true });
      root.addEventListener('pointerleave', onLeave);
      window.addEventListener('blur', onLeave);
    }

    function unlisten() {
      if (!listening) return;
      listening = false;
      delete root.dataset.deskPointer;
      root.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      if (frame) window.cancelAnimationFrame(frame);
      frame = 0;
      pending = null;
      reset();
    }

    function reconcile() {
      if (fine.matches && !reduced.matches) listen();
      else unlisten();
    }

    reconcile();
    fine.addEventListener('change', reconcile);
    reduced.addEventListener('change', reconcile);
    return () => {
      fine.removeEventListener('change', reconcile);
      reduced.removeEventListener('change', reconcile);
      unlisten();
    };
  }, []);

  return null;
}
