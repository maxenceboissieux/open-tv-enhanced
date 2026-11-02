import { useRef, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "@/api/commands";
import { MediaType, type Channel } from "@/api/types";
import { usePlay } from "@/features/actions/use-play";
import { reportError } from "@/lib/errors";
import { ALL_TYPES, type BrowseRoute } from "./filters";

/** Session cache of series whose episodes were already fetched (keyed by series channel id). */
const episodesFetched = new Set<number>();
export function resetEpisodesFetched() {
  episodesFetched.clear();
}

const DEFAULT_TYPES: Partial<Record<BrowseRoute["kind"], number[]>> = {
  live: [MediaType.Livestream],
  movies: [MediaType.Movie],
  series: [MediaType.Serie],
};

/** Card activation shared by the browse grid and the home page. `route` is absent on the home page. */
export function useActivateChannel(route?: BrowseRoute) {
  const navigate = useNavigate();
  const { play } = usePlay();
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const inFlight = useRef(new Set<number>());

  const types = (route?.types ?? (route && DEFAULT_TYPES[route.kind]) ?? ALL_TYPES).join(",");
  const q = (name: string) => `?name=${encodeURIComponent(name)}`;

  const activate = async (channel: Channel) => {
    switch (channel.media_type) {
      case MediaType.Group:
        navigate(`/browse/category/${channel.id}?types=${types}&name=${encodeURIComponent(channel.name)}`);
        return;
      case MediaType.Serie: {
        const id = channel.id as number;
        const seriesId = Number(channel.url);
        if (channel.url == null || channel.url === "" || !Number.isFinite(seriesId)) {
          reportError(`Identifiant de série invalide : ${channel.url}`, "Impossible d'ouvrir la série");
          return;
        }
        if (inFlight.current.has(id)) return;
        if (!episodesFetched.has(id)) {
          inFlight.current.add(id);
          setLoadingId(id);
          try {
            await api.getEpisodes(channel);
            episodesFetched.add(id);
          } catch (e) {
            // Parity with Angular: still navigate so stored seasons stay reachable.
            reportError(e, "Impossible de charger les épisodes");
          } finally {
            inFlight.current.delete(id);
            setLoadingId(null);
          }
        }
        navigate(`/browse/series/${channel.source_id}/${seriesId}${q(channel.name)}`);
        return;
      }
      case MediaType.Season:
        if (route?.sourceId == null || route.seriesId == null) {
          reportError("Saison sans série parente", "Impossible d'ouvrir la saison");
          return;
        }
        navigate(`/browse/season/${route?.sourceId}/${route?.seriesId}/${channel.id}${q(channel.name)}`);
        return;
      default:
        await play(channel);
    }
  };

  return { activate, loadingId };
}
