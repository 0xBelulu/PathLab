import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import type { DailyQuota } from "@/lib/daily-quota";
import { api } from "@/lib/client/client-api";

export function useDailyQuota(accountId: string, connected: boolean, suspended?: RefObject<boolean>) {
  const paused = Boolean(suspended?.current);
  const [quota, setQuota] = useState<DailyQuota>();
  const request = useRef<AbortController | null>(null);
  const lastFetchedAt = useRef(0);
  const refreshQuota = useCallback(() => {
    if (!connected || suspended?.current) return;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    lastFetchedAt.current = Date.now();
    void api<DailyQuota>("/api/quota", undefined, "GET", accountId, { signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setQuota(data);
    }).catch(() => {});
  }, [accountId, connected, suspended]);

  useEffect(() => {
    if (paused) return;
    const refreshVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastFetchedAt.current >= 15_000) refreshQuota();
    };
    refreshQuota();
    const interval = window.setInterval(refreshVisible, 30_000);
    document.addEventListener("visibilitychange", refreshVisible);
    window.addEventListener("focus", refreshVisible);
    return () => {
      request.current?.abort();
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", refreshVisible);
      window.removeEventListener("focus", refreshVisible);
    };
  }, [paused, refreshQuota]);

  useEffect(() => {
    if (paused || !connected || !quota) return;
    const delay = quota.resetAt - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(() => {
      setQuota(undefined);
      refreshQuota();
    }, delay + 250);
    const retry = quota.status === "busy" || quota.shared?.status === "busy" ? window.setTimeout(refreshQuota, 5_000) : undefined;
    return () => {
      window.clearTimeout(timer);
      window.clearTimeout(retry);
    };
  }, [connected, paused, quota, refreshQuota]);

  return { quota: connected && quota && quota.resetAt > Date.now() ? quota : undefined, refreshQuota };
}
