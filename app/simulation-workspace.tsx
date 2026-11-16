"use client";

import type { SimulationChoice, SimulationExperience, SimulationNode, SimulationTrace, SimulationView } from "@/lib/simulation";
import { Icon } from "./icons";

type Selection = { nodeId: string; experienceId: string };
type Actions = {
  selected?: string;
  errors: ReadonlyMap<string, string>;
  pending: ReadonlySet<string>;
  enabled: boolean;
  onFocus: (nodeId: string) => void;
  onExpand: (nodeId: string, choice: SimulationChoice) => void;
  onSearch: (nodeId: string) => void;
  onExperience: (selection: Selection) => void;
};

function ChoiceButton({ nodeId, choice, pending, expanded, enabled, onFocus, onExpand }: {
  nodeId: string; choice: SimulationChoice; pending: boolean; expanded: boolean; enabled: boolean;
  onFocus: Actions["onFocus"]; onExpand: Actions["onExpand"];
}) {
  return (
    <button type="button" className="path-choice" disabled={pending || (!expanded && !enabled)}
      aria-label={choice.label + " · " + choice.preview} aria-expanded={expanded}
      aria-describedby={expanded ? undefined : `preview-${choice.id}`}
      onClick={() => expanded ? onFocus(choice.id) : onExpand(nodeId, choice)}>
      <span className="path-dot" aria-hidden="true" />
      <span className="path-choice-label">{choice.label}</span>
      {!expanded && <span className="path-preview" id={`preview-${choice.id}`}>{choice.preview}</span>}
    </button>
  );
}

function WaitCard({ choice, error, enabled, onRetry }: {
  choice: SimulationChoice; error?: string; enabled: boolean; onRetry: () => void;
}) {
  return <div className="path-wait">
    <strong>{choice.label}</strong>
    {error ? <>
      <p role="alert">{error}</p>
      <button type="button" className="path-link" disabled={!enabled} onClick={onRetry}>重试这一幕</button>
    </> : <p role="status">正在推演下一幕…</p>}
  </div>;
}

function Scene({ node, nodes, actions, depth, profile }: {
  node: SimulationNode; nodes: ReadonlyMap<string, SimulationNode>; actions: Actions; depth: number; profile?: string;
}) {
  const descendants = node.choices.filter(({ id }) => nodes.has(id) || actions.pending.has(id) || actions.errors.has(id));
  return (
    <article className={`path-node ${actions.selected === node.id ? "path-selected" : ""}`} id={`scene-${node.id}`}>
      <div className="path-scene-group">
        <div className="path-scene">
          <span className="path-scene-index" aria-hidden="true">{String(depth + 1).padStart(2, "0")}</span>
          <p className="path-action">{depth === 0 ? "开场情景" : "沿这条路往下"}</p>
          <h2><button type="button" onClick={() => actions.onFocus(node.id)}>{node.title}</button></h2>
          <p className="path-story">{node.scene}</p>
          {node.search === "searching" && <p className="path-source-status" role="status">
            <span className="path-status-dot" aria-hidden="true" />正在找相似经历…
          </p>}
          {node.search === "error" && <div className="path-source-status is-error">
            <span role="status">{node.searchError}</span>
            <button className="path-link" type="button" onClick={() => actions.onSearch(node.id)}>重试知乎搜索</button>
          </div>}
          {node.search === "ready" && !node.experiences.length && <p className="path-source-status">这一步暂时没有找到相关经历。</p>}
          {node.experiences.length > 0 && <details className="path-matches">
            <summary>相似经历 · {node.experiences.length}</summary>
            <ul>{node.experiences.map((experience) => <li key={experience.id}>
              <button className="path-link" type="button" onClick={() => actions.onExperience({ nodeId: node.id, experienceId: experience.id })}>
                {experience.title}
              </button>
              <span className="path-match-credit">{experience.author || "知乎"}{" · "}
                <a href={experience.url} target="_blank" rel="noreferrer">原文 ↗</a>
              </span>
            </li>)}</ul>
          </details>}
        </div>
        {depth === 0 && <aside className="path-profile" aria-label="用户画像">
          <h2><Icon name="user" size={13} /> 用户画像</h2>
          <p className="path-story">{profile || "暂无已确认的画像信息。"}</p>
        </aside>}
      </div>
      <ul className={depth === 0 ? "path-choices" : "path-choices is-stacked"} aria-label="接下来的三个选择">
        {node.choices.map((choice) => <li key={choice.id}>
          <ChoiceButton nodeId={node.id} choice={choice} expanded={nodes.has(choice.id)}
            pending={actions.pending.has(choice.id) && !nodes.has(choice.id)} enabled={actions.enabled}
            onFocus={actions.onFocus} onExpand={actions.onExpand} />
        </li>)}
      </ul>
      {descendants.length > 0 && <div className={depth === 0 ? "path-branches path-first" : "path-branches"}>
        {descendants.map((choice) => {
          const child = nodes.get(choice.id);
          const choiceIndex = node.choices.findIndex(({ id }) => id === choice.id);
          return <div className="path-branch-slot" key={choice.id}
            style={depth === 0 ? { gridColumn: choiceIndex + 1 } : undefined}>
            {child ? <Scene node={child} nodes={nodes} actions={actions}
              depth={depth + 1} /> : <WaitCard choice={choice}
              error={actions.errors.get(choice.id)} enabled={actions.enabled}
              onRetry={() => actions.onExpand(node.id, choice)} />}
          </div>;
        })}
      </div>}
    </article>
  );
}

