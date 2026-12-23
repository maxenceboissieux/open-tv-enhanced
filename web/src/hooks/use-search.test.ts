import { describe, expect, it } from "vitest";
import type { Channel } from "@/api/types";
import { getNextPageParam } from "./use-search";

const page = (n: number) => Array.from({ length: n }, () => ({}) as Channel);

describe("getNextPageParam", () => {
  it("stops on a short page", () => {
    expect(getNextPageParam(page(35), [page(36), page(35)])).toBeUndefined();
  });
  it("returns the next page number after full pages", () => {
    expect(getNextPageParam(page(36), [page(36), page(36)])).toBe(3);
  });
  it("caps at page 255 (u8 on the backend)", () => {
    const pages = Array.from({ length: 255 }, () => page(36));
    expect(getNextPageParam(page(36), pages)).toBeUndefined();
    expect(getNextPageParam(page(36), pages.slice(1))).toBe(255);
  });
});
