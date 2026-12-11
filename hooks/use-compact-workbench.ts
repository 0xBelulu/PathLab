"use client";

import { useSyncExternalStore } from "react";

const compactWorkbenchQuery = "(max-width: 700px)";

function subscribe(onChange: () => void) {
  const query = window.matchMedia(compactWorkbenchQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function matches() {
  return window.matchMedia(compactWorkbenchQuery).matches;
}

export function useCompactWorkbench() {
  return useSyncExternalStore(subscribe, matches, () => false);
}
