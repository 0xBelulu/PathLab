"use client";

import { useEffect, useState } from "react";
import type { CanvasSharePreview } from "@/lib/canvas-shares";
import { api, ApiRequestError } from "@/lib/client/client-api";

export function useCanvasSharePreview(accountId: string, conversationId: string, enabled = true) {
  const [preview, setPreview] = useState<CanvasSharePreview>();
  const [error, setError] = useState<Error>();
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void api<CanvasSharePreview>(`/api/shares?conversationId=${encodeURIComponent(conversationId)}`, undefined, "GET",
      accountId, { signal: controller.signal }).then((value) => {
      if (controller.signal.aborted) return;
      setPreview(value);
      setError(undefined);
    }, (problem: unknown) => {
      if (!controller.signal.aborted) setError(problem instanceof ApiRequestError ? problem : new Error("暂时无法读取画布，请重试。"));
    });
    return () => controller.abort();
  }, [accountId, conversationId, enabled, attempt]);

  return {
    preview, error,
    reload: () => {
      setPreview(undefined);
      setError(undefined);
      setAttempt((value) => value + 1);
    },
  };
}
