import { render, screen, waitFor, within } from "@testing-library/react";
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

it("asks for confirmation before deleting a source", async () => {
  renderCard(base);
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("button", { name: "Supprimer" }));
  expect(invoke).not.toHaveBeenCalledWith("delete_source", expect.anything());
  const dialog = await screen.findByRole("alertdialog");
  await user.click(within(dialog).getByRole("button", { name: "Supprimer" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("delete_source", { id: 3 }));
});

it("saves edits keeping a null password and a numeric max_streams", async () => {
  renderCard({ ...base, url: "http://h", username: "u", password: null });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("button", { name: "Modifier" }));
  await user.type(screen.getByLabelText("Flux simultanés maximum"), "2");
  await user.click(screen.getByRole("button", { name: "Enregistrer" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("update_source", {
      source: expect.objectContaining({ password: null, max_streams: 2, username: "u" }),
    }),
  );
});

it("rejects an invalid max_streams", async () => {
  renderCard({ ...base, url: "http://h" });
  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  await user.click(screen.getByRole("button", { name: "Modifier" }));
  await user.type(screen.getByLabelText("Flux simultanés maximum"), "0");
  expect(screen.getByRole("button", { name: "Enregistrer" })).toBeDisabled();
});
