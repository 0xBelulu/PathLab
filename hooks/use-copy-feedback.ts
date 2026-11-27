"use client";

import { useEffect, useState } from "react";
import { copyText } from "@/lib/client/clipboard";

export type CopyState = "" | "ok" | "fail";

/** 复制按钮的短暂反馈状态；resetMs 为 0 时保持当前状态直到再次复制。 */
export function useCopyFeedback(resetMs = 1_600) {
  const [state, setState] = useState<CopyState>("");

  useEffect(() => {
    if (!state || !resetMs) return;
    const timer = window.setTimeout(() => setState(""), resetMs);
    return () => window.clearTimeout(timer);
  }, [state, resetMs]);

  async function copy(text: string) {
    setState(await copyText(text) ? "ok" : "fail");
  }

  return { state, copy };
}
