import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { MemoryRouter } from "react-router";
import { reportError } from "@/lib/errors";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, ViewType, type Channel, type Filters } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { useSectionNavigation } from "@/hooks/use-section-navigation";
import { HomePage } from "./HomePage";

function NavHome() {
  useSectionNavigation();
  return <HomePage />;
}

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));

const live: Channel = {
  id: 5,
  name: "Chaine Live",
  url: "u",
  group: null,
  image: null,
  media_type: MediaType.Livestream,
  source_id: 1,
  stream_id: 5,
  favorite: false,
  hidden: false,
};

function mockSearch(fn: (f: Filters) => Channel[]) {
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
    if (cmd === "search") return fn((args as { filters: Filters }).filters);
    return [];
  });
}

function renderHome(Page: React.ComponentType = HomePage) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <Page />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(reportError).mockReset();
  useAppStore.setState({ settings: null, sources: new Map([[1, { id: 1, enabled: true, source_type: 2 } as never]]) });
});

describe("HomePage", () => {
  it("hides empty rows", async () => {
    mockSearch((f) =>
      f.view_type === ViewType.All && f.media_types?.[0] === MediaType.Movie
        ? [{ ...live, id: 9, name: "Un Film", media_type: MediaType.Movie }]
        : [],
    );
    renderHome();
    await screen.findByText("Un Film");
    expect(screen.queryByText("Reprendre")).not.toBeInTheDocument();
    expect(screen.queryByText("Ma liste")).not.toBeInTheDocument();
    expect(screen.queryByText("En direct maintenant")).not.toBeInTheDocument();
    expect(screen.getByText("Films")).toBeInTheDocument();
  });

  it("filters the catalogue rows by the default country, not history or favorites", async () => {
    useAppStore.setState({ settings: { default_country: "FR" } as never });
    const seen: Filters[] = [];
    mockSearch((f) => {
      seen.push(f);
      return [];
    });
    renderHome();
    await waitFor(() => expect(seen).toHaveLength(5));
    const country = (v: ViewType, t: MediaType) =>
      seen.find((f) => f.view_type === v && f.media_types?.[0] === t)?.country;
    expect(country(ViewType.All, MediaType.Movie)).toBe("FR");
    expect(country(ViewType.All, MediaType.Serie)).toBe("FR");
    expect(country(ViewType.Favorites, MediaType.Livestream)).toBeNull();
    expect(country(ViewType.History, MediaType.Livestream)).toBeNull();
  });

  it("keeps the provider's first titles only for the side the banner has no top for", async () => {
    useAppStore.setState({ settings: { tmdb_api_key: "k", default_country: "FR" } as never });
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      const f = (args as { filters: Filters } | undefined)?.filters;
      if (cmd === "featured") {
        return f!.media_types?.[0] === MediaType.Movie
          ? [{ channel: { ...live, id: 20, name: "Tendance", title: "Tendance", versions: 1, media_type: MediaType.Movie }, rank: 1, backdrop: null, logo: null, overview: null, rating: null, year: null, genres: [] }]
          : [];
      }
      if (cmd === "search" && f?.view_type === ViewType.All) return [{ ...live, id: 30 + f.media_types![0], name: `Fournisseur ${f.media_types![0]}`, media_type: f.media_types![0] }];
      return [];
    });
    renderHome();
    expect(await screen.findByRole("heading", { name: "Tendance" })).toBeInTheDocument();
    expect(screen.queryByText("Films tendance cette semaine")).toBeNull();
    expect(screen.queryByText(`Fournisseur ${MediaType.Movie}`)).toBeNull();
    // No top for series: the provider row stays
    expect(await screen.findByText(`Fournisseur ${MediaType.Serie}`)).toBeInTheDocument();
  });

  it("shows the top films and top series side by side in place of the hero once a TMDB key is set", async () => {
    useAppStore.setState({ settings: { tmdb_api_key: "k" } as never });
    const featuredTypes: (number[] | null | undefined)[] = [];
    const entry = (id: number, name: string, media_type: MediaType) => ({
      channel: { ...live, id, name, title: name, media_type },
      rank: 1, backdrop: null, logo: null, overview: null, rating: null, year: null, genres: [],
    });
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "featured") {
        const types = (args as { filters: Filters }).filters.media_types;
        featuredTypes.push(types);
        return types?.[0] === MediaType.Serie ? [entry(51, "Lasso", MediaType.Serie)] : [entry(50, "Verity", MediaType.Movie)];
      }
      return cmd === "search" || cmd === "trending" ? [] : undefined;
    });
    renderHome();
    expect(await screen.findByRole("heading", { name: "Verity" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Lasso" })).toBeInTheDocument();
    expect(screen.getByText("N°1 des films cette semaine")).toBeInTheDocument();
    expect(screen.getByText("N°1 des séries cette semaine")).toBeInTheDocument();
    expect(featuredTypes).toEqual(expect.arrayContaining([[MediaType.Movie], [MediaType.Serie]]));
  });

  it("falls back to live history for the live row", async () => {
    mockSearch((f) => (f.view_type === ViewType.History ? [live] : []));
    renderHome();
    expect(await screen.findByText("En direct maintenant")).toBeInTheDocument();
    expect(screen.getByText("Chaine Live")).toBeInTheDocument();
    expect(screen.queryByText("Reprendre")).not.toBeInTheDocument();
  });

  it("shows an empty state when every row is empty", async () => {
    mockSearch(() => []);
    renderHome();
    expect(await screen.findByText("Rien à afficher pour l'instant")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Parcourir la TV en direct" })).toHaveAttribute("href", "/live");
    expect(screen.getByRole("link", { name: "Films" })).toHaveAttribute("href", "/movies");
  });

  it("shows skeletons while loading", () => {
    vi.mocked(invoke).mockImplementation(() => new Promise(() => {}));
    renderHome();
    expect(screen.getAllByTestId("home-skeleton").length).toBeGreaterThan(0);
    expect(screen.queryByText("Rien à afficher pour l'instant")).not.toBeInTheDocument();
  });

  it("reports a failed home query once and hides its row", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd !== "search") return [];
      const f = (args as { filters: Filters }).filters;
      if (f.media_types?.[0] === MediaType.Serie) throw "boom";
      return f.media_types?.[0] === MediaType.Movie ? [{ ...live, id: 9, name: "Un Film", media_type: MediaType.Movie }] : [];
    });
    renderHome();
    await screen.findAllByText("Un Film");
    await waitFor(() => expect(reportError).toHaveBeenCalledTimes(1));
    expect(screen.queryByText("Séries")).not.toBeInTheDocument();
  });

  it("flags the nav as solid without a hero and clears it on unmount", async () => {
    mockSearch(() => []);
    const { unmount } = renderHome();
    await screen.findByText("Rien à afficher pour l'instant");
    expect(document.body.hasAttribute("data-nav-solid")).toBe(true);
    unmount();
    expect(document.body.hasAttribute("data-nav-solid")).toBe(false);
  });

  it("renders the current programme title in the live row", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
      if (cmd === "get_epg") return [{ title: "Le Journal", start_timestamp: Math.floor(Date.now() / 1000) - 60, now_playing: true }];
      if (cmd === "search") return (args as { filters: Filters }).filters.view_type === ViewType.Favorites &&
        (args as { filters: Filters }).filters.media_types?.[0] === MediaType.Livestream
        ? [{ ...live, favorite: true }]
        : [];
      return [];
    });
    renderHome();
    expect(await screen.findByText("Le Journal")).toBeInTheDocument();
  });

  it("toggles the hero favorite by patching cached rows and refetching only the favorites rows", async () => {
    const movie = { ...live, id: 9, name: "Un Film", media_type: MediaType.Movie, image: "http://x/y.png", favorite: false };
    mockSearch((f) => (f.view_type === ViewType.History || (f.view_type === ViewType.All && f.media_types?.[0] === MediaType.Movie) ? [movie] : []));
    renderHome();
    const btn = await screen.findByRole("button", { name: /Ma liste/ });
    const views = () =>
      vi.mocked(invoke).mock.calls.filter((c) => c[0] === "search").map((c) => (c[1] as { filters: Filters }).filters.view_type);
    const before = views();
    fireEvent.click(btn);
    await waitFor(() => expect(vi.mocked(invoke)).toHaveBeenCalledWith("favorite_channel", { channelId: 9 }));
    await waitFor(() => expect(screen.getByRole("button", { name: /Ma liste/ })).toHaveAttribute("aria-pressed", "true"));
    await waitFor(() => expect(views().filter((v) => v === ViewType.Favorites).length).toBe(before.filter((v) => v === ViewType.Favorites).length + 2));
    expect(views().filter((v) => v !== ViewType.Favorites)).toHaveLength(before.filter((v) => v !== ViewType.Favorites).length);
  });

  it("drops a row card that was unfavorited in the cache without refetching", async () => {
    mockSearch((f) =>
      f.view_type === ViewType.Favorites && f.media_types?.length === 2
        ? [{ ...live, id: 7, name: "Fav Film", media_type: MediaType.Movie, image: "http://x/y.png", favorite: false }]
        : [],
    );
    renderHome();
    await screen.findByText("Rien à afficher pour l'instant");
  });

  it("navigates with arrow keys from the hero into the rows and between rows", async () => {
    const mk = (id: number, name: string, media_type: MediaType) => ({ ...live, id, name, media_type });
    mockSearch((f) =>
      f.view_type === ViewType.Favorites && f.media_types?.length === 2
        ? [{ ...mk(7, "Fav Film", MediaType.Movie), image: "http://x/y.png", favorite: true }]
        : f.view_type === ViewType.All && f.media_types?.[0] === MediaType.Movie
          ? [mk(9, "Un Film", MediaType.Movie)]
          : [],
    );
    renderHome(NavHome);
    const play = await screen.findByRole("button", { name: /Lecture/ });
    await screen.findByText("Un Film");
    play.focus();
    fireEvent.keyDown(play, { key: "ArrowRight" });
    expect(screen.getByRole("button", { name: /Ma liste/ })).toHaveFocus();
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getAllByText("Fav Film").at(-1)!.closest("[data-nav-item]"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    expect(document.activeElement).toBe(screen.getByText("Un Film").closest("[data-nav-item]"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(screen.getAllByText("Fav Film").at(-1)!.closest("[data-nav-item]"));
  });
});
