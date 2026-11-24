"use client";

import { motionAvailable } from "@/lib/client/motion";

export function DebugPanel({ slow, onSlow, onRestart }: {
  slow: boolean;
  onSlow: () => void;
  onRestart: () => void;
}) {
  const available = motionAvailable();
  return <aside className="motion-debug" aria-label="首轮发送动画调试">
    <p className="motion-debug-title">调试 · 首轮发送 <span>不调用模型 · 简单淡入</span></p>
    <button className="motion-debug-slow" type="button" aria-pressed={slow} onClick={onSlow}>
      {slow ? "慢放 ×6" : "慢放"}
    </button>
    <button className="motion-debug-replay" type="button" onClick={onRestart}>重播</button>
    {!available && <p className="motion-debug-note">当前浏览器不支持 View Transitions 或已开启减少动态效果，发送后会使用简化淡入。</p>}
  </aside>;
}
