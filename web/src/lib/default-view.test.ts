import { describe, expect, it } from "vitest";
import { DEFAULT_VIEW_OPTIONS, routeForDefaultView } from "./default-view";

describe("routeForDefaultView", () => {
  it.each([
    [0, "/"],
    [1, "/my-list?tab=favorites"],
    [2, "/live?view=categories"],
    [3, "/"],
    [4, "/"],
    [undefined, "/"],
    [null, "/"],
    [99, "/"],
  ])("%s -> %s", (v, r) => expect(routeForDefaultView(v)).toBe(r));
  it("exposes 3 options", () => {
    expect(DEFAULT_VIEW_OPTIONS.map((o) => o.value)).toEqual([0, 1, 2]);
  });
});
