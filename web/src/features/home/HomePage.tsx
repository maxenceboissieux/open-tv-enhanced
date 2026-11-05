import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router";
import { Inbox } from "lucide-react";
import { useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";
import { api } from "@/api/commands";
import { MediaType, SortType, ViewType, type Channel, type Filters } from "@/api/types";
import { Hero } from "@/components/media/Hero";
import { Billboard } from "@/features/browse/Billboard";
import { LandscapeCard } from "@/components/media/LandscapeCard";
import { LiveTile } from "@/components/media/LiveTile";
import { MediaRow } from "@/components/media/MediaRow";
import { PosterCard } from "@/components/media/PosterCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ChannelActionMenu } from "@/features/actions/ChannelActionMenu";
import { belongsToView, patchCachedChannel } from "@/features/actions/cache-patch";
import { useActivateChannel } from "@/features/browse/use-activate-channel";
import { VersionPicker } from "@/features/versions/VersionPicker";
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
// Catalogue rows follow the default country; history and favorites are the user's own picks
const BY_COUNTRY: ReadonlySet<QueryName> = new Set(["movies", "series"]);
const NAMES = Object.keys(QUERIES) as QueryName[];

const EMPTY: Channel[] = [];

/** Filters of a trending row: grouped versions, like the movies/series grid */
function trendingFilters(sourceIds: number[], type: MediaType | MediaType[], country: string | null, preferred: string | null): Filters {
  return {
    query: null,
    source_ids: sourceIds,
    media_types: Array.isArray(type) ? type : [type],
    view_type: ViewType.All,
    page: 1,
    series_id: null,
    group_id: null,
    use_keywords: false,
    sort: SortType.Provider,
    season: null,
    country,
    group_versions: true,
    preferred_version: preferred,
  };
}

function episodeOrMovie(c: Channel) {
  if (c.media_type === MediaType.Serie) return "Série";
  return c.episode_num != null || c.series_id != null ? "Épisode" : "Film";
}

export function HomePage() {
  const queryClient = useQueryClient();
  const sourceIds = useAppStore(useShallow((s) => s.enabledSourceIds()));
  const xtreamIds = useAppStore(useShallow((s) => [...s.xtreamSourceIds()]));
  const defaultCountry = useAppStore((s) => s.settings?.default_country ?? null);
  const preferred = useAppStore((s) => s.settings?.preferred_version ?? null);
  const hasTmdbKey = useAppStore((s) => !!s.settings?.tmdb_api_key);
  const [picker, setPicker] = useState<{ card: Channel; filters: Filters; open: boolean } | null>(null);

  // The week's TMDB trends found in the catalogue; without a key (null) or a match, the rows below
  // fall back to the provider's first titles
  const trendFilters = useMemo(
    () => ({
      movies: trendingFilters(sourceIds, MediaType.Movie, defaultCountry, preferred),
      series: trendingFilters(sourceIds, MediaType.Serie, defaultCountry, preferred),
      // Billboard: movies and series together
      both: trendingFilters(sourceIds, [MediaType.Movie, MediaType.Serie], defaultCountry, preferred),
    }),
    [sourceIds, defaultCountry, preferred],
  );
  const trendOptions = (f: Filters) => ({
    queryKey: ["home", "trending", f],
    queryFn: () => api.trending(f),
    enabled: hasTmdbKey && sourceIds.length > 0,
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const trendingMovies = useQuery(trendOptions(trendFilters.movies)).data ?? null;
  const trendingSeries = useQuery(trendOptions(trendFilters.series)).data ?? null;
  const billboard =
    useQuery({
      // Not under "home": its items are not channel lists the card patches could touch
      queryKey: ["featured", "home", trendFilters.both],
      queryFn: () => api.featured(trendFilters.both),
      enabled: hasTmdbKey && sourceIds.length > 0,
      staleTime: 30 * 60 * 1000,
      refetchOnWindowFocus: false,
    }).data ?? [];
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
        country: BY_COUNTRY.has(name) ? defaultCountry : null,
      };
      return {
        queryKey: ["home", name, filters],
        queryFn: () => api.search(filters),
        refetchOnWindowFocus: false,
        enabled: sourceIds.length > 0,
      };
    }),
  });
  // Cached rows keep removed cards (patched in place); drop the ones that left their view.
  const rows = Object.fromEntries(
    NAMES.map((n, i) => [n, (results[i].data ?? EMPTY).filter((c) => belongsToView(c, QUERIES[n].view_type))]),
  ) as Record<QueryName, Channel[]>;

  const anyError = results.some((r) => r.isError);
  useEffect(() => {
    if (anyError) reportError("Impossible de charger une partie de l'accueil");
  }, [anyError]);
  const allEmpty = NAMES.every((n) => rows[n].length === 0);
  const pending = results.some((r) => r.isLoading);

  const featured = pickFeatured({ favorites: [...rows.favoritesLive, ...rows.favoritesVod], history: rows.history });
  const resume = rows.history.filter((c) => c.media_type !== MediaType.Livestream);
  const liveRow = rows.favoritesLive.length > 0 ? rows.favoritesLive : rows.history.filter((c) => c.media_type === MediaType.Livestream);
  const nowPlaying = useNowPlaying(liveRow, new Set(xtreamIds));

  // Without a hero the content would sit under the fixed, transparent nav: ask TopNav for an opaque background.
  const hasHero = featured != null || billboard.length > 0;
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
      patchCachedChannel(queryClient, c, c.favorite ? "unfavorite" : "favorite");
      await queryClient.invalidateQueries({ queryKey: ["featured"] });
    } catch (e) {
      reportError(e);
    }
  };

  return (
    <div className="pb-12">
      {billboard.length > 0 ? (
        <Billboard
          mixed
          items={billboard}
          onPlay={(c) => ((c.versions ?? 0) > 1 ? setPicker({ card: c, filters: trendFilters.both, open: true }) : void activate(c))}
          onToggleList={(c) => void toggleList(c)}
        />
      ) : featured ? (
        <div className="-mt-16 [&>section]:h-[60vh] [&>section]:min-h-[420px]">
          <Hero channel={featured} onPlay={() => void activate(featured)} onToggleList={() => void toggleList(featured)} />
        </div>
      ) : (
        <div aria-hidden data-testid="home-spacer" className="h-4" />
      )}

      {allEmpty && pending && (
        <div className="space-y-6 px-6 pt-4" aria-busy>
          {[0, 1].map((i) => (
            <div key={i} data-testid="home-skeleton">
              <Skeleton className="mb-2 h-5 w-40" />
              <div className="flex gap-3">
                {Array.from({ length: 6 }, (_, j) => (
                  <Skeleton key={j} className="aspect-video w-[260px] shrink-0" />
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {allEmpty && !pending && (
        <div className="flex flex-col items-center gap-3 py-24 text-zinc-500">
          <Inbox className="size-12" />
          <p>Rien à afficher pour l'instant</p>
          <div className="flex gap-2">
            <Button asChild variant="outline">
              <Link to="/live">Parcourir la TV en direct</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/movies">Films</Link>
            </Button>
          </div>
        </div>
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

      {trendingMovies && trendingMovies.length > 0 ? (
        <TrendingRow title="Films tendance cette semaine" seeAllHref="/movies" channels={trendingMovies} onOpen={(c) => (
          (c.versions ?? 0) > 1 ? setPicker({ card: c, filters: trendFilters.movies, open: true }) : void activate(c)
        )} />
      ) : (
        rows.movies.length > 0 && (
          <MediaRow title="Films" seeAllHref="/movies">
            {rows.movies.map((c) => (
              <ChannelActionMenu key={c.id} channel={c} view={ViewType.All}>
                {(menu) => <PosterCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
              </ChannelActionMenu>
            ))}
          </MediaRow>
        )
      )}

      {trendingSeries && trendingSeries.length > 0 ? (
        <TrendingRow title="Séries tendance cette semaine" seeAllHref="/series" channels={trendingSeries} onOpen={(c) => (
          (c.versions ?? 0) > 1 ? setPicker({ card: c, filters: trendFilters.series, open: true }) : void activate(c)
        )} />
      ) : (
        rows.series.length > 0 && (
          <MediaRow title="Séries" seeAllHref="/series">
            {rows.series.map((c) => (
              <ChannelActionMenu key={c.id} channel={c} view={ViewType.All}>
                {(menu) => <PosterCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
              </ChannelActionMenu>
            ))}
          </MediaRow>
        )
      )}

      {picker && (
        <VersionPicker
          key={`${picker.card.source_id}-${picker.card.tmdb}`}
          open={picker.open}
          card={picker.card}
          filters={picker.filters}
          onClose={() => setPicker((p) => (p ? { ...p, open: false } : p))}
        />
      )}
    </div>
  );
}

/** TMDB order; a title with several versions opens the picker */
function TrendingRow({ title, seeAllHref, channels, onOpen }: { title: string; seeAllHref: string; channels: Channel[]; onOpen: (c: Channel) => void }) {
  return (
    <MediaRow title={title} seeAllHref={seeAllHref}>
      {channels.map((c) => (
        <ChannelActionMenu key={c.id} channel={c} view={ViewType.All}>
          {(menu) => <PosterCard channel={c} menu={menu} onActivate={() => onOpen(c)} />}
        </ChannelActionMenu>
      ))}
    </MediaRow>
  );
}
