import { beforeEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@tauri-apps/api/core";
import { api } from "./commands";
import type { Channel } from "./types";

const ch = { name: "c", media_type: 0, favorite: false } as Channel;

describe("api", () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset();
    vi.mocked(invoke).mockResolvedValue(undefined);
  });

  it.each([
    ["toggleSource", () => api.toggleSource(5, true), "toggle_source", { value: true, sourceId: 5 }],
    ["cancelPlay", () => api.cancelPlay(1, 42), "cancel_play", { sourceId: 1, channelId: 42 }],
    ["favorite", () => api.favorite(42), "favorite_channel", { channelId: 42 }],
    ["removeEpg", () => api.removeEpg("e1"), "remove_epg", { epgId: "e1" }],
    [
      "deleteCustomGroup",
      () => api.deleteCustomGroup(3, 7, true),
      "delete_custom_group",
      { id: 3, newId: 7, doChannelsUpdate: true },
    ],
    [
      "importFile",
      () => api.importFile("/a.otv", 2, "x"),
      "import",
      { path: "/a.otv", sourceId: 2, nameOverride: "x" },
    ],
    ["abortDownload", () => api.abortDownload(1, "d1"), "abort_download", { sourceId: 1, downloadId: "d1" }],
    ["play", () => api.play(ch, false), "play", { channel: ch, record: false, recordPath: undefined }],
  ])("%s calls the right command", async (_n, call, name, args) => {
    await call();
    expect(invoke).toHaveBeenCalledWith(name, args);
  });
});
