import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { invoke } from "@tauri-apps/api/core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { Settings } from "@/api/types";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { SettingsPage } from "./SettingsPage";

vi.mock("@/lib/errors", () => ({ reportError: vi.fn() }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const settings: Settings = {
  recording_path: null, mpv_params: null, use_stream_caching: null, default_view: null, volume: null,
  refresh_on_start: null, restream_port: null, enable_tray_icon: null, zoom: null, default_sort: null, preferred_version: null,
  enable_hwdec: null, always_ask_save: null, enable_gpu: null,
};

afterEach(() => vi.mocked(reportError).mockClear());

beforeEach(() => {
  useAppStore.setState({ settings, sources: new Map() });
  vi.mocked(invoke).mockReset().mockImplementation(async (cmd: string) => {
    if (cmd === "get_sources") return [];
    if (cmd === "get_all_expiries") return {};
    return undefined;
  });
});

function renderPage() {
  return render(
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

const updateCalls = () => vi.mocked(invoke).mock.calls.filter(([c]) => c === "update_settings");
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

it("debounces text changes into one full save after 400 ms", async () => {
  vi.useFakeTimers();
  try {
    renderPage();
    const input = screen.getByLabelText("Paramètres mpv");
    fireEvent.change(input, { target: { value: "--a" } });
    fireEvent.change(input, { target: { value: "--ab" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(399); });
    expect(updateCalls()).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(1); });
    expect(updateCalls()).toEqual([["update_settings", { settings: { ...settings, mpv_params: "--ab" } }]]);
  } finally {
    vi.useRealTimers();
  }
});

it("debounces slider changes", async () => {
  vi.useFakeTimers();
  try {
    renderPage();
    // Sliders in page order: zoom (Apparence), then volume (Lecture)
    fireEvent.keyDown(screen.getAllByRole("slider")[1], { key: "ArrowLeft" });
    expect(updateCalls()).toHaveLength(0);
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(updateCalls()).toEqual([["update_settings", { settings: { ...settings, volume: 99 } }]]);
  } finally {
    vi.useRealTimers();
  }
});

it("flushes a pending change on unmount", async () => {
  vi.useFakeTimers();
  try {
    const view = renderPage();
    fireEvent.change(screen.getByLabelText("Paramètres mpv"), { target: { value: "--x" } });
    view.unmount();
    await settle();
    expect(updateCalls()).toEqual([["update_settings", { settings: { ...settings, mpv_params: "--x" } }]]);
  } finally {
    vi.useRealTimers();
  }
});

it("reverts the draft and reports when a save fails", async () => {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    if (cmd === "update_settings") throw "boom";
    return cmd === "get_all_expiries" ? {} : [];
  });
  renderPage();
  const sw = screen.getByRole("switch", { name: "Accélération GPU" });
  await userEvent.click(sw);
  await waitFor(() => expect(reportError).toHaveBeenCalledWith("boom"));
  await waitFor(() => expect(sw).toHaveAttribute("aria-checked", "false"));
});

it("serializes rapid saves and the last carries both changes", async () => {
  const resolvers: (() => void)[] = [];
  vi.mocked(invoke).mockImplementation((cmd: string) => {
    if (cmd === "update_settings") return new Promise<void>((r) => resolvers.push(r));
    return Promise.resolve(cmd === "get_all_expiries" ? {} : []);
  });
  renderPage();
  await userEvent.click(screen.getByRole("switch", { name: "Accélération GPU" }));
  await userEvent.click(screen.getByRole("switch", { name: "Décodage matériel" }));
  await waitFor(() => expect(updateCalls()).toHaveLength(1));
  expect(updateCalls()).toHaveLength(1);
  await act(async () => resolvers[0]());
  await waitFor(() => expect(updateCalls()).toHaveLength(2));
  expect(updateCalls()[1][1]).toEqual({
    settings: expect.objectContaining({ enable_gpu: true, enable_hwdec: false }),
  });
  await act(async () => resolvers[1]());
});

it("does not revert a newer edit when an older save fails", async () => {
  const rejecters: ((e: unknown) => void)[] = [];
  vi.mocked(invoke).mockImplementation((cmd: string) => {
    if (cmd === "update_settings") return new Promise<void>((_, rej) => rejecters.push(rej));
    return Promise.resolve(cmd === "get_all_expiries" ? {} : []);
  });
  renderPage();
  await userEvent.click(screen.getByRole("switch", { name: "Accélération GPU" }));
  await userEvent.click(screen.getByRole("switch", { name: "Décodage matériel" }));
  await act(async () => rejecters[0]("boom"));
  expect(screen.getByRole("switch", { name: "Décodage matériel" })).toHaveAttribute("aria-checked", "false");
  expect(screen.getByRole("switch", { name: "Accélération GPU" })).toHaveAttribute("aria-checked", "true");
});

it("waits for settings to load before enabling inputs, then seeds the draft", async () => {
  useAppStore.setState({ settings: null });
  renderPage();
  expect(screen.getByLabelText("Paramètres mpv")).toBeDisabled();
  expect(screen.getByRole("switch", { name: "Accélération GPU" })).toBeDisabled();
  act(() => useAppStore.setState({ settings: { ...settings, mpv_params: "-keep" } }));
  const input = screen.getByLabelText("Paramètres mpv");
  expect(input).toBeEnabled();
  expect(input).toHaveValue("-keep");
  await userEvent.click(screen.getByRole("switch", { name: "Accélération GPU" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("update_settings", {
      settings: expect.objectContaining({ mpv_params: "-keep", enable_gpu: true }),
    }),
  );
});

it("validates the restream port before saving", async () => {
  renderPage();
  const port = screen.getByLabelText("Port du restream");
  await userEvent.clear(port);
  expect(port).toHaveValue("");
  expect(screen.getByText("Entrez un port entier entre 1 et 65535.")).toBeInTheDocument();
  await userEvent.type(port, "70000");
  expect(screen.getByText("Entrez un port entier entre 1 et 65535.")).toBeInTheDocument();
  expect(updateCalls()).toHaveLength(0);
  await userEvent.clear(port);
  await userEvent.type(port, "8080");
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("update_settings", {
      settings: expect.objectContaining({ restream_port: 8080 }),
    }),
  );
});

it("saves the preferred version", async () => {
  // Radix Select relies on pointer-capture and scrollIntoView, absent from jsdom.
  Element.prototype.hasPointerCapture = vi.fn();
  Element.prototype.releasePointerCapture = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  renderPage();
  const select = screen.getByRole("combobox", { name: "Version préférée" });
  expect(select).toHaveTextContent("Aucune");
  await userEvent.click(select);
  expect(await screen.findByRole("option", { name: "VF" })).toBeInTheDocument();
  await userEvent.click(screen.getByRole("option", { name: "VO (VOSTFR, multi-sous-titres ou anglais)" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenCalledWith("update_settings", {
      settings: expect.objectContaining({ preferred_version: "VO" }),
    }),
  );
  await userEvent.click(screen.getByRole("combobox", { name: "Version préférée" }));
  await userEvent.click(await screen.findByRole("option", { name: "Aucune" }));
  await waitFor(() =>
    expect(invoke).toHaveBeenLastCalledWith("update_settings", {
      settings: expect.objectContaining({ preferred_version: null }),
    }),
  );
});

it("shows 'Accueil' for a legacy default view without rewriting it", () => {
  useAppStore.setState({ settings: { ...settings, default_view: 3 } });
  renderPage();
  expect(screen.getByRole("combobox", { name: "Vue par défaut" })).toHaveTextContent("Accueil");
  expect(updateCalls()).toHaveLength(0);
});
