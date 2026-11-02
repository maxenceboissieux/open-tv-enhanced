import { QueryClient } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { MediaType, ViewType, type Channel } from "@/api/types";
import { patchCachedChannel } from "./cache-patch";

const ch = (id: number, extra: Partial<Channel> = {}): Channel => ({
  id, name: `c${id}`, url: "u", group: null, image: null, media_type: MediaType.Movie, source_id: 1, favorite: false, hidden: false, ...extra,
});
const seed = (client: QueryClient, view: ViewType, pages: Channel[][]) => {
  client.setQueryData(["search", { view_type: view }], { pages, pageParams: pages.map((_, i) => i + 1) });
  return ["search", { view_type: view }];
};
const pagesOf = (client: QueryClient, key: unknown[]) =>
  (client.getQueryData(key) as { pages: Channel[][] }).pages;

it("patches the favorite flag across pages and removes it from the favorites view on unfavorite", () => {
  const client = new QueryClient();
  const all = seed(client, ViewType.All, [[ch(1), ch(2, { favorite: true })], [ch(3)]]);
  const favs = seed(client, ViewType.Favorites, [[ch(2, { favorite: true })]]);
  client.setQueryData(["home", "favs", { view_type: ViewType.Favorites }], [ch(2, { favorite: true })]);
  patchCachedChannel(client, ch(2, { favorite: true }), "unfavorite");
  expect(pagesOf(client, all)[0][1].favorite).toBe(false);
  expect(pagesOf(client, favs)[0]).toEqual([]);
  expect(client.getQueryData(["home", "favs", { view_type: ViewType.Favorites }])).toEqual([]);
});

it("hide removes from non-hidden views, history removal only from history, and does not match other media types", () => {
  const client = new QueryClient();
  const all = seed(client, ViewType.All, [[ch(1), ch(1, { media_type: MediaType.Serie })]]);
  const hist = seed(client, ViewType.History, [[ch(1)]]);
  patchCachedChannel(client, ch(1), "hide");
  expect(pagesOf(client, all)[0].map((c) => c.media_type)).toEqual([MediaType.Serie]);
  expect(pagesOf(client, hist)[0]).toEqual([]);
  const all2 = seed(client, ViewType.All, [[ch(1)]]);
  const hist2 = seed(client, ViewType.History, [[ch(1)]]);
  patchCachedChannel(client, ch(1), "removeFromHistory");
  expect(pagesOf(client, all2)[0]).toHaveLength(1);
  expect(pagesOf(client, hist2)[0]).toEqual([]);
});

it("marks views that may gain the item stale without refetching", () => {
  const client = new QueryClient();
  const favs = seed(client, ViewType.Favorites, [[ch(9)]]);
  patchCachedChannel(client, ch(1), "favorite");
  expect(client.getQueryState(favs)?.isInvalidated).toBe(true);
});
