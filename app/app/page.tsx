// 工作台相关样式只在 /app 加载。
import "@/app/styles/workbench-entry";
import { ViewportNotice } from "@/components/ui/viewport-notice";
import WorkbenchPage from "@/components/workbench/workbench-page";
import changelog from "@/data/changelog.json";

const userChangelog = changelog
  .filter(({ audience }) => audience === "users")
  .sort((a, b) => b.date.localeCompare(a.date))
  .map(({ date, title, items }) => ({
    date, title,
    items: items.map(({ category, text }) => ({ category, text })),
  }));

export default function Page() {
  return <>
    <WorkbenchPage changelog={userChangelog} />
    <ViewportNotice />
  </>;
}
