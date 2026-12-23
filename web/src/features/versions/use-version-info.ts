import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/commands";
import { MediaType, type Channel, type VersionInfo } from "@/api/types";

const MAX_CONCURRENT = 4;
let active = 0;
const waiting: (() => void)[] = [];

const next = () => waiting.shift()?.();

/**
 * Runs `task` once one of the MAX_CONCURRENT slots is free (shared by every picker: each request hits the
 * provider). An aborted request leaves the queue, or, if it was already running, settles at once while
 * its slot stays taken until the provider request really ends.
 */
export function limited<T>(task: () => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      signal.removeEventListener("abort", dequeue);
      if (signal.aborted) {
        reject(signal.reason);
        next();
        return;
      }
      active++;
      const abandon = () => reject(signal.reason);
      signal.addEventListener("abort", abandon, { once: true });
      task()
        .then(resolve, reject)
        .finally(() => {
          signal.removeEventListener("abort", abandon);
          active--;
          next();
        });
    };
    const dequeue = () => {
      const i = waiting.indexOf(start);
      if (i >= 0) waiting.splice(i, 1);
      reject(signal.reason);
    };
    if (active < MAX_CONCURRENT) start();
    else {
      waiting.push(start);
      signal.addEventListener("abort", dequeue, { once: true });
    }
  });
}

/** Cache key of a version's info: the provider item it describes (rowids are reused after a refresh). */
export function versionInfoKey(c: Channel) {
  return ["version-info", c.source_id, c.media_type, c.media_type === MediaType.Movie ? c.stream_id : c.url];
}

const NO_INFO: VersionInfo = {
  width: null,
  height: null,
  video_codec: null,
  audio_codec: null,
  audio_channels: null,
  year: null,
  genre: null,
  rating: null,
};

/**
 * Technical info of the given versions, loaded in the background and kept for the session. Only versions
 * whose request settled are in the map; a failed request maps to an empty info (the row keeps what its
 * name tells), so `has(id)` means "done loading".
 */
export function useVersionInfo(channels: Channel[]): Map<number, VersionInfo> {
  return useQueries({
    queries: channels.map((c) => ({
      queryKey: versionInfoKey(c),
      queryFn: ({ signal }: { signal: AbortSignal }) => limited(() => api.getVersionInfo(c), signal),
      staleTime: Infinity,
      gcTime: Infinity,
      retry: false,
      refetchOnWindowFocus: false,
    })),
    combine: (results) => {
      const map = new Map<number, VersionInfo>();
      results.forEach((r, i) => {
        if (r.isSuccess) map.set(channels[i].id as number, { ...NO_INFO, ...r.data });
        else if (r.isError) map.set(channels[i].id as number, NO_INFO);
      });
      return map;
    },
  });
}
