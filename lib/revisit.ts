import { experiencePersonKey, type Experience, type ExperienceCollection, type ExperienceRole } from "./experiences";

export type PersonVisit = {
  conversationId: string;
  personKey: string;
  cardId: string;
  viewedAt: number;
};

export type PendingPersonVisit = PersonVisit & { branchId: string };
export type ViewedCard = { item: Experience; role: ExperienceRole };
export type ViewedPerson = { visit: PersonVisit; title: string; branchId: string; cards: ViewedCard[] };
export type RevisitSnapshot = { visits: PersonVisit[]; people: ViewedPerson[] };

const personTones = ["sage", "mist", "apricot", "clay"] as const;

export function revisitPersonTones(people: readonly ViewedPerson[]) {
  const keys = [...new Set(people.map(({ visit }) => visit.personKey))].sort();
  const tones = new Map<string, typeof personTones[number]>();
  const occupied = new Set<number>();
  for (const key of keys) {
    if (occupied.size === personTones.length) occupied.clear();
    let hash = 0;
    for (const character of key) hash = (Math.imul(hash, 31) + character.charCodeAt(0)) >>> 0;
    // 按人物键分配，浏览时间和经历段落的变化不影响同一批人物的颜色。
    let slot = hash % personTones.length;
    while (occupied.has(slot)) slot = (slot + 1) % personTones.length;
    occupied.add(slot);
    tones.set(key, personTones[slot]);
  }
  return tones;
}

export function personVisitKey({ conversationId, personKey }: PersonVisit) {
  return JSON.stringify([conversationId, personKey]);
}

export function newerVisits<T extends PersonVisit>(...lists: T[][]) {
  const visits = new Map<string, T>();
  for (const visit of lists.flat()) {
    const key = personVisitKey(visit);
    if ((visits.get(key)?.viewedAt ?? -1) <= visit.viewedAt) visits.set(key, visit);
  }
  return [...visits.values()].sort((a, b) => b.viewedAt - a.viewedAt || personVisitKey(a).localeCompare(personVisitKey(b)));
}

const roleOrder: Record<ExperienceRole, number> = { mirror: 0, solution: 1, general: 2 };

export function viewedPerson(visit: PersonVisit, title: string, branchId: string, collection?: ExperienceCollection): ViewedPerson | undefined {
  if (!collection) return;
  const roles = new Map(collection.groups.map(({ id, role }) => [id, role ?? "general"] as const));
  const cards = collection.items.flatMap((item) => {
    const role = roles.get(item.groupId);
    return role && experiencePersonKey(item.source.ref, item.personRef) === visit.personKey ? [{ item, role }] : [];
  }).sort((a, b) => roleOrder[a.role] - roleOrder[b.role]);
  if (cards.length) return { visit, title, branchId, cards };
}

export function recentCard({ visit, cards }: ViewedPerson) {
  return cards.find(({ item }) => item.id === visit.cardId) ?? cards[0];
}
