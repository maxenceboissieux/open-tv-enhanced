import { describe, expect, it } from "vitest";
import { MediaType, type Channel, type VersionInfo } from "@/api/types";
import { orderVersions, qualityLabel, techLabel } from "./version-order";

const v = (id: number, lang: string, extra: Partial<Channel> = {}): Channel => ({
  id,
  name: `v${id}`,
  url: null,
  group: null,
  image: null,
  media_type: MediaType.Movie,
  favorite: false,
  hidden: false,
  lang,
  ...extra,
});

const info = (o: Partial<VersionInfo>): VersionInfo => ({
  width: null,
  height: null,
  video_codec: null,
  audio_codec: null,
  audio_channels: null,
  year: null,
  genre: null,
  rating: null,
  ...o,
});

const ids = (cs: Channel[]) => cs.map((c) => c.id);

describe("orderVersions", () => {
  it("preferred first, then VF/VOSTFR/MULTI-ST, then VO EN, others folded", () => {
    const list = [v(1, "ES"), v(2, "VO EN"), v(3, "VF"), v(4, "MULTI-ST", { has_preferred: true }), v(5, "VOSTFR"), v(6, "?")];
    const { main, others } = orderVersions(list, new Map());
    expect(ids(main)).toEqual([4, 3, 5, 2]);
    expect(ids(others)).toEqual([1, 6]);
  });

  it("higher quality first within a bucket", () => {
    const a = orderVersions([v(1, "VF"), v(2, "VF")], new Map([[1, info({ height: 720 })], [2, info({ height: 1080 })]]));
    expect(ids(a.main)).toEqual([2, 1]);
    const b = orderVersions([v(1, "VF"), v(2, "VF", { uhd: true })], new Map([[1, info({ height: 1080 })]]));
    expect(ids(b.main)).toEqual([2, 1]);
    // 3840x1600 (4K scope) beats 2560x1700 (1080p class) although its height is lower
    const c = orderVersions(
      [v(1, "VF"), v(2, "VF")],
      new Map([[1, info({ width: 2560, height: 1700 })], [2, info({ width: 3840, height: 1600 })]]),
    );
    expect(ids(c.main)).toEqual([2, 1]);
  });
});

describe("qualityLabel", () => {
  it("maps the known height, uhd flag or nothing", () => {
    expect(qualityLabel(v(1, "VF"), info({ height: 2160 }))).toBe("4K");
    expect(qualityLabel(v(1, "VF", { uhd: true }))).toBe("4K");
    expect(qualityLabel(v(1, "VF"), info({ height: 1080 }))).toBe("1080p");
    expect(qualityLabel(v(1, "VF"), info({ height: 720 }))).toBe("720p");
    expect(qualityLabel(v(1, "VF"), info({ height: 576 }))).toBe("SD");
    expect(qualityLabel(v(1, "VF"), info({}))).toBeNull();
  });

  it("reads wide formats from the width too", () => {
    expect(qualityLabel(v(1, "VF"), info({ width: 1920, height: 960 }))).toBe("1080p");
    expect(qualityLabel(v(1, "VF"), info({ width: 1920, height: 800 }))).toBe("1080p");
    expect(qualityLabel(v(1, "VF"), info({ width: 3840, height: 1600 }))).toBe("4K");
    expect(qualityLabel(v(1, "VF"), info({ width: 1280, height: 536 }))).toBe("720p");
    expect(qualityLabel(v(1, "VF"), info({ width: 720, height: 576 }))).toBe("SD");
    expect(qualityLabel(v(1, "VF"), info({ width: 1920 }))).toBe("1080p");
    expect(qualityLabel(v(1, "VF"))).toBeNull();
  });
});

describe("techLabel", () => {
  it("joins codec and audio", () => {
    expect(techLabel(info({ video_codec: "hevc", audio_channels: 6 }))).toBe("HEVC · 5.1");
    expect(techLabel(info({ video_codec: "h264", audio_channels: 2 }))).toBe("H.264 · stéréo");
    expect(techLabel(info({ audio_channels: 8 }))).toBe("8 canaux");
    expect(techLabel(info({ video_codec: "av1" }))).toBe("AV1");
    expect(techLabel(info({}))).toBeNull();
    expect(techLabel(undefined)).toBeNull();
  });
});
