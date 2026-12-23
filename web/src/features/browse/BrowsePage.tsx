import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocation, useParams, useSearchParams } from "react-router";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { api } from "@/api/commands";
import { MediaType, SortType, ViewType, type Channel } from "@/api/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { belongsToView, patchCachedChannel } from "@/features/actions/cache-patch";
import { SportsRow } from "@/features/sports/SportsRow";
import { VersionPicker } from "@/features/versions/VersionPicker";
import { versionFilters } from "@/features/versions/version-order";
import { useSearch } from "@/hooks/use-search";
import { loadPageCountry, savePageCountry } from "@/lib/countries";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { Billboard, BillboardSkeleton } from "./Billboard";
import { Breadcrumbs } from "./Breadcrumbs";
import { BrowseToolbar } from "./BrowseToolbar";
import { MediaGrid } from "./MediaGrid";
import { useActivateChannel } from "./use-activate-channel";
import { ALL_TYPES, buildFilters, parseTypes, type BrowseKind, type BrowseRoute, type MyListTab } from "./filters";

const TITLES: Partial<Record<BrowseKind, string>> = {
  live: "TV en direct",
  movies: "Films",
  series: "Séries",
  myList: "Ma liste",
};

const EMPTY: Record<MyListTab, string> = {
  favorites: "Aucun favori pour l'instant",
  history: "Aucun historique",
  hidden: "Aucun élément masqué",
};

const TABS: MyListTab[] = ["favorites", "history", "hidden"];
const TAB_LABELS: Record<MyListTab, string> = { favorites: "Favoris", history: "Historique", hidden: "Masqués" };

const num = (v: string | undefined) => (v === undefined ? undefined : Number(v));

export function BrowsePage({ kind }: { kind: BrowseKind }) {
  const { pathname } = useLocation();
  return <BrowseView key={pathname} kind={kind} />;
}

