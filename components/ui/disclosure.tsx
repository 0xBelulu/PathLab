"use client";

import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref, type UIEventHandler } from "react";
import type { CallState } from "@/lib/client/call-utils";
import { Icon, type IconName } from "@/components/ui/icons";

type DisclosureControl = { open?: boolean; onOpenChange?: (open: boolean) => void };

function assignRef<T>(ref: Ref<T> | undefined, value: T | null) {
  if (typeof ref === "function") return ref(value);
  if (ref) ref.current = value;
}

export function Reveal({ open, children, id, className, ref }: {
  open: boolean;
  children: ReactNode;
  id?: string;
  className?: string;
  ref?: Ref<HTMLDivElement>;
}) {
  const localRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState(!open);

  useLayoutEffect(() => {
    if (open) {
      setHidden(false);
      return;
    }
    const panel = localRef.current;
    const active = document.activeElement;
    // 折叠时先将焦点移出区域，再启用 aria-hidden="true"，避免浏览器阻断并输出焦点警告。
    if (panel && active instanceof HTMLElement && panel.contains(active)) active.blur();
    setHidden(true);
  }, [open]);

  return <div ref={(node) => { localRef.current = node; return assignRef(ref, node); }}
    id={id} className={className ? `disclosure-panel ${className}` : "disclosure-panel"}
    data-open={open} inert={!open} aria-hidden={!open && hidden}>
    <div className="disclosure-clip">{children}</div>
  </div>;
}

export function Disclosure({ label, children, toggleClassName, open, onOpenChange, defaultOpen = false }: {
  label?: ReactNode;
  children: ReactNode;
  toggleClassName: string;
  defaultOpen?: boolean;
} & DisclosureControl) {
  const id = useId();
  const [localOpen, setLocalOpen] = useState(defaultOpen);
  const expanded = label === undefined || (open ?? localOpen);
  return <>
    {label !== undefined && <button type="button" className={`disclosure-toggle ${toggleClassName}`}
      aria-expanded={expanded} aria-controls={id} onClick={() => (onOpenChange ?? setLocalOpen)(!expanded)}>
      {label}<span className="expand-icon"><Icon name="chevron" size={12} /></span>
    </button>}
    <Reveal id={id} open={expanded}>{children}</Reveal>
  </>;
}

export function CallDisclosure({ title, icon, query, status, state, children, after, ref, scrollRef, onScroll, ...control }: {
  title: string;
  icon: IconName;
  query?: string;
  status?: string;
  state: CallState | "waiting";
  children: ReactNode;
  after?: ReactNode;
  ref?: Ref<HTMLDivElement>;
  scrollRef?: Ref<HTMLDivElement>;
  onScroll?: UIEventHandler<HTMLDivElement>;
} & DisclosureControl) {
  const label = <>
    <span className="tool-icon"><Icon name={icon} size={14} /></span>
    <span className="inline-call-name">{title}</span>
    {query && <span className="tool-query" title={query}>{query}</span>}
    {status && <span className="inline-call-status">{status}</span>}
  </>;

  return <div ref={ref} className="conversation-call" data-state={state}>
    <Disclosure label={label} toggleClassName="inline-call-row" {...control}>
      <div className="call-content call-preview" ref={scrollRef} tabIndex={0} aria-label={title} role="region" onScroll={onScroll}>
        {children}
      </div>
    </Disclosure>
    {after}
  </div>;
}
