import type { SessionView } from "@/lib/account";
import type { AtlasChange, AtlasSnapshot } from "@/lib/atlas";
import type { ConversationDetail, ConversationSummary } from "@/lib/probe-events";
import type { ProbeReplay } from "@/lib/probe-replay";
import {
  compareNotebookEdits, defaultNotebook, nextNotebookPoint, notebookSourceKey, positionLegacyNotebookEntries,
  type NotebookChange, type NotebookSnapshot, type PlacedNotebookEntry,
} from "@/lib/notebook";

export type LocalNotebook = NotebookSnapshot & { pending: NotebookChange[] };
export const emptyNotebook: LocalNotebook = { version: -1, books: [defaultNotebook], entries: [], pending: [] };

export type LocalAtlasLayout = AtlasSnapshot & { pending: AtlasChange[] };
export const emptyAtlasLayout: LocalAtlasLayout = { version: -1, folders: [], placements: [], pending: [] };

export type HistoryManifest = { version: number; conversations: ConversationSummary[] };
type CachedManifest = HistoryManifest & { removed?: string[]; pendingDeletes?: string[] };
type CachedReplay = { revision: number; replay: ProbeReplay };
type Store = "accounts" | "history" | "details";
export const activeAccountKey = "pathlab:password-account";
const offlineSignOut = "signed-out";
let connection: Promise<IDBDatabase> | undefined;

function database() {
  return connection ??= new Promise<IDBDatabase>((resolve, reject) => {
    let expired = false;
    const timer = setTimeout(() => { expired = true; reject(new Error("本机存储连接超时。")); }, 5000);
    const request = indexedDB.open("pathlab", 1);
    request.onupgradeneeded = () => {
      for (const name of ["accounts", "history", "details"]) request.result.createObjectStore(name);
    };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
    request.onblocked = () => { clearTimeout(timer); expired = true; reject(new Error("本机存储暂时被其他页面占用。")); };
    request.onsuccess = () => {
      clearTimeout(timer);
      if (expired) { request.result.close(); return; }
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
    const timer = setTimeout(() => reject(new Error("读取本机存储超时。")), 5000);
    request.onsuccess = () => { clearTimeout(timer); resolve(request.result); };
    request.onerror = () => { clearTimeout(timer); reject(request.error); };
  });
}

function completion(transaction: IDBTransaction) {
  const done = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("保存到本机超时。"));
      try { transaction.abort(); } catch { /* the transaction may have finished */ }
    }, 5000);
    transaction.oncomplete = () => { clearTimeout(timer); resolve(); };
    transaction.onabort = () => { clearTimeout(timer); reject(transaction.error ?? new Error("本机存储操作已中断。")); };
  });
  void done.catch(() => {});
  return done;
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
  return read<CachedManifest>("history", account);
}

export function localConversation(account: string, id: string) {
  return read<ConversationDetail>("details", [account, id]);
}

export function notebookLibrary({ books, entries, pending }: LocalNotebook) {
  const booksById = new Map(books.map((book) => [book.id, book]));
  const entriesById = new Map(positionLegacyNotebookEntries(entries).map((entry) => [entry.id, entry]));
  for (const change of pending) {
    if (change.action === "renameBook") {
      const book = booksById.get(change.notebookId);
      if (book) booksById.set(book.id, { ...book, title: change.title });
    } else if (change.action === "deleteBook") {
      booksById.delete(change.notebookId);
    } else if (change.action === "move") {
      const entry = entriesById.get(change.entryId);
      if (entry && (entry.notebookId ?? defaultNotebook.id) === change.notebookId &&
          compareNotebookEdits(change.placement, entry.placement) > 0) {
        entriesById.set(entry.id, { ...entry, placement: change.placement });
      }
    } else if (change.book) {
      booksById.set(change.id, change.book);
    } else if (change.entry) {
      if (entriesById.has(change.id)) continue;
      const id = change.entry.notebookId ?? defaultNotebook.id;
      const occupied = [...entriesById.values()].filter((entry) => (entry.notebookId ?? defaultNotebook.id) === id);
      entriesById.set(change.id, { ...change.entry, placement: nextNotebookPoint(occupied, change.entry, change.entry.placement) });
    } else {
      entriesById.delete(change.id);
    }
  }
  const entriesByBook = new Map<string, PlacedNotebookEntry[]>();
  const keys = new Set<string>();
  const newestFirst = [...entriesById.values()].sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id));
  for (const entry of newestFirst) {
    const notebookId = entry.notebookId ?? defaultNotebook.id;
    const key = `${notebookId}:${notebookSourceKey(entry)}`;
    if (!booksById.has(notebookId) || keys.has(key)) continue;
    keys.add(key);
    const bookEntries = entriesByBook.get(notebookId);
    if (bookEntries) bookEntries.push(entry);
    else entriesByBook.set(notebookId, [entry]);
  }
  return {
    books: [...booksById.values()].sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id)),
    entriesByBook,
  };
}

