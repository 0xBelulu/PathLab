export const searchLimits = { zhihu: 10, web: 20 } as const;
export type SearchScope = keyof typeof searchLimits;

export type SearchResult = {
  id: string;
  title: string;
  summary: string;
  url: string | null;
  author: string;
  contentType: string;
  authorityLevel: string;
  votes: number | null;
  comments: number | null;
};

export type SearchResponse = {
  scope: SearchScope;
  items: SearchResult[];
  hasMore: boolean;
  warnings?: string[];
};
