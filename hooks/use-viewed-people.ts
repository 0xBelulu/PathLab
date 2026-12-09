"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { changeLocalVisits, emptyVisits, localConversation, type LocalVisits } from "@/lib/client/local-history";
import { newerVisits, personVisitKey, viewedPerson, type PendingPersonVisit, type PersonVisit, type RevisitSnapshot, type ViewedPerson } from "@/lib/revisit";
import { useDelayedSyncFailure } from "./use-delayed-sync-failure";

const revisitPath = "/api/revisit";
const initialFetchLimit = 24;
const fetchLimitStep = 24;
const maxWindowLimit = 1000;

function sorted(people: Iterable<ViewedPerson>) {
  return [...people].sort((a, b) => b.visit.viewedAt - a.visit.viewedAt || personVisitKey(a.visit).localeCompare(personVisitKey(b.visit)));
}

export function useViewedPeople(accountId: string, connected: boolean, visible: boolean, {
  ephemeral, suspended, deleted, favoritePersonTargets, preload,
}: {
  ephemeral?: boolean;
  suspended?: RefObject<boolean>;
  deleted?: RefObject<ReadonlySet<string>>;
  favoritePersonTargets?: ReadonlySet<string>;
  preload?: boolean;
}) {
  const [people, setPeople] = useState<ViewedPerson[]>([]);
  const [loading, setLoading] = useState(!ephemeral);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [totalCount, setTotalCount] = useState<number>();
  const [allVisits, setAllVisits] = useState<PersonVisit[]>([]);
  const [error, setError] = useState("");
  const [syncFailure, setSyncFailure] = useState("");
  const delayedFailure = useDelayedSyncFailure(syncFailure);
  const current = useRef(emptyVisits);
  const localWrites = useRef(Promise.resolve());
  const memoryOnly = useRef(false);
  const loaded = useRef(false);
  const syncing = useRef<Promise<void> | undefined>(undefined);
  const pendingRefresh = useRef(false);
  const fetchLimit = useRef(initialFetchLimit);
  const loadingMoreRef = useRef(false);
  const favoriteTargets = useRef(favoritePersonTargets);
  favoriteTargets.current = favoritePersonTargets;
  const polling = useRef(visible);
  polling.current = visible;
  const paused = Boolean(suspended?.current);
  const readPeople = visible || Boolean(preload);

  useEffect(() => {
    fetchLimit.current = initialFetchLimit;
    loaded.current = false;
    setHasMore(false);
    setTotalCount(undefined);
    setAllVisits([]);
  }, [accountId]);

  const commit = useCallback((edit: (state: LocalVisits) => LocalVisits) => {
    const task = localWrites.current.then(async () => {
      try {
        current.current = await changeLocalVisits(accountId, (stored) => edit(memoryOnly.current
          ? { visits: newerVisits(stored.visits, current.current.visits), pending: newerVisits(stored.pending, current.current.pending) }
          : stored));
        memoryOnly.current = false;
      } catch {
        current.current = edit(current.current);
        memoryOnly.current = true;
      }
      return current.current;
    });
    localWrites.current = task.then(() => {});
    return task;
  }, [accountId]);

  const refresh = useCallback(async () => {
    if (ephemeral || suspended?.current) return;
    if (syncing.current) {
      pendingRefresh.current = true;
      return syncing.current;
    }
    const run = async () => {
      do {
        pendingRefresh.current = false;
        try {
          const local = await commit((state) => state);
          if (readPeople && (!loaded.current || !connected)) {
            const visits = newerVisits(local.visits, local.pending)
              .filter(({ conversationId }) => !deleted?.current.has(conversationId));
            const favTargets = favoriteTargets.current;
            const favConvs = new Set<string>();
            if (favTargets) {
              for (const entry of favTargets) favConvs.add(entry.slice(0, entry.indexOf("\0")));
            }
            const recentWindow = new Set<string>();
            const selected = new Map<string, PersonVisit>();
            let recentPicked = 0;
            let lastIndex = -1;
            for (let index = 0; index < visits.length; index += 1) {
              const visit = visits[index];
              const key = personVisitKey(visit);
              if (recentPicked < fetchLimit.current) {
                selected.set(key, visit);
                recentWindow.add(key);
                lastIndex = index;
                if (!favTargets?.has(`${visit.conversationId}\0${visit.cardId}`)) recentPicked += 1;
              } else if (favConvs.has(visit.conversationId)) {
                selected.set(key, visit);
              }
            }
            const selectedVisits = [...selected.values()];
            const ids = [...new Set(selectedVisits.map(({ conversationId }) => conversationId))];
            const canvases = new Map(await Promise.all(ids.map(async (id) =>
              [id, await localConversation(accountId, id).catch(() => undefined)] as const)));
            const resolved = selectedVisits.map((visit) => {
              const key = personVisitKey(visit);
              const canvas = canvases.get(visit.conversationId);
              const person = canvas
                ? viewedPerson(visit, canvas.title, canvas.branchId ?? "original", canvas.experiences)
                : undefined;
              return { visit, key, person };
            });
            if (!connected) {
              const localResolved = new Set<string>();
              for (const { visit, key, person } of resolved) {
                if (!person) continue;
                const isFavorited = favTargets
                  ? person.cards.some(({ item }) => favTargets.has(`${visit.conversationId}\0${item.id}`))
                  : false;
                if (recentWindow.has(key) || isFavorited) localResolved.add(key);
              }
              const offlineHasMore = visits.some((visit, index) => index > lastIndex && !localResolved.has(personVisitKey(visit)));
              setAllVisits(visits);
              setHasMore(offlineHasMore);
              setTotalCount(offlineHasMore ? visits.length : undefined);
            }
            setPeople((previous) => {
              const existing = new Map(previous.map((person) => [personVisitKey(person.visit), person]));
              return resolved.flatMap(({ visit, key, person }) => {
                const target = person ?? existing.get(key);
                if (!target) return [];
                const isFavorited = favTargets
                  ? target.cards.some(({ item }) => favTargets.has(`${visit.conversationId}\0${item.id}`))
                  : false;
                return recentWindow.has(key) || isFavorited ? [target] : [];
              });
            });
          }
          if (!connected || suspended?.current) {
            if (!connected) {
              setError("");
              setSyncFailure(memoryOnly.current && local.pending.length ? "最近的浏览记录暂留在当前页面，联网后会再试。" : "");
            }
            return;
          }
          const sent = new Map<string, PendingPersonVisit>();
          const accepted: PersonVisit[] = [];
          try {
            for (const visit of local.pending) {
              if (suspended?.current) return;
              try {
                if (!deleted?.current.has(visit.conversationId)) {
                  await api(revisitPath, visit, "POST", accountId);
                  const { branchId: _branch, ...reference } = visit;
                  accepted.push(reference);
                }
              } catch (error) {
                if (!(error instanceof ApiRequestError) || ![400, 404].includes(error.status)) throw error;
              }
              sent.set(personVisitKey(visit), visit);
            }
          } finally {
            if (sent.size) await commit((state) => ({ visits: newerVisits(state.visits, accepted), pending: state.pending.filter((visit) => {
              const acknowledged = sent.get(personVisitKey(visit));
              return !acknowledged || acknowledged.viewedAt !== visit.viewedAt || acknowledged.cardId !== visit.cardId ||
                acknowledged.branchId !== visit.branchId;
            }) }));
          }
          if (readPeople && !suspended?.current) {
            const query = fetchLimit.current <= maxWindowLimit ? `${revisitPath}?limit=${fetchLimit.current}` : revisitPath;
            const snapshot = await api<RevisitSnapshot>(query, undefined, "GET", accountId);
            const { pending } = await commit((state) => ({ ...state, visits: snapshot.visits }));
            const pendingKeys = new Set(pending.map(personVisitKey));
            const activeVisits = deleted
              ? snapshot.visits.filter(({ conversationId }) => !deleted.current.has(conversationId))
              : snapshot.visits;
            setPeople((previous) => {
              const next = new Map(snapshot.people.map((person) => [personVisitKey(person.visit), person]));
              for (const person of previous) {
                const key = personVisitKey(person.visit);
                if (pendingKeys.has(key) && person.visit.viewedAt >= (next.get(key)?.visit.viewedAt ?? 0)) next.set(key, person);
              }
              return sorted(next.values());
            });
            setAllVisits(activeVisits);
            setHasMore(Boolean(snapshot.hasMore));
            setTotalCount(snapshot.hasMore ? activeVisits.length : undefined);
            loaded.current = true;
          }
          setError("");
          setSyncFailure("");
        } catch {
          if (loadingMoreRef.current) setError("暂时读不到更早的记录，请稍后重试。");
          else if (readPeople && !loaded.current && !current.current.visits.length && !current.current.pending.length) {
            setError("暂时读不到浏览记录，请稍后重试。");
          } else {
            setSyncFailure(memoryOnly.current && current.current.pending.length
              ? "最近的浏览记录暂留在当前页面，稍后会再试。"
              : "正在显示这台设备上的浏览记录，稍后会再同步。");
          }
        } finally {
          if (readPeople) setLoading(false);
        }
      } while (pendingRefresh.current && !suspended?.current);
    };
    const task = run().finally(() => { syncing.current = undefined; });
    syncing.current = task;
    return task;
  }, [accountId, commit, connected, deleted, ephemeral, suspended, readPeople]);

  const latest = useRef(refresh);
  latest.current = refresh;
  useEffect(() => {
    if (ephemeral || paused) return;
    let active = true;
    function sync() {
      if (document.visibilityState === "hidden") return;
      const task = syncing.current;
      if (task) void task.then(() => { if (active) void latest.current(); });
      else void latest.current();
    }
    sync();
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    const timer = window.setInterval(() => { if (polling.current || current.current.pending.length) sync(); }, 25_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ephemeral, paused, refresh]);

  async function record(person: ViewedPerson, cardId: string, viewedAt = Date.now()) {
    if (suspended?.current || deleted?.current.has(person.visit.conversationId)) return false;
    const visit = { ...person.visit, cardId, viewedAt };
    const key = personVisitKey(visit);
    setPeople((previous) => {
      const existing = previous.find((item) => personVisitKey(item.visit) === key);
      if (existing && existing.visit.viewedAt > viewedAt) return previous;
      return sorted([...previous.filter((item) => item !== existing), { ...person, visit }]);
    });
    if (ephemeral) return false;
    let added = false;
    const next = await commit((state) => {
      added = !state.visits.some((existing) => personVisitKey(existing) === key) &&
        !state.pending.some((existing) => personVisitKey(existing) === key);
      return { ...state, pending: newerVisits(state.pending, [{ ...visit, branchId: person.branchId }]) };
    });
    void latest.current();
    return added && next.pending.some((existing) => personVisitKey(existing) === key);
  }

  const loadMore = useCallback(() => {
    if (ephemeral || paused || loadingMoreRef.current) return;
    fetchLimit.current += fetchLimitStep;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    void latest.current().finally(() => {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    });
  }, [ephemeral, paused]);

  return { people: deleted ? people.filter(({ visit }) => !deleted.current.has(visit.conversationId)) : people,
    allVisits, loading, loadingMore, hasMore, totalCount, error: error || delayedFailure, refresh, loadMore, record,
    forgetDemo: (id: string) => { if (ephemeral) setPeople((previous) => previous.filter(({ visit }) => visit.conversationId !== id)); } };
}
