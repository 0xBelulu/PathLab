export type CodeGrowthDay = {
  date: string;
  commits: number;
  files: number;
  lines: number;
  added: number;
  deleted: number;
};

export type CodeGrowth = {
  firstDate: string;
  lastDate: string;
  lastCommit: string;
  timeZone: string;
  sourceExtensions: readonly string[];
  days: readonly CodeGrowthDay[];
  totals: {
    commits: number;
    files: number;
    lines: number;
    added: number;
    deleted: number;
  };
};
