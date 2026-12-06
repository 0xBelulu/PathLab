import type { Metadata } from "next";
import "@/app/styles/workbench-entry";
import { PublicTutorial } from "@/components/workbench/public-tutorial";
import { userChangelog } from "@/data/user-changelog";

export const metadata: Metadata = {
  title: "免登录了解流程｜PathLab",
  description: "跟着 PathLab 的录制案例了解提问、画布和地图的流程。登录后可使用账号额度发起自己的探索。",
};

export default function TutorialPage() {
  return <PublicTutorial changelog={userChangelog} />;
}
