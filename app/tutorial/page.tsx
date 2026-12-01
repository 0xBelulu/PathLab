import type { Metadata } from "next";
import "@/app/styles/workbench-entry";
import { PublicTutorial } from "@/components/workbench/public-tutorial";
import { ViewportNotice } from "@/components/ui/viewport-notice";

export const metadata: Metadata = {
  title: "免登录教程｜PathLab",
  description: "从三个录制案例中选一个，体验 PathLab 的探索画布与地图。不用登录，不消耗额度。",
};

export default function TutorialPage() {
  return <>
    <PublicTutorial />
    <ViewportNotice />
  </>;
}
