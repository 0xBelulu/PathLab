import type { DeskSection } from "@/lib/client/desk-motion";

export function readWorkbenchLocation(): { tab: DeskSection; conversationId?: string } {
  const params = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const tab = params.get("tab");
  if (tab === "map" || tab === "studio" || tab === "about") return { tab };
  return { tab: "start", conversationId: params.get("conversation") || undefined };
}

function replaceWorkbenchParams(conversation: string | null, tab?: string) {
  const url = new URL(window.location.href);
  if (tab && url.searchParams.get("tab") !== tab) url.searchParams.set("tab", tab);
  if (url.searchParams.get("conversation") !== conversation) {
    if (conversation) url.searchParams.set("conversation", conversation);
    else url.searchParams.delete("conversation");
  }
  if (url.href !== window.location.href) window.history.replaceState(null, "", url);
}

export function replaceWorkbenchTab(tab: DeskSection, conversationId?: string) {
  replaceWorkbenchParams(tab === "start" ? conversationId ?? null : null, tab === "start" ? "explore" : tab);
}

/** 更新当前探索链接，同时保留工作台的标签。 */
export function replaceActiveConversation(id?: string) {
  replaceWorkbenchParams(id ?? null);
}

export function recentConversation(accountId: string) {
  try {
    return window.sessionStorage.getItem(`pathlab:recent-conversation:${accountId}`) ?? undefined;
  } catch {
    return undefined;
  }
}

export function rememberRecentConversation(accountId: string, id: string) {
  try { window.sessionStorage.setItem(`pathlab:recent-conversation:${accountId}`, id); }
  catch { /* 当前工作台仍可返回已打开的画布。 */ }
}
