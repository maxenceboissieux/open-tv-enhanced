const ROW_TOLERANCE = 8;

export type NavDirection = "up" | "down" | "left" | "right";

/** Index of the item to focus when moving `dir` from `current`, given item positions in DOM order. */
export function nextFocusIndex(rects: { top: number; left: number }[], current: number, dir: NavDirection): number {
  if (rects.length === 0) return current;
  if (dir === "left") return Math.max(0, current - 1);
  if (dir === "right") return Math.min(rects.length - 1, current + 1);

  // Hover scale shifts an item's top by a few px: tops within ROW_TOLERANCE belong to the same row.
  const sorted = [...new Set(rects.map((r) => r.top))].sort((a, b) => a - b);
  const rows: number[] = [];
  for (const t of sorted) if (rows.length === 0 || t - rows[rows.length - 1] > ROW_TOLERANCE) rows.push(t);
  const rowOf = (top: number) => {
    let r = 0;
    rows.forEach((start, i) => {
      if (top >= start) r = i;
    });
    return r;
  };
  const targetRow = rowOf(rects[current].top) + (dir === "down" ? 1 : -1);
  if (targetRow < 0 || targetRow >= rows.length) return current;

  let best = current;
  let bestDist = Infinity;
  rects.forEach((r, i) => {
    if (rowOf(r.top) !== targetRow) return;
    const dist = Math.abs(r.left - rects[current].left);
    if (dist < bestDist) {
      best = i;
      bestDist = dist;
    }
  });
  return best;
}
