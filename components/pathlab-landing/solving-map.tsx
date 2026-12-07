'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import chapter from './chapter.module.css';
import styles from './problem.module.css';

export type SpineRole = 'core' | 'letter' | 'group' | 'entry';

export interface SolvingPlay {
  id: string;
  number: string;
  name: string;
  role: SpineRole;
  badge: string;
  when: string;
  how: string;
  verb: string;
  take: string;
  beats?: readonly string[];
}

type RouteDot = {
  id: 'entry' | 'fork';
  cx: number;
  cy: number;
  fork?: boolean;
};

type RouteSegment = {
  id: 'entry' | 'letter' | 'group';
  d: string;
  arrow: string;
  fork?: boolean;
};

type SpineGeometry = {
  width: number;
  height: number;
  routes: readonly RouteSegment[];
  dots: readonly RouteDot[];
};

type BoxRect = {
  left: number;
  right: number;
  cy: number;
};

const CARD_ROLES: readonly SpineRole[] = ['core', 'letter', 'group', 'entry'];

function layoutBoxIn(stage: HTMLElement, el: HTMLElement): BoxRect {
  let left = 0;
  let top = 0;
  let current: HTMLElement | null = el;
  while (current && current !== stage) {
    left += current.offsetLeft;
    top += current.offsetTop;
    current = current.offsetParent as HTMLElement | null;
  }
  if (current !== stage) {
    const sr = stage.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    return {
      left: r.left - sr.left,
      right: r.right - sr.left,
      cy: (r.top + r.bottom) / 2 - sr.top,
    };
  }
  return {
    left,
    right: left + el.offsetWidth,
    cy: top + el.offsetHeight / 2,
  };
}

function rightArrow(x: number, y: number): string {
  return `M ${x - 5} ${y - 3.8} L ${x} ${y} L ${x - 5} ${y + 3.8}`;
}

function softGutterPath(
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  gutterX: number,
): string {
  const dir = ty >= sy ? 1 : -1;
  const r = Math.min(8, Math.abs(sx - gutterX), Math.abs(tx - gutterX), Math.abs(ty - sy) / 2);
  if (r < 2) {
    return `M ${sx} ${sy} L ${gutterX} ${sy} L ${gutterX} ${ty} L ${tx} ${ty}`;
  }
  return [
    `M ${sx} ${sy}`,
    `L ${gutterX + r} ${sy}`,
    `Q ${gutterX} ${sy}, ${gutterX} ${sy + dir * r}`,
    `L ${gutterX} ${ty - dir * r}`,
    `Q ${gutterX} ${ty}, ${gutterX + r} ${ty}`,
    `L ${tx} ${ty}`,
  ].join(' ');
}

function computeSpineGeometry(
  stage: HTMLElement,
  rects: Record<SpineRole, BoxRect>,
): SpineGeometry | null {
  const width = stage.offsetWidth;
  const height = stage.offsetHeight;
  if (width < 100 || height < 40) return null;

  const { entry, core, letter, group } = rects;
  const routes: RouteSegment[] = [];
  const dots: RouteDot[] = [];

  if (entry.right < core.left - 16) {
    // 桌面宽屏：沿卡片边线起笔、留足水平缓冲段，让末端箭头平顺落到目标边框。
    const cxEnd = core.left - 3;
    const dxIn = cxEnd - entry.right;
    const mxIn = entry.right + dxIn * 0.5;
    routes.push({
      id: 'entry',
      d: `M ${entry.right} ${entry.cy} C ${mxIn} ${entry.cy}, ${mxIn} ${core.cy}, ${cxEnd} ${core.cy}`,
      arrow: rightArrow(cxEnd, core.cy),
    });
    dots.push({ id: 'entry', cx: entry.right, cy: entry.cy });

    const lxEnd = letter.left - 3;
    const gxEnd = group.left - 3;
    const dxOut = lxEnd - core.right;
    const c1x = core.right + dxOut * 0.44;
    const c2x = core.right + dxOut * 0.36;
    routes.push(
      {
        id: 'letter',
        fork: true,
        d: `M ${core.right} ${core.cy} C ${c1x} ${core.cy}, ${c2x} ${letter.cy}, ${lxEnd} ${letter.cy}`,
        arrow: rightArrow(lxEnd, letter.cy),
      },
      {
        id: 'group',
        fork: true,
        d: `M ${core.right} ${core.cy} C ${c1x} ${core.cy}, ${c2x} ${group.cy}, ${gxEnd} ${group.cy}`,
        arrow: rightArrow(gxEnd, group.cy),
      },
    );
    dots.push({ id: 'fork', cx: core.right, cy: core.cy, fork: true });
  } else {
    // 窄屏按阅读顺序纵向排开：外侧轨道圆角回连「探索」，内侧轨道向下分岔出「写信 / 群聊」。
    const trunkInX = 6;
    const trunkOutX = 16;
    const cInY = core.cy - 10;
    const cOutY = core.cy + 10;

    routes.push(
      {
        id: 'entry',
        d: softGutterPath(entry.left, entry.cy, core.left - 3, cInY, trunkInX),
        arrow: rightArrow(core.left - 3, cInY),
      },
      {
        id: 'letter',
        fork: true,
        d: softGutterPath(core.left, cOutY, letter.left - 3, letter.cy, trunkOutX),
        arrow: rightArrow(letter.left - 3, letter.cy),
      },
      {
        id: 'group',
        fork: true,
        d: softGutterPath(core.left, cOutY, group.left - 3, group.cy, trunkOutX),
        arrow: rightArrow(group.left - 3, group.cy),
      },
    );
    dots.push(
      { id: 'entry', cx: entry.left, cy: entry.cy },
      { id: 'fork', cx: core.left, cy: cOutY, fork: true },
    );
  }

  return {
    width: Math.round(width),
    height: Math.round(height),
    routes,
    dots,
  };
}

