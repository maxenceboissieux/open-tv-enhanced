import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Link, MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { useSectionNavigation } from "@/hooks/use-section-navigation";
import { patchCachedChannel } from "@/features/actions/cache-patch";
import { BrowsePage } from "./BrowsePage";
import { MediaGrid, resetEpisodesFetched } from "./MediaGrid";

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));

const serie: Channel = {
  id: 10,
  name: "Ma Série",
  url: "123",
  group: null,
  image: null,
  media_type: MediaType.Serie,
  source_id: 1,
  favorite: false,
  hidden: false,
};

function Where() {
  useSectionNavigation();
  const l = useLocation();
  return <div data-testid="where">{l.pathname}</div>;
}

function Back() {
  const navigate = useNavigate();
  return <button onClick={() => navigate(-1)}>back</button>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/series" element={<BrowsePage kind="series" />} />
          <Route path="/browse/series/:sourceId/:seriesId" element={<><BrowsePage kind="series-seasons" /><Link to="/series">seasons</Link><Back /></>} />
          <Route path="/browse/category/:groupId" element={<BrowsePage kind="category" />} />
          <Route path="/browse/x/:sourceId/:seriesId" element={<Link to="/series">seasons</Link>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const calls = (cmd: string) => vi.mocked(invoke).mock.calls.filter((c) => c[0] === cmd);

beforeEach(() => {
  vi.mocked(reportError).mockReset();
  resetEpisodesFetched();
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "search" ? [serie] : undefined));
  useAppStore.setState({ settings: null, sources: new Map([[1, { id: 1, enabled: true } as never]]) });
});

afterEach(() => vi.useRealTimers());

