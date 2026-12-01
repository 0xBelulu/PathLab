"use client";

import { useEffect, useRef, useState } from "react";
import type { ProbeReplay } from "@/lib/probe-replay";
import { applyReplayStep, type ReplayView } from "@/lib/client/chat-state";
import { api, ApiRequestError, conversationPath } from "@/lib/client/client-api";
import { localReplay, saveLocalReplay } from "@/lib/client/local-history";
import { replayPlayer, replayTimeline } from "@/lib/client/replay-player";

export type SidebarView = "conversation" | "agent";
type Ref<T> = { current: T };
type ReplaySession = {
  controller: AbortController; player?: ReturnType<typeof replayPlayer>;
  sidebarOpen: boolean; sidebarView: SidebarView;
};

export function useReplay({
  connected, accountId, conversationId, branchId = "original", hasReplay, revertedAtRevision, isBusy, getSidebar, sending, viewId, viewRevision, deletedConversations, follow,
  setHistoryOpen, setSidebarView, setSidebarOpen, replayToggle, replayControl,
}: {
  connected: boolean;
  accountId: string;
  conversationId?: string;
  branchId?: string;
  hasReplay?: boolean;
  revertedAtRevision?: number;
  isBusy: () => boolean;
  getSidebar: () => { open: boolean; view: SidebarView };
  sending: Ref<boolean>;
  viewId: Ref<string | undefined>;
  viewRevision: Ref<number>;
  deletedConversations: Ref<Set<string>>;
  follow: Ref<boolean>;
  setHistoryOpen: (open: boolean) => void;
  setSidebarView: (view: SidebarView) => void;
  setSidebarOpen: (open: boolean) => void;
  replayToggle: Ref<HTMLButtonElement | null>;
  replayControl: Ref<HTMLButtonElement | null>;
}) {
  const [view, setView] = useState<ReplayView>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const session = useRef<ReplaySession | null>(null);

  useEffect(() => () => {
    const attempt = session.current;
    session.current = null;
    attempt?.controller.abort();
    attempt?.player?.pause();
  }, []);

  async function open() {
    const id = conversationId;
    if (!id || !hasReplay || isBusy() || sending.current || session.current) return;
    const { open: sidebarOpen, view: sidebarView } = getSidebar();
    const attempt: ReplaySession = { controller: new AbortController(), sidebarOpen, sidebarView };
    const revision = viewRevision.current;
    session.current = attempt;
    setLoading(true);
    setError("");
    const current = () => session.current === attempt && viewId.current === id && !deletedConversations.current.has(id);
    try {
      let replay: ProbeReplay | undefined;
      let downloaded = false;
      if (connected) {
        try {
          replay = await api<ProbeReplay>(conversationPath(id) + "&replay=1&branchId=" + encodeURIComponent(branchId), undefined, "GET", accountId,
            { signal: attempt.controller.signal });
          downloaded = true;
        } catch (error) {
          if (!current()) return;
          if (error instanceof ApiRequestError && [401, 403, 404, 409].includes(error.status)) throw error;
          replay = await localReplay(accountId, id, revertedAtRevision, branchId).catch(() => undefined);
          if (!replay) throw error;
        }
      } else {
        replay = await localReplay(accountId, id, revertedAtRevision, branchId).catch(() => undefined);
        if (!replay) throw new Error("这段回放尚未保存到本机，联网后可查看。");
      }
      if (!current()) return;
      if (replay.version !== 1 || !replay.runs.length) throw new Error("这条探索暂无可播放的录制。");
      if (downloaded) void saveLocalReplay(accountId, id, revision, replay, branchId).catch(() => {});
      attempt.player = replayPlayer(replayTimeline(replay), (steps, reset) => {
        if (!current()) return;
        if (reset) follow.current = true;
        setView((currentView) => currentView && steps.reduce(applyReplayStep, reset
          ? { chat: { turns: [] }, pass: currentView.pass + 1, status: currentView.status, seekSnapshot: true }
          : currentView.seekSnapshot ? { ...currentView, seekSnapshot: false } : currentView));
      }, (status) => {
        if (current()) setView((currentView) => currentView && {
          ...currentView, status, ...(status === "finished" && { streaming: false }),
        });
      });
      setHistoryOpen(false);
      setSidebarView("conversation");
      setSidebarOpen(!window.matchMedia("(max-width: 850px)").matches);
      follow.current = true;
      setView({ chat: { turns: [] }, pass: 1, status: "playing" });
      attempt.player.play();
      window.requestAnimationFrame(() => { if (current()) replayControl.current?.focus(); });
    } catch (cause) {
      if (!current()) return;
      exit(false);
      setError(cause instanceof Error ? cause.message : "无法打开任务回放，请重试。");
    } finally {
      if (session.current === attempt || !session.current) setLoading(false);
    }
  }

  function exit(focus = true) {
    const attempt = session.current;
    session.current = null;
    attempt?.controller.abort();
    attempt?.player?.pause();
    setView(undefined);
    setLoading(false);
    setError("");
    if (!attempt) return;
    setSidebarOpen(attempt.sidebarOpen);
    setSidebarView(attempt.sidebarView);
    if (focus) window.requestAnimationFrame(() => replayToggle.current?.focus());
  }

  return { view, loading, error, session, player: session.current?.player, open, exit };
}
