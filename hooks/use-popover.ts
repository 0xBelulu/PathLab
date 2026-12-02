"use client";

import { useCallback, useRef, useState, type FocusEvent, type KeyboardEvent } from "react";

/** 弹层共用的开关状态：受控/非受控、焦点移出关闭与 Escape 返回触发器。 */
export function usePopover({ open: controlledOpen, onOpenChange }: {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
} = {}) {
  const [localOpen, setLocalOpen] = useState(false);
  const open = controlledOpen ?? localOpen;
  const trigger = useRef<HTMLButtonElement>(null);
  const setOpen = useCallback((next: boolean) => {
    if (onOpenChange) onOpenChange(next);
    else setLocalOpen(next);
  }, [onOpenChange]);

  return {
    open,
    setOpen,
    trigger,
    containerProps: {
      onBlur(event: FocusEvent<HTMLElement>) {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      },
      onKeyDown(event: KeyboardEvent<HTMLElement>) {
        if (event.key !== "Escape" || !open) return;
        event.preventDefault();
        event.stopPropagation();
        trigger.current?.focus();
        setOpen(false);
      },
    },
  };
}
