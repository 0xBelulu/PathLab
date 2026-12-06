"use client";

import { useEffect, useId, useRef, useState } from "react";
import type { ChangelogEntry } from "@/components/about/about-page";
import { ViewportNotice } from "@/components/ui/viewport-notice";
import { TutorialWorkbench } from "@/components/workbench/tutorial-workbench";

function returnToSignIn() {
  window.location.replace("/app");
}

export function PublicTutorial({ changelog }: { changelog: readonly ChangelogEntry[] }) {
  const [started, setStarted] = useState(false);
  const heading = useId();
  const description = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const startRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (started) return;
    const dialog = dialogRef.current;
    dialog?.showModal();
    startRef.current?.focus();
    return () => dialog?.close();
  }, [started]);

  if (started) return <>
    <TutorialWorkbench publicEntry changelog={changelog} onExit={returnToSignIn} />
    <ViewportNotice />
  </>;

  return <main className="entry-stage paper-desk">
    <dialog className="share-dialog paper-surface tutorial-entry-dialog" ref={dialogRef}
      aria-labelledby={heading} aria-describedby={description}
      onCancel={(event) => { event.preventDefault(); returnToSignIn(); }}>
      <header className="share-dialog-heading panel-heading">
        <h2 id={heading}>免登录了解流程</h2>
      </header>
      <div className="tutorial-entry-copy" id={description}>
        <p>跟着录制案例，体验发送消息、查看画布和整理地图的流程。</p>
        <p>登录后才能发起自己的探索，并使用账号额度。</p>
      </div>
      <footer className="share-dialog-footer">
        <a className="paper-action is-quiet" href="/app">去登录</a>
        <button ref={startRef} className="tutorial-action" type="button" onClick={() => setStarted(true)}>开始教程</button>
      </footer>
    </dialog>
  </main>;
}
