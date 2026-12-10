import { isKanshanAvatar } from "./person-avatars";
import type { Experience, ExperienceSection } from "./experiences";

export const favoriteKinds = ["exploration", "person", "note", "quote"] as const;
export type FavoriteKind = typeof favoriteKinds[number];
export type FavoriteTarget = `${"exploration" | "person" | "note" | "reply"}:${string}`;

export type FavoriteCapture = {
  kind: FavoriteKind;
  conversationId: string;
  exploration: string;
  target: FavoriteTarget;
  title: string;
  text: string;
  body?: string;
  attribution?: string;
  portrait?: string;
};

export type FavoriteEntry = FavoriteCapture & { id: string; createdAt: number };
export type FavoritesSnapshot = { version: number; entries: FavoriteEntry[] };
export type FavoritesReadResult = FavoritesSnapshot | { version: number; unchanged: true };
export type FavoriteSaveResult = { ok: true; id: string | null };
export type FavoriteChange = { id: string; entry?: FavoriteEntry };

export const favoriteQuoteLimit = 2400;
export const favoriteBodyLimit = 80_000;
export const favoriteTargetPattern = /^(?:exploration|person|note|reply):[\w.:-]{1,100}$/;
const legacyFavoritePortraitPattern = /^\/avatars\/line-(?:bob\.png|glasses\.png|waves\.png|neutral\.svg)$/;

export function isFavoritePortrait(path: string) {
  return isKanshanAvatar(path) || legacyFavoritePortraitPattern.test(path);
}

export function favoriteSourceKey({ conversationId, target, kind, text }: FavoriteCapture) {
  return JSON.stringify([conversationId, target, kind, kind === "quote" ? text : ""]);
}

export type FavoriteExplorationGroup = {
  conversationId: string;
  title: string;
  latestAt: number;
  savedExploration?: FavoriteEntry;
  children: FavoriteEntry[];
};

const childOrder: Record<Exclude<FavoriteKind, "exploration">, number> = { note: 0, person: 1, quote: 2 };

/** 按所属探索归组收藏条目，便于在同一卷宗下浏览探索与衍生收获。 */
export function groupFavoritesByExploration(entries: readonly FavoriteEntry[]): FavoriteExplorationGroup[] {
  const groups = new Map<string, FavoriteExplorationGroup>();
  for (const entry of entries) {
    let group = groups.get(entry.conversationId);
    if (!group) {
      group = {
        conversationId: entry.conversationId,
        title: (entry.kind === "exploration" ? entry.title : entry.exploration).trim() || "未命名探索",
        latestAt: entry.createdAt,
        children: [],
      };
      groups.set(entry.conversationId, group);
    } else if (entry.createdAt > group.latestAt) {
      group.latestAt = entry.createdAt;
    }

    if (entry.kind === "exploration") {
      if (!group.savedExploration || entry.createdAt > group.savedExploration.createdAt) {
        group.savedExploration = entry;
      }
      if (entry.title.trim()) group.title = entry.title.trim();
    } else {
      group.children.push(entry);
    }
  }

  return Array.from(groups.values())
    .map((group) => ({
      ...group,
      children: [...group.children].sort((a, b) => {
        const rankDiff = childOrder[a.kind as Exclude<FavoriteKind, "exploration">]
          - childOrder[b.kind as Exclude<FavoriteKind, "exploration">];
        return rankDiff !== 0 ? rankDiff : b.createdAt - a.createdAt;
      }),
    }))
    .sort((a, b) => b.latestAt - a.latestAt);
}

/** 探索组内的子条目副标题，避开重复的探索标题和过长的原文题干。 */
export function favoriteChildSubtitle(entry: FavoriteEntry): string {
  if (entry.kind === "note") return "整理笔记";
  if (entry.kind === "person") {
    const author = entry.attribution?.split(" · ")[0]?.trim();
    return author ? `经历 · ${author}` : "经历";
  }
  if (entry.kind === "quote") return `摘录 · ${entry.title}`;
  return entry.text || "探索画布";
}

export function favoriteExperienceBody({ summary, sections }: Pick<Experience, "summary" | "sections">) {
  return [summary, ...sections.map(({ heading, text }) => `## ${heading}\n\n${text}`)].join("\n\n");
}

/** 还原已存快照的分节。非标准正文保留为一份 Markdown，以免拆散代码块等结构。 */
export function readFavoriteExperience(entry: Pick<FavoriteEntry, "title" | "text" | "body">) {
  const body = entry.body?.replace(/\r\n?/g, "\n").trim();
  const preview = entry.text.replace(/\r\n?/g, "\n").trim();
  if (!body) return { title: entry.title, summary: preview, sections: [] };

  const sections: ExperienceSection[] = [];
  if (!/^ {0,3}(?:`{3,}|~{3,})/m.test(body)) {
    const [summary, ...parts] = body.split(/\n\n## ([^\n]+)\n\n/);
    if (parts.length && summary.startsWith(preview)) {
      for (let index = 0; index < parts.length; index += 2) {
        sections.push({ heading: parts[index], text: parts[index + 1] });
      }
      return { title: entry.title, summary, sections };
    }
  }
  return { title: entry.title, summary: "", sections, markdown: body };
}

/** 生成用于本地下载的整理 Markdown 全文。 */
export function favoriteNoteMarkdown(entry: Pick<FavoriteEntry, "title" | "body">): string {
  const body = (entry.body ?? "").trim();
  if (!body) return `# ${entry.title}\n`;
  if (/^#\s/.test(body)) return `${body}\n`;
  return `# ${entry.title}\n\n${body}\n`;
}

/** 清理文件名非法字符，输出安全可保存的 Markdown 文件名。 */
export function favoriteNoteFilename(title: string): string {
  const safe = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/\s+/g, " ")
    .replace(/^[\s.]+|[\s.]+$/g, "")
    .slice(0, 80);
  return `${safe || "整理笔记"}.md`;
}
