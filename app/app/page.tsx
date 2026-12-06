import "@/app/styles/workbench-entry";
import { ViewportNotice } from "@/components/ui/viewport-notice";
import WorkbenchPage from "@/components/workbench/workbench-page";
import { userChangelog } from "@/data/user-changelog";

export default function Page() {
  return <>
    <WorkbenchPage changelog={userChangelog} />
    <ViewportNotice />
  </>;
}
