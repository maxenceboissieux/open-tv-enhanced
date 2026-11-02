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
  });
});