export async function changeLocalNotebook(account: string, change: (current: LocalNotebook) => LocalNotebook) {
  const transaction = (await database()).transaction("details", "readwrite");
  const done = completion(transaction);
  const store = transaction.objectStore("details");
  const key = [account, "notebook", "entries"];
  const saved = await value(store.get(key)) as LocalNotebook | undefined;
  let current = saved ?? emptyNotebook;
  const entries = positionLegacyNotebookEntries(current.entries);
  if (!current.books || entries !== current.entries) current = { ...current, books: current.books ?? emptyNotebook.books, entries };
  const next = change(current);
  if (next !== (saved ?? emptyNotebook)) store.put(next, key);
  await done;
  return next;
}

export async function changeLocalAtlasLayout(account: string, change: (current: LocalAtlasLayout) => LocalAtlasLayout) {
  const transaction = (await database()).transaction("details", "readwrite");
  const done = completion(transaction);
  const store = transaction.objectStore("details");
  const key = [account, "atlas", "layout"];
  const saved = await value(store.get(key)) as LocalAtlasLayout | undefined;
  const current = saved ?? emptyAtlasLayout;
  const next = change(current);
  if (next !== current) store.put(next, key);
  await done;
  return next;
}

export async function localReplay(account: string, id: string, revertedAtRevision = 0) {
  const cached = await read<CachedReplay>("details", [account, id, "replay"]);
  if (cached && cached.revision >= revertedAtRevision) return cached.replay;
}

export async function saveLocalReplay(account: string, id: string, revision: number, replay: ProbeReplay) {
  const transaction = (await database()).transaction(["history", "details"], "readwrite");
  const done = completion(transaction);
  const details = transaction.objectStore("details");
  const key = [account, id, "replay"];
  const [previous, history, conversation] = await Promise.all([
    value(details.get(key)) as Promise<CachedReplay | undefined>,
    value(transaction.objectStore("history").get(account)) as Promise<CachedManifest | undefined>,
    value(details.get([account, id])) as Promise<ConversationDetail | undefined>,
  ]);
  if (!history?.removed?.includes(id) && (!previous || previous.revision <= revision) &&
      (conversation?.revertedAtRevision === undefined || revision >= conversation.revertedAtRevision)) {
    details.put({ revision, replay } satisfies CachedReplay, key);
  }
  await done;
}

export async function saveManifest(account: string, manifest: HistoryManifest) {
  const transaction = (await database()).transaction(["history", "details"], "readwrite");
  const done = completion(transaction);
  const summaries = transaction.objectStore("history");
  const previous = await value(summaries.get(account)) as CachedManifest | undefined;
  let current: CachedManifest = previous && previous.version > manifest.version ? previous : manifest;
  if (current === manifest) {
    const ids = new Set(manifest.conversations.map(({ id }) => id));
    const removed = (previous?.conversations ?? []).map(({ id }) => id).filter((id) => !ids.has(id));
    const excluded = new Set([...(previous?.removed ?? []), ...removed, ...(previous?.pendingDeletes ?? [])]);
    current = { ...manifest, conversations: manifest.conversations.filter(({ id }) => !excluded.has(id)),
      // removed 只增不减会让高频删除的账号 manifest 无界膨胀；封顶即可，
      // 被裁掉的旧 id 不再出现在服务端 manifest 中，最多留下无引用的本地详情缓存。
      removed: [...excluded].slice(-200), pendingDeletes: previous?.pendingDeletes ?? [],
    };
    summaries.put(current, account);
    const details = transaction.objectStore("details");
    for (const id of removed) {
      details.delete([account, id]);
      details.delete([account, id, "replay"]);
    }
  }
  await done;
  return current;
}

export async function deleteLocalConversation(account: string, id: string) {
  const transaction = (await database()).transaction(["history", "details"], "readwrite");
  const done = completion(transaction);
  const history = transaction.objectStore("history");
  const previous = await value(history.get(account)) as CachedManifest | undefined;
  history.put({ version: previous?.version ?? -1,
    conversations: (previous?.conversations ?? []).filter((item) => item.id !== id),
    removed: [...new Set([...(previous?.removed ?? []), id])],
    pendingDeletes: [...new Set([...(previous?.pendingDeletes ?? []), id])],
  } satisfies CachedManifest, account);
  transaction.objectStore("details").delete([account, id]);
  transaction.objectStore("details").delete([account, id, "replay"]);
  await done;
}

export async function confirmConversationDeletion(account: string, id: string) {
  const transaction = (await database()).transaction("history", "readwrite");
  const done = completion(transaction);
  const history = transaction.objectStore("history");
  const previous = await value(history.get(account)) as CachedManifest | undefined;
  if (previous) history.put({ ...previous, pendingDeletes: previous.pendingDeletes?.filter((item) => item !== id) }, account);
  await done;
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
    if (conversation.revertedAtRevision !== undefined) {
      const replayKey = [account, conversation.id, "replay"];
      const replay = await value(details.get(replayKey)) as CachedReplay | undefined;
      if (replay && replay.revision < conversation.revertedAtRevision) details.delete(replayKey);
    }
    details.put(conversation, key);
  }
  await done;
}
