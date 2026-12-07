import type { TutorialChapter } from "@/lib/client/tutorial";

export type TutorialEdgeId = "12" | "23" | "24";

export type TutorialPathPoint = {
  cx: number;
  cy: number;
  edge: TutorialEdgeId | "234";
  fork?: boolean;
};

export type TutorialPathArrow = {
  d: string;
  edge: TutorialEdgeId;
  fork?: boolean;
};

export type TutorialPathGeometry = {
  sizeKey: string;
  width: number;
  height: number;
  d12: string;
  d23: string;
  d24: string;
  arrows: readonly TutorialPathArrow[];
  dots: readonly TutorialPathPoint[];
};

const easePage = "cubic-bezier(.22, .86, .34, 1)";
const easeSettle = "cubic-bezier(.22, .9, .34, 1)";

export function catalogPrefersReducedMotion() {
  return (
    typeof window === "undefined" ||
    window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
    typeof HTMLElement === "undefined" ||
    typeof HTMLElement.prototype.animate !== "function"
  );
}

/** 依据四个节点卡片在路线舞台中的实际坐标，计算 1 -> 2 -> (3, 4) 的 SVG 轨迹与端点。 */
export function computeTutorialPathGeometry(
  stage: HTMLElement,
  nodes: Partial<Record<TutorialChapter, HTMLElement | null>>,
): TutorialPathGeometry | undefined {
  const interview = nodes.interview;
  const intro = nodes.intro;
  const message = nodes.message;
  const groupChat = nodes["group-chat"];
  if (!interview || !intro || !message || !groupChat) return undefined;

  const stageRect = stage.getBoundingClientRect();
  if (!stageRect.width || !stageRect.height) return undefined;

  const rectOf = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    return {
      left: r.left - stageRect.left,
      right: r.right - stageRect.left,
      top: r.top - stageRect.top,
      bottom: r.bottom - stageRect.top,
      cx: r.left - stageRect.left + r.width / 2,
      cy: r.top - stageRect.top + r.height / 2,
    };
  };

  const n1 = rectOf(interview);
  const n2 = rectOf(intro);
  const n3 = rectOf(message);
  const n4 = rectOf(groupChat);
  const horizontal = n2.left - n1.right > 16;
  const forkStacked = Math.abs(n3.cx - n4.cx) < 12;

  let d12 = "";
  let d23 = "";
  let d24 = "";
  let dots: TutorialPathPoint[] = [];
  let arrows: TutorialPathArrow[] = [];

  if (horizontal) {
    const mx12 = (n1.right + n2.left) / 2;
    const x12End = n2.left - 3;
    d12 = `M ${n1.right} ${n1.cy} C ${mx12} ${n1.cy}, ${mx12} ${n2.cy}, ${x12End} ${n2.cy}`;

    const mx23 = (n2.right + n3.left) / 2;
    const x23End = n3.left - 3;
    const x24End = n4.left - 3;
    d23 = `M ${n2.right} ${n2.cy} C ${mx23} ${n2.cy}, ${mx23} ${n3.cy}, ${x23End} ${n3.cy}`;
    d24 = `M ${n2.right} ${n2.cy} C ${mx23} ${n2.cy}, ${mx23} ${n4.cy}, ${x24End} ${n4.cy}`;

    dots = [
      { cx: n1.right, cy: n1.cy, edge: "12" },
      { cx: n2.right, cy: n2.cy, edge: "234" },
    ];
    arrows = [
      { d: `M ${x12End - 5} ${n2.cy - 4} L ${x12End} ${n2.cy} L ${x12End - 5} ${n2.cy + 4}`, edge: "12" },
      { d: `M ${x23End - 5} ${n3.cy - 4} L ${x23End} ${n3.cy} L ${x23End - 5} ${n3.cy + 4}`, edge: "23", fork: true },
      { d: `M ${x24End - 5} ${n4.cy - 4} L ${x24End} ${n4.cy} L ${x24End - 5} ${n4.cy + 4}`, edge: "24", fork: true },
    ];
  } else if (!forkStacked) {
    const y12End = n2.top - 5;
    d12 = `M ${n1.cx} ${n1.bottom + 2} L ${n2.cx} ${y12End}`;

    const forkY = n2.bottom + (n3.top - n2.bottom) * 0.44;
    const y3End = n3.top - 5;
    const y4End = n4.top - 5;
    d23 = `M ${n2.cx} ${n2.bottom + 2} L ${n2.cx} ${forkY} Q ${n2.cx} ${forkY + 6} ${n3.cx} ${forkY + 6} L ${n3.cx} ${y3End}`;
    d24 = `M ${n2.cx} ${n2.bottom + 2} L ${n2.cx} ${forkY} Q ${n2.cx} ${forkY + 6} ${n4.cx} ${forkY + 6} L ${n4.cx} ${y4End}`;

    dots = [
      { cx: n1.cx, cy: n1.bottom + 2, edge: "12" },
      { cx: n2.cx, cy: n2.bottom + 2, edge: "234" },
    ];
    arrows = [
      { d: `M ${n2.cx - 4} ${y12End - 5} L ${n2.cx} ${y12End} L ${n2.cx + 4} ${y12End - 5}`, edge: "12" },
      { d: `M ${n3.cx - 4} ${y3End - 5} L ${n3.cx} ${y3End} L ${n3.cx + 4} ${y3End - 5}`, edge: "23", fork: true },
      { d: `M ${n4.cx - 4} ${y4End - 5} L ${n4.cx} ${y4End} L ${n4.cx + 4} ${y4End - 5}`, edge: "24", fork: true },
    ];
  } else {
    const y12End = n2.top - 5;
    d12 = `M ${n1.cx} ${n1.bottom + 2} L ${n2.cx} ${y12End}`;

    const gutterX = Math.max(8, n3.left - 12);
    const dropY = n2.bottom + (n3.top - n2.bottom) * 0.45;
    const x3End = n3.left - 5;
    const x4End = n4.left - 5;
    d23 = `M ${n2.cx} ${n2.bottom + 2} L ${n2.cx} ${dropY} L ${gutterX} ${dropY} L ${gutterX} ${n3.cy} L ${x3End} ${n3.cy}`;
    d24 = `M ${n2.cx} ${n2.bottom + 2} L ${n2.cx} ${dropY} L ${gutterX} ${dropY} L ${gutterX} ${n4.cy} L ${x4End} ${n4.cy}`;

    dots = [
      { cx: n1.cx, cy: n1.bottom + 2, edge: "12" },
      { cx: n2.cx, cy: n2.bottom + 2, edge: "234" },
    ];
    arrows = [
      { d: `M ${n2.cx - 4} ${y12End - 5} L ${n2.cx} ${y12End} L ${n2.cx + 4} ${y12End - 5}`, edge: "12" },
      { d: `M ${x3End - 5} ${n3.cy - 4} L ${x3End} ${n3.cy} L ${x3End - 5} ${n3.cy + 4}`, edge: "23", fork: true },
      { d: `M ${x4End - 5} ${n4.cy - 4} L ${x4End} ${n4.cy} L ${x4End - 5} ${n4.cy + 4}`, edge: "24", fork: true },
    ];
  }

  return {
    sizeKey: `${Math.round(stageRect.width)}x${Math.round(stageRect.height)}`,
    width: stageRect.width,
    height: stageRect.height,
    d12,
    d23,
    d24,
    arrows,
    dots,
  };
}

