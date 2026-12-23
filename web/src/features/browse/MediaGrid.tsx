import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ArrowUp, Inbox, Loader2, MoreHorizontal } from "lucide-react";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { MediaCard } from "@/components/media/MediaCard";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ChannelActionMenu } from "@/features/actions/ChannelActionMenu";
import { useGridNavigation } from "@/hooks/use-grid-navigation";
import { useActivateChannel } from "./use-activate-channel";
import type { BrowseRoute } from "./filters";

export { resetEpisodesFetched } from "./use-activate-channel";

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
  /** Click on a grouped card (several versions). Without it, every card behaves as usual. */
  onOpenVersions?: (channel: Channel) => void;
  onHideAllVersions?: (channel: Channel) => void;
}

/** Single-entry menu of a grouped card, replacing the per-channel actions. */
function GroupedActionMenu({ channel, onHideAll, children }: { channel: Channel; onHideAll: () => void; children: (menu: React.ReactNode) => React.ReactNode }) {
  const label = "Masquer toutes les versions";
  const menu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          aria-label={`Actions pour ${channel.title ?? channel.name}`}
          className="flex size-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
        >
          <MoreHorizontal className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onHideAll}>{label}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="relative">{children(menu)}</div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={onHideAll}>{label}</ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  );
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
  onOpenVersions,
  onHideAllVersions,
}: MediaGridProps) {
  const { activate, loadingId } = useActivateChannel(route);
  const [showTop, setShowTop] = useState(false);
  const sentinel = useRef<HTMLDivElement>(null);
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

  // Stable keys; pages can overlap when the list shifts between fetches, so drop repeated items.
  const unique = useMemo(() => {
    const seen = new Set<string>();
    return items.filter((c) => {
      const k = `${c.media_type}-${c.id}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [items]);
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

  // With cards filtered out of a view, more pages may still hold items: keep the sentinel mounted and fetching.
  if (!isLoading && items.length === 0 && !hasNextPage) {
    return (
      <div className="flex flex-col items-center gap-3 py-24 text-zinc-500">
        <Inbox className="size-12" />
        <p>{emptyMessage}</p>
      </div>
    );
  }

  return (
    <>
      <div ref={gridRef} data-nav-section="" className="grid gap-4 [&_[data-nav-item]]:w-full" style={gridStyle}>
        {isLoading
          ? Array.from({ length: 18 }, (_, i) => (
              <Skeleton key={i} data-testid="grid-skeleton" className={min === 150 ? "aspect-[2/3]" : "h-20"} />
            ))
          : unique.map((c) => (
              <div key={`${c.media_type}-${c.id}`} className="relative">
                {onOpenVersions && (c.versions ?? 0) > 1 ? (
                  <GroupedActionMenu channel={c} onHideAll={() => onHideAllVersions?.(c)}>
                    {(menu) => <MediaCard channel={c} menu={menu} onActivate={() => onOpenVersions(c)} />}
                  </GroupedActionMenu>
                ) : (
                  <ChannelActionMenu channel={c} view={viewType}>
                    {(menu) => <MediaCard channel={c} menu={menu} onActivate={() => void activate(c)} />}
                  </ChannelActionMenu>
                )}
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
