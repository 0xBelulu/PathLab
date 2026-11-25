'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { registerViewportEntrance } from './viewport-motion';

export function MotionScene({ className, children }: { className?: string; children: ReactNode }) {
  const node = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (node.current) return registerViewportEntrance(node.current);
  }, []);

  return <div ref={node} className={className} data-motion="static">{children}</div>;
}
