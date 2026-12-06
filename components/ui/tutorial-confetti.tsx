"use client";

import { useEffect, useRef, useState } from "react";

type ScrapShape = "rect" | "tri";

type PaperScrap = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  shape: ScrapShape;
  color: string;
  rot: number;
  vRot: number;
  wobblePhase: number;
  wobbleSpeed: number;
  age: number;
  life: number;
};

// 低饱和明信片纸色与少量印章红点缀，贴合引导便签的纸面质感。
const SCRAP_COLORS = [
  "#a8b896", "#dfb588", "#c94249", "#cbd6e5", "#eccca4", "#d4dac2", "#9fb4cb",
  "#dfb588", "#d4dac2", "#c94249", "#cbd6e5", "#a8b896", "#eccca4",
] as const;

const TOP_ANCHOR_Y = 74;
const GRAVITY = 300;
const AIR_DRAG = 0.96;

function createTopDriftScraps(width: number): PaperScrap[] {
  const centerX = width / 2;
  const count = SCRAP_COLORS.length;
  return SCRAP_COLORS.map((color, index) => {
    const spread = (index / (count - 1) - 0.5) * 2;
    return {
      x: centerX + spread * 55 + (Math.random() - 0.5) * 14,
      y: TOP_ANCHOR_Y,
      vx: spread * 105 + (Math.random() - 0.5) * 30,
      vy: -(115 + Math.random() * 85),
      w: 8 + Math.random() * 4,
      h: 3.6 + Math.random() * 1.6,
      shape: index % 4 === 0 ? "tri" : "rect",
      color,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 8,
      wobblePhase: Math.random() * Math.PI * 2,
      wobbleSpeed: 5 + Math.random() * 5,
      age: 0,
      life: 1.05 + Math.random() * 0.3,
    };
  });
}

function drawScrap(ctx: CanvasRenderingContext2D, scrap: PaperScrap) {
  const progress = scrap.age / scrap.life;
  const alpha = progress < 0.12 ? progress / 0.12
    : progress > 0.65 ? Math.max(0, 1 - (progress - 0.65) / 0.35) : 1;
  const flutter = 0.38 + 0.62 * Math.abs(Math.cos(scrap.wobblePhase));

  ctx.save();
  ctx.translate(scrap.x, scrap.y);
  ctx.rotate(scrap.rot);
  ctx.scale(1, flutter);
  ctx.globalAlpha = alpha * 0.88;
  ctx.fillStyle = scrap.color;
  if (scrap.shape === "tri") {
    ctx.beginPath();
    ctx.moveTo(-scrap.w * 0.45, scrap.h * 0.6);
    ctx.lineTo(0, -scrap.h * 0.8);
    ctx.lineTo(scrap.w * 0.45, scrap.h * 0.6);
    ctx.closePath();
    ctx.fill();
  } else {
    ctx.fillRect(-scrap.w / 2, -scrap.h / 2, scrap.w, scrap.h);
  }
  ctx.restore();
}

/** 完成态便签出现时，在顶部胶带两侧播一次克制的纸签飘落动效。 */
export function TutorialConfetti() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (!visible || typeof window === "undefined") return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setVisible(false);
      return;
    }

    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;

    let width = canvas.clientWidth || 536;
    let height = canvas.clientHeight || 292;
    const syncSize = () => {
      const nextWidth = canvas.clientWidth;
      const nextHeight = canvas.clientHeight;
      if (!nextWidth || !nextHeight) return;
      width = nextWidth;
      height = nextHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    syncSize();
    let scraps = createTopDriftScraps(width);
    let lastTime = performance.now();
    let frame = 0;

    const tick = (now: number) => {
      const dt = Math.min((now - lastTime) / 1000, 0.04);
      lastTime = now;
      ctx.clearRect(0, 0, width, height);

      const remaining: PaperScrap[] = [];
      for (const scrap of scraps) {
        scrap.age += dt;
        if (scrap.age >= scrap.life) continue;
        const damp = Math.pow(AIR_DRAG, dt * 60);
        scrap.vx *= damp;
        scrap.vy = scrap.vy * damp + GRAVITY * dt;
        scrap.x += scrap.vx * dt;
        scrap.y += scrap.vy * dt;
        scrap.rot += scrap.vRot * dt;
        scrap.wobblePhase += scrap.wobbleSpeed * dt;
        drawScrap(ctx, scrap);
        remaining.push(scrap);
      }

      scraps = remaining;
      if (scraps.length > 0) frame = window.requestAnimationFrame(tick);
      else setVisible(false);
    };

    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(syncSize) : undefined;
    observer?.observe(canvas);
    frame = window.requestAnimationFrame(tick);

    return () => {
      observer?.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [visible]);

  if (!visible) return null;
  return <canvas ref={canvasRef} className="tutorial-confetti" aria-hidden="true" />;
}
