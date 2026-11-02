import { useEffect } from "react";
import { useQueries, useQueryClient } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";
import { api } from "@/api/commands";
import { MediaType, SortType, ViewType, type Channel, type Filters } from "@/api/types";
import { Hero } from "@/components/media/Hero";
import { LandscapeCard } from "@/components/media/LandscapeCard";
import { LiveTile } from "@/components/media/LiveTile";
import { MediaRow } from "@/components/media/MediaRow";
import { PosterCard } from "@/components/media/PosterCard";
import { ChannelActionMenu } from "@/features/actions/ChannelActionMenu";
import { useActivateChannel } from "@/features/browse/use-activate-channel";
import { useNowPlaying } from "@/hooks/use-now-playing";
import { reportError } from "@/lib/errors";
import { pickFeatured } from "@/lib/featured";
import { useAppStore } from "@/store/app-store";

const ALL = [MediaType.Livestream, MediaType.Movie, MediaType.Serie];

const QUERIES = {
  history: { media_types: ALL, view_type: ViewType.History, sort: SortType.AlphabeticalAsc },
  favoritesLive: { media_types: [MediaType.Livestream], view_type: ViewType.Favorites, sort: SortType.AlphabeticalAsc },
  favoritesVod: { media_types: [MediaType.Movie, MediaType.Serie], view_type: ViewType.Favorites, sort: SortType.AlphabeticalAsc },
  movies: { media_types: [MediaType.Movie], view_type: ViewType.All, sort: SortType.Provider },
  series: { media_types: [MediaType.Serie], view_type: ViewType.All, sort: SortType.Provider },
} as const;
type QueryName = keyof typeof QUERIES;
const NAMES = Object.keys(QUERIES) as QueryName[];

const EMPTY: Channel[] = [];

function episodeOrMovie(c: Channel) {
  if (c.media_type === MediaType.Serie) return "Série";
  return c.episode_num != null || c.series_id != null ? "Épisode" : "Film";
}

export function HomePage() {
  const queryClient = useQueryClient();
  const sourceIds = useAppStore(useShallow((s) => s.enabledSourceIds()));
  const xtreamIds = useAppStore(useShallow((s) => [...s.xtreamSourceIds()]));
  const { activate } = useActivateChannel();

  const results = useQueries({
    queries: NAMES.map((name) => {
      const filters: Filters = {
        query: null,
        source_ids: sourceIds,
        series_id: null,
        group_id: null,
        use_keywords: false,
        season: null,
        page: 1,
        ...QUERIES[name],
        media_types: [...QUERIES[name].media_types],
      };
      return {
        queryKey: ["home", name, filters],
        queryFn: () => api.search(filters),
        refetchOnWindowFocus: false,
      };
    }),
  });
  const rows = Object.fromEntries(NAMES.map((n, i) => [n, results[i].data ?? EMPTY])) as Record<QueryName, Channel[]>;

  const featured = pickFeatured({ favorites: [...rows.favoritesLive, ...rows.favoritesVod], history: rows.history });
  const resume = rows.history.filter((c) => c.media_type !== MediaType.Livestream);
  const liveRow = rows.favoritesLive.length > 0 ? rows.favoritesLive : rows.history.filter((c) => c.media_type === MediaType.Livestream);
  const nowPlaying = useNowPlaying(liveRow, new Set(xtreamIds));

  // Without a hero the content would sit under the fixed, transparent nav: ask TopNav for an opaque background.
  const hasHero = featured != null;
  useEffect(() => {
    if (hasHero) return;
    document.body.dataset.navSolid = "";
    return () => {
      delete document.body.dataset.navSolid;
    };
  }, [hasHero]);

  const toggleList = async (c: Channel) => {
    try {
      await (c.favorite ? api.unfavorite(c.id as number) : api.favorite(c.id as number));
      await queryClient.invalidateQueries({ queryKey: ["home"] });
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="pb-12">
      {featured ? (
        <div className="-mt-16 [&>section]:h-[60vh] [&>section]:min-h-[420px]">
          <Hero channel={featured} onPlay={() => void activate(featured)} onToggleList={() => void toggleList(featured)} />
        </div>
      ) : (
        <div aria-hidden data-testid="home-spacer" className="h-4" />
      )}

      {resume.length > 0 && (
        <MediaRow title="Reprendre">
          {resume.map((c) => (
            <ChannelActionMenu key={c.id} channel={c} view={ViewType.History}>
              {(menu) => <LandscapeCard channel={c} subtitle={episodeOrMovie(c)} menu={menu} onActivate={() => void activate(c)} />}
            </ChannelActionMenu>
          ))}
        </MediaRow>
      )}

      {liveRow.length > 0 && (
        <MediaRow
          title={
            <>
              <span aria-hidden className="mr-1.5 inline-block size-2 animate-pulse rounded-full bg-red-500" />
              En direct maintenant
            </>
          }
        >
          {liveRow.map((c) => (
            <ChannelActionMenu key={c.id} channel={c} view={ViewType.Favorites}>
              {(menu) => (
                <LiveTile channel={c} programme={nowPlaying.get(c.id as number)} menu={menu} onActivate={() => void activate(c)} />
              )}
            </ChannelActionMenu>
          ))}
        </MediaRow>
      )}

      {rows.favoritesVod.length > 0 && (
        <MediaRow title="Ma liste" seeAllHref="/my-list?tab=favorites">
          {rows.favoritesVod.map((c) => (
            <ChannelActionMenu key={c.id} channel={c} view={ViewType.Favorites}>
              {(menu) => <PosterCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
            </ChannelActionMenu>
          ))}
        </MediaRow>
      )}

      {rows.movies.length > 0 && (
        <MediaRow title="Films" seeAllHref="/movies">
          {rows.movies.map((c) => (
            <ChannelActionMenu key={c.id} channel={c} view={ViewType.All}>
              {(menu) => <PosterCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
            </ChannelActionMenu>
          ))}
        </MediaRow>
      )}

      {rows.series.length > 0 && (
        <MediaRow title="Séries" seeAllHref="/series">
          {rows.series.map((c) => (
            <ChannelActionMenu key={c.id} channel={c} view={ViewType.All}>
              {(menu) => <PosterCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
            </ChannelActionMenu>
          ))}
        </MediaRow>
      )}
    </div>
  );
}
