"use client";

import { createContext, useContext, type ReactNode, type RefObject } from "react";

export type StudioSectionContextValue = {
  headingRef: RefObject<HTMLHeadingElement | null>;
  titleId: string;
};

const StudioSectionContext = createContext<StudioSectionContextValue | undefined>(undefined);

export function StudioSectionProvider({ value, children }: {
  value: StudioSectionContextValue;
  children: ReactNode;
}) {
  return <StudioSectionContext.Provider value={value}>{children}</StudioSectionContext.Provider>;
}

export function useStudioSection() {
  return useContext(StudioSectionContext);
}

/** 工作室各栏目的统一页眉，沿用「关于」的红线眉题、衬线标题、单行说明与固定右侧操作区排版。 */
export function StudioSectionHeader({
  kicker,
  title,
  subtitle,
  compact,
  children,
}: {
  kicker: string;
  title: string;
  subtitle?: ReactNode;
  compact?: boolean;
  children?: ReactNode;
}) {
  const studio = useStudioSection();
  return (
    <header className={`studio-section-header${compact ? " is-compact" : ""}`}>
      <p className="studio-section-kicker">
        <span className="studio-kicker-rule" aria-hidden="true" />
        <span>{kicker}</span>
      </p>
      <div className="studio-section-title-row">
        <div className="studio-section-title-main">
          <h1 id={studio?.titleId} ref={studio?.headingRef} tabIndex={-1}>{title}</h1>
          {subtitle && <p className="studio-section-sub">{subtitle}</p>}
        </div>
        {children && <div className="studio-section-actions">{children}</div>}
      </div>
    </header>
  );
}
