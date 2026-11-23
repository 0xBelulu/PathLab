import type { CSSProperties, Ref } from "react";
import type { ConversationSummary } from "@/lib/probe-events";
import { Icon } from "./icons";

const topics = [
  "人一定要找到自己热爱的事情吗？",
  "为什么我们总觉得错过了另一种人生？",
  "如果不再追求更成功，怎样才算过得好？",
  "人为什么怀念那些从未经历过的生活？",
  "普通的生活，需要一个宏大的目标吗？",
];

const positions = [
  { x: 38, y: 37, narrowX: 29, narrowY: 76 },
  { x: 85, y: 20, narrowX: 73, narrowY: 148 },
  { x: 14, y: 74, narrowX: 24, narrowY: 220 },
  { x: 63, y: 67, narrowX: 70, narrowY: 292 },
  { x: 14, y: 22, narrowX: 29, narrowY: 364 },
  { x: 63, y: 24, narrowX: 74, narrowY: 436 },
  { x: 38, y: 84, narrowX: 23, narrowY: 508 },
  { x: 85, y: 59, narrowX: 68, narrowY: 580 },
];

type Place = ConversationSummary & { atlas: NonNullable<ConversationSummary["atlas"]> };

export function ExplorationAtlas({ items, headingRef, loading, opening, error, offline, onOpen, onTopic, onClose }: {
  items: ConversationSummary[];
  headingRef: Ref<HTMLHeadingElement>;
  loading: boolean;
  opening: boolean;
  error: string;
  offline: boolean;
  onOpen: (id: string) => void;
  onTopic: (question: string) => void;
  onClose: () => void;
}) {
  const places = items.filter((item): item is Place => item.atlas !== undefined)
    .sort((a, b) => a.atlas.slot - b.atlas.slot);
  const lastSlot = places.at(-1)?.atlas.slot ?? -1;
  const regions: Place[][] = Array.from({ length: Math.floor(lastSlot / positions.length) + 1 }, () => []);
  for (const place of places) regions[Math.floor(place.atlas.slot / positions.length)].push(place);
  const hasPlaces = places.length > 0;

  return <main className="exploration-atlas" id="exploration-atlas" aria-labelledby="atlas-title">
    <div className="atlas-content">
      <header className="atlas-heading">
        <h1 id="atlas-title" ref={headingRef} tabIndex={-1}>我的探索地图</h1>
        <button className="toolbar-button atlas-return" type="button" onClick={onClose}>
          <Icon name="arrow" />返回工作台
        </button>
      </header>
      {error && <p className="atlas-notice error" role="alert">{error}</p>}
      {loading && !hasPlaces && <p className="atlas-notice" role="status">正在读取探索地图…</p>}
      {opening && <p className="atlas-notice" role="status">正在打开画布…</p>}
      {offline && !loading && items.some(({ atlas }) => !atlas) &&
        <p className="atlas-notice" role="status">部分记录将在联网同步后显示在地图上。已缓存的画布仍可从「探索记录」打开。</p>}
      {hasPlaces && <section className="atlas-map" aria-label="已走过的地方" aria-busy={opening}>
        {regions.map((region, index) => {
          const lastRegionPosition = positions[(region.at(-1)?.atlas.slot ?? 0) % positions.length];
          const narrowHeight = index === regions.length - 1 ? Math.max(220, lastRegionPosition.narrowY + 82) : 662;
          return <div className="atlas-region atlas-terrain" key={index}
            style={{ "--atlas-narrow-height": `${narrowHeight}px` } as CSSProperties}>
            {index === 0 && <span className="atlas-compass" aria-hidden="true"><Icon name="compass" size={46} /></span>}
            {region.map(({ id, atlas: { slot, question }, status }) => {
              const { x, y, narrowX, narrowY } = positions[slot % positions.length];
              const position = {
                "--atlas-x": `${x}%`, "--atlas-y": `${y}%`,
                "--atlas-narrow-x": `${narrowX}%`, "--atlas-narrow-y": `${narrowY}px`,
              } as CSSProperties;
              return <div key={id} className="atlas-place" style={position} data-tone={slot % 5}>
                <button type="button" className="atlas-place-label" disabled={opening} title={question} onClick={() => onOpen(id)}>
                  <span className="atlas-marker" aria-hidden="true" />
                  <span className="atlas-place-question">{question}</span>
                  {status === "running" && <span className="atlas-place-status">探索中</span>}
                </button>
              </div>;
            })}
          </div>;
        })}
      </section>}
      <section className={hasPlaces ? "atlas-topics" : "atlas-topics atlas-topics-featured atlas-terrain"}
        aria-labelledby="atlas-topics-title">
        <div className="atlas-topics-heading">
          <h2 id="atlas-topics-title">尚未探索的地方</h2>
          {!hasPlaces && <p>从一个想多看一会儿的问题出发。</p>}
        </div>
        <ul className="atlas-topic-list">
          {topics.map((question) => <li key={question}>
            <button type="button" disabled={opening} onClick={() => onTopic(question)}>
              <span>{question}</span><Icon name="arrow" />
            </button>
          </li>)}
        </ul>
      </section>
    </div>
  </main>;
}
