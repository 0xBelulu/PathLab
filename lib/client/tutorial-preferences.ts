const publicCompletionKey = "pathlab:tutorial:public-completed";

export function shouldInviteToTutorial(accountKey: string, storage?: Pick<Storage, "getItem">): boolean {
  try {
    const source = storage ?? globalThis.localStorage;
    const saved = source.getItem(accountKey);
    return saved !== "dismissed" && saved !== "completed" && source.getItem(publicCompletionKey) !== "1";
  } catch {
    return true;
  }
}

export function rememberPublicTutorialCompletion(storage?: Pick<Storage, "setItem">): void {
  try { (storage ?? globalThis.localStorage).setItem(publicCompletionKey, "1"); } catch { /* The tutorial still finishes without storage. */ }
}