function trackAnimation(
  registry: Animation[],
  element: Element | null | undefined,
  keyframes: Keyframe[],
  options: KeyframeAnimationOptions,
  onDone?: () => void,
) {
  if (!element || typeof element.animate !== "function") {
    onDone?.();
    return undefined;
  }
  const anim = element.animate(keyframes, options);
  registry.push(anim);
  // 仅在动画自然完成时执行清理；被新切换主动 cancel() 时由清理函数同步复位，避免微任务误删新状态。
  void anim.finished.then(() => onDone?.(), () => {});
  return anim;
}

export function animateRouteLines(
  registry: Animation[],
  linksSvg: SVGSVGElement | null,
  delay12: number,
  delayFork: number,
) {
  if (!linksSvg || catalogPrefersReducedMotion()) return;
  const line12 = linksSvg.querySelector('.tutorial-route-line[data-edge="12"]');
  const linesFork = linksSvg.querySelectorAll('.tutorial-route-line[data-edge="23"], .tutorial-route-line[data-edge="24"]');
  const arrows12 = linksSvg.querySelectorAll('.tutorial-route-arrow[data-edge="12"]');
  const arrowsFork = linksSvg.querySelectorAll('.tutorial-route-arrow[data-edge="23"], .tutorial-route-arrow[data-edge="24"]');
  const dotsStart = linksSvg.querySelectorAll('.tutorial-route-dot[data-edge="12"]');
  const dotsFork = linksSvg.querySelectorAll('.tutorial-route-dot[data-edge="234"]');

  trackAnimation(
    registry,
    line12,
    [
      { clipPath: "inset(-12px 100% -12px -12px)", opacity: 0 },
      { opacity: 0.66, offset: 0.15 },
      { clipPath: "inset(-12px -12px -12px -12px)", opacity: 0.66 },
    ],
    { duration: 400, delay: delay12, easing: easePage, fill: "backwards" },
  );

  linesFork.forEach((line, index) => {
    trackAnimation(
      registry,
      line,
      [
        { clipPath: "inset(-12px 100% -12px -12px)", opacity: 0 },
        { opacity: 0.6, offset: 0.15 },
        { clipPath: "inset(-12px -12px -12px -12px)", opacity: 0.6 },
      ],
      { duration: 430, delay: delayFork + index * 50, easing: easePage, fill: "backwards" },
    );
  });

  dotsStart.forEach((dot) => {
    trackAnimation(registry, dot, [{ opacity: 0 }, { opacity: 1 }], {
      duration: 220, delay: delay12, easing: easePage, fill: "backwards",
    });
  });
  dotsFork.forEach((dot) => {
    trackAnimation(registry, dot, [{ opacity: 0 }, { opacity: 1 }], {
      duration: 220, delay: delayFork, easing: easePage, fill: "backwards",
    });
  });
  arrows12.forEach((arrow) => {
    trackAnimation(registry, arrow, [{ opacity: 0 }, { opacity: 0.76 }], {
      duration: 220, delay: delay12 + 280, easing: easePage, fill: "backwards",
    });
  });
  arrowsFork.forEach((arrow, index) => {
    trackAnimation(registry, arrow, [{ opacity: 0 }, { opacity: 0.72 }], {
      duration: 220, delay: delayFork + 300 + index * 45, easing: easePage, fill: "backwards",
    });
  });
}

