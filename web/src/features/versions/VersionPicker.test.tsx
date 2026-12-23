import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, ViewType, type Channel, type Filters } from "@/api/types";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { usePlaybackStore } from "@/store/playback-store";
import { resetEpisodesFetched } from "@/features/browse/use-activate-channel";
import { VersionPicker } from "./VersionPicker";

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));

const version = (id: number, lang: string, extra: Partial<Channel> = {}): Channel => ({
  id,
  name: `Dune ${lang} ${id}`,
  url: `http://x/${id}`,
  group: "|FR| Films",
  image: null,
  media_type: MediaType.Movie,
  source_id: 1,
  favorite: false,
  hidden: false,
  tmdb: 438631,
  title: "Dune",
  lang,
  ...extra,
});

const card: Channel = { ...version(1, "VF"), versions: 3 };
const filters: Omit<Filters, "page"> = {
  query: null,
  source_ids: [1, 2],
  media_types: [MediaType.Movie, MediaType.Serie],
  view_type: ViewType.All,
  series_id: null,
  group_id: null,
  use_keywords: false,
  sort: 0,
  season: null,
  group_versions: true,
};

const calls = (cmd: string) => vi.mocked(invoke).mock.calls.filter((c) => c[0] === cmd);

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}

function renderPicker(cardProp: Channel = card, onClose = vi.fn()) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/movies"]}>
        <Where />
        <Routes>
          <Route path="*" element={<VersionPicker open card={cardProp} filters={filters} onClose={onClose} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { onClose };
}

const rows = () => screen.queryAllByTestId("version-row");

function mockInvoke(versions: () => Channel[], info: (c: Channel) => Promise<unknown> = () => new Promise(() => {})) {
  vi.mocked(invoke).mockImplementation(async (cmd: string, args?: unknown) => {
    if (cmd === "get_versions") return versions();
    if (cmd === "get_version_info") return info((args as { channel: Channel }).channel);
    return undefined;
  });
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(reportError).mockReset();
  resetEpisodesFetched();
  usePlaybackStore.setState({ playing: new Set() });
  useAppStore.setState({ settings: null, sources: new Map([[1, { id: 1, enabled: true, source_type: 0 } as never]]) });
});

describe("VersionPicker", () => {
  it("lists versions without preselection", async () => {
    mockInvoke(() => [version(1, "VF"), version(2, "VOSTFR"), version(3, "VO EN")]);
    renderPicker();
    await waitFor(() => expect(rows()).toHaveLength(3));
    expect(screen.getByRole("dialog")).toHaveTextContent("Dune");
    for (const r of rows()) {
      expect(r).not.toHaveAttribute("aria-selected", "true");
      expect(r).not.toHaveAttribute("aria-current");
      expect(r).not.toHaveFocus();
    }
    expect(calls("get_versions")[0][1]).toEqual({
      filters: { ...filters, source_ids: [1], media_types: [MediaType.Movie], page: 1 },
      tmdb: 438631,
    });
  });

  it("lists only the versions of the card's source and type", async () => {
    mockInvoke(() => [version(1, "VF", { source_id: 2, media_type: MediaType.Serie, url: "5" })]);
    renderPicker({ ...version(1, "VF"), source_id: 2, media_type: MediaType.Serie, versions: 2 });
    await waitFor(() => expect(rows()).toHaveLength(1));
    // The grid filters list several sources and types; the card only counted its own
    expect(filters.source_ids).not.toEqual([2]);
    expect(calls("get_versions")[0][1]).toEqual({
      filters: { ...filters, source_ids: [2], media_types: [MediaType.Serie], page: 1 },
      tmdb: 438631,
    });
  });

  it("loads technical info progressively and survives failures", async () => {
    mockInvoke(
      () => [version(1, "VF"), version(2, "VF"), version(3, "VF")],
      async (c) => {
        if (c.id === 1) return { height: 1080, video_codec: "hevc", audio_channels: 6 };
        if (c.id === 2) throw "boom";
        return {};
      },
    );
    renderPicker();
    await waitFor(() => expect(rows()).toHaveLength(3));
    await waitFor(() => expect(screen.queryAllByTestId("info-skeleton")).toHaveLength(0));
    const first = rows()[0];
    expect(first).toHaveTextContent("1080p");
    expect(first).toHaveTextContent("HEVC · 5.1");
    expect(reportError).not.toHaveBeenCalled();
  });

  it("limits concurrent info requests to 4", async () => {
    mockInvoke(() => Array.from({ length: 10 }, (_, i) => version(i + 1, "VF")));
    renderPicker();
    await waitFor(() => expect(rows()).toHaveLength(10));
    await waitFor(() => expect(calls("get_version_info").length).toBeGreaterThan(0));
    await new Promise((r) => setTimeout(r, 20));
    expect(calls("get_version_info").length).toBeLessThanOrEqual(4);
  });

  it("folds other languages", async () => {
    mockInvoke(() => [version(1, "VF"), version(2, "ES")]);
    renderPicker();
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(screen.queryByText("ES")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /\+ 1 autres versions/ }));
    expect(await screen.findByText("ES")).toBeInTheDocument();
    expect(rows()).toHaveLength(2);
  });

  it("activates a movie version and closes", async () => {
    mockInvoke(() => [version(1, "VF"), version(2, "VO EN")]);
    const { onClose } = renderPicker();
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(rows()[1]);
    await waitFor(() => expect(calls("play")).toHaveLength(1));
    expect((calls("play")[0][1] as { channel: Channel }).channel.id).toBe(2);
    expect(onClose).toHaveBeenCalled();
  });

  it("opens a series version", async () => {
    const serie = (id: number, lang: string) => version(id, lang, { media_type: MediaType.Serie, url: `${500 + id}`, source_id: 1 });
    mockInvoke(() => [serie(1, "VF"), serie(2, "VO EN")]);
    renderPicker({ ...serie(1, "VF"), versions: 2 });
    await waitFor(() => expect(rows()).toHaveLength(2));
    fireEvent.click(rows()[1]);
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/browse/series/1/502"));
    expect(calls("get_episodes")).toHaveLength(1);
    expect((calls("get_episodes")[0][1] as { channel: Channel }).channel.id).toBe(2);
  });

  it("hiding a version updates the list", async () => {
    let list = [version(1, "VF"), version(2, "VOSTFR")];
    mockInvoke(() => list);
    renderPicker();
    await waitFor(() => expect(rows()).toHaveLength(2));
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === "hide_channel") list = [version(1, "VF")];
      if (cmd === "get_versions") return list;
      if (cmd === "get_version_info") return new Promise(() => {});
      return undefined;
    });
    expect(within(screen.getByRole("dialog")).getByRole("button", { name: "Actions pour Dune VOSTFR 2" })).toBeInTheDocument();
    fireEvent.contextMenu(rows()[1]);
    fireEvent.click(await screen.findByRole("menuitem", { name: "Masquer" }));
    await waitFor(() => expect(rows()).toHaveLength(1));
    expect(calls("get_versions").length).toBeGreaterThanOrEqual(2);
  });
});
