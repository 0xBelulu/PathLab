"use client";

import { useCallback, useEffect, useState } from "react";

export function HomeKanshan() {
  const [greeting, setGreeting] = useState<"idle" | "loading" | "playing">("idle");
  const [animationFailed, setAnimationFailed] = useState(false);

  useEffect(() => {
    if (greeting !== "playing") return;
    const timer = window.setTimeout(() => setGreeting("idle"), 4000);
    return () => window.clearTimeout(timer);
  }, [greeting]);

  return <span className="kanshan home-kanshan" aria-hidden="true" data-greeting={greeting === "playing" || undefined}>
    <picture>
      {!animationFailed && <source media="(prefers-reduced-motion: no-preference)" srcSet="/kanshan/idle.gif" />}
      <img src="/kanshan/idle.png" alt="" width={320} height={320} onError={() => setAnimationFailed(true)} />
    </picture>
    {greeting !== "idle" && <img className="kanshan-greeting" src="/kanshan/greeting.gif" alt="" width={320} height={320}
      onLoad={() => setGreeting("playing")} onError={() => setGreeting("idle")} />}
    <span className="kanshan-hover" onPointerEnter={(event) => {
      if (event.pointerType === "mouse" && greeting === "idle") setGreeting("loading");
    }} />
  </span>;
}

// Both one-shot clips meet in the same standing pose. Leave a short buffer
// beyond their frame durations so the character can settle before switching.
const workClips = [
  ...Array.from({ length: 8 }, () => ({ file: "working", duration: 6800 })),
  { file: "dozing", duration: 5700 },
];

function KanshanWorkImage({ index, visible, assets, onSettled }: {
  index: number;
  visible: boolean;
  assets: Map<string, Blob>;
  onSettled: (index: number, ready: boolean) => void;
}) {
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;

    async function prepare() {
      const file = workClips[index].file;
      let asset = assets.get(file);
      if (!asset) {
        const response = await fetch(`/kanshan/${file}.gif`, { signal: controller.signal });
        if (!response.ok) throw new Error("Kanshan animation unavailable");
        asset = await response.blob();
        assets.set(file, asset);
      }
      if (controller.signal.aborted) return;
      // A fresh URL prevents the browser from sharing playback with an earlier round.
      url = URL.createObjectURL(asset);
      setSrc(url);
    }

    void prepare().catch(() => {
      if (!controller.signal.aborted) onSettled(index, false);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [assets, index, onSettled]);

  return src ? <img className="kanshan-work-clip" data-ready={visible || undefined}
    src={src} alt="" width={320} height={320}
    onLoad={() => onSettled(index, true)} onError={() => onSettled(index, false)} /> : null;
}

function KanshanWorkCycle() {
  const [assets] = useState(() => new Map<string, Blob>());
  const [playback, setPlayback] = useState<{ visible: number | null; next: number; loading: boolean }>({
    visible: null, next: 0, loading: true,
  });
  const { visible, next, loading } = playback;
  const settle = useCallback((index: number, ready: boolean) => {
    setPlayback((current) => current.loading && current.next === index
      ? { visible: ready ? index : null, next: index, loading: false }
      : current);
  }, []);

  useEffect(() => {
    if (loading) return;
    const timer = window.setTimeout(() => {
      setPlayback({ visible, next: (next + 1) % workClips.length, loading: true });
    }, workClips[next].duration);
    return () => window.clearTimeout(timer);
  }, [visible, next, loading]);

  // Keep the preceding clip's last frame visible while the next one loads.
  const clips = visible !== null && visible !== next ? [visible, next] : [next];
  return clips.map((index) => <KanshanWorkImage key={index} index={index}
    visible={visible === index} assets={assets} onSettled={settle} />);
}

export function WorkingKanshan({ active, paused }: { active: boolean; paused?: boolean }) {
  const [motionAllowed, setMotionAllowed] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const update = () => setMotionAllowed(motion.matches && !document.hidden);
    update();
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  const playing = active && !paused && motionAllowed;
  return <span className="kanshan canvas-kanshan" aria-hidden="true">
    {playing && <KanshanWorkCycle />}
    <img className="kanshan-work-still" src="/kanshan/working.png" alt="" width={320} height={320} />
  </span>;
}
