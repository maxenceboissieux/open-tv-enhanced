import { describe, expect, it } from "vitest";
import { nextFocusIndex } from "./grid-nav";

// 3 columns x 2 rows: indexes 0..2 on top row, 3..5 on second row.
const grid = [0, 1, 2, 3, 4, 5].map((i) => ({ top: i < 3 ? 0 : 100, left: (i % 3) * 100 }));

describe("nextFocusIndex", () => {
  it("treats tops a few px apart (hover scale) as the same row", () => {
    const scaled = grid.map((r, i) => (i === 1 ? { ...r, top: r.top - 6 } : r));
    expect(nextFocusIndex(scaled, 1, "down")).toBe(4);
    expect(nextFocusIndex(scaled, 4, "up")).toBe(1);
    expect(nextFocusIndex(scaled, 0, "down")).toBe(3);
    expect(nextFocusIndex(scaled, 3, "up")).toBe(0);
    expect(nextFocusIndex(scaled, 1, "up")).toBe(1);
  });
  it("moves right", () => expect(nextFocusIndex(grid, 0, "right")).toBe(1));
  it("moves down", () => expect(nextFocusIndex(grid, 1, "down")).toBe(4));
  it("moves up", () => expect(nextFocusIndex(grid, 4, "up")).toBe(1));
  it("stays when no row below", () => expect(nextFocusIndex(grid, 4, "down")).toBe(4));
  it("stays when no row above", () => expect(nextFocusIndex(grid, 1, "up")).toBe(1));
  it("clamps left at 0", () => expect(nextFocusIndex(grid, 0, "left")).toBe(0));
  it("clamps right at the end", () => expect(nextFocusIndex(grid, 5, "right")).toBe(5));
  it("picks the closest item on an incomplete last row", () => {
    const rects = grid.slice(0, 5); // last row has 2 items: 3, 4
    expect(nextFocusIndex(rects, 2, "down")).toBe(4);
  });
});
