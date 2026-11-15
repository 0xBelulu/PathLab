import type { Metadata } from "next";
import "./globals.css";
import "./simulation.css";

export const metadata: Metadata = {
  title: "PathLab｜路径实验室",
  description: "在做决定之前，先体验几种可能的走法。",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
