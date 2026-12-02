const tutorialPreferenceKey = (accountId: string) => `pathlab:tutorial:${accountId}`;

export function shouldInviteToTutorial(accountId: string, storage?: Pick<Storage, "getItem">): boolean {
  try {
    return (storage ?? globalThis.localStorage).getItem(tutorialPreferenceKey(accountId)) !== "opted-out";
  } catch {
    return true;
  }
}

export function rememberTutorialOptOut(accountId: string, storage?: Pick<Storage, "setItem">): void {
  try { (storage ?? globalThis.localStorage).setItem(tutorialPreferenceKey(accountId), "opted-out"); }
  catch { /* 当前工作台仍会记住选择。 */ }
}