describe("BrowsePage", () => {
  it("sends grouped filters on the series page", async () => {
    useAppStore.setState({ settings: { preferred_version: "VO" } as never });
    renderAt("/series");
    await screen.findByRole("button", { name: "Ma Série" });
    expect(calls("search")[0][1]).toMatchObject({ filters: expect.objectContaining({ group_versions: true, preferred_version: "VO" }) });
  });

  it("fetches episodes only once per series", async () => {
    renderAt("/series");
    const card = await screen.findByRole("button", { name: "Ma Série" });
    fireEvent.click(card);
    await screen.findByText("seasons");
    expect(screen.getByTestId("where")).toHaveTextContent("/browse/series/1/123");
    fireEvent.click(screen.getByText("seasons"));
    fireEvent.click(await screen.findByRole("button", { name: "Ma Série" }));
    await screen.findByText("seasons");
    expect(calls("get_episodes")).toHaveLength(1);
  });

  it("debounces search input", async () => {
    vi.useFakeTimers();
    renderAt("/series");
    const input = screen.getByLabelText("Filtrer");
    fireEvent.change(input, { target: { value: "t" } });
    fireEvent.change(input, { target: { value: "tf" } });
    fireEvent.change(input, { target: { value: "tf1" } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(299);
    });
    expect(calls("search").filter((c) => (c[1] as never as { filters: { query: string } }).filters.query === "tf1")).toHaveLength(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(2);
    });
    const withQuery = calls("search").filter((c) => (c[1] as never as { filters: { query: string } }).filters.query === "tf1");
    expect(withQuery).toHaveLength(1);
  });

  it("restores the text filter, sort and keywords after going back from a series", async () => {
    renderAt("/series");
    fireEvent.change(screen.getByLabelText("Filtrer"), { target: { value: "lasso" } });
    fireEvent.click(screen.getByRole("switch", { name: "Mots-clés" }));
    await waitFor(() =>
      expect(calls("search").some((c) => (c[1] as { filters: { query: string; use_keywords: boolean } }).filters.query === "lasso")).toBe(true),
    );
    fireEvent.click(await screen.findByRole("button", { name: "Ma Série" }));
    await screen.findByText("back");
    const before = calls("search").length;
    fireEvent.click(screen.getByText("back"));
    expect(await screen.findByLabelText("Filtrer")).toHaveValue("lasso");
    expect(screen.getByRole("switch", { name: "Mots-clés" })).toBeChecked();
    expect(await screen.findByRole("button", { name: "Ma Série" })).toBeInTheDocument();
    for (const c of calls("search").slice(before)) {
      expect((c[1] as { filters: object }).filters).toMatchObject({ query: "lasso", use_keywords: true, media_types: [MediaType.Serie] });
    }
  });

  it("still navigates when get_episodes fails, without caching", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "get_episodes") throw new Error("boom");
      return cmd === "search" ? [serie] : undefined;
    });
    renderAt("/series");
    fireEvent.click(await screen.findByRole("button", { name: "Ma Série" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/browse/series/1/123"));
    expect(reportError).toHaveBeenCalled();
    fireEvent.click(await screen.findByText("seasons"));
    fireEvent.click(await screen.findByRole("button", { name: "Ma Série" }));
    await waitFor(() => expect(calls("get_episodes")).toHaveLength(2));
  });

  it("ignores re-activation while episodes are being fetched", async () => {
    let release!: () => void;
    vi.mocked(invoke).mockImplementation((cmd: string) =>
      cmd === "get_episodes"
        ? new Promise<void>((r) => (release = r))
        : Promise.resolve(cmd === "search" ? [serie] : undefined),
    );
    renderAt("/series");
    const card = await screen.findByRole("button", { name: "Ma Série" });
    fireEvent.click(card);
    fireEvent.click(card);
    expect(calls("get_episodes")).toHaveLength(1);
    await act(async () => release());
  });

  it("reports an error and does not navigate for a non numeric series url", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "search" ? [{ ...serie, url: "abc" }] : undefined));
    renderAt("/series");
    fireEvent.click(await screen.findByRole("button", { name: "Ma Série" }));
    await waitFor(() => expect(reportError).toHaveBeenCalled());
    expect(screen.getByTestId("where")).toHaveTextContent("/series");
    expect(calls("get_episodes")).toHaveLength(0);
  });

  it("shows an error state with retry when search fails", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "search") throw new Error("down");
      return undefined;
    });
    renderAt("/series");
    expect(await screen.findByRole("button", { name: "Réessayer" })).toBeInTheDocument();
    expect(screen.queryByText("Aucun résultat")).toBeNull();
    expect(reportError).toHaveBeenCalled();
    const before = calls("search").length;
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(calls("search").length).toBeGreaterThan(before));
  });

  it("filters a page by its remembered country and lists the page's countries", async () => {
    localStorage.setItem("country:series", "FR");
    vi.mocked(invoke).mockImplementation(async (cmd: string) =>
      cmd === "search" ? [serie] : cmd === "get_countries" ? [{ code: "FR", count: 29, channels: 400 }, { code: "EX", count: 3, channels: 12 }] : undefined,
    );
    renderAt("/series");
    await screen.findByRole("button", { name: "Ma Série" });
    expect((calls("search")[0][1] as { filters: { country: string } }).filters.country).toBe("FR");
    await waitFor(() => expect(calls("get_countries")).toHaveLength(1));
    expect(calls("get_countries")[0][1]).toEqual({ sourceIds: [1], mediaTypes: [MediaType.Serie] });
    expect(screen.getByRole("combobox", { name: "Pays" })).toHaveTextContent(/^FR · France$/);
    localStorage.clear();
  });

  it("follows the default country until the page picks its own, an explicit Tous included", async () => {
    useAppStore.setState({ settings: { default_country: "FR" } as never });
    vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "search" ? [serie] : cmd === "get_countries" ? [] : undefined));
    const country = () => (calls("search").at(-1)![1] as { filters: { country: string | null } }).filters.country;
    const { unmount } = renderAt("/series");
    await screen.findByRole("button", { name: "Ma Série" });
    expect(country()).toBe("FR");
    unmount();
    localStorage.setItem("country:series", "*");
    renderAt("/series");
    await screen.findByRole("button", { name: "Ma Série" });
    expect(country()).toBeNull();
    localStorage.clear();
  });

  it("hides bulk actions on the series seasons route", async () => {
    renderAt("/browse/series/1/123");
    await screen.findByRole("button", { name: "Ma Série" });
    expect(screen.queryByText("Actions groupées")).toBeNull();
  });

  it("shows bulk actions elsewhere with the new wording", async () => {
    renderAt("/series");
    await screen.findByRole("button", { name: "Ma Série" });
    expect(screen.getByText("Actions groupées")).toBeInTheDocument();
  });

  it("renders Introuvable for invalid route params", () => {
    renderAt("/browse/category/abc");
    expect(screen.getByText("Introuvable")).toBeInTheDocument();
    expect(calls("search")).toHaveLength(0);
  });

  // Two enabled sources share the tmdb: the card (source 2) only counted its own versions
  const grouped: Channel = { ...serie, source_id: 2, title: "Ted Lasso", name: "Ted Lasso_fr", tmdb: 97546, versions: 3 };
  const groupedVersions = [10, 11, 12].map((id) => ({ ...serie, source_id: 2, id, name: `Ted Lasso ${id}`, tmdb: 97546, lang: "VF" }));
  const twoSources = () =>
    useAppStore.setState({
      sources: new Map([
        [1, { id: 1, enabled: true } as never],
        [2, { id: 2, enabled: true } as never],
      ]),
    });
  const scopedTo = (searchFilters: object) => ({
    filters: { ...searchFilters, source_ids: [2], media_types: [MediaType.Serie], page: 1 },
    tmdb: 97546,
  });

  it("opens the picker for a grouped card", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "search") return [grouped];
      if (cmd === "get_versions") return groupedVersions;
      if (cmd === "get_version_info") return new Promise(() => {});
      return undefined;
    });
    twoSources();
    renderAt("/series");
    fireEvent.click(await screen.findByRole("button", { name: "Ted Lasso" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    await waitFor(() => expect(calls("get_versions")).toHaveLength(1));
    const searchFilters = (calls("search")[0][1] as { filters: { source_ids: number[] } }).filters;
    expect(searchFilters.source_ids).toEqual([1, 2]);
    expect(calls("get_versions")[0][1]).toEqual(scopedTo(searchFilters));
    expect(calls("get_episodes")).toHaveLength(0);
  });

  it("arrow keys in the picker never move focus in the grid behind", async () => {
    const other: Channel = { ...serie, id: 20, name: "Autre série" };
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "search") return [grouped, other];
      if (cmd === "get_versions") return groupedVersions;
      if (cmd === "get_version_info") return new Promise(() => {});
      return undefined;
    });
    twoSources();
    renderAt("/series");
    const card = await screen.findByRole("button", { name: "Ted Lasso" });
    const otherCard = screen.getByRole("button", { name: "Autre série" });
    fireEvent.click(card);
    const dialog = await screen.findByRole("dialog");
    await waitFor(() => expect(screen.getAllByTestId("version-row")).toHaveLength(3));
    // The dialog traps focus, so watch the grid's own attempts to move it
    const gridFocus = [vi.spyOn(card, "focus"), vi.spyOn(otherCard, "focus")];
    for (const row of screen.getAllByTestId("version-row")) {
      for (const key of ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp"]) {
        row.focus();
        fireEvent.keyDown(row, { key });
        expect(dialog).toContainElement(document.activeElement as HTMLElement);
      }
    }
    for (const spy of gridFocus) expect(spy).not.toHaveBeenCalled();
  });

  it("hide all versions removes the card", async () => {
    let hidden = false;
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "search") return hidden ? [] : [grouped];
      if (cmd === "get_versions") return groupedVersions;
      if (cmd === "hide_channels") hidden = true;
      return undefined;
    });
    twoSources();
    renderAt("/series");
    fireEvent.contextMenu(await screen.findByRole("button", { name: "Ted Lasso" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Masquer toutes les versions" }));
    await waitFor(() => expect(calls("hide_channels")).toHaveLength(1));
    expect(calls("hide_channels")[0][1]).toEqual({ ids: [10, 11, 12] });
    expect(calls("get_versions")).toHaveLength(1);
    const searchFilters = (calls("search")[0][1] as { filters: { source_ids: number[] } }).filters;
    expect(searchFilters.source_ids).toEqual([1, 2]);
    expect(calls("get_versions")[0][1]).toEqual(scopedTo(searchFilters));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Ted Lasso" })).not.toBeInTheDocument());
  });
});

