// 工作台相关样式只在 /app 加载。
import "@/app/styles/base.css";
import "@/app/styles/entry.css";
import "@/app/styles/workbench.css";
import "@/app/styles/workbench-quota.css";
import "@/app/styles/workbench-composer.css";
import "@/app/styles/history.css";
import "@/app/styles/tutorial.css";
import "@/app/styles/replay.css";
import "@/app/styles/agent-status.css";
import "@/app/styles/canvas-viewport.css";
import "@/app/styles/atlas.css";
import "@/app/styles/atlas-motion.css";
import "@/app/styles/canvas.css";
import "@/app/styles/experiences.css";
import "@/app/styles/shares.css";
import "@/app/styles/kanshan.css";
import "@/app/styles/motion.css";
import "@/app/styles/notebook.css";
import "@/app/styles/about.css";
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
