import { act, renderHook } from "@testing-library/react";
import { save } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { reportError } from "@/lib/errors";
import { usePlaybackStore } from "@/store/playback-store";
import { queryClient } from "@/lib/query-client";
import { usePlay } from "./use-play";

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));

const channel: Channel = {
  id: 7,
  name: "Chan/1",
  url: "http://x",
  group: null,
  image: null,
  media_type: MediaType.Livestream,
  source_id: 3,
  favorite: false,
  hidden: false,
};
const settings = (always_ask_save: boolean) => ({ always_ask_save }) as never;

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(save).mockReset();
  vi.mocked(reportError).mockReset();
  usePlaybackStore.setState({ playing: new Set() });
  useAppStore.setState({ settings: settings(false), isContainer: false });
});

describe("usePlay", () => {
  it("cancels when clicking a channel already playing", async () => {
    let release!: () => void;
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      cmd === "play" ? new Promise<void>((r) => (release = r)) : Promise.resolve(undefined),
    );
    const { result } = renderHook(() => usePlay());
    let first!: Promise<void>;
    await act(async () => {
      first = result.current.play(channel);
    });
    expect(usePlaybackStore.getState().isPlaying(7)).toBe(true);
    await act(async () => {
      await result.current.play(channel);
    });
    expect(invoke).toHaveBeenCalledWith("cancel_play", { sourceId: 3, channelId: 7 });
    await act(async () => {
      release();
      await first;
    });
    expect(usePlaybackStore.getState().isPlaying(7)).toBe(false);
  });

  it("resets playing state and reports when mpv fails", async () => {
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      cmd === "play" ? Promise.reject("boom") : Promise.resolve(undefined),
    );
    const { result } = renderHook(() => usePlay());
    await act(async () => {
      await result.current.play(channel);
    });
    expect(usePlaybackStore.getState().isPlaying(7)).toBe(false);
    expect(reportError).toHaveBeenCalledWith("boom");
    expect(invoke).toHaveBeenCalledWith("add_last_watched", { id: 7 });
  });

  it("refreshes the home rows once playback ended", async () => {
    vi.mocked(invoke).mockResolvedValue(undefined);
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    const { result } = renderHook(() => usePlay());
    await act(async () => {
      await result.current.play(channel);
    });
    await vi.waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["home"] }));
    spy.mockRestore();
  });

  it("asks for a path when always_ask_save", async () => {
    useAppStore.setState({ settings: settings(true) });
    vi.mocked(save).mockResolvedValue(null);
    const { result } = renderHook(() => usePlay());
    await act(async () => {
      await result.current.play(channel, { record: true });
    });
    expect(save).toHaveBeenCalledTimes(1);
    const opts = vi.mocked(save).mock.calls[0][0]!;
    expect(opts.defaultPath).toMatch(/^Chan_1_\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.mp4$/);
    expect(invoke).not.toHaveBeenCalledWith("play", expect.anything());
  });
});
