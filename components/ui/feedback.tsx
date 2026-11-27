"use client";

import type { ReactNode } from "react";

/** 双环空状态：小图标、衬线标题与可选说明/操作保持同一套纸张排版。 */
export function EmptyState({ icon, title, description, action, error, drawer, className }: {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  error?: boolean;
  drawer?: boolean;
  className?: string;
}) {
  return <div className={["empty-state", drawer && "is-drawer", className].filter(Boolean).join(" ")}>
    <span className={error ? "empty-mark is-error" : "empty-mark"} aria-hidden="true">{icon}</span>
    <div className="empty-state-copy">
      <h3>{title}</h3>
      {description}
    </div>
    {action}
  </div>;
}

/** shimmer 骨架列表，行高与间距由使用场景的样式类调整。 */
export function SkeletonList({ count, drawer, className }: { count: number; drawer?: boolean; className?: string }) {
  return <ul className={["skeleton-list", drawer && "is-drawer", className].filter(Boolean).join(" ")} aria-hidden="true">
    {Array.from({ length: count }, (_, index) => <li key={index} />)}
  </ul>;
}
