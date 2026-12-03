"use client";

import { useRef } from "react";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";

export function PaperSwitch<Value extends string>({ label, value, options, onChange, highlight }: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string; ariaLabel?: string }[];
  onChange: (value: Value) => void;
  highlight?: Value;
}) {
  const group = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  useSlidingIndicator(group, indicator, '[aria-pressed="true"]', value);

  return <div className="paper-switch" role="group" aria-label={label} ref={group}>
    <span className="sliding-tab-indicator paper-switch-indicator" aria-hidden="true" ref={indicator} />
    {options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value}
      aria-label={option.ariaLabel} data-switch-label={option.label}
      data-tutorial-highlight={highlight === option.value ? "target" : undefined}
      onClick={() => onChange(option.value)}><span>{option.label}</span></button>)}
  </div>;
}
