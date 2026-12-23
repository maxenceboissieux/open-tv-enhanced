import { describe, expect, it } from "vitest";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { getAvailableActions } from "./channel-actions";

const ch = (media_type: MediaType, extra: Partial<Channel> = {}): Channel => ({
  id: 1,
  name: "x",
  url: "http://x",
  group: null,
  image: null,
  media_type,
  source_id: 1,
  favorite: false,
  hidden: false,
  ...extra,
});
const ctx = { view: ViewType.All, isCustom: false, isXtream: false, isDownloading: false };

describe("getAvailableActions", () => {
  it("lists livestream actions for a non-custom Xtream channel", () => {
    expect(getAvailableActions(ch(MediaType.Livestream), { ...ctx, isXtream: true })).toEqual([
      "favorite",
      "hide",
      "record",
      "epg",
      "restream",
      "copyUrl",
    ]);
  });
  it("lists movie actions in history view", () => {
    expect(getAvailableActions(ch(MediaType.Movie), { ...ctx, view: ViewType.History })).toEqual([
      "removeFromHistory",
      "download",
      "copyUrl",
    ]);
  });
  it("uses unfavorite/unhide/cancelDownload according to state", () => {
    expect(
      getAvailableActions(ch(MediaType.Movie, { favorite: true, hidden: true }), { ...ctx, isDownloading: true }),
    ).toEqual(["unfavorite", "unhide", "cancelDownload", "copyUrl"]);
  });
  it("lists exactly edit/share/delete for a custom group in categories view", () => {
    expect(
      getAvailableActions(ch(MediaType.Group), { ...ctx, view: ViewType.Categories, isCustom: true }),
    ).toEqual(["edit", "share", "delete"]);
  });
  it("offers hide for a non-custom group", () => {
    expect(getAvailableActions(ch(MediaType.Group), ctx)).toEqual(["hide"]);
  });
  it("has neither favorite nor copyUrl for a season", () => {
    const a = getAvailableActions(ch(MediaType.Season), ctx);
    expect(a).not.toContain("favorite");
    expect(a).not.toContain("copyUrl");
  });
});
