export type ExperienceSection = { heading: string; text: string };

export type ExperienceSource = {
  ref: string;
  title: string;
  author: string;
  url: string;
  excerpt: string;
};

export type Experience = {
  id: string;
  title: string;
  personLabel?: string;
  tags?: string[];
  identity: string;
  summary: string;
  relevance: string;
  sections: ExperienceSection[];
  source: ExperienceSource;
};

export type ExperienceCollection = { query: string; revision: number; items: Experience[] };

export type ExperienceChange = {
  operation: "add" | "update" | "remove";
  status: "success" | "skipped";
  id?: string;
  label: string;
  fields?: string[];
  message?: string;
};