function PlayCard({
  item,
  onHover,
}: {
  item: SolvingPlay;
  onHover: (role: SpineRole | null) => void;
}) {
  return (
    <a
      href={`#${item.id}`}
      className={styles.play}
      data-spine-role={item.role}
      onMouseEnter={() => onHover(item.role)}
      onMouseLeave={() => onHover(null)}
      onFocus={() => onHover(item.role)}
      onBlur={() => onHover(null)}
    >
      {item.role === 'core' && <span className={styles.coreTape} aria-hidden="true" />}
      <div className={styles.playMeta}>
        <span className={chapter.featureNumber}>{item.number}</span>
        <span className={styles.playBadge} data-role={item.role}>{item.badge}</span>
      </div>
      <h3>{item.name}</h3>
      <p className={styles.playWhen}>{item.when}</p>
      <p className={styles.playHow}>{item.how}</p>
      {item.beats && (
        <ul className={styles.coreBeats} aria-label="探索主流程步骤">
          {item.beats.map((beat) => (
            <li key={beat}>{beat}</li>
          ))}
        </ul>
      )}
      <p className={styles.playTake}><b>{item.verb}</b>{item.take}</p>
    </a>
  );
}

/** 总览路径图谱：把四种玩法按「前置起点 -> 核心主线 -> 顺着人延伸」连成一条可感主线。 */
export default function SolvingMap({ plays }: { plays: readonly SolvingPlay[] }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<SpineRole | null>(null);
  const [geometry, setGeometry] = useState<SpineGeometry | null>(null);

  const measure = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const found = {} as Partial<Record<SpineRole, BoxRect>>;
    for (const role of CARD_ROLES) {
      const node = stage.querySelector<HTMLElement>(`[data-spine-role="${role}"]`);
      if (!node) return;
      found[role] = layoutBoxIn(stage, node);
    }
    const next = computeSpineGeometry(stage, found as Record<SpineRole, BoxRect>);
    if (next) setGeometry(next);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const stage = stageRef.current;
    if (!stage) return;
    const frame = window.requestAnimationFrame(measure);
    window.addEventListener('resize', measure, { passive: true });
    let observer: ResizeObserver | undefined;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(stage);
    }
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [measure]);

  const byRole = Object.fromEntries(plays.map((item) => [item.role, item])) as Record<SpineRole, SolvingPlay>;

  return (
    <div ref={stageRef} className={styles.spineStage}>
      <svg
        className={styles.spineSvg}
        viewBox={geometry ? `0 0 ${geometry.width} ${geometry.height}` : undefined}
        data-focus={focus ?? undefined}
        aria-hidden="true"
      >
        {geometry?.routes.map((route) => (
          <g key={route.id} data-link={route.id} data-fork={route.fork || undefined}>
            <path className={styles.routeBase} d={route.d} />
            <path className={styles.routeActive} d={route.d} />
            <path className={styles.routeArrow} d={route.arrow} />
          </g>
        ))}
        {geometry?.dots.map((dot) => (
          <circle
            key={dot.id}
            className={styles.routeDot}
            data-dot={dot.id}
            data-fork={dot.fork || undefined}
            cx={dot.cx}
            cy={dot.cy}
            r={3.2}
          />
        ))}
      </svg>

      {/* DOM 与窄屏阅读严格按 01 -> 02 -> 03 -> 04 排序；桌面端再通过 Grid 放到左/中/右位置。 */}
      <div className={styles.spineGrid} aria-label="PathLab 的四种玩法与主线关系">
        <div className={styles.spineCoreCol}>
          <p className={styles.routeHintTag} data-hint-role="core">核心主干 · 带着问题进来</p>
          <PlayCard item={byRole.core} onHover={setFocus} />
        </div>

        <div className={styles.spineForkCol}>
          <p className={styles.routeHintTag} data-hint-role="letter">看懂亲历之后，往深处再走一步</p>
          <div className={styles.spineForkList}>
            <PlayCard item={byRole.letter} onHover={setFocus} />
            <PlayCard item={byRole.group} onHover={setFocus} />
          </div>
        </div>

        <div className={styles.spineEntryCol}>
          <p className={styles.routeHintTag} data-hint-role="entry">还没明确问题？从这进主线</p>
          <PlayCard item={byRole.entry} onHover={setFocus} />
        </div>
      </div>
    </div>
  );
}
