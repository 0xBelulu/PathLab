"use client";

import { useEffect } from "react";

export function LegacyConversationLink() {
  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.get("conversation")) return;
    url.pathname = "/app";
    window.location.replace(url.href);
  }, []);

  return null;
}
