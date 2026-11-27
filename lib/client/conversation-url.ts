/** 把当前打开的探索写回地址栏，刷新或分享链接时保持同一会话。 */
export function replaceActiveConversation(id?: string) {
  const url = new URL(window.location.href);
  if (id) url.searchParams.set("conversation", id);
  else url.searchParams.delete("conversation");
  window.history.replaceState(null, "", url);
}
