import changelog from "./changelog.json";

export const userChangelog = changelog
  .filter(({ audience }) => audience === "users")
  .sort((a, b) => b.date.localeCompare(a.date))
  .map(({ date, title, items }) => ({
    date, title,
    items: items.map(({ category, text }) => ({ category, text })),
  }));
