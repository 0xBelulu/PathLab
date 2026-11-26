import type { Metadata, Viewport } from "next";
import { instrumentSans, instrumentSerif, plexMono } from "./fonts";
import "./styles/tokens.css";
import "./styles/entry.css";
import "./styles/workbench.css";
import "./styles/atlas.css";
import "./styles/atlas-motion.css";
import "./styles/canvas.css";
import "./styles/experiences.css";
import "./styles/shares.css";
import "./styles/kanshan.css";
import "./styles/motion.css";
import "./styles/admin.css";

export const metadata: Metadata = {
  title: "PathLab｜路径实验室",
  description: "带着生活里的问题，读真实经历，试试不同的可能。",
  applicationName: "PathLab",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#f6f3ec",
  colorScheme: "light",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" className={`${instrumentSans.variable} ${instrumentSerif.variable} ${plexMono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
