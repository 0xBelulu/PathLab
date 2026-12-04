import { useEffect, useState } from "react";

export function useDelayedSyncFailure(message: string) {
  const failing = Boolean(message);
  const [elapsed, setElapsed] = useState(false);

  useEffect(() => {
    if (!failing) {
      setElapsed(false);
      return;
    }
    const timer = setTimeout(() => setElapsed(true), 30_000);
    return () => clearTimeout(timer);
  }, [failing]);

  return elapsed ? message : "";
}
