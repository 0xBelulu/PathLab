export type DeskSection = "start" | "map" | "studio" | "about";
export type DeskDirection = "forward" | "back";
export type DeskMotionState = {
  section: DeskSection;
  motion?: DeskDirection;
  fromAbout: boolean;
  seq: number;
};

const deskOrder: Record<DeskSection, number> = { start: 0, map: 1, studio: 2, about: 3 };

/** 计算「探索 → 地图 → 工作室 → 关于」三联工位切换的相对方向。 */
export function deskDirection(from: DeskSection | undefined, to: DeskSection): DeskDirection | undefined {
  if (!from || from === to) return undefined;
  return deskOrder[to] > deskOrder[from] ? "forward" : "back";
}

export function nextDeskMotion(current: DeskMotionState, next: DeskSection): DeskMotionState {
  if (current.section === next) return current;
  return {
    section: next,
    motion: deskDirection(current.section, next),
    fromAbout: current.section === "about",
    seq: current.seq + 1,
  };
}
