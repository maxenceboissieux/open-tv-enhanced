import { useQuery } from "@tanstack/react-query";
import { api } from "@/api/commands";
import { MediaType, type Channel } from "@/api/types";
import { channelImages } from "@/lib/channel-image";
import { useAppStore } from "@/store/app-store";
import { limited } from "./use-version-info";

/**
 * TMDB poster for a movie/series card whose provider image is unusable (`needed`), once a TMDB key is
 * set. Asked once per title and session; the backend also stores it, so the next list load has it.
 */
export function useTmdbPoster(channel: Channel, needed: boolean): string | null {
  const hasKey = useAppStore((s) => !!s.settings?.tmdb_api_key);
  const vod = channel.media_type === MediaType.Movie || channel.media_type === MediaType.Serie;
  const { data } = useQuery({
    queryKey: ["tmdb-poster", channel.source_id, channel.media_type, channel.name],
    queryFn: ({ signal }) => limited(() => api.resolvePoster(channel.id as number), signal),
    enabled: needed && hasKey && vod && channel.id != null,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
  });
  return data ?? null;
}

/** Image chain of a card: the provider's images, or the TMDB poster when none is usable. */
export function useCardImages(channel: Channel): string[] {
  const images = channelImages(channel);
  const poster = useTmdbPoster(channel, images.length === 0);
  return poster ? [poster] : images;
}
