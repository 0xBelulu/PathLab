import { createHash } from "node:crypto";
import type { ResearchSource } from "@/lib/research-document";
import type { SearchResponse } from "@/lib/search-types";
import type { Conversation } from "./conversations";

export function sourceRef({ scope, url }: ResearchSource) {
  return `source_${createHash("sha256").update(JSON.stringify([scope, url])).digest("hex").slice(0, 24)}`;
}

export function registerSources(sources: Conversation["sources"], output: SearchResponse) {
  return {
    ...output,
    items: output.items.map((item) => {
      if (!item.url) return item;
      const source = { scope: output.scope, title: item.title, author: item.author, url: item.url, excerpt: item.summary };
      const ref = sourceRef(source);
      sources.set(ref, source);
      return { ...item, ref };
    }),
  };
}
