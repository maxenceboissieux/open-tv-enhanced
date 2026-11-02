import type { InfiniteData, QueryClient } from "@tanstack/react-query";
import { ViewType, type Channel, type Filters } from "@/api/types";

export type CardChange = "favorite" | "unfavorite" | "hide" | "unhide" | "removeFromHistory";

const same = (a: Channel, b: Channel) => a.id === b.id && a.media_type === b.media_type;

/**
 * Whether a (possibly patched) card still belongs to a view. Cached pages are never shrunk, since the
 * infinite-query paging and the server offset depend on their lengths; renderers filter with this instead.
 */
export function belongsToView(channel: Channel, view: ViewType | undefined): boolean {
  if (view === ViewType.Favorites && !channel.favorite) return false;
  if (view === ViewType.Hidden && !channel.hidden) return false;
  if (view !== ViewType.Hidden && channel.hidden) return false;
  if (view === ViewType.History && channel._removedFromHistory) return false;
  return true;
}

/** Views whose membership may now differ (an item could have joined): marked stale, refetched on next mount. */
function mayGain(change: CardChange, view: ViewType | undefined): boolean {
  switch (change) {
    case "favorite":
      return view === ViewType.Favorites;
    case "hide":
      return view === ViewType.Hidden;
    case "unhide":
      return view !== ViewType.Hidden;
    default:
      return false;
  }
}

function patchList(list: Channel[], channel: Channel, change: CardChange): Channel[] {
  if (!list.some((c) => same(c, channel))) return list;
  return list.map((c) => {
    if (!same(c, channel)) return c;
    if (change === "favorite") return { ...c, favorite: true };
    if (change === "unfavorite") return { ...c, favorite: false };
    if (change === "hide") return { ...c, hidden: true };
    if (change === "unhide") return { ...c, hidden: false };
    if (change === "removeFromHistory") return { ...c, _removedFromHistory: true };
    return c;
  });
}

/**
 * Applies a single-card change to every cached search/home result in place (fields only, lengths intact),
 * instead of refetching every loaded page. Queries that may have gained the item are only marked stale (no refetch now).
 */
export function patchCachedChannel(queryClient: QueryClient, channel: Channel, change: CardChange) {
  const cache = queryClient.getQueryCache();
  for (const q of cache.findAll({ queryKey: ["search"] })) {
    const view = (q.queryKey[1] as Filters | undefined)?.view_type as ViewType | undefined;
    queryClient.setQueryData<InfiniteData<Channel[], number>>(q.queryKey, (old) =>
      old ? { ...old, pages: old.pages.map((p) => patchList(p, channel, change)) } : old,
    );
    if (mayGain(change, view)) void queryClient.invalidateQueries({ queryKey: q.queryKey, refetchType: "none" });
  }
  for (const q of cache.findAll({ queryKey: ["home"] })) {
    const view = (q.queryKey[2] as Filters | undefined)?.view_type as ViewType | undefined;
    queryClient.setQueryData<Channel[]>(q.queryKey, (old) => (old ? patchList(old, channel, change) : old));
    if (mayGain(change, view)) {
      // A new favorite must show up in the mounted home favorites rows right away.
      const refetchType = change === "favorite" && view === ViewType.Favorites ? "active" : "none";
      void queryClient.invalidateQueries({ queryKey: q.queryKey, refetchType });
    }
  }
}