describe("MediaGrid infinite scroll", () => {
  const original = globalThis.IntersectionObserver;
  afterEach(() => {
    globalThis.IntersectionObserver = original;
  });
  const renderGrid = (isNextPageError: boolean, onLoadMore: () => void) => {
    globalThis.IntersectionObserver = class {
      constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.cb([{ isIntersecting: true }]);
      }
      disconnect() {}
    } as never;
    const client = new QueryClient();
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <MediaGrid
            route={{ kind: "series" }}
            viewType={0}
            items={[serie]}
            isLoading={false}
            hasNextPage
            isFetchingNextPage={false}
            onLoadMore={onLoadMore}
            isError
            isNextPageError={isNextPageError}
            onRetry={() => {}}
            emptyMessage="x"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  };

  it("does not auto-load while the next page is in error", () => {
    const onLoadMore = vi.fn();
    renderGrid(true, onLoadMore);
    expect(onLoadMore).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeInTheDocument();
  });

  it("auto-loads otherwise", () => {
    const onLoadMore = vi.fn();
    renderGrid(false, onLoadMore);
    expect(onLoadMore).toHaveBeenCalled();
  });

  it("moves between the toolbar and the grid with Up/Down", async () => {
    renderAt("/series");
    const card = await screen.findByRole("button", { name: "Ma Série" });
    card.focus();
    fireEvent.keyDown(card, { key: "ArrowUp" });
    expect(screen.getByRole("searchbox", { name: "Filtrer" })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(card).toHaveFocus();
  });

  it("favoriting a card updates it without refetching the list", async () => {
    renderAt("/series");
    const card = await screen.findByRole("button", { name: "Ma Série" });
    const before = calls("search").length;
    fireEvent.contextMenu(card);
    fireEvent.click(await screen.findByText("Ajouter à ma liste"));
    await waitFor(() => expect(calls("favorite_channel")).toHaveLength(1));
    fireEvent.contextMenu(screen.getByRole("button", { name: "Ma Série" }));
    expect(await screen.findByText("Retirer de ma liste")).toBeInTheDocument();
    expect(calls("search")).toHaveLength(before);
  });
});

