import type { Metadata } from "next";
import "@/app/styles/entry.css";
import "@/app/styles/workbench.css";
import "@/app/styles/canvas.css";
import "@/app/styles/experiences.css";
import "@/app/styles/shares.css";
import "@/app/styles/message-quotes.css";
import "@/app/styles/kanshan.css";
import { PublicCanvas } from "@/components/shares/public-canvas";

export const metadata: Metadata = {
  title: "探索快照｜PathLab",
  referrer: "no-referrer",
};

export default function SharePage() {
  return <PublicCanvas />;
}
