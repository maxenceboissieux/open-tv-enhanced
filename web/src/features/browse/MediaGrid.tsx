import { useEffect, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, Inbox, Loader2 } from "lucide-react";
import { useNavigate } from "react-router";
import { api } from "@/api/commands";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { MediaCard } from "@/components/media/MediaCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ChannelActionMenu } from "@/features/actions/ChannelActionMenu";
import { usePlay } from "@/features/actions/use-play";
import { useGridNavigation } from "@/hooks/use-grid-navigation";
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

interface MediaGridProps {
  route: BrowseRoute;
  viewType: ViewType;
  items: Channel[];
  isLoading: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
  isError: boolean;
  isNextPageError: boolean;
  onRetry: () => void;
  emptyMessage: string;
}

export function MediaGrid({
  route,
  viewType,
  items,
  isLoading,
  hasNextPage,
  isFetchingNextPage,
  onLoadMore,
  isError,
  isNextPageError,
  onRetry,
  emptyMessage,
}: MediaGridProps) {
  const navigate = useNavigate();
  const { play } = usePlay();
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [showTop, setShowTop] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
  const inFlight = useRef(new Set<number>());
  const gridRef = useRef<HTMLDivElement>(null);
  useGridNavigation(gridRef);
  const focusedFirst = useRef(false);
  const focusFirst = route.kind === "category" || route.kind === "series-seasons" || route.kind === "season";
  useEffect(() => {
    if (!focusFirst || focusedFirst.current || isLoading || items.length === 0) return;
    focusedFirst.current = true;
    const a = document.activeElement as HTMLElement | null;
    if (a && (["INPUT", "TEXTAREA", "SELECT"].includes(a.tagName) || a.isContentEditable)) return;
    gridRef.current?.querySelector<HTMLElement>("[data-nav-item]")?.focus();
  }, [focusFirst, isLoading, items.length]);

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 300);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage || isFetchingNextPage || isNextPageError) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadMore();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, isNextPageError, onLoadMore, items.length]);

  const types = (route.types ?? DEFAULT_TYPES[route.kind] ?? ALL_TYPES).join(",");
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
        navigate(`/browse/season/${route.sourceId}/${route.seriesId}/${channel.id}${q(channel.name)}`);
        return;
      default:
        await play(channel);
    }
  };

  const compact = items.some((c) => c.media_type === MediaType.Movie || c.media_type === MediaType.Serie || c.media_type === MediaType.Season);
  const min = compact || (isLoading && route.kind !== "live") ? 150 : 220;
  const gridStyle = { gridTemplateColumns: `repeat(auto-fill, minmax(${min}px, 1fr))` };

  if (isError && items.length === 0) {
    return (
      <div role="alert" className="flex flex-col items-center gap-3 py-24 text-zinc-400">
        <AlertTriangle className="size-12" />
        <p>Impossible de charger la liste.</p>
        <Button variant="outline" onClick={onRetry}>
          Réessayer
        </Button>
      </div>
    );
  }

  if (!isLoading && items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-3 py-24 text-zinc-500">
        <Inbox className="size-12" />
        <p>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
      <div ref={gridRef} className="grid gap-4 [&_[data-nav-item]]:w-full" style={gridStyle}>
        {isLoading
          ? Array.from({ length: 18 }, (_, i) => (
              <Skeleton key={i} data-testid="grid-skeleton" className={min === 150 ? "aspect-[2/3]" : "h-20"} />
            ))
          : items.map((c, i) => (
              <div key={`${c.id}-${i}`} className="relative">
                <ChannelActionMenu channel={c} view={viewType}>
                  {(menu) => <MediaCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
                </ChannelActionMenu>
                {loadingId != null && loadingId === c.id && (
                  <div className="absolute inset-0 z-30 flex items-center justify-center rounded-lg bg-black/60">
                    <Loader2 className="size-6 animate-spin" aria-label="Chargement des épisodes" />
                  </div>
                )}
              </div>
            ))}
      </div>
      <div ref={sentinel} aria-hidden className="h-8" />
      {isNextPageError && !isFetchingNextPage && (
        <div className="flex justify-center py-4">
          <Button variant="outline" size="sm" onClick={onRetry}>
            Réessayer
          </Button>
        </div>
      )}
      {isFetchingNextPage && (
        <div className="flex justify-center py-4">
          <Loader2 className="size-5 animate-spin text-zinc-500" />
        </div>
      )}
      {showTop && (
        <Button
          size="icon"
          aria-label="Retour en haut"
          className="fixed right-6 bottom-6 z-40 rounded-full"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          <ArrowUp className="size-5" />
        </Button>
      )}
    </>
  );
}
