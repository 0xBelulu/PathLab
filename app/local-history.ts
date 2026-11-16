import type { SessionView } from "@/lib/account";
import type { ConversationDetail, ConversationSummary } from "@/lib/probe-events";

export type HistoryManifest = { version: number; conversations: ConversationSummary[] };
type CachedManifest = HistoryManifest & { removed?: string[] };
type Store = "accounts" | "history" | "details";
export const activeAccountKey = "pathlab:active-account";
const offlineSignOut = "signed-out";
let connection: Promise<IDBDatabase> | undefined;

function database() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open("pathlab", 1);
    request.onupgradeneeded = () => {
      for (const name of ["accounts", "history", "details"]) request.result.createObjectStore(name);
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      request.result.onversionchange = () => { request.result.close(); connection = undefined; };
      resolve(request.result);
    };
  }).catch((error) => {
    connection = undefined;
    throw error;
  });
}

function value<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completion(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

async function read<T>(name: Store, key: IDBValidKey): Promise<T | undefined> {
  return value((await database()).transaction(name).objectStore(name).get(key));
}

export function activeAccount() {
  try { return localStorage.getItem(activeAccountKey); } catch { return null; }
}

export function signedOut() {
  return activeAccount() === offlineSignOut;
}

export function lockLocalAccount() {
  try { localStorage.setItem(activeAccountKey, offlineSignOut); } catch { /* the tab still locks its view */ }
}

export async function rememberSession(session: SessionView) {
  localStorage.setItem(activeAccountKey, session.account.id);
  const transaction = (await database()).transaction("accounts", "readwrite");
  const done = completion(transaction);
  transaction.objectStore("accounts").put(session, session.account.id);
  await done;
}

export function readSession() {
  const id = activeAccount();
  return id && id !== offlineSignOut ? read<SessionView>("accounts", id) : Promise.resolve(undefined);
}

export function localManifest(account: string) {
  return read<HistoryManifest>("history", account);
}

export function localConversation(account: string, id: string) {
  return read<ConversationDetail>("details", [account, id]);
}

export async function saveManifest(account: string, manifest: HistoryManifest) {
  const transaction = (await database()).transaction(["history", "details"], "readwrite");
  const done = completion(transaction);
  const summaries = transaction.objectStore("history");
  const previous = await value(summaries.get(account)) as CachedManifest | undefined;
  const current = previous && previous.version > manifest.version ? previous : manifest;
  if (current === manifest) {
    const ids = new Set(manifest.conversations.map(({ id }) => id));
    const removed = (previous?.conversations ?? []).map(({ id }) => id).filter((id) => !ids.has(id));
    summaries.put({ ...manifest, removed: [...new Set([...(previous?.removed ?? []), ...removed])] }, account);
    const details = transaction.objectStore("details");
    for (const id of removed) details.delete([account, id]);
  }
  await done;
  return current;
}

export async function saveLocalConversation(account: string, conversation: ConversationDetail) {
  const transaction = (await database()).transaction(["history", "details"], "readwrite");
  const done = completion(transaction);
  const details = transaction.objectStore("details");
  const key = [account, conversation.id];
  const [previous, history] = await Promise.all([
    value(details.get(key)) as Promise<ConversationDetail | undefined>,
    value(transaction.objectStore("history").get(account)) as Promise<CachedManifest | undefined>,
  ]);
  if (!history?.removed?.includes(conversation.id) && (!previous || previous.revision <= conversation.revision)) {
    details.put(conversation, key);
  }
  await done;
}
