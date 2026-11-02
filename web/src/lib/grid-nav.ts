export type NavDirection = "up" | "down" | "left" | "right";

/** Index of the item to focus when moving `dir` from `current`, given item positions in DOM order. */
export function nextFocusIndex(rects: { top: number; left: number }[], current: number, dir: NavDirection): number {
  if (rects.length === 0) return current;
  if (dir === "left") return Math.max(0, current - 1);
  if (dir === "right") return Math.min(rects.length - 1, current + 1);

  const tops = [...new Set(rects.map((r) => r.top))].sort((a, b) => a - b);
  const row = tops.indexOf(rects[current].top);
  const targetTop = tops[dir === "down" ? row + 1 : row - 1];
  if (targetTop === undefined) return current;

  let best = current;
  let bestDist = Infinity;
  rects.forEach((r, i) => {
    if (r.top !== targetTop) return;
    const dist = Math.abs(r.left - rects[current].left);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  });
  return best;
}
