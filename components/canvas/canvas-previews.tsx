"use client";

import { useEffect, useState } from "react";
import type { CanvasDraft } from "@/lib/client/call-utils";
import { Icon, type IconName } from "@/components/ui/icons";

const canvasPreviews = [
  { icon: "branch", title: "一个念头", description: "挑个角度，聊聊你怎么看。" },
  { icon: "user", title: "别人的经历", description: "看看别人是怎么走过来的。" },
  { icon: "spark", title: "小实验", description: "调一调条件，看看会怎么变。" },
  { icon: "question", title: "一个问题", description: "补一句会影响走向的细节。" },
  { icon: "arrow", title: "继续探索", description: "顺着你在意的地方再走一步。" },
] satisfies { icon: IconName; title: string; description: string }[];
const previewSlots = [0, 1, 2];

function CanvasPreview({ preview, active }: { preview: typeof canvasPreviews[number]; active?: boolean }) {
  return <div className="canvas-preview" data-active={active || undefined}>
    <span className="canvas-preview-icon"><Icon name={preview.icon} size={19} /></span>
    <div className="canvas-preview-copy"><h2>{preview.title}</h2><p>{preview.description}</p></div>
  </div>;
}

export function CanvasWaitHead({ activity, count }: { activity: string; count?: number }) {
  return <div className="canvas-wait-head">
    <span className="canvas-wait-signal" aria-hidden="true" />
    <p className="canvas-wait-status" role="status">{activity}
      <span className="canvas-wait-dots" aria-hidden="true"><i /><i /><i /></span>
    </p>
    {count !== undefined && <span className="canvas-live-count" key={count}>已放好 {count} 张</span>}
  </div>;
}

export function CanvasDraftCard({ kind }: { kind: CanvasDraft["kind"] }) {
  if (kind === "question") {
    return <section className="canvas-exhibit canvas-question canvas-draft-card" data-kind="question" aria-hidden="true">
      <span className="canvas-exhibit-caption"><Icon name="question" size={14} />留给你的问题</span>
      <div className="canvas-question-body">
        <span className="canvas-draft-title" />
        <span className="canvas-draft-lines" aria-hidden="true"><i /><i /><i /></span>
      </div>
    </section>;
  }
  if (kind === "thought") {
    return <section className="canvas-exhibit canvas-thought canvas-draft-card" data-kind="thought" aria-hidden="true">
      <div className="thought-layout">
        <header className="thought-heading">
          <div className="thought-folio">
            <span className="thought-masthead">想和你分享一个念头</span>
            <div className="thought-illustration" aria-hidden="true">
              <span className="thought-planet" /><span className="thought-orbit" /><span className="thought-orbit" />
              <span className="thought-satellite" />
            </div>
          </div>
          <span className="canvas-draft-title" />
          <span className="canvas-draft-lines" aria-hidden="true"><i /><i /><i /></span>
        </header>
        <div className="thought-body">
          <div className="thought-map">
            <p className="thought-map-caption">可以沿多个方向继续</p>
            <span className="canvas-draft-lines" aria-hidden="true"><i /><i /></span>
          </div>
        </div>
      </div>
    </section>;
  }
  if (kind === "experiment") {
    return <section className="canvas-exhibit canvas-experiment canvas-draft-card" data-kind="experiment" aria-hidden="true">
      <header>
        <span className="canvas-exhibit-caption">小实验</span>
        <span className="canvas-draft-title" />
      </header>
      <div className="canvas-experiment-body">
        <dl className="canvas-experiment-results">
          {[0, 1].map((row) => <div key={row}>
            <dt><span className="canvas-draft-line short" /></dt>
            <dd><span className="canvas-draft-line" /></dd>
          </div>)}
        </dl>
        <div className="canvas-experiment-inputs">
          <span className="canvas-draft-line" /><span className="canvas-draft-line short" />
        </div>
      </div>
    </section>;
  }
  if (kind === "note") {
    return <section className="canvas-exhibit canvas-note canvas-draft-card paper-inset" data-kind="note" aria-hidden="true">
      <span className="canvas-exhibit-caption">一份参考</span>
      <span className="canvas-draft-title" />
      <span className="canvas-draft-lines"><i /><i /><i /></span>
    </section>;
  }
  return <section className="canvas-exhibit canvas-continuation canvas-draft-card" data-kind="continuation" aria-hidden="true">
    <span className="canvas-exhibit-caption"><Icon name="arrow" size={14} />继续探索</span>
    <span className="canvas-draft-title" />
    <span className="canvas-draft-lines" aria-hidden="true"><i /><i /></span>
  </section>;
}

export function CanvasPreviews({ paused, frozen }: {
  paused?: boolean; frozen?: boolean;
}) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    if (paused || frozen) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number | undefined;
    function syncTimer() {
      window.clearInterval(timer);
      if (!motion.matches) timer = window.setInterval(() => {
        setStep((current) => (current + 1) % (canvasPreviews.length * previewSlots.length));
      }, 3000);
    }
    syncTimer();
    motion.addEventListener("change", syncTimer);
    return () => {
      motion.removeEventListener("change", syncTimer);
      window.clearInterval(timer);
    };
  }, [paused, frozen]);

  return <>
    <ul className="postcard-grid canvas-preview-carousel" aria-hidden="true">
      {previewSlots.map((slot) => {
        // Keep the latest three previews in place and replace the oldest slot on each tick.
        const offset = (slot + previewSlots.length - step % previewSlots.length) % previewSlots.length;
        const current = (step + offset) % canvasPreviews.length;
        return <li className="canvas-preview-card" key={slot}>
          {canvasPreviews.map((preview, index) => <CanvasPreview key={preview.title} preview={preview} active={index === current} />)}
          <span className="canvas-preview-ghost" aria-hidden="true"><i /><i /><i /></span>
        </li>;
      })}
    </ul>
    <ul className="postcard-grid canvas-preview-list" aria-label="画布上可能出现的内容">
      {canvasPreviews.map((preview) => <li className="canvas-preview-card" key={preview.title}><CanvasPreview preview={preview} /></li>)}
    </ul>
  </>;
}
