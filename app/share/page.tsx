import type { Metadata } from "next";
import { PublicCanvas } from "@/components/shares/public-canvas";

export const metadata: Metadata = {
  title: "探索快照｜PathLab",
  referrer: "no-referrer",
};

export default function SharePage() {
  return <PublicCanvas />;
}
