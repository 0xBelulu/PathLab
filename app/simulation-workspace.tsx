"use client";

import type { CSSProperties } from "react";
import type { SimulationChoice, SimulationExperience, SimulationNode, SimulationView } from "@/lib/simulation";
import { safeLink } from "./research-workspace";
import { Icon } from "./icons";

type Selection = { nodeId: string; experienceId: string };
type Actions = {
  errors: ReadonlyMap<string, string>;
  pending: ReadonlySet<string>;
  enabled: boolean;
  onExpand: (nodeId: string, choice: SimulationChoice) => void;
  onSearch: (nodeId: string) => void;
  onExperience: (selection: Selection) => void;
};

function ChoiceButton({ nodeId, choice, pending, expanded, enabled, onExpand }: {
  nodeId: string; choice: SimulationChoice; pending: boolean; expanded: boolean; enabled: boolean;
  onExpand: Actions["onExpand"];
}) {
  function choose() {
    if (expanded) {
      const heading = document.getElementById(`scene-${choice.id}`);
      heading?.focus({ preventScroll: true });
      heading?.scrollIntoView({ block: "nearest" });
    } else {
      onExpand(nodeId, choice);
    }
  }

  return (
    <button type="button" className="path-choice" disabled={pending || (!expanded && !enabled)}
      aria-label={expanded ? `${choice.label} · 查看这一幕` : choice.label} data-expanded={expanded}
      aria-describedby={!expanded && choice.preview ? `preview-${choice.id}` : undefined}
      onClick={choose}>
      <span className="path-dot" aria-hidden="true" />
      <span className="path-choice-label">{choice.label}</span>
      {!expanded && choice.preview && <span className="path-preview" id={`preview-${choice.id}`}>{choice.preview}</span>}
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
  const spread = depth === 0 && node.choices.length <= 3;
  return (
    <article className="path-node" style={{ "--path-choice-count": node.choices.length } as CSSProperties}>
      <div className="path-scene-group">
        <div className="path-scene">
          {depth === 0 && <p className="path-action">开场情景</p>}
          <h2 id={`scene-${node.id}`} tabIndex={-1}>{node.title}</h2>
          <p className="path-story">{node.scene}</p>
          {Boolean(node.warnings?.length) && <p className="path-source-status">{node.warnings?.join(" ")}</p>}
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
            <ul>{node.experiences.map((experience) => {
              const href = safeLink(experience.url);
              return <li key={experience.id}>
                <button className="path-link" type="button" onClick={() => actions.onExperience({ nodeId: node.id, experienceId: experience.id })}>
                  {experience.title}
                </button>
                <span className="path-match-credit">{experience.author || "知乎"}{" · "}
                  {href ? <a href={href} target="_blank" rel="noreferrer">原文 ↗</a> : <span>原文链接不可用</span>}
                </span>
              </li>;
            })}</ul>
          </details>}
        </div>
        {depth === 0 && <aside className="path-profile" aria-label="用户画像">
          <h2><Icon name="user" size={13} /> 用户画像</h2>
          <p className="path-story">{profile || "暂无已确认的画像信息。"}</p>
        </aside>}
      </div>
      <ul className={spread ? "path-choices" : "path-choices is-stacked"} aria-label="接下来的选择">
        {node.choices.map((choice) => <li key={choice.id}>
          <ChoiceButton nodeId={node.id} choice={choice} expanded={nodes.has(choice.id)}
            pending={actions.pending.has(choice.id) && !nodes.has(choice.id)} enabled={actions.enabled}
            onExpand={actions.onExpand} />
        </li>)}
      </ul>
      {descendants.length > 0 && <div className={spread ? "path-branches path-first" : "path-branches"}>
        {descendants.map((choice) => {
          const child = nodes.get(choice.id);
          const choiceIndex = node.choices.findIndex(({ id }) => id === choice.id);
          return <div className="path-branch-slot" key={choice.id}
            style={spread ? { "--path-choice-column": choiceIndex + 1 } as CSSProperties : undefined}>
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
  const sourceHref = safeLink(experience.url);
  return <div className="path-experience">
    <p className="path-experience-kicker">一段相似经历</p>
    <p className="path-experience-credit">{experience.author ? `知乎 · ${experience.author}` : "知乎相似经历"}</p>
    <h2>{experience.title}</h2>
    {sourceHref ? <a href={sourceHref} target="_blank" rel="noreferrer">看原文 <Icon name="external" size={12} /></a>
      : <span>原文链接不可用</span>}
    {experience.comparison && <dl>
      <dt>可参考</dt><dd>{experience.comparison.transferable || "这部分对比尚未生成。"}</dd>
      <dt>不可照搬</dt><dd>{experience.comparison.limit || "这部分对比尚未生成。"}</dd>
    </dl>}
    {(!experience.comparison || experience.comparison.incomplete) && (pending ? <p role="status">正在比较这段经历和你的处境…</p> : <div>
      {error && <p role="alert" className="call-error">{error}</p>}
      <button type="button" className="secondary" onClick={onRetry}>{error ? "重试对比" : experience.comparison?.incomplete ? "补全对比" : "按当前情况对比"}</button>
    </div>)}
    <details className="path-excerpt">
      <summary>查看知乎摘录</summary>
      <p>{experience.excerpt}</p>
    </details>
  </div>;
}
