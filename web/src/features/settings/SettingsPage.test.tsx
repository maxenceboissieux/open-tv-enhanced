import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { invoke } from "@tauri-apps/api/core";
import { beforeEach, expect, it, vi } from "vitest";
import type { Settings } from "@/api/types";
import { useAppStore } from "@/store/app-store";
import { SettingsPage } from "./SettingsPage";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const settings: Settings = {
  recording_path: null, mpv_params: null, use_stream_caching: null, default_view: null, volume: null,
  refresh_on_start: null, restream_port: null, enable_tray_icon: null, zoom: null, default_sort: null,
  enable_hwdec: null, always_ask_save: null, enable_gpu: null,
};

beforeEach(() => {
  useAppStore.setState({ settings, sources: new Map() });
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd: string) => {
    if (cmd === "get_sources") return [];
    if (cmd === "get_all_expiries") return {};
    return undefined;
  });
});

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <SettingsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

it("saves a toggled setting with the full settings object", async () => {
  renderPage();
  await userEvent.click(screen.getByRole("switch", { name: "Accélération GPU" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("update_settings", {
      settings: expect.objectContaining({ enable_gpu: true, recording_path: null, mpv_params: null }),
    }),
  );
});

it("asks for confirmation before deleting the database", async () => {
  renderPage();
  await userEvent.click(screen.getByRole("button", { name: "Supprimer la base de données" }));
  expect(invoke).not.toHaveBeenCalledWith("delete_database", expect.anything());
  await userEvent.click(await screen.findByRole("button", { name: "Supprimer définitivement" }));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("delete_database", {}));
});
