import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Source } from "@/api/types";
import { openAddChannel } from "@/features/custom/custom-dialogs";
import { SourceCard } from "./SourceCard";

vi.mock("@/features/custom/custom-dialogs", () => ({ openAddChannel: vi.fn(), openAddGroup: vi.fn(), openImport: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const NOW = 1_700_000_000;
const base: Source = {
  id: 3, name: "Maison", source_type: 2, enabled: true, use_tvg_id: null,
  user_agent: null, max_streams: null, stream_user_agent: null, last_updated: NOW - 3600,
};

function renderCard(source: Source, expiry?: number) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SourceCard source={source} expiry={expiry} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW * 1000);
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd: string) => (cmd === "get_sources" ? [] : undefined));
});
afterEach(() => {
  vi.useRealTimers();
});

it("shows xtream expiry", () => {
  renderCard(base, NOW + 12 * 86400 + 100);
  expect(screen.getByText("dans 12 j")).toBeInTheDocument();
  expect(screen.getByText("il y a 1 h")).toBeInTheDocument();
});

it("disables refresh for custom sources", () => {
  renderCard({ ...base, source_type: 3 });
  expect(screen.getByRole("button", { name: "Rafraîchir" })).toBeDisabled();
});

it("toggles with value and sourceId", async () => {
  renderCard(base);
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("switch", { name: "Activée" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("toggle_source", { value: false, sourceId: 3 }));
});

it("opens the add channel dialog for custom sources", async () => {
  renderCard({ ...base, source_type: 3 });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("button", { name: "Ajouter une chaîne" }));
  expect(openAddChannel).toHaveBeenCalledWith(3);
});
