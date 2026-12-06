"use client";

import { useRef, useState, type CSSProperties, type PointerEvent } from "react";
import {
  foldCodeGrowthDays,
  growthBarHeight,
  type CodeGrowth,
  type CodeGrowthColumn,
} from "@/lib/code-growth";

const numberFormat = new Intl.NumberFormat("zh-CN");

function shortDate(date: string) {
  return date.slice(5).replace("-", "/");
}

function columnDateLabel(column: CodeGrowthColumn) {
  return column.merged
    ? `${shortDate(column.firstDate)}–${shortDate(column.lastDate)}`
    : shortDate(column.lastDate);
}

export function GrowthPanel({ growth }: { growth: CodeGrowth }) {
  const [hover, setHover] = useState<number>();
  const chartRef = useRef<HTMLDivElement>(null);
  const days = growth.days;

  if (days.length < 2) return null;

  const columns = foldCodeGrowthDays(days);
  if (columns.length < 2) return null;

  const first = days[0];
  const last = days[days.length - 1];
  const hasMerged = columns.some((column) => column.merged);
  const maxAdded = Math.max(...columns.map((column) => column.added), 1);
  const maxDeleted = Math.max(...columns.map((column) => column.deleted), 1);
  const lineMin = Math.min(...columns.map((column) => column.lines));
  const lineMax = Math.max(...columns.map((column) => column.lines));
  const netChanges = columns.slice(1).map((column, index) => ({
    column,
    index: index + 1,
    delta: column.lines - columns[index].lines,
  }));
  const maxRise = netChanges.reduce((best, item) => (item.delta > best.delta ? item : best), netChanges[0]);
  const maxFall = netChanges.reduce((best, item) => (item.delta < best.delta ? item : best), netChanges[0]);
  const annotations = [maxRise.delta > 0 ? maxRise : null, maxFall.delta < 0 ? maxFall : null]
    .filter((item) => item !== null);

  const chartW = 720;
  const chartH = 190;
  const padX = 24;
  const plotTop = 30;
  const plotBottom = 176;
  const zeroY = 122;
  const step = (chartW - padX * 2) / (columns.length - 1);
  const x = (index: number) => padX + index * step;
  const lineY = (lines: number) => lineMax === lineMin
    ? (plotTop + plotBottom) / 2
    : plotBottom - ((lines - lineMin) / (lineMax - lineMin)) * (plotBottom - plotTop);
  const linePoints = columns.map((column, index) => ({ x: x(index), y: lineY(column.lines) }));
  const linePath = `M ${linePoints.map((point) => `${point.x} ${point.y}`).join(" L ")}`;
  const areaPath = `${linePath} L ${linePoints.at(-1)!.x} ${plotBottom} L ${linePoints[0].x} ${plotBottom} Z`;
  // 折线按路径长度匀速绘制，点和批注在线经过时出现。
  let lineLength = 0;
  const distanceAtPoint = linePoints.map((point, index) => {
    const previous = linePoints[index - 1];
    if (previous) lineLength += Math.hypot(point.x - previous.x, point.y - previous.y);
    return lineLength;
  });
  const progressStyle = (index: number) => ({
    "--growth-progress": lineLength > 0 ? distanceAtPoint[index] / lineLength : index / (columns.length - 1),
  }) as CSSProperties;
  const barWidth = Math.max(4, step * 0.5);

  const hoverColumn = hover === undefined ? undefined : columns[hover];
  const hoverLeft = hover === undefined ? 50 : Math.min(88, Math.max(12, (x(hover) / chartW) * 100));

  function handlePointerMove(event: PointerEvent<HTMLDivElement>) {
    if (event.pointerType !== "mouse") return;
    const rect = chartRef.current?.getBoundingClientRect();
    if (!rect) return;
    const ratio = (event.clientX - rect.left) / rect.width;
    const index = Math.round(ratio * (columns.length - 1));
    setHover(Math.max(0, Math.min(columns.length - 1, index)));
  }

  return (
    <article className="about-growth-card paper-card paper-inset" aria-labelledby="about-growth-title">
      <span className="about-tape is-growth" aria-hidden="true" />
      <header className="about-growth-head">
        <div className="about-growth-head-main">
          <span className="about-release-code">
            GROWTH · {shortDate(growth.firstDate)}–{shortDate(growth.lastDate)}
          </span>
          <h3 id="about-growth-title" className="about-growth-title">这页纸的生长</h3>
        </div>
        <div className="about-growth-head-stats">
          <span><i className="is-add" aria-hidden="true" />写入 <b>{numberFormat.format(growth.totals.added)}</b></span>
          <span><i className="is-del" aria-hidden="true" />删除 <b>{numberFormat.format(growth.totals.deleted)}</b></span>
          <span><i className="is-line" aria-hidden="true" />累计 <b>{numberFormat.format(last.lines)}</b></span>
        </div>
        <div className="about-growth-total">
          <strong>
            {numberFormat.format(first.lines)}
            <i>→</i>
            {numberFormat.format(last.lines)}
          </strong>
          <small>
            {days.length} 天 · {numberFormat.format(growth.totals.commits)} 次提交
          </small>
        </div>
      </header>

      <figure className="about-growth-figure">
        <div
          ref={chartRef}
          className="about-growth-chart"
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHover(undefined)}
        >
          <svg
            viewBox={`0 0 ${chartW} ${chartH}`}
            role="img"
            aria-label={`源码行数从 ${numberFormat.format(first.lines)} 行增长到 ${numberFormat.format(last.lines)} 行；柱形为${hasMerged ? "每日或合并区间" : "每日"}写入与删除，折线为累计行数。`}
          >
            <defs>
              <linearGradient
                id="aboutGrowthTotalWash"
                x1="0"
                y1={plotTop}
                x2="0"
                y2={plotBottom}
                gradientUnits="userSpaceOnUse"
              >
                <stop offset="0" stopColor="var(--sage)" stopOpacity=".14" />
                <stop offset="1" stopColor="var(--sage)" stopOpacity="0" />
              </linearGradient>
              <pattern
                id="aboutGrowthHatch"
                width="5"
                height="5"
                patternTransform="rotate(45)"
                patternUnits="userSpaceOnUse"
              >
                <rect width="5" height="5" fill="var(--accent)" opacity=".12" />
                <line x1="0" y1="0" x2="0" y2="5" stroke="var(--accent)" strokeWidth="1" opacity=".55" />
              </pattern>
            </defs>

            <line
              className="about-growth-zero"
              x1={padX}
              x2={chartW - padX}
              y1={zeroY}
              y2={zeroY}
            />

            <path className="about-growth-total-area" d={areaPath} />

            {columns.map((column, index) => {
              const addedHeight = growthBarHeight(column.added, maxAdded, zeroY - plotTop - 8);
              const deletedHeight = growthBarHeight(column.deleted, maxDeleted, plotBottom - zeroY - 8);
              return (
                <g key={`${column.firstDate}:${column.lastDate}`}>
                  <rect
                    className={`about-growth-add${column.added > 0 && column.added === maxAdded ? " is-peak" : ""}${column.merged ? " is-merged" : ""}`}
                    x={x(index) - barWidth / 2}
                    y={zeroY - addedHeight}
                    width={barWidth}
                    height={addedHeight}
                    rx={1.5}
                    style={{ "--bar-index": index } as CSSProperties}
                  />
                  <rect
                    className={`about-growth-del${column.deleted > 0 && column.deleted === maxDeleted ? " is-peak" : ""}${column.merged ? " is-merged" : ""}`}
                    x={x(index) - barWidth / 2}
                    y={zeroY}
                    width={barWidth}
                    height={deletedHeight}
                    rx={1.5}
                    style={{ "--bar-index": index } as CSSProperties}
                  />
                </g>
              );
            })}

            {annotations.map(({ index }) => (
              <line
                key={index}
                className="about-growth-annotation-line"
                x1={linePoints[index].x}
                x2={linePoints[index].x}
                y1={plotTop}
                y2={linePoints[index].y}
                style={progressStyle(index)}
              />
            ))}

            <path className="about-growth-total-halo" d={linePath} pathLength={1} />
            <path className="about-growth-total-line" d={linePath} pathLength={1} />

            {columns.map((column, index) => {
              const isLast = index === columns.length - 1;
              return (
                <circle
                  key={`${column.firstDate}:${column.lastDate}`}
                  className={`about-growth-total-dot${isLast ? " is-last" : ""}${column.merged && !isLast ? " is-merged" : ""}`}
                  cx={linePoints[index].x}
                  cy={linePoints[index].y}
                  r={isLast ? 3.6 : 2.4}
                  style={progressStyle(index)}
                />
              );
            })}

            {annotations.map(({ index }) => (
              <circle
                key={index}
                className="about-growth-annotation-dot"
                cx={linePoints[index].x}
                cy={linePoints[index].y}
                r={3.4}
                style={progressStyle(index)}
              />
            ))}

            {hover !== undefined ? (
              <g>
                <line
                  className="about-growth-guide"
                  x1={x(hover)}
                  x2={x(hover)}
                  y1={plotTop}
                  y2={plotBottom}
                />
                <circle
                  className="about-growth-hover"
                  cx={x(hover)}
                  cy={lineY(columns[hover].lines)}
                  r={4}
                />
              </g>
            ) : null}
          </svg>

          {annotations.map(({ column, index, delta }) => (
            <span
              key={index}
              className={`about-growth-annotation ${delta > 0 ? "is-up" : "is-down"}`}
              style={{ ...progressStyle(index), left: `${(linePoints[index].x / chartW) * 100}%` }}
              aria-hidden="true"
            >
              <em>{columnDateLabel(column)}</em>
              <b>{delta > 0 ? "+" : "−"}{numberFormat.format(Math.abs(delta))}</b>
            </span>
          ))}

          {hoverColumn ? (
            <div
              className="about-growth-tooltip"
              style={{ left: `clamp(84px, ${hoverLeft}%, calc(100% - 84px))` }}
              aria-hidden="true"
            >
              <span>
                {columnDateLabel(hoverColumn)}
                {hoverColumn.merged ? ` · ${hoverColumn.spanDays} 天` : ""}
              </span>
              <strong className="about-growth-tooltip-delta">
                <i data-tone="add">+{numberFormat.format(hoverColumn.added)}</i>
                <i data-tone="del">−{numberFormat.format(hoverColumn.deleted)}</i>
              </strong>
              <span>
                累计 {numberFormat.format(hoverColumn.lines)} 行 ·{" "}
                {hoverColumn.merged
                  ? hoverColumn.commits > 0
                    ? `${hoverColumn.activeDays} 天 ${numberFormat.format(hoverColumn.commits)} 次提交`
                    : "无提交"
                  : `${numberFormat.format(hoverColumn.commits)} 次提交`}
              </span>
            </div>
          ) : null}
        </div>

        <div className="about-growth-axis" aria-hidden="true">
          <span>{shortDate(first.date)}</span>
          <span>{shortDate(columns[Math.floor(columns.length / 2)].lastDate)}</span>
          <span>{shortDate(last.date)}</span>
        </div>
      </figure>
    </article>
  );
}
