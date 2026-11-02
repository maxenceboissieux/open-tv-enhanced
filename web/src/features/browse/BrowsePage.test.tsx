import { act, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MediaType, type Channel } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { BrowsePage } from "./BrowsePage";
import { resetEpisodesFetched } from "./MediaGrid";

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
  const l = useLocation();
  return <div data-testid="where">{l.pathname}</div>;
}

function renderAt(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Where />
        <Routes>
          <Route path="/series" element={<BrowsePage kind="series" />} />
          <Route path="/browse/series/:sourceId/:seriesId" element={<Link to="/series">seasons</Link>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const calls = (cmd: string) => vi.mocked(invoke).mock.calls.filter((c) => c[0] === cmd);

beforeEach(() => {
  resetEpisodesFetched();
  vi.mocked(invoke).mockReset();
  vi.mocked(invoke).mockImplementation(async (cmd: string) => (cmd === "search" ? [serie] : undefined));
  useAppStore.setState({ settings: null, sources: new Map([[1, { id: 1, enabled: true } as never]]) });
});

afterEach(() => vi.useRealTimers());

describe("BrowsePage", () => {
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
});