describe("MediaGrid keys", () => {
  it("renders an item that appears twice across pages only once", () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <MediaGrid
            route={{ kind: "series" }}
            viewType={0}
            items={[serie, { ...serie }, { ...serie, media_type: MediaType.Movie }]}
            isLoading={false}
            hasNextPage={false}
            isFetchingNextPage={false}
            onLoadMore={() => {}}
            isError={false}
            isNextPageError={false}
            onRetry={() => {}}
            emptyMessage="x"
          />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    expect(screen.getAllByRole("button", { name: "Ma Série" })).toHaveLength(2);
  });
});

describe("cards leaving a view", () => {
  const original = globalThis.IntersectionObserver;
  afterEach(() => {
    globalThis.IntersectionObserver = original;
  });
  const fav = (i: number): Channel => ({ ...serie, id: i, name: `Fav ${i}`, media_type: MediaType.Movie, favorite: true });
  const page1 = Array.from({ length: 36 }, (_, i) => fav(i + 1));

  function renderList() {
    globalThis.IntersectionObserver = class {
      constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
      observe() {
        this.cb([{ isIntersecting: true }]);
      }
      disconnect() {}
    } as never;
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd !== "search") return undefined;
      return (args as { filters: { page: number } }).filters.page === 1 ? page1 : [fav(100)];
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/my-list"]}>
          <Routes>
            <Route path="/my-list" element={<BrowsePage kind="myList" />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    return client;
  }
  const cachedPages = (client: QueryClient) =>
    client.getQueryCache().findAll({ queryKey: ["search"] })[0]?.state.data as { pages: Channel[][] };

  it("unfavoriting in the favorites view hides the card but keeps the cached page intact", async () => {
    const client = renderList();
    await screen.findByRole("button", { name: "Fav 5" });
    await screen.findByRole("button", { name: "Fav 100" });
    act(() => patchCachedChannel(client, fav(5), "unfavorite"));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Fav 5" })).toBeNull());
    expect(cachedPages(client).pages[0]).toHaveLength(36);
  });

  it("keeps fetching and shows no empty state when every loaded card left the view but a next page exists", async () => {
    const client = renderList();
    await screen.findByRole("button", { name: "Fav 5" });
    await screen.findByRole("button", { name: "Fav 100" });
    act(() => page1.forEach((c) => patchCachedChannel(client, c, "unfavorite")));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Fav 5" })).toBeNull());
    expect(screen.queryByText("Aucun favori pour l'instant")).toBeNull();
    expect(cachedPages(client).pages[0]).toHaveLength(36);
    expect(screen.getByRole("button", { name: "Fav 100" })).toBeInTheDocument();
  });
});
