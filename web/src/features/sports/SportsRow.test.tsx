import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-shell";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Channel, SportEvent, SportsBoard } from "@/api/types";
import { SportsRow } from "./SportsRow";

vi.mock("@tauri-apps/plugin-shell", () => ({ open: vi.fn() }));

const tf1: Channel = {
  id: 315,
  name: "|FR| TF1 HD",
  url: "http://x",
  group: null,
  image: null,
  media_type: 0,
  favorite: false,
  hidden: false,
};

const event = (over: Partial<SportEvent>): SportEvent => ({
  id: "a",
  home: "Italie",
  away: "France",
  home_logo: null,
  away_logo: null,
  home_score: null,
  away_score: null,
  competition: "Ligue des nations",
  start: Date.now() / 1000 + 3600,
  live: false,
  status_text: null,
  channel: tf1,
  ...over,
});

function renderRow(board: SportsBoard | Error, onPlay = vi.fn()) {
  vi.mocked(invoke).mockImplementation(async (cmd) => {
    if (cmd !== "sports_events") return undefined;
    if (board instanceof Error) throw board;
    return board;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SportsRow sourceIds={[1]} country="FR" onPlay={onPlay} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...view, onPlay };
}

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  vi.mocked(open).mockReset();
});

describe("SportsRow", () => {
  it("lists a match with its competition, its channel, and plays that channel", async () => {
    const { onPlay } = renderRow({ events: [event({})], pending: false });
    const card = await screen.findByRole("button", { name: /Italie – France.*sur TF1 HD/ });
    expect(card).toHaveTextContent("Ligue des nations");
    expect(card).toHaveTextContent("TF1 HD");
    expect(vi.mocked(invoke)).toHaveBeenCalledWith("sports_events", { sourceIds: [1], country: "FR" });
    fireEvent.click(card);
    expect(onPlay).toHaveBeenCalledWith(tf1);
  });

  it("tags a running match and shows its score instead of the hour", async () => {
    renderRow({
      events: [event({ live: true, start: Date.now() / 1000 - 1800, home_score: 1, away_score: 2 })],
      pending: false,
    });
    const card = await screen.findByRole("button", { name: /en direct/ });
    expect(card).toHaveTextContent("EN DIRECT");
    expect(card).toHaveTextContent("Italie1");
    expect(card).toHaveTextContent("France2");
  });

  it("shows a match no channel was found for, without making it a button", async () => {
    renderRow({ events: [event({ channel: null })], pending: false });
    expect(await screen.findByLabelText("Italie – France, chaîne non trouvée")).toHaveTextContent("Chaîne non trouvée");
    expect(screen.queryByRole("button", { name: /Italie/ })).toBeNull();
  });

  it("credits the calendar with a link opened in the browser", async () => {
    renderRow({ events: [event({})], pending: false });
    const link = await screen.findByRole("link", { name: "Données SportScore" });
    expect(link).toHaveAttribute("href", "https://sportscore.com/");
    fireEvent.click(link);
    expect(open).toHaveBeenCalledWith("https://sportscore.com/");
  });

  it("takes no room without matches or when the calendar cannot be reached", async () => {
    const empty = renderRow({ events: [], pending: false });
    await waitFor(() => expect(empty.container).toBeEmptyDOMElement());
    empty.unmount();
    const failed = renderRow(new Error("offline"));
    await waitFor(() => expect(failed.container).toBeEmptyDOMElement());
  });
});
