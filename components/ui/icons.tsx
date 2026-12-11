export type IconName =
  | "trace" | "new" | "send" | "stop" | "close" | "search" | "chevron" | "copy" | "check"
  | "arrow" | "arrowDown" | "thinking" | "history" | "document" | "question" | "eye" | "eyeOff" | "logout"
  | "plus" | "minus" | "fit" | "external" | "clock" | "alert" | "branch" | "spark" | "lock"
  | "user" | "play" | "pause" | "grip" | "map" | "compass" | "edit" | "trash" | "link" | "share" | "folder"
  | "undo" | "info" | "bookmark" | "studio" | "quote" | "comment" | "star" | "download" | "more" | "settings";

const paths: Record<IconName, string> = {
  trace: "M3 4h18v16H3z M15 4v16 M18 8h.01 M18 12h.01",
  new: "M12 5v14 M5 12h14",
  send: "m6 11 6-6 6 6 M12 5v14",
  stop: "M7 7h10v10H7z",
  close: "m6 6 12 12 M18 6 6 18",
  search: "M19 19l-4-4 M17 10.5a6.5 6.5 0 1 1-13 0 6.5 6.5 0 0 1 13 0Z",
  thinking: "M9 18h6m-5 3h4M8 15a6 6 0 1 1 8 0l-1 2H9l-1-2Z",
  chevron: "m9 5 7 7-7 7",
  copy: "M8 8h12v12H8z M16 4H4v12",
  check: "m5 12 4.5 4.5L19 7",
  arrow: "M5 12h13 M13 7l5 5-5 5",
  arrowDown: "m6 13 6 6 6-6 M12 19V5",
  history: "M3 11a9 9 0 1 1 2 7M3 5v6h6m3-4v5l3 2",
  document: "M6 3h8l4 4v14H6z m8 0v5h4 M9 12h6m-6 4h6",
  question: "M4 4h16v12H9l-5 4z m5-12a3 3 0 1 1 4 3m-1 2h.01",
  eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12Z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
  eyeOff: "M4 4l16 16 M9.9 5.3A10.6 10.6 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.7 M6.6 6.7A17 17 0 0 0 2 12s3.5 7 10 7c1.2 0 2.3-.2 3.3-.6 M10.6 10.6a2 2 0 0 0 2.8 2.8",
  logout: "M15 4h4v16h-4 M10 8l-4 4 4 4 M6 12h9",
  plus: "M12 5v14 M5 12h14",
  minus: "M5 12h14",
  fit: "M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5",
  external: "M14 4h6v6 M20 4l-9 9 M18 14v6H4V6h6",
  clock: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z M12 7v5l3 2",
  alert: "M12 4 3 20h18L12 4Z M12 10v4m0 3h.01",
  branch: "M6 21V3 M6 13h5a5 5 0 0 0 5-5V3 M16 8l3-5 M19 3h-4",
  spark: "M12 3v4m0 10v4M3 12h4m10 0h4M5.6 5.6l2.8 2.8m7.2 7.2 2.8 2.8m0-12.8-2.8 2.8M8.4 15.6l-2.8 2.8",
  lock: "M6 10h12v10H6z M9 10V7a3 3 0 0 1 6 0v3",
  user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M4 21a8 8 0 0 1 16 0",
  play: "M8 5v14l11-7z",
  pause: "M9 5v14M15 5v14",
  grip: "M8 5h1 M15 5h1 M8 12h1 M15 12h1 M8 19h1 M15 19h1",
  map: "m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3z M9 3v15m6-12v15",
  compass: "M12 1v3m0 16v3M1 12h3m16 0h3M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17Z M15.5 7.5l-2 6-5 3 2-6z",
  edit: "m4 16 12-12 4 4L8 20H4z m10-10 4 4",
  trash: "M4 6h16M9 6V3h6v3M6 6l1 14h10l1-14M10 10v6m4-6v6",
  link: "M10 13.5 14 9.5M8.5 15 7 16.5a3.2 3.2 0 0 1-4.5-4.5l4-4a3.2 3.2 0 0 1 4.5 0M15.5 9 17 7.5a3.2 3.2 0 0 1 4.5 4.5l-4 4a3.2 3.2 0 0 1-4.5 0",
  share: "M12 14V4 M8.5 7.5 12 4l3.5 3.5 M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5",
  folder: "M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z",
  undo: "m8 5-4 4 4 4M4 9h10a5 5 0 0 1 0 10H6",
  bookmark: "M6 4h12v16l-6-4-6 4V4Z",
  studio: "M4 5h16v11H4z M8 20h8 M12 16v4 M8 9h8 M8 12.5h5",
  quote: "M10 6H5v7h5V9l-3 9M20 6h-5v7h5V9l-3 9",
  comment: "M6 4h12a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-5l-4 3v-3H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z M8 9h8m-8 4h5",
  info: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM12 11v5m0-8h.01",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  settings: "M4 7h5m4 0h7M4 17h9m4 0h3M9 4v6m4 4v6",
  star: "M10.5 7 Q11 11.5 15 12.5 Q11.5 13.5 10.5 18 Q9.5 14 6 13 Q9.8 11.8 10.5 7 Z M17.5 4 Q18 6 19.5 6.5 Q18 7.2 17.5 9 Q17 7.2 15.5 6.5 Q17 6 17.5 4 Z",
  download: "M12 4v11m0 0-4-4m4 4 4-4M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2",
};

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg aria-hidden="true" className={className} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} fill={name === "stop" || name === "star" ? "currentColor" : undefined} />
    </svg>
  );
}
