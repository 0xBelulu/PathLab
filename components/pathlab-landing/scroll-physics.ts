export const clampProgress = (value: number) => Math.min(1, Math.max(0, value));

export function sceneProgress(top: number, viewport: number) {
  if (viewport <= 0) return 1;
  // Settle while the reader is still arriving, never over the whole reading span.
  return clampProgress((viewport * .91 - top) / (viewport * .63));
}

export function easeToward(current: number, target: number, elapsed: number, lag = 78) {
  if (Math.abs(target - current) < .0015) return target;
  // Frame-rate independent exponential damping with no spring/overshoot.
  return current + (target - current) * -Math.expm1(-Math.min(64, Math.max(0, elapsed)) / lag);
}
