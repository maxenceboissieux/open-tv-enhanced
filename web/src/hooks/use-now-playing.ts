import { useEffect, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import { api } from "@/api/commands";
import { MediaType, type Channel } from "@/api/types";
import { currentProgramme } from "@/lib/epg";

const MAX_CHANNELS = 12;

export function useNowPlaying(channels: Channel[], xtreamSourceIds: Set<number>) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 60_000);
    return () => clearInterval(t);
  }, []);

  const eligible = channels
    .filter(
      (c) =>
        c.media_type === MediaType.Livestream &&
        c.id != null &&
        c.source_id != null &&
        xtreamSourceIds.has(c.source_id) &&
        c.stream_id != null,
    )
    .slice(0, MAX_CHANNELS);

  const results = useQueries({
    queries: eligible.map((channel) => ({
      queryKey: ["epg", channel.id],
      queryFn: () => api.getEpg(channel),
      staleTime: 5 * 60_000,
      retry: 0,
      refetchOnWindowFocus: false,
    })),
  });

  // useQueries returns a new array each render; key the memo on the data itself.
  const data = results.map((r) => r.data);
  return useMemo(() => {
    const map = new Map<number, ReturnType<typeof currentProgramme>>();
    eligible.forEach((c, i) => {
      const epgs = data[i];
      if (epgs) map.set(c.id as number, currentProgramme(epgs, now));
    });
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, ...data, eligible.map((c) => c.id).join(",")]);
}
