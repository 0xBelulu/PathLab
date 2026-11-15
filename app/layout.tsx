import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "IdeaProbe.",
  description: "Put your ideas to the test. 不急着否定一个想法。先看看它经不经得起推敲。",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
