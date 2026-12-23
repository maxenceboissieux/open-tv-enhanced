import { describe, expect, it } from "vitest";
import type { EPG } from "@/api/types";
import { currentProgramme } from "./epg";

const p = (title: string, start: number, now_playing = false): EPG =>
  ({ title, start_timestamp: start, now_playing }) as EPG;
const list = [p("a", 1000), p("b", 2000), p("c", 3000)];

describe("currentProgramme", () => {
  it("picks the running programme with progress", () => {
    expect(currentProgramme(list, 2500)).toEqual({
      title: "b",
      start: 2000,
      end: 3000,
      progress: 0.5,
    });
  });
  it("has no end for the last programme", () => {
    const r = currentProgramme(list, 3500);
    expect(r?.title).toBe("c");
    expect(r?.end).toBeUndefined();
    expect(r?.progress).toBeUndefined();
  });
  it("falls back to now_playing when none started", () => {
    expect(currentProgramme([p("x", 5000, true)], 100)?.title).toBe("x");
    expect(currentProgramme([p("x", 5000)], 100)).toBeNull();
  });
  it("ignores now_playing when one already started", () => {
    expect(currentProgramme([p("a", 1000), p("x", 5000, true)], 2000)?.title).toBe("a");
  });
  it("returns null for empty", () => {
    expect(currentProgramme([], 0)).toBeNull();
  });
});
