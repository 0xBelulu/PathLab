"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { callState, elapsedLabel, modelThought, statusText, type ModelCall } from "@/lib/client/call-utils";
import { CallDisclosure } from "@/components/ui/disclosure";

export function ModelInlineCall({ call, ended, live }: {
  call: ModelCall; ended: boolean; live: boolean;
}) {
  const thought = modelThought(call);
  const running = live && !ended && call.durationMs === undefined;
  const automaticOpen = running && Boolean(thought) && !call.streamPhase;
  const [disclosure, setDisclosure] = useState({ automaticOpen, open: automaticOpen });
  const open = automaticOpen === disclosure.automaticOpen ? disclosure.open : automaticOpen;
  if (automaticOpen !== disclosure.automaticOpen) setDisclosure({ automaticOpen, open });
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);

  useLayoutEffect(() => {
    if (open && follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [open, thought]);

  if (!thought && !call.error) return null;
  const status = thought && call.durationMs !== undefined && !call.error
    ? `耗时 ${elapsedLabel(call.durationMs)}` : statusText(call, ended);
  const title = automaticOpen ? "正在思考" : thought ? "思考" : "模型调用异常";
  return <CallDisclosure title={title} icon="thinking" state={callState(call, ended)}
    status={running && call.drafts ? undefined : status}
    open={open} onOpenChange={(expanded) => setDisclosure({ automaticOpen, open: expanded })}
    scrollRef={scroll} onScroll={(event) => {
      const element = event.currentTarget;
      follow.current = element.scrollHeight - element.scrollTop - element.clientHeight <= 8;
    }}>
    {thought && <p className="thinking-preview">{thought}</p>}
    {call.error && <p className="call-error"><code>{call.error.code} </code>{call.error.message}</p>}
  </CallDisclosure>;
}
