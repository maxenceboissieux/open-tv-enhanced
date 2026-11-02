import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { useNowPlaying } from "./use-now-playing";

const ch = (id: number, source: number): Channel => ({
  id,
  name: `c${id}`,
  url: "u",
  group: null,
  image: null,
  media_type: MediaType.Livestream,
  source_id: source,
  stream_id: id,
  favorite: false,
  hidden: false,
});

const wrapper = ({ children }: { children: ReactNode }) =>
  createElement(QueryClientProvider, { client: new QueryClient() }, children);
const epgCalls = () => vi.mocked(invoke).mock.calls.filter((c) => c[0] === "get_epg");
const NOW = Math.floor(Date.now() / 1000);

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async () => [
    { title: "Journal", start_timestamp: NOW - 100, now_playing: true },
  ]);
});

describe("useNowPlaying", () => {
  it("queries at most 12 Xtream channels and never M3U ones", async () => {
    const xtream = Array.from({ length: 20 }, (_, i) => ch(i + 1, 1));
    const m3u = [ch(100, 2), ch(101, 2), ch(102, 2)];
    const { result } = renderHook(() => useNowPlaying([...m3u, ...xtream], new Set([1])), { wrapper });
    await waitFor(() => expect(result.current.size).toBe(12));
    expect(epgCalls()).toHaveLength(12);
    expect(epgCalls().every((c) => (c[1] as { channel: Channel }).channel.source_id === 1)).toBe(true);
    expect(result.current.get(1)?.title).toBe("Journal");
  });

  it("has no entry for a channel whose EPG fails", async () => {
    vi.mocked(invoke).mockImplementation(async (_c, args) => {
      if ((args as { channel: Channel }).channel.id === 1) throw "boom";
      return [{ title: "Journal", start_timestamp: NOW - 100, now_playing: true }];
    });
    const { result } = renderHook(() => useNowPlaying([ch(1, 1), ch(2, 1)], new Set([1])), { wrapper });
    await waitFor(() => expect(result.current.has(2)).toBe(true));
    expect(result.current.has(1)).toBe(false);
  });
});
