import { MediaType, SortType, ViewType, type Filters } from "@/api/types";

export type BrowseKind =
  | "live"
  | "movies"
  | "series"
  | "myList"
  | "search"
  | "category"
  | "series-seasons"
  | "season";

export type MyListTab = "favorites" | "history" | "hidden";

export type BrowseRoute = {
  kind: BrowseKind;
  tab?: MyListTab;
  view?: "all" | "categories";
  groupId?: number;
  sourceId?: number;
  seriesId?: number;
  seasonId?: number;
  query?: string;
  types?: MediaType[];
};

export interface FilterContext {
  enabledSourceIds: number[];
  sort: SortType;
  useKeywords: boolean;
  /** Country picked on the live/movies/series page */
  country?: string | null;
  /** Preferred language of grouped versions ("VF" | "VO") */
  preferredVersion?: string | null;
}

export const ALL_TYPES: MediaType[] = [MediaType.Livestream, MediaType.Movie, MediaType.Serie];

const TAB_VIEW: Record<MyListTab, ViewType> = {
  favorites: ViewType.Favorites,
  history: ViewType.History,
  hidden: ViewType.Hidden,
};

function isVodOnly(types: MediaType[] | undefined): boolean {
  return !!types && types.length > 0 && types.every((t) => t === MediaType.Movie || t === MediaType.Serie);
}

export function buildFilters(route: BrowseRoute, ctx: FilterContext): Omit<Filters, "page"> {
  const base: Omit<Filters, "page"> = {
    query: route.query || null,
    source_ids: ctx.enabledSourceIds,
    media_types: ALL_TYPES,
    view_type: ViewType.All,
    series_id: null,
    group_id: null,
    use_keywords: ctx.useKeywords,
    sort: ctx.sort,
    season: null,
    country: null,
    group_versions: false,
    preferred_version: ctx.preferredVersion ?? null,
  };
  switch (route.kind) {
    case "live":
    case "movies":
    case "series": {
      const type = { live: MediaType.Livestream, movies: MediaType.Movie, series: MediaType.Serie }[route.kind];
      return {
        ...base,
        media_types: [type],
        view_type: route.view === "categories" ? ViewType.Categories : ViewType.All,
        country: ctx.country ?? null,
        group_versions: route.kind !== "live" && route.view !== "categories",
      };
    }
    case "myList":
      return {
        ...base,
        media_types: route.types ?? ALL_TYPES,
        view_type: TAB_VIEW[route.tab ?? "favorites"],
      };
    case "search":
      return { ...base, media_types: route.types ?? ALL_TYPES, view_type: ViewType.All };
    case "category":
      return {
        ...base,
        media_types: route.types ?? ALL_TYPES,
        view_type: ViewType.All,
        group_id: route.groupId ?? null,
        group_versions: isVodOnly(route.types),
      };
    case "series-seasons":
      return {
        ...base,
        view_type: ViewType.All,
        series_id: route.seriesId ?? null,
        source_ids: route.sourceId != null ? [route.sourceId] : base.source_ids,
      };
    case "season":
      return {
        ...base,
        series_id: route.seriesId ?? null,
        season: route.seasonId ?? null,
        source_ids: route.sourceId != null ? [route.sourceId] : base.source_ids,
      };
  }
}

/** Parses the `?types=` URL param (comma-separated MediaType numbers). */
export function parseTypes(raw: string | null): MediaType[] | undefined {
  if (!raw) return undefined;
  const list = raw
    .split(",")
    .map(Number)
    .filter((n) => n === 0 || n === 1 || n === 2);
  return list.length > 0 ? (list as MediaType[]) : undefined;
}
