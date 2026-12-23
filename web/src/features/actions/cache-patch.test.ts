import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { belongsToView, patchCachedChannel } from "./cache-patch";

const ch = (id: number, extra: Partial<Channel> = {}): Channel => ({
  id, name: `c${id}`, url: "u", group: null, image: null, media_type: MediaType.Movie, source_id: 1, favorite: false, hidden: false, ...extra,
});
const seed = (client: QueryClient, view: ViewType, pages: Channel[][]) => {
  client.setQueryData(["search", { view_type: view }], { pages, pageParams: pages.map((_, i) => i + 1) });
  return ["search", { view_type: view }];
};
const pagesOf = (client: QueryClient, key: unknown[]) =>
  (client.getQueryData(key) as { pages: Channel[][] }).pages;

it("patches fields in place without shrinking any cached list", () => {
  const client = new QueryClient();
  const all = seed(client, ViewType.All, [[ch(1), ch(2, { favorite: true })], [ch(3)]]);
  const favs = seed(client, ViewType.Favorites, [[ch(2, { favorite: true })]]);
  const homeKey = ["home", "favs", { view_type: ViewType.Favorites }];
  client.setQueryData(homeKey, [ch(2, { favorite: true })]);
  patchCachedChannel(client, ch(2, { favorite: true }), "unfavorite");
  expect(pagesOf(client, all)[0][1].favorite).toBe(false);
  expect(pagesOf(client, favs)[0]).toEqual([expect.objectContaining({ id: 2, favorite: false })]);
  expect(client.getQueryData(homeKey)).toEqual([expect.objectContaining({ id: 2, favorite: false })]);
});

it("hide / unhide / removeFromHistory only update the matching card (same media type) and keep page sizes", () => {
  const client = new QueryClient();
  const all = seed(client, ViewType.All, [[ch(1), ch(1, { media_type: MediaType.Serie })]]);
  const hist = seed(client, ViewType.History, [[ch(1)]]);
  patchCachedChannel(client, ch(1), "hide");
  expect(pagesOf(client, all)[0].map((c) => c.hidden)).toEqual([true, false]);
  expect(pagesOf(client, hist)[0]).toEqual([expect.objectContaining({ hidden: true })]);
  patchCachedChannel(client, ch(1), "unhide");
  expect(pagesOf(client, all)[0][0].hidden).toBe(false);
  patchCachedChannel(client, ch(1), "removeFromHistory");
  expect(pagesOf(client, hist)[0]).toEqual([expect.objectContaining({ _removedFromHistory: true })]);
  expect(pagesOf(client, all)[0]).toHaveLength(2);
});

it("a full page stays full when a card is hidden", () => {
  const client = new QueryClient();
  const page = Array.from({ length: 36 }, (_, i) => ch(i + 1));
  const all = seed(client, ViewType.All, [page]);
  patchCachedChannel(client, ch(36), "hide");
  expect(pagesOf(client, all)[0]).toHaveLength(36);
});

describe("belongsToView", () => {
  it.each([
    [ViewType.Favorites, { favorite: false }, false],
    [ViewType.Favorites, { favorite: true }, true],
    [ViewType.Hidden, { hidden: false }, false],
    [ViewType.Hidden, { hidden: true }, true],
    [ViewType.All, { hidden: true }, false],
    [ViewType.History, { hidden: true }, false],
    [ViewType.History, { _removedFromHistory: true as const }, false],
    [ViewType.All, { _removedFromHistory: true as const }, true],
    [undefined, {}, true],
  ])("view %s with %j -> %s", (view, extra, expected) => {
    expect(belongsToView(ch(1, extra), view)).toBe(expected);
  });
});

it("actively refetches home favorites rows on favorite from home", () => {
  const client = new QueryClient();
  const homeKey = ["home", "favoritesVod", { view_type: ViewType.Favorites }];
  const moviesKey = ["home", "movies", { view_type: ViewType.All }];
  client.setQueryData(homeKey, []);
  client.setQueryData(moviesKey, [ch(1)]);
  const spy = vi.spyOn(client, "invalidateQueries");
  patchCachedChannel(client, ch(1), "favorite");
  expect(spy).toHaveBeenCalledWith({ queryKey: homeKey, refetchType: "active" });
  expect(spy).not.toHaveBeenCalledWith(expect.objectContaining({ queryKey: moviesKey }));
});

it("marks views that may gain the item stale without refetching", () => {
  const client = new QueryClient();
  const favs = seed(client, ViewType.Favorites, [[ch(9)]]);
  patchCachedChannel(client, ch(1), "favorite");
  expect(client.getQueryState(favs)?.isInvalidated).toBe(true);
});
