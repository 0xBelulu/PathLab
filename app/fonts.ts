import localFont from "next/font/local";

export const instrumentSans = localFont({
  src: "./fonts/instrument-sans-var.woff2",
  weight: "400 700",
  style: "normal",
  variable: "--font-instrument-sans",
  display: "swap",
  fallback: ["PingFang SC", "Microsoft YaHei", "system-ui", "sans-serif"],
});

export const instrumentSerif = localFont({
  src: [
    { path: "./fonts/instrument-serif.woff2", weight: "400", style: "normal" },
    { path: "./fonts/instrument-serif-italic.woff2", weight: "400", style: "italic" },
  ],
  variable: "--font-instrument-serif",
  display: "swap",
  fallback: ["Songti SC", "SimSun", "Georgia", "serif"],
});

export const plexMono = localFont({
  src: [
    { path: "./fonts/ibm-plex-mono-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/ibm-plex-mono-500.woff2", weight: "500", style: "normal" },
  ],
  variable: "--font-plex-mono",
  display: "swap",
  fallback: ["Consolas", "monospace"],
});

export const landingSerifCn = localFont({
  src: [
    { path: "./fonts/noto-serif-sc-regular.woff", weight: "400", style: "normal" },
    { path: "./fonts/noto-serif-sc-semibold.woff", weight: "600", style: "normal" },
  ],
  variable: "--font-landing-serif-cn",
  display: "swap",
  fallback: ["Songti SC", "Noto Serif CJK SC", "Noto Serif SC", "Source Han Serif SC", "Georgia", "serif"],
});
