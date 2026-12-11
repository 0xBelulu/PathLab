import "@/app/styles/workbench-entry";
import WorkbenchPage from "@/components/workbench/workbench-page";
import { userChangelog } from "@/data/user-changelog";

export default function Page() {
  return <WorkbenchPage changelog={userChangelog} />;
}
