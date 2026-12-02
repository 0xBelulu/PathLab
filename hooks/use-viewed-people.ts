"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api, ApiRequestError } from "@/lib/client/client-api";
import { changeLocalVisits, emptyVisits, localConversation, type LocalVisits } from "@/lib/client/local-history";
import { newerVisits, personVisitKey, viewedPerson, type PendingPersonVisit, type PersonVisit, type RevisitSnapshot, type ViewedPerson } from "@/lib/revisit";

const revisitPath = "/api/revisit";

function sorted(people: Iterable<ViewedPerson>) {
  return [...people].sort((a, b) => b.visit.viewedAt - a.visit.viewedAt || personVisitKey(a.visit).localeCompare(personVisitKey(b.visit)));
}

export function useViewedPeople(accountId: string, connected: boolean, visible: boolean, {
  ephemeral, suspended, deleted,
}: { ephemeral?: boolean; suspended?: RefObject<boolean>; deleted?: RefObject<ReadonlySet<string>> }) {
  const [people, setPeople] = useState<ViewedPerson[]>([]);
  const [loading, setLoading] = useState(!ephemeral);
  const [error, setError] = useState("");
  const current = useRef(emptyVisits);
  const localWrites = useRef(Promise.resolve());
  const memoryOnly = useRef(false);
  const loaded = useRef(false);
  const syncing = useRef<Promise<void> | undefined>(undefined);
  const pendingRefresh = useRef(false);
  const paused = Boolean(suspended?.current);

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
          if (visible && (!loaded.current || !connected)) {
            const visits = newerVisits(local.visits, local.pending);
            const ids = [...new Set(visits.map(({ conversationId }) => conversationId))];
            const canvases = new Map(await Promise.all(ids.map(async (id) =>
              [id, await localConversation(accountId, id).catch(() => undefined)] as const)));
            setPeople((previous) => {
              const existing = new Map(previous.map((person) => [personVisitKey(person.visit), person]));
              return visits.flatMap((visit) => {
                const canvas = canvases.get(visit.conversationId);
                const person = canvas
                  ? viewedPerson(visit, canvas.title, canvas.branchId ?? "original", canvas.experiences)
                  : existing.get(personVisitKey(visit));
                return person ? [person] : [];
              });
            });
          }
          if (!connected || suspended?.current) {
            if (!connected) setError(memoryOnly.current ? "浏览记录暂存在当前页面。" : "");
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
          if (visible && !suspended?.current) {
            const snapshot = await api<RevisitSnapshot>(revisitPath, undefined, "GET", accountId);
            const { pending } = await commit((state) => ({ ...state, visits: snapshot.visits }));
            const pendingKeys = new Set(pending.map(personVisitKey));
            setPeople((previous) => {
              const next = new Map(snapshot.people.map((person) => [personVisitKey(person.visit), person]));
              for (const person of previous) {
                const key = personVisitKey(person.visit);
                if (pendingKeys.has(key) && person.visit.viewedAt >= (next.get(key)?.visit.viewedAt ?? 0)) next.set(key, person);
              }
              return sorted(next.values());
            });
            loaded.current = true;
          }
          setError("");
        } catch {
          setError("浏览记录暂未同步，正在显示本机内容。");
        } finally {
          if (visible) setLoading(false);
        }
      } while (pendingRefresh.current && !suspended?.current);
    };
    const task = run().finally(() => { syncing.current = undefined; });
    syncing.current = task;
    return task;
  }, [accountId, commit, connected, deleted, ephemeral, suspended, visible]);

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
    const timer = window.setInterval(() => { if (visible || current.current.pending.length) sync(); }, 25_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [ephemeral, paused, refresh, visible]);

  function record(person: ViewedPerson, cardId: string, viewedAt = Date.now()) {
    if (suspended?.current || deleted?.current.has(person.visit.conversationId)) return;
    const visit = { ...person.visit, cardId, viewedAt };
    const key = personVisitKey(visit);
    setPeople((previous) => {
      const existing = previous.find((item) => personVisitKey(item.visit) === key);
      if (existing && existing.visit.viewedAt > viewedAt) return previous;
      return sorted([...previous.filter((item) => item !== existing), { ...person, visit }]);
    });
    if (!ephemeral) {
      void commit((state) => ({ ...state, pending: newerVisits(state.pending, [{ ...visit, branchId: person.branchId }]) }))
        .then(() => latest.current());
    }
  }

  return { people: deleted ? people.filter(({ visit }) => !deleted.current.has(visit.conversationId)) : people,
    loading, error, refresh, record,
    forgetDemo: (id: string) => { if (ephemeral) setPeople((previous) => previous.filter(({ visit }) => visit.conversationId !== id)); } };
}
