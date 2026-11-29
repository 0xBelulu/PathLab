"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";

const poses = {
  home: { className: "home-kanshan", still: "idle.png", idle: "idle.gif", wave: "greeting", duration: 4000 },
  atlas: { className: "atlas-kanshan", still: "atlas.webp", idle: "atlas-idle.gif", wave: "atlas-wave", duration: 1270 },
  finished: { className: "canvas-finished-kanshan", still: "finished.webp", idle: undefined, wave: "finished-wave", duration: 1340 },
} as const;
type KanshanPose = keyof typeof poses;
const greetingAssets = new Map<string, Blob>();

function useKanshanMotion() {
  const [allowed, setAllowed] = useState(false);

  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: no-preference)");
    const update = () => setAllowed(motion.matches && !document.hidden);
    update();
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, []);

  return allowed;
}

export function KanshanGreeting({ pose, active, style, paused }: {
  pose: KanshanPose; active: boolean; style?: CSSProperties; paused?: boolean;
}) {
  const { className, still, idle, wave, duration } = poses[pose];
  const [greeting, setGreeting] = useState<"idle" | "loading" | "playing">("idle");
  const [animationFailed, setAnimationFailed] = useState(false);
  const [hovered, setHovered] = useState(false);
  const welcomed = useRef(false);
  const motionAllowed = useKanshanMotion();
  const canAnimate = active && motionAllowed;
  const welcome = pose !== "finished";
  const settle = useCallback((_: number, ready: boolean) => {
    setGreeting((current) => current === "loading" ? ready ? "playing" : "idle" : current);
  }, []);

  useEffect(() => {
    if (!active) welcomed.current = false;
    if (!canAnimate) {
      setGreeting("idle");
      setHovered(false);
    } else if (welcome && !welcomed.current) {
      welcomed.current = true;
      setGreeting("loading");
    }
  }, [active, canAnimate, welcome]);

  useEffect(() => {
    if (!canAnimate || greeting !== "playing") return;
    const timer = window.setTimeout(() => setGreeting("idle"), duration);
    return () => window.clearTimeout(timer);
  }, [canAnimate, duration, greeting]);

  useEffect(() => {
    if (!canAnimate || welcome || greeting !== "idle") return;
    const timer = window.setTimeout(() => setGreeting("loading"), hovered ? 4500 : 20000);
    return () => window.clearTimeout(timer);
  }, [canAnimate, greeting, hovered, welcome]);

  const waving = canAnimate && !paused && greeting === "playing";
  return <span className={`kanshan ${className}`} style={style} aria-hidden="true" data-greeting={waving || undefined}>
    {/* 暂停时换回静态图，彻底停掉 GIF 主线程解码，避免拖动其它控件时被逐帧解码抢占。 */}
    {paused
      ? <img src={`/kanshan/${still}`} alt="" width={320} height={320} onError={() => setAnimationFailed(true)} />
      : <picture>
        {idle && !animationFailed && <source media="(prefers-reduced-motion: no-preference)" srcSet={`/kanshan/${idle}`} />}
        <img src={`/kanshan/${still}`} alt="" width={320} height={320} onError={() => setAnimationFailed(true)} />
      </picture>}
    {canAnimate && !paused && greeting !== "idle" && <KanshanClip file={wave} className="kanshan-greeting"
      visible={waving} assets={greetingAssets} onSettled={settle} />}
    <span className="kanshan-hover" onPointerEnter={(event) => {
      if (!canAnimate || event.pointerType !== "mouse") return;
      setHovered(true);
      setGreeting((current) => current === "idle" ? "loading" : current);
    }} onPointerLeave={() => setHovered(false)} />
  </span>;
}

// Both one-shot clips meet in the same standing pose. Leave a short buffer
// beyond their frame durations so the character can settle before switching.
const workClips = [
  ...Array.from({ length: 8 }, () => ({ file: "working", duration: 6800 })),
  { file: "dozing", duration: 5700 },
];

function KanshanClip({ file, className, index = 0, visible, assets, onSettled }: {
  file: string;
  className: string;
  index?: number;
  visible: boolean;
  assets: Map<string, Blob>;
  onSettled: (index: number, ready: boolean) => void;
}) {
  const [src, setSrc] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    let url: string | undefined;

    async function prepare() {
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
  }, [assets, file, index, onSettled]);

  return src ? <img className={className} data-ready={visible || undefined}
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
  return clips.map((index) => <KanshanClip key={index} index={index} file={workClips[index].file} className="kanshan-work-clip"
    visible={visible === index} assets={assets} onSettled={settle} />);
}

export function WorkingKanshan({ active, paused }: { active: boolean; paused?: boolean }) {
  const motionAllowed = useKanshanMotion();
  const playing = active && !paused && motionAllowed;
  return <span className="kanshan canvas-kanshan" aria-hidden="true">
    {playing && <KanshanWorkCycle />}
    <img className="kanshan-work-still" src="/kanshan/working.png" alt="" width={320} height={320} />
  </span>;
}
