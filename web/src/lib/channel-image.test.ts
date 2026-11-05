import { describe, expect, it } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { channelImages } from "./channel-image";

const ch = (media_type: MediaType, logo: string | null, image: string | null) =>
  ({ media_type, logo, image }) as unknown as Channel;

describe("channelImages", () => {
  it("lists logo then image for live channels", () => {
    expect(channelImages(ch(MediaType.Livestream, "a", "b"))).toEqual(["a", "b"]);
  });
  it("skips an empty logo", () => {
    expect(channelImages(ch(MediaType.Livestream, "", "b"))).toEqual(["b"]);
  });
  it("skips duplicates", () => {
    expect(channelImages(ch(MediaType.Livestream, "b", "b"))).toEqual(["b"]);
  });
  it("ignores the logo for non-live channels", () => {
    expect(channelImages(ch(MediaType.Movie, "a", "b"))).toEqual(["b"]);
    expect(channelImages(ch(MediaType.Movie, "", "https://image.tmdb.org/t/p/w600_and_h900_bestv2"))).toEqual([]);
    expect(channelImages(ch(MediaType.Movie, "", "https://image.tmdb.org/t/p/w600/x.jpg"))).toEqual(["https://image.tmdb.org/t/p/w600/x.jpg"]);
    expect(channelImages(ch(MediaType.Movie, "", "https://image.tmdb.org/t/p/w185/s.jpg"))).toEqual([
      "https://image.tmdb.org/t/p/w780/s.jpg",
      "https://image.tmdb.org/t/p/w185/s.jpg",
    ]);
  });
});
