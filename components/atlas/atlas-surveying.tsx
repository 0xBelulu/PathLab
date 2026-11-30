import type { CSSProperties } from "react";
import { Icon } from "@/components/ui/icons";

const surveyRoute = "M-30 398C88 372 150 306 268 310S406 352 470 274S596 148 706 186S782 214 830 196";
const surveyPins = [[268, 310], [470, 274], [706, 186]] as const;

export function AtlasSurveying() {
  return <div className="atlas-survey" role="status">
    <svg className="atlas-survey-map" viewBox="0 0 800 480" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <path className="atlas-survey-route is-base" vectorEffect="non-scaling-stroke" d={surveyRoute} />
      <path className="atlas-survey-route is-drawing" pathLength={1} vectorEffect="non-scaling-stroke" d={surveyRoute} />
      {surveyPins.map(([x, y], index) => <g key={x} className="atlas-survey-pin"
        style={{ "--pin-delay": `${index * .7}s` } as CSSProperties}>
        <circle className="atlas-survey-ping" cx={x} cy={y} r="8" />
        <circle className="atlas-survey-dot" cx={x} cy={y} r="3" />
      </g>)}
    </svg>
    <div className="atlas-survey-legend">
      <span className="atlas-survey-kicker" aria-hidden="true">SURVEYING · 测绘中</span>
      <p>正在读取探索地图…</p>
      <span className="atlas-survey-bar" aria-hidden="true"><i /></span>
    </div>
    <span className="atlas-survey-compass" aria-hidden="true"><Icon name="compass" size={42} /></span>
  </div>;
}
