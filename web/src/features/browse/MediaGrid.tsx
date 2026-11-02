import { useEffect, useRef, useState } from "react";
import { ArrowUp, Inbox, Loader2 } from "lucide-react";
import { useNavigate } from "react-router";
import { api } from "@/api/commands";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { MediaCard } from "@/components/media/MediaCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ChannelActionMenu } from "@/features/actions/ChannelActionMenu";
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

interface MediaGridProps {
  route: BrowseRoute;
  viewType: ViewType;
  items: Channel[];
  isLoading: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  onLoadMore: () => void;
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
  emptyMessage,
}: MediaGridProps) {
  const navigate = useNavigate();
  const { play } = usePlay();
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [showTop, setShowTop] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onScroll = () => setShowTop(window.scrollY > 300);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    const el = sentinel.current;
    if (!el || !hasNextPage || isFetchingNextPage) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) onLoadMore();
      },
      { rootMargin: "400px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, onLoadMore, items.length]);

  const types = (route.types ?? DEFAULT_TYPES[route.kind] ?? ALL_TYPES).join(",");
  const q = (name: string) => `?name=${encodeURIComponent(name)}`;

  const activate = async (channel: Channel) => {
    switch (channel.media_type) {
      case MediaType.Group:
        navigate(`/browse/category/${channel.id}?types=${types}&name=${encodeURIComponent(channel.name)}`);
        return;
      case MediaType.Serie: {
        const id = channel.id as number;
        if (!episodesFetched.has(id)) {
          setLoadingId(id);
          try {
            await api.getEpisodes(channel);
            episodesFetched.add(id);
          } catch (e) {
            reportError(e, "Impossible de charger la série");
            return;
          } finally {
            setLoadingId(null);
          }
        }
        navigate(`/browse/series/${channel.source_id}/${Number(channel.url)}${q(channel.name)}`);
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
      <div className="grid gap-4 [&_[data-nav-item]]:w-full" style={gridStyle}>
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