function BrowseView({ kind }: { kind: BrowseKind }) {
  const params = useParams();
  const [sp, setSp] = useSearchParams();
  const queryClient = useQueryClient();
  const enabledSourceIds = useAppStore(useShallow((s) => s.enabledSourceIds()));
  const defaultSort = useAppStore((s) => s.settings?.default_sort);
  const preferredVersion = useAppStore((s) => s.settings?.preferred_version ?? null);
  // Text filter, sort and keywords live in the URL so going back (from a series, a category…)
  // restores them with the history entry
  const sortParam = Number(sp.get("sort") ?? NaN);
  const sort = ([SortType.Provider, SortType.AlphabeticalAsc, SortType.AlphabeticalDesc] as number[]).includes(sortParam)
    ? (sortParam as SortType)
    : ((defaultSort ?? 0) as SortType);
  const useKeywords = sp.get("kw") === "1";
  const localQuery = sp.get("filter") ?? "";
  const setParam = useCallback(
    (key: string, value: string | null) =>
      setSp(
        (prev) => {
          const next = new URLSearchParams(prev);
          if (value == null || value === "") next.delete(key);
          else next.set(key, value);
          return next;
        },
        { replace: true },
      ),
    [setSp],
  );
  const setSort = (s: SortType) => setParam("sort", String(s));
  const setUseKeywords = (v: boolean) => setParam("kw", v ? "1" : null);
  const setLocalQuery = useCallback((q: string) => setParam("filter", q), [setParam]);
  // Each of live/movies/series keeps its own country (BrowseView remounts per pathname)
  const countryPage = kind === "live" || kind === "movies" || kind === "series" ? kind : null;
  // A page never set follows the default country of the settings
  const defaultCountry = useAppStore((s) => s.settings?.default_country ?? null);
  const [pageCountry, setCountryState] = useState(() => (countryPage ? loadPageCountry(countryPage) : null));
  const country = pageCountry === undefined ? defaultCountry : pageCountry;
  const setCountry = (c: string | null) => {
    setCountryState(c);
    if (countryPage) savePageCountry(countryPage, c);
  };
  const [confirmClear, setConfirmClear] = useState(false);
  // Kept after closing so the dialog can animate out
  const [picker, setPicker] = useState<{ card: Channel; open: boolean } | null>(null);

  const tab = TABS.includes(sp.get("tab") as MyListTab) ? (sp.get("tab") as MyListTab) : "favorites";
  const view = sp.get("view") === "categories" ? "categories" : "all";
  const types = parseTypes(sp.get("types")) ?? ALL_TYPES;
  const name = sp.get("name") ?? "";

  const route: BrowseRoute = {
    kind,
    tab,
    view,
    types: parseTypes(sp.get("types")),
    groupId: num(params.groupId),
    sourceId: num(params.sourceId),
    seriesId: num(params.seriesId),
    seasonId: num(params.seasonId),
    query: kind === "search" ? (sp.get("q") ?? "") : localQuery,
  };

  const filters = useMemo(
    () => buildFilters(route, { enabledSourceIds, sort, useKeywords, country, preferredVersion }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, tab, view, sp.get("types"), sp.get("q"), params.groupId, params.sourceId, params.seriesId, params.seasonId, localQuery, enabledSourceIds, sort, useKeywords, country, preferredVersion],
  );

  const required: (keyof BrowseRoute)[] =
    kind === "category"
      ? ["groupId"]
      : kind === "series-seasons"
        ? ["sourceId", "seriesId"]
        : kind === "season"
          ? ["sourceId", "seriesId", "seasonId"]
          : [];
  const invalidParams = required.some((k) => !Number.isFinite(route[k] as number));

  const search = useSearch(filters, !invalidParams && enabledSourceIds.length > 0);
  // Billboard of the week's trends on the Films and Séries grids, while no text filter narrows them
  const hasTmdbKey = useAppStore((s) => !!s.settings?.tmdb_api_key);
  const showBillboard = (kind === "movies" || kind === "series") && view === "all" && !localQuery && hasTmdbKey;
  const featured = useQuery({
    queryKey: ["featured", filters.source_ids, filters.media_types, filters.country, filters.preferred_version],
    queryFn: () => api.featured({ ...filters, query: null, page: 1 }),
    enabled: showBillboard && enabledSourceIds.length > 0,
    staleTime: 30 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const billboardItems = showBillboard ? (featured.data ?? []) : [];
  const { activate } = useActivateChannel(route);
  const openFeatured = (c: Channel) => ((c.versions ?? 0) > 1 ? setPicker({ card: c, open: true }) : void activate(c));
  const toggleFeaturedList = async (c: Channel) => {
    try {
      await (c.favorite ? api.unfavorite(c.id as number) : api.favorite(c.id as number));
      patchCachedChannel(queryClient, c, c.favorite ? "unfavorite" : "favorite");
      await queryClient.invalidateQueries({ queryKey: ["featured"] });
    } catch (e) {
      reportError(e);
    }
  };
  const countries = useQuery({
    queryKey: ["countries", enabledSourceIds, filters.media_types],
    queryFn: () => api.getCountries(enabledSourceIds, filters.media_types ?? []),
    enabled: countryPage != null && enabledSourceIds.length > 0,
    refetchOnWindowFocus: false,
  });
  const { error, errorUpdatedAt, isError, isFetchNextPageError } = search;
  useEffect(() => {
    if (error) reportError(error, "Impossible de charger la liste");
  }, [error, errorUpdatedAt]);
  const items = useMemo(
    () => (search.data?.pages.flat() ?? []).filter((c) => belongsToView(c, filters.view_type as ViewType)),
    [search.data, filters.view_type],
  );
  const { hasNextPage, isFetchingNextPage, fetchNextPage, refetch } = search;
  const loadMore = useCallback(() => {
    if (hasNextPage && !isFetchingNextPage) void fetchNextPage();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  const retry = useCallback(() => {
    if (isFetchNextPageError) void fetchNextPage();
    else void refetch();
  }, [isFetchNextPageError, fetchNextPage, refetch]);

  const q = sp.get("q") ?? "";
  const title =
    kind === "search" ? `Recherche « ${q} »` : (TITLES[kind] ?? (name || "Parcourir"));
  const parent =
    kind === "category" ? "Catégories" : kind === "series-seasons" || kind === "season" ? "Séries" : undefined;
  const emptyMessage = kind === "myList" ? EMPTY[tab] : "Aucun résultat";

  const clearHistory = async () => {
    setConfirmClear(false);
    try {
      await api.clearHistory();
      await queryClient.invalidateQueries({ queryKey: ["search"] });
      await queryClient.invalidateQueries({ queryKey: ["home"] });
      toast.success("Historique vidé");
    } catch (e) {
      reportError(e, "Impossible de vider l'historique");
    }
  };

  const hideAllVersions = async (card: Channel) => {
    try {
      const versions = await api.getVersions(versionFilters(filters, card), card.tmdb as number);
      await api.hideChannels(versions.map((v) => v.id as number));
      await queryClient.invalidateQueries({ queryKey: ["search"] });
      await queryClient.invalidateQueries({ queryKey: ["home"] });
      toast.success(`« ${card.title ?? card.name} » masqué`);
    } catch (e) {
      reportError(e, "Impossible de masquer les versions");
    }
  };

  return (
    <>
    {showBillboard && featured.isLoading ? (
      <BillboardSkeleton />
    ) : (
      billboardItems.length > 0 && (
        <Billboard items={billboardItems} onPlay={openFeatured} onToggleList={(c) => void toggleFeaturedList(c)} />
      )
    )}
    <div className="flex flex-col gap-5 px-6 py-6">
      <Breadcrumbs title={title} parent={parent} showBack={parent !== undefined || kind === "search"} />
      {kind === "live" && view === "all" && !localQuery && (
        // The row brings its own gutters
        <div className="-mx-6 -mt-4">
          <SportsRow sourceIds={enabledSourceIds} country={country ?? "FR"} onPlay={(c) => void activate(c)} />
        </div>
      )}
      {kind === "myList" && (
        <div data-nav-section="first" className="flex items-center justify-between gap-3">
          <Tabs value={tab} onValueChange={(v) => setParam("tab", v)}>
            <TabsList>
              {TABS.map((t) => (
                <TabsTrigger key={t} value={t}>
                  {TAB_LABELS[t]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {tab === "history" && items.length > 0 && (
            <Button variant="outline" size="sm" onClick={() => setConfirmClear(true)}>
              Vider l'historique
            </Button>
          )}
        </div>
      )}
      <BrowseToolbar
        kind={kind}
        filters={filters}
        count={items.length}
        hasNextPage={hasNextPage}
        query={localQuery}
        onQueryChange={setLocalQuery}
        sort={sort}
        onSortChange={setSort}
        useKeywords={useKeywords}
        onKeywordsChange={setUseKeywords}
        view={view}
        onViewChange={(v) => setParam("view", v === "all" ? null : v)}
        types={types}
        onTypesChange={(t) => setParam("types", t.join(","))}
        countries={countryPage ? (countries.data ?? []) : undefined}
        country={country}
        onCountryChange={setCountry}
      />
      {invalidParams ? (
        <p className="py-24 text-center text-zinc-500">Introuvable</p>
      ) : (
      <MediaGrid
        route={route}
        viewType={filters.view_type as ViewType}
        items={items}
        isLoading={search.isLoading}
        hasNextPage={hasNextPage}
        isFetchingNextPage={isFetchingNextPage}
        onLoadMore={loadMore}
        isError={isError}
        isNextPageError={isFetchNextPageError}
        onRetry={retry}
        emptyMessage={emptyMessage}
        onOpenVersions={filters.group_versions ? (card) => setPicker({ card, open: true }) : undefined}
        onHideAllVersions={filters.group_versions ? (card) => void hideAllVersions(card) : undefined}
      />
      )}
      {picker && (
        <VersionPicker
          key={`${picker.card.source_id}-${picker.card.tmdb}`}
          open={picker.open}
          card={picker.card}
          filters={filters}
          onClose={() => setPicker((p) => (p ? { ...p, open: false } : p))}
        />
      )}
      <AlertDialog open={confirmClear} onOpenChange={setConfirmClear}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Vider l'historique ?</AlertDialogTitle>
            <AlertDialogDescription>Tout l'historique de lecture sera supprimé.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={clearHistory}>Vider</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
    </>
  );
}
