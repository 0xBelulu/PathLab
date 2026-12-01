"use client";

import { useRef } from "react";
import { useSlidingIndicator } from "@/hooks/use-sliding-indicator";

export function PaperSwitch<Value extends string>({ label, value, options, onChange }: {
  label: string;
  value: Value;
  options: readonly { value: Value; label: string }[];
  onChange: (value: Value) => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  useSlidingIndicator(group, indicator, '[aria-pressed="true"]', value);

  return <div className="paper-switch" role="group" aria-label={label} ref={group}>
    <span className="sliding-tab-indicator paper-switch-indicator" aria-hidden="true" ref={indicator} />
    {options.map((option) => <button key={option.value} type="button" aria-pressed={option.value === value}
      onClick={() => onChange(option.value)}>{option.label}</button>)}
  </div>;
}
