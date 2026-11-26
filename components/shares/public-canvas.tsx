"use client";

import { useEffect, useState } from "react";
import { SharedCanvas } from "@/components/shares/shared-canvas";
import type { PublishedCanvas } from "@/lib/canvas-shares";
import { api, ApiRequestError } from "@/lib/client/client-api";

export function PublicCanvas() {
  const [published, setPublished] = useState<PublishedCanvas>();
  const [error, setError] = useState<{ message: string; retry: boolean }>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) {
      setError({ message: "这个分享链接无效或已撤销。", retry: false });
      return;
    }
    const controller = new AbortController();
    void api<PublishedCanvas>("/api/shared-canvas?token=" + encodeURIComponent(token), undefined, "GET",
      undefined, { signal: controller.signal }).then((value) => {
      if (!controller.signal.aborted) setPublished(value);
    }, (error: unknown) => {
      if (controller.signal.aborted) return;
      setError(error instanceof ApiRequestError && error.code === "share_missing"
        ? { message: error.message, retry: false }
        : { message: "暂时无法打开画布，请稍后重试。", retry: true });
    });
    return () => controller.abort();
  }, [attempt]);

  return <div className="public-canvas">
    <header className="public-canvas-heading">
      <a className="wordmark" href="/" aria-label="PathLab 首页">PathLab<span>.</span></a>
      <span>{published && !published.snapshot.turns ? "画布快照" : "探索快照"}</span>
    </header>
    <main className="public-canvas-content">
      {published ? <SharedCanvas snapshot={published.snapshot} />
        : <div className="public-canvas-notice">
          {error ? <>
            <h1>{error.message}</h1>
            {error.retry && <button type="button" className="secondary" onClick={() => {
              setError(undefined);
              setAttempt((value) => value + 1);
            }}>重试</button>}
          </> : <p role="status">正在打开分享的画布…</p>}
        </div>}
    </main>
  </div>;
}
