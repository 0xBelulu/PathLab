const ENTER_RATIO = 0.1;

type ActiveObserver = {
  observer: IntersectionObserver;
  preference: MediaQueryList;
};

const pending = new Set<HTMLElement>();
let active: ActiveObserver | undefined;

function stopIfIdle() {
  if (!active || pending.size) return;
  active.observer.disconnect();
  active.preference.removeEventListener('change', stopForReducedMotion);
  active = undefined;
}

function stopForReducedMotion(event: MediaQueryListEvent) {
  if (!event.matches) return;
  for (const element of pending) element.dataset.motion = 'static';
  pending.clear();
  stopIfIdle();
}

function start(preference: MediaQueryList): ActiveObserver {
  const observer = new IntersectionObserver((entries) => {
    // A disconnected observer can still have an already queued delivery.
    if (active?.observer !== observer) return;
    for (const entry of entries) {
      if (!entry.isIntersecting || entry.intersectionRatio < ENTER_RATIO) continue;
      const element = entry.target as HTMLElement;
      if (!pending.delete(element)) continue;
      element.dataset.motion = 'entered';
      observer.unobserve(element);
    }
    stopIfIdle();
  }, { threshold: ENTER_RATIO });
  preference.addEventListener('change', stopForReducedMotion);
  return { observer, preference };
}

/** Enhance an off-screen scene once. HTML stays visible on deep links and without JS. */
export function registerViewportEntrance(element: HTMLElement): () => void {
  if (typeof IntersectionObserver !== 'function' ||
      typeof window.matchMedia !== 'function' ||
      element.getBoundingClientRect().top < window.innerHeight) return () => {};

  const preference = active?.preference ?? window.matchMedia('(prefers-reduced-motion: reduce)');
  if (preference.matches) return () => {};

  const controller = active ??= start(preference);
  pending.add(element);
  element.dataset.motion = 'armed';
  controller.observer.observe(element);

  return () => {
    if (!pending.delete(element)) return;
    controller.observer.unobserve(element);
    element.dataset.motion = 'static';
    stopIfIdle();
  };
}
