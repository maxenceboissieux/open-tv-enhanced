import { describe, expect, it } from "vitest";
import { kickoffLabel } from "./when";

const at = (y: number, m: number, d: number, h: number, min: number) => new Date(y, m - 1, d, h, min).getTime() / 1000;

describe("kickoffLabel", () => {
  const now = new Date(2026, 10, 11, 23, 30);

  it("gives the hour alone for today", () => {
    expect(kickoffLabel(at(2026, 11, 11, 20, 45), now)).toBe("20:45");
  });

  it("says tomorrow by the calendar day, not by the hours left", () => {
    expect(kickoffLabel(at(2026, 11, 12, 0, 30), now)).toBe("Demain 00:30");
    expect(kickoffLabel(at(2026, 11, 12, 20, 45), now)).toBe("Demain 20:45");
  });

  it("names the weekday beyond", () => {
    expect(kickoffLabel(at(2026, 11, 13, 21, 0), now)).toBe("ven. 21:00");
  });

  it("adds the date from three days on", () => {
    expect(kickoffLabel(at(2026, 12, 26, 13, 30), new Date(2026, 11, 23, 12, 0))).toBe("sam. 26 déc. 13:30");
  });
});
