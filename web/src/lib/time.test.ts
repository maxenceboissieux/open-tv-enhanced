import { describe, expect, it } from "vitest";
import { formatClock, timeAgo, timeUntil } from "./time";

const now = 1_700_000_000;

describe("time", () => {
  it("timeUntil", () => {
    expect(timeUntil(now + 12 * 86400, now)).toBe("dans 12 j");
    expect(timeUntil(now + 3 * 3600 + 5, now)).toBe("dans 3 h");
    expect(timeUntil(now + 120, now)).toBe("dans 2 min");
    expect(timeUntil(now + 30, now)).toBe("dans moins d'1 min");
    expect(timeUntil(now - 1, now)).toBe("expiré");
  });
  it("timeAgo", () => {
    expect(timeAgo(now - 300, now)).toBe("il y a 5 min");
    expect(timeAgo(now - 3 * 3600, now)).toBe("il y a 3 h");
    expect(timeAgo(now - 2 * 86400, now)).toBe("il y a 2 j");
    expect(timeAgo(now - 10, now)).toBe("à l'instant");
  });
  it("formatClock", () => {
    expect(formatClock(3600 * 14 + 60 * 5)).toBe("14:05");
  });
});