export function animatePathOpening(
  registry: Animation[],
  stage: HTMLElement | null,
  linksSvg: SVGSVGElement | null,
  nodes: Partial<Record<TutorialChapter, HTMLElement | null>>,
) {
  if (!stage || catalogPrefersReducedMotion()) return;
  const timings: readonly { id: TutorialChapter; delay: number; tilt: number }[] = [
    { id: "interview", delay: 0, tilt: -0.9 },
    { id: "intro", delay: 120, tilt: 0.6 },
    { id: "message", delay: 290, tilt: 0.8 },
    { id: "group-chat", delay: 345, tilt: -0.6 },
  ];
  for (const { id, delay, tilt } of timings) {
    trackAnimation(
      registry,
      nodes[id],
      [
        { opacity: 0, transform: `translateY(11px) rotate(${tilt}deg)` },
        { opacity: 1, transform: "translateY(0) rotate(0deg)" },
      ],
      { duration: 420, delay, easing: easeSettle, fill: "backwards" },
    );
  }
  const tape = nodes.intro?.querySelector(".tutorial-node-tape");
  trackAnimation(
    registry,
    tape,
    [
      { opacity: 0, transform: "translate(-50%, -9px) scale(1.06, .92) rotate(-3.5deg)" },
      { opacity: 1, offset: 0.65 },
      { opacity: 1, transform: "translate(-50%, 0) scale(1) rotate(-1.6deg)" },
    ],
    { duration: 300, delay: 280, easing: easePage, fill: "backwards" },
  );
  animateRouteLines(registry, linksSvg, 110, 260);
}

