import { describe, expect, it } from "vitest";
import { MediaType, SortType, ViewType } from "@/api/types";
import { buildFilters, type BrowseRoute, type FilterContext } from "./filters";

const ctx: FilterContext = { enabledSourceIds: [1, 2], sort: SortType.Provider, useKeywords: false };
const f = (route: BrowseRoute, c = ctx) => buildFilters(route, c);

describe("buildFilters", () => {
  it("live/movies/series use a single media type", () => {
    expect(f({ kind: "live" })).toMatchObject({ media_types: [0], view_type: ViewType.All, source_ids: [1, 2] });
    expect(f({ kind: "movies" }).media_types).toEqual([1]);
    expect(f({ kind: "series" }).media_types).toEqual([2]);
  });

  it("applies the page country only to live/movies/series", () => {
    const c = { ...ctx, country: "FR" };
    expect(f({ kind: "live" }, c).country).toBe("FR");
    expect(f({ kind: "series", view: "categories" }, c).country).toBe("FR");
    expect(f({ kind: "movies" }).country).toBeNull();
    expect(f({ kind: "myList" }, c).country).toBeNull();
    expect(f({ kind: "search", query: "x" }, c).country).toBeNull();
    expect(f({ kind: "category", groupId: 3 }, c).country).toBeNull();
  });

  it("groups versions on movies, series and vod categories only", () => {
    const g = (r: BrowseRoute) => f(r).group_versions;
    expect(g({ kind: "movies" })).toBe(true);
    expect(g({ kind: "series" })).toBe(true);
    expect(g({ kind: "category", types: [1, 2] })).toBe(true);
    expect(g({ kind: "series", view: "categories" })).toBe(false);
    expect(g({ kind: "live" })).toBe(false);
    expect(g({ kind: "search" })).toBe(false);
    expect(g({ kind: "myList" })).toBe(false);
    expect(g({ kind: "category", types: [0] })).toBe(false);
    expect(f({ kind: "movies" }).preferred_version).toBeNull();
    expect(f({ kind: "movies" }, { ...ctx, preferredVersion: "VO" }).preferred_version).toBe("VO");
  });

  it("categories view", () => {
    expect(f({ kind: "live", view: "categories" }).view_type).toBe(ViewType.Categories);
  });

  it("myList maps the tab to a view type", () => {
    expect(f({ kind: "myList", tab: "hidden" })).toMatchObject({ view_type: 4, media_types: [0, 1, 2] });
    expect(f({ kind: "myList", tab: "favorites" }).view_type).toBe(ViewType.Favorites);
    expect(f({ kind: "myList", tab: "history", types: [MediaType.Movie] })).toMatchObject({
      view_type: ViewType.History,
      media_types: [1],
    });
  });

  it("search carries the query and defaults to all types", () => {
    expect(f({ kind: "search", query: "tf1" })).toMatchObject({ query: "tf1", view_type: 0, media_types: [0, 1, 2] });
    expect(f({ kind: "search", query: "x", types: [2] }).media_types).toEqual([2]);
  });

  it("category sets group_id and inherits types", () => {
    expect(f({ kind: "category", groupId: 9, types: [0] })).toMatchObject({
      group_id: 9,
      view_type: ViewType.All,
      media_types: [0],
    });
    expect(f({ kind: "category", groupId: 9 }).media_types).toEqual([0, 1, 2]);
  });

  it("series-seasons targets one source and series", () => {
    expect(f({ kind: "series-seasons", sourceId: 5, seriesId: 12 })).toMatchObject({
      series_id: 12,
      source_ids: [5],
      view_type: ViewType.All,
    });
  });

  it("season sets season and source", () => {
    expect(f({ kind: "season", sourceId: 5, seriesId: 12, seasonId: 3 })).toMatchObject({
      series_id: 12,
      season: 3,
      source_ids: [5],
    });
  });

  it("forwards sort and keywords", () => {
    expect(f({ kind: "live" }, { ...ctx, sort: SortType.AlphabeticalDesc, useKeywords: true })).toMatchObject({
      sort: 1,
      use_keywords: true,
    });
  });
});
