import { describe, expect, it } from "vitest";
import type { Channel } from "@/api/types";
import { MediaType } from "@/api/types";
import { pickFeatured } from "./featured";

const ch = (name: string, media_type: number, image: string | null = "img"): Channel =>
  ({ name, media_type, image }) as Channel;

describe("pickFeatured", () => {
  it("prefers favorite movie/serie with image", () => {
    const f = ch("fm", MediaType.Movie);
    const r = pickFeatured({
      favorites: [ch("live", MediaType.Livestream), ch("noimg", MediaType.Movie, null), f],
      history: [ch("hm", MediaType.Movie)],
    });
    expect(r).toBe(f);
  });
  it("then history movie/serie", () => {
    const h = ch("hs", MediaType.Serie);
    expect(pickFeatured({ favorites: [ch("live", MediaType.Livestream)], history: [h] })).toBe(h);
  });
  it("then favorite live", () => {
    const l = ch("live", MediaType.Livestream);
    expect(pickFeatured({ favorites: [l], history: [ch("x", MediaType.Movie, null)] })).toBe(l);
  });
  it("else null", () => {
    expect(pickFeatured({ favorites: [ch("a", MediaType.Livestream, null)], history: [] })).toBeNull();
  });
});
