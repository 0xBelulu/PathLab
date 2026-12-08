"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { kanshanClips, type KanshanClipId } from "@/lib/kanshan-clips";

const poses = {
  home: { className: "home-kanshan", still: "idle.png", idle: "idle", wave: "greeting", duration: 4000 },
  atlas: { className: "atlas-kanshan", still: "atlas.webp", idle: "atlas-idle", wave: "atlas-wave", duration: 1270 },
  finished: { className: "canvas-finished-kanshan", still: "finished.webp", idle: undefined, wave: "finished-wave", duration: 1340 },
} as const;
type KanshanPose = keyof typeof poses;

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

// One sprite sheet per clip: every frame is a grid cell and playback is a
// composited transform animation, so the main thread never decodes frames the
// way it does for a GIF. Timing lives in the generated CSS, which follows the
// original GIF frame delays.
function KanshanSheet({ clip, className, visible = true, onReady, onError }: {
  clip: KanshanClipId;
  className?: string;
  visible?: boolean;
  onReady?: () => void;
  onError?: () => void;
}) {
  const { src, columns, rows } = kanshanClips[clip];
  return <span className={`kanshan-sheet-clip ${className ?? ""}`} data-ready={visible || undefined}>
    {/* eslint-disable-next-line @next/next/no-img-element -- 序列图按网格裁切，解码完成后才切换动画。 */}
    <img className="kanshan-sheet" data-clip={clip} src={src} alt=""
      width={columns} height={rows}
      onLoad={(event) => {
        const image = event.currentTarget;
        const settle = () => onReady?.();
        if (image.decode) image.decode().then(settle, settle); else settle();
      }}
      onError={() => onError?.()} />
  </span>;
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
  return <span className={`kanshan ${className}`} style={style} aria-hidden="true"
    data-greeting={waving || undefined} data-paused={paused || undefined}>
    {/* 静态图只用于减少动态偏好、页面隐藏和素材加载失败，正常播放不再换图。 */}
    {canAnimate && idle && !animationFailed
      ? <KanshanSheet clip={idle} className="kanshan-idle" />
      : <Image className="kanshan-still" src={`/kanshan/${still}`} unoptimized loading="eager" alt="" width={320} height={320}
        onError={() => setAnimationFailed(true)} />}
    {canAnimate && !paused && greeting !== "idle" && <KanshanSheet clip={wave} className="kanshan-greeting"
      visible={waving} onReady={() => settle(0, true)} onError={() => settle(0, false)} />}
    <span className="kanshan-hover" onPointerEnter={(event) => {
      if (!canAnimate || event.pointerType !== "mouse") return;
      setHovered(true);
      setGreeting((current) => current === "idle" ? "loading" : current);
    }} onPointerLeave={() => setHovered(false)} />
  </span>;
}

// Both one-shot clips meet in the same standing pose. Leave a short buffer
// beyond their frame durations so the character can settle before switching.
const workClips: readonly { file: KanshanClipId; duration: number }[] = [
  ...Array.from({ length: 8 }, () => ({ file: "working" as const, duration: 6800 })),
  { file: "dozing", duration: 5700 },
];

function KanshanWorkCycle() {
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
  return clips.map((index) => <KanshanSheet key={index} clip={workClips[index].file} className="kanshan-work-clip"
    visible={visible === index} onReady={() => settle(index, true)} onError={() => settle(index, false)} />);
}

export function WorkingKanshan({ active, paused }: { active: boolean; paused?: boolean }) {
  const motionAllowed = useKanshanMotion();
  const playing = active && !paused && motionAllowed;
  return <span className="kanshan canvas-kanshan" aria-hidden="true">
    {playing && <KanshanWorkCycle />}
    <Image className="kanshan-work-still" src="/kanshan/working.png" unoptimized loading="eager" alt="" width={320} height={320} />
  </span>;
}