export function SimulationCanvas({ simulation, waiting, ...actions }: Actions & {
  simulation: SimulationView;
  waiting: boolean;
}) {
  const nodes = new Map(simulation.nodes.map((node) => [node.id, node]));
  const root = nodes.get("root");
  return <section className="path-canvas" aria-label="路径画布">
    <header className="path-canvas-heading">
      <div>
        <p className="path-kicker">Life simulation</p>
        <h1>人生预演</h1>
      </div>
      {root && <p>悬停或聚焦圆点，可以先看看下一步。</p>}
    </header>
    {root
      ? <Scene node={root} nodes={nodes} actions={actions} depth={0} profile={simulation.profile} />
      : <div className="path-opening">
        <svg className="path-opening-mark" viewBox="0 0 120 84" aria-hidden="true">
          <path d="M60 82V56" pathLength={1} />
          <path d="M60 56C60 42 28 46 28 26V14" pathLength={1} />
          <path className="mark-accent" d="M60 56V12" pathLength={1} />
          <path d="M60 56C60 42 92 46 92 26V18" pathLength={1} />
          <circle cx="60" cy="10" r="3.2" />
          <circle cx="28" cy="12" r="2" />
          <circle cx="92" cy="16" r="2" />
        </svg>
        <h1>先走一段，再做决定。</h1>
        <p>{waiting ? "回答主对话里的问题，再一起确定画像和开场。" : "你的开场情景和画像会出现在这里。"}</p>
      </div>}
  </section>;
}

export function ExperiencePanel({ experience, pending, error, onRetry }: {
  experience: SimulationExperience; pending: boolean; error?: string; onRetry: () => void;
}) {
  return <div className="path-experience">
    <p className="path-experience-kicker">A similar experience</p>
    <p className="path-experience-credit">{experience.author ? `知乎 · ${experience.author}` : "知乎相似经历"}</p>
    <h2>{experience.title}</h2>
    <a href={experience.url} target="_blank" rel="noreferrer">看原文 <Icon name="external" size={12} /></a>
    {experience.comparison ? <dl>
      <dt>可参考</dt><dd>{experience.comparison.transferable}</dd>
      <dt>不可照搬</dt><dd>{experience.comparison.limit}</dd>
    </dl> : pending ? <p role="status">正在比较这段经历和你的处境…</p> : <div>
      {error && <p role="alert" className="call-error">{error}</p>}
      <button type="button" className="secondary" onClick={onRetry}>{error ? "重试对比" : "按当前情况对比"}</button>
    </div>}
    <details className="path-excerpt">
      <summary>查看知乎摘录</summary>
      <p>{experience.excerpt}</p>
    </details>
  </div>;
}

const traceLabels = { branch: "分支 Agent", compare: "对比 Agent", search: "知乎搜索" };

export function SimulationTraces({ traces }: { traces: SimulationTrace[] }) {
  if (!traces.length) return null;
  return <section className="path-traces" aria-label="分支、对比和搜索调用">
    <h3>分支与经历</h3>
    {[...traces].reverse().map((trace) => <details className="trace-call" key={trace.id}>
      <summary>
        <span className="path-trace-icon"><Icon name={trace.role === "search" ? "search" : trace.role === "branch" ? "branch" : "thinking"} size={13} /></span>
        <span className="trace-name"><strong>{traceLabels[trace.role]}</strong><span>{trace.label}</span></span>
        <span className="path-trace-time">{trace.durationMs === undefined ? "处理中" : `${trace.durationMs} ms`}</span>
      </summary>
      <div className="trace-body">
        {trace.model && <p>{trace.model}</p>}
        {trace.cache && <p>缓存命中 {trace.cache.hit ?? "—"} · 未命中 {trace.cache.miss ?? "—"}</p>}
        {trace.error && <p className="call-error"><code>{trace.error.code}</code> {trace.error.message}</p>}
      </div>
    </details>)}
  </section>;
}
