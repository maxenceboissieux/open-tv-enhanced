import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, ViewType, type Channel, type Filters } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { HomePage } from "./HomePage";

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

function renderHome() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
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

  it("falls back to live history for the live row", async () => {
    mockSearch((f) => (f.view_type === ViewType.History ? [live] : []));
    renderHome();
    expect(await screen.findByText("En direct maintenant")).toBeInTheDocument();
    expect(screen.getByText("Chaine Live")).toBeInTheDocument();
    expect(screen.queryByText("Reprendre")).not.toBeInTheDocument();
  });
});
