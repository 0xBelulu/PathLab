"use client";

import { useId, useState } from "react";
import { thoughtNoteLimit, thoughtSelection, type CanvasThought, type ThoughtBranch } from "@/lib/canvas-interactions";
import type { CanvasInteractionProps } from "@/components/canvas/canvas-interactions";
import { Reveal } from "@/components/ui/disclosure";
import { Icon } from "@/components/ui/icons";

type BranchState = { selected: ReadonlySet<string>; locked: boolean; disabled: boolean; toggle: (id: string) => void };

function ThoughtBranchList({ branches, root = false, ...state }: BranchState & { branches: ThoughtBranch[]; root?: boolean }) {
  const visible = branches.map((branch, index) => ({ branch, alternate: root && index === 1 }))
    .filter(({ branch }) => !state.locked || state.selected.has(branch.id));
  if (!visible.length) return null;
  return <ul className={root ? "thought-branches" : "thought-branches thought-branches-nested"} role="list">
    {visible.map(({ branch, alternate }) => <ThoughtBranchItem key={branch.id} branch={branch} root={root} alternate={alternate} {...state} />)}
  </ul>;
}

function ThoughtBranchItem({ branch, root, alternate, ...state }: BranchState & { branch: ThoughtBranch; root: boolean; alternate: boolean }) {
  const panel = useId();
  const { id, label, question, children } = branch;
  const checked = state.selected.has(id);
  const childBranches = children?.length ? children : undefined;
  const hasFollowup = Boolean(question || childBranches);
  const inline = !root && hasFollowup;
  const mark = inline
    ? <Icon name={state.locked ? "check" : "chevron"} size={13} className="thought-branch-chevron" />
    : <span className="thought-choice-mark" aria-hidden="true">{checked && <Icon name="check" size={12} />}</span>;
  const choice = <><span className="thought-choice-label">{label}</span>{mark}</>;
  const followup = <div className="thought-followup">
    {question && <p className="thought-branch-question">{question}</p>}
    {childBranches && <ThoughtBranchList branches={childBranches} {...state} />}
  </div>;
  return <li className="thought-branch" data-inline={inline} data-checked={checked} data-alternate={alternate || undefined}>
    {state.locked ? <span className="thought-choice">{choice}</span>
      : <button className="thought-choice" type="button" aria-pressed={checked} disabled={state.disabled}
        aria-expanded={hasFollowup ? checked : undefined} aria-controls={hasFollowup ? panel : undefined}
        onClick={() => state.toggle(id)}>{choice}</button>}
    {hasFollowup && (state.locked
      ? (!childBranches || childBranches.some((child) => state.selected.has(child.id))) && followup
      : <Reveal id={panel} className="thought-branch-reveal" open={checked}>{followup}</Reveal>)}
  </li>;
}

export function CanvasThoughtCard({ thought, disabled, readOnly, submitting, error, onSubmit }: CanvasInteractionProps & { thought: CanvasThought }) {
  const heading = useId();
  const [choices, setChoices] = useState<ReadonlySet<string>>(() => new Set());
  const [note, setNote] = useState("");
  const { id, version, title, intro, branches, response } = thought;
  const selected = response ? new Set(response.choices) : choices;
  const locked = response !== undefined;
  const selection = thoughtSelection(branches, selected);
  const unavailable = disabled || submitting;

  function toggle(branchId: string) {
    setChoices((previous) => {
      const next = new Set(previous);
      if (next.has(branchId)) next.delete(branchId);
      else next.add(branchId);
      return next;
    });
  }

  return <section className="canvas-exhibit canvas-thought" aria-labelledby={heading} data-submitted={locked}>
    <div className="thought-layout">
      <header className="thought-heading">
        <div className="thought-folio">
          <span className="thought-masthead">想和你分享一个念头</span>
          <div className="thought-illustration" aria-hidden="true">
            <span className="thought-planet" />
            <span className="thought-orbit" />
            <span className="thought-orbit" />
            <span className="thought-satellite" />
          </div>
        </div>
        <h2 id={heading}>{title}</h2>
        <p className="thought-intro">{intro}</p>
      </header>
      <div className="thought-body">
        {branches.length > 0 && (!locked || selection.paths.length > 0) && <div className="thought-map">
          <p className="thought-map-caption">{locked ? readOnly ? "已提交的路径" : "你提交的路径" : "可以沿多个方向继续"}</p>
          <ThoughtBranchList branches={branches} root selected={selected} locked={locked} disabled={!readOnly && unavailable} toggle={toggle} />
        </div>}
        {response ? <footer className="thought-receipt">
          <p className="thought-receipt-status"><Icon name="check" size={14} />已提交 · 本轮探索的前提</p>
          {response.note && <p className="thought-note">{response.note}</p>}
          {!readOnly && <p className="thought-map-caption">想法有变化，可以在侧栏补充。</p>}
        </footer> : !readOnly && <form className="thought-form" onSubmit={(event) => {
          event.preventDefault();
          const text = note.trim();
          if (unavailable || (!selection.choices.length && !text)) return;
          onSubmit({ type: "respond_thought", id, version, choices: selection.choices, ...(text && { note: text }) });
        }}>
          <label>
            <span className="thought-map-caption">你的想法（选填）</span>
            <textarea rows={2} maxLength={thoughtNoteLimit} placeholder="也可以从自己的角度说起"
              value={note} disabled={unavailable} onChange={(event) => setNote(event.currentTarget.value)} />
          </label>
          {error && <p className="call-error" role="alert">{error}</p>}
          <div className="thought-actions">
            <span className="thought-map-caption" role="status">{selection.paths.length > 0 ? "已选 " + selection.paths.length + " 条路径" : ""}</span>
            <button type="submit" disabled={unavailable || (!selection.choices.length && !note.trim())}>
              {submitting ? "正在提交…" : "提交想法"} <Icon name="arrow" size={14} />
            </button>
          </div>
        </form>}
      </div>
    </div>
  </section>;
}