export function animateBodyResize(
  registry: Animation[],
  body: HTMLElement | null,
  fromHeight: number,
  toHeight: number,
) {
  if (!body || Math.abs(toHeight - fromHeight) < 1 || catalogPrefersReducedMotion()) return;
  body.style.overflow = "hidden";
  trackAnimation(
    registry,
    body,
    [{ height: `${fromHeight}px` }, { height: `${toHeight}px` }],
    { duration: 360, easing: easePage },
    () => { body.style.overflow = ""; },
  );
}

export function animateFlipCards(
  registry: Animation[],
  items: readonly { id: TutorialChapter; element: HTMLElement | null }[],
  fromRects: ReadonlyMap<TutorialChapter, DOMRect>,
  leadId: TutorialChapter,
  options: { duration: number; baseDelay: number; stage?: HTMLElement | null },
) {
  if (catalogPrefersReducedMotion()) return;
  let remaining = items.length;
  options.stage?.classList.add("is-flying");
  const settleOne = (el: HTMLElement | null) => {
    if (el) el.style.zIndex = "";
    remaining -= 1;
    if (remaining <= 0) options.stage?.classList.remove("is-flying");
  };

  items.forEach(({ id, element }, index) => {
    const fromR = fromRects.get(id);
    if (!element || !fromR) {
      settleOne(element);
      return;
    }
    const toR = element.getBoundingClientRect();
    const dx = fromR.left - toR.left;
    const dy = fromR.top - toR.top;
    const isLead = id === leadId;
    if (isLead) element.style.zIndex = "8";
    trackAnimation(
      registry,
      element,
      [
        {
          transform: `translate(${dx}px, ${dy}px)`,
          boxShadow: isLead ? "var(--paper-shadow-lift)" : "var(--paper-shadow-rest)",
        },
        {
          transform: "translate(0, 0)",
          boxShadow: "var(--paper-shadow-rest)",
        },
      ],
      {
        duration: options.duration,
        delay: isLead ? 0 : options.baseDelay + index * 18,
        easing: easePage,
        fill: "backwards",
      },
      () => settleOne(element),
    );
  });
}

export function animateDetailChrome(
  registry: Animation[],
  detailPanel: HTMLElement | null,
  railTrail: Element | null,
  backButton: HTMLElement | null,
) {
  if (catalogPrefersReducedMotion()) return;
  trackAnimation(
    registry,
    backButton,
    [{ opacity: 0, transform: "translateX(6px)" }, { opacity: 1, transform: "translateX(0)" }],
    { duration: 260, delay: 110, easing: easePage, fill: "backwards" },
  );
  trackAnimation(
    registry,
    railTrail,
    [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 0.84, transform: "translateY(0)" }],
    { duration: 280, delay: 160, easing: easePage, fill: "backwards" },
  );
  trackAnimation(
    registry,
    detailPanel,
    [{ opacity: 0, transform: "translateX(14px)" }, { opacity: 1, transform: "translateX(0)" }],
    { duration: 340, delay: 75, easing: easePage, fill: "backwards" },
  );
}

export function animatePathReturnChrome(
  registry: Animation[],
  linksSvg: SVGSVGElement | null,
  hubNode: HTMLElement | null | undefined,
  footer: Element | null,
) {
  if (catalogPrefersReducedMotion()) return;
  const tape = hubNode?.querySelector(".tutorial-node-tape");
  trackAnimation(
    registry,
    tape,
    [
      { opacity: 0, transform: "translate(-50%, -8px) scale(1.04, .94) rotate(-3deg)" },
      { opacity: 1, transform: "translate(-50%, 0) scale(1) rotate(-1.6deg)" },
    ],
    { duration: 260, delay: 240, easing: easePage, fill: "backwards" },
  );
  trackAnimation(
    registry,
    footer,
    [{ opacity: 0, transform: "translateY(4px)" }, { opacity: 1, transform: "translateY(0)" }],
    { duration: 280, delay: 140, easing: easePage, fill: "backwards" },
  );
  animateRouteLines(registry, linksSvg, 170, 250);
}
