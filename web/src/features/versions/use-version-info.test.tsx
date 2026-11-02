import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { limited, useVersionInfo } from "./use-version-info";

const movie = (id: number, stream_id: number): Channel => ({
  id,
  name: `Film ${stream_id}`,
  url: `http://x/${stream_id}.mp4`,
  group: null,
  image: null,
  media_type: MediaType.Movie,
  source_id: 1,
  stream_id,
  favorite: false,
  hidden: false,
});

beforeEach(() => {
  vi.mocked(invoke).mockReset();
});

describe("useVersionInfo", () => {
  it("does not reuse a channel id's info for another provider item", async () => {
    vi.mocked(invoke).mockImplementation(async (_cmd: string, args?: unknown) => {
      const { channel } = args as { channel: Channel };
      return { height: channel.stream_id === 10 ? 1080 : 720 };
    });
    const client = new QueryClient();
    const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result, rerender } = renderHook(({ list }) => useVersionInfo(list), {
      wrapper,
      initialProps: { list: [movie(1, 10)] },
    });
    await waitFor(() => expect(result.current.get(1)?.height).toBe(1080));
    // After a refresh, rowid 1 belongs to another film
    rerender({ list: [movie(1, 20)] });
    await waitFor(() => expect(result.current.get(1)?.height).toBe(720));
    expect(vi.mocked(invoke)).toHaveBeenCalledTimes(2);
  });
});

describe("limited", () => {
  it("keeps an aborted request's slot until the request really ends", async () => {
    const pending: (() => void)[] = [];
    let started = 0;
    const task = () => {
      started++;
      return new Promise<void>((resolve) => pending.push(resolve));
    };
    const controllers = Array.from({ length: 5 }, () => new AbortController());
    const results = controllers.map((c) => limited(task, c.signal).catch((e: unknown) => e));
    expect(started).toBe(4);

    controllers[0].abort("gone");
    // The caller is released right away...
    expect(await results[0]).toBe("gone");
    // ...but the provider request is still running, so the queued one waits
    await Promise.resolve();
    expect(started).toBe(4);

    pending[0]();
    await waitFor(() => expect(started).toBe(5));
    pending.slice(1).forEach((resolve) => resolve());
    await Promise.all(results);
  });

  it("drops a request aborted while queued", async () => {
    const pending: (() => void)[] = [];
    let started = 0;
    const task = () => {
      started++;
      return new Promise<void>((resolve) => pending.push(resolve));
    };
    const controllers = Array.from({ length: 6 }, () => new AbortController());
    const results = controllers.map((c) => limited(task, c.signal).catch((e: unknown) => e));
    controllers[4].abort("gone");
    expect(await results[4]).toBe("gone");
    pending[0]();
    await waitFor(() => expect(started).toBe(5));
    pending.slice(1).forEach((resolve) => resolve());
    await Promise.all([results[0], results[1], results[2], results[3], results[5]]);
    expect(started).toBe(5);
  });
});
