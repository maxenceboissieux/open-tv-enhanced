import { invoke } from "@tauri-apps/api/core";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createMemoryRouter, RouterProvider } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { reportError } from "@/lib/errors";
import { __resetStartupForTests } from "./use-startup";
import type { Settings } from "@/api/types";
import { queryClient } from "@/lib/query-client";
import { routes } from "@/routes";
import { useAppStore } from "@/store/app-store";

const source = {
  id: 1, name: "S", source_type: 0, use_tvg_id: null, enabled: true, user_agent: null, max_streams: null, stream_user_agent: null,
};
const baseSettings: Settings = {
  recording_path: null, mpv_params: null, use_stream_caching: null, default_view: 0, volume: null, refresh_on_start: false,
  restream_port: null, enable_tray_icon: null, zoom: null, default_sort: null, preferred_version: null, enable_hwdec: null, always_ask_save: null, enable_gpu: null,
};

function mockBackend(opts: { sources: unknown[]; settings?: Partial<typeof baseSettings> }) {
  vi.mocked(invoke).mockImplementation(async (cmd: string) => {
    switch (cmd) {
      case "get_settings": return { ...baseSettings, ...opts.settings };
      case "get_sources": return opts.sources;
      case "is_container": return false;
      default: return undefined;
    }
  });
}

function mount(path = "/") {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
  return Object.assign(router, { unmount: view.unmount });
}

const calls = (cmd: string) => vi.mocked(invoke).mock.calls.filter((c) => c[0] === cmd).length;

beforeEach(() => {
  vi.mocked(invoke).mockReset();
  sessionStorage.clear();
  localStorage.clear();
  __resetStartupForTests();
  useAppStore.setState({ sources: new Map(), settings: null, loaded: false });
});

describe("useStartup", () => {
  it("redirects to /setup when there is no source", async () => {
    mockBackend({ sources: [] });
    const router = mount();
    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"));
  });

  it("renders the shell with a source", async () => {
    mockBackend({ sources: [source] });
    mount();
    expect(await screen.findByTestId("top-nav")).toBeInTheDocument();
    expect(await screen.findByText("Nouveautés — v0.0.0")).toBeInTheDocument();
  });

  it("refreshes all sources only once per session", async () => {
    mockBackend({ sources: [source], settings: { refresh_on_start: true } });
    const first = mount();
    await waitFor(() => expect(calls("refresh_all")).toBe(1));
    first.unmount();
    mount();
    await waitFor(() => expect(calls("get_sources")).toBe(2));
    await screen.findAllByText("Accueil");
    expect(calls("refresh_all")).toBe(1);
  });

  it("checks EPG once per session when an Xtream source exists", async () => {
    mockBackend({ sources: [{ ...source, source_type: 2 }] });
    const first = mount();
    await waitFor(() => expect(calls("on_start_check_epg")).toBe(1));
    first.unmount();
    mount();
    await screen.findAllByText("Accueil");
    await waitFor(() => expect(calls("get_sources")).toBe(2));
    expect(calls("on_start_check_epg")).toBe(1);
  });

  it("does not check EPG without an Xtream source", async () => {
    mockBackend({ sources: [source] });
    mount();
    await screen.findByText("Nouveautés — v0.0.0");
    expect(calls("on_start_check_epg")).toBe(0);
  });

  it("runs post-load steps once per app session", async () => {
    mockBackend({ sources: [source] });
    const first = mount();
    await screen.findByText("Nouveautés — v0.0.0");
    first.unmount();
    mount();
    await waitFor(() => expect(calls("get_sources")).toBe(2));
    expect(screen.queryByText("Nouveautés — v0.0.0")).toBeNull();
  });

  it("still redirects to the default view when setZoom rejects", async () => {
    vi.mocked(getCurrentWebview).mockReturnValueOnce({
      setZoom: vi.fn(async () => { throw new Error("zoom"); }),
    } as never);
    mockBackend({ sources: [source], settings: { default_view: 1, zoom: 100 } });
    const router = mount();
    await waitFor(() => {
      expect(router.state.location.pathname + router.state.location.search).toBe("/my-list?tab=favorites");
    });
  });

  it("does not redirect when the user already navigated away", async () => {
    mockBackend({ sources: [source], settings: { default_view: 1 } });
    const router = mount("/settings");
    await screen.findByText("Nouveautés — v0.0.0");
    expect(router.state.location.pathname).toBe("/settings");
  });

  it("navigates to my list when default_view is 1", async () => {
    mockBackend({ sources: [source], settings: { default_view: 1 } });
    const router = mount();
    await waitFor(() => {
      expect(router.state.location.pathname + router.state.location.search).toBe("/my-list?tab=favorites");
    });
  });
});

describe("logo backfill", () => {
  it("invokes backfill_logos once after sources load", async () => {
    mockBackend({ sources: [source] });
    mount();
    await waitFor(() => expect(calls("backfill_logos")).toBe(1));
  });

  it("waits for refresh_all to settle before backfilling when refresh_on_start", async () => {
    let finishRefresh: () => void = () => {};
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "get_settings": return { ...baseSettings, refresh_on_start: true };
        case "get_sources": return [source];
        case "is_container": return false;
        case "refresh_all": return new Promise<void>((r) => { finishRefresh = r; });
        default: return undefined;
      }
    });
    mount();
    await waitFor(() => expect(calls("refresh_all")).toBe(1));
    await new Promise((r) => setTimeout(r, 30));
    expect(calls("backfill_logos")).toBe(0);
    finishRefresh();
    await waitFor(() => expect(calls("backfill_logos")).toBe(1));
  });

  it("backfills even when refresh_all fails", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "get_settings": return { ...baseSettings, refresh_on_start: true };
        case "get_sources": return [source];
        case "is_container": return false;
        case "refresh_all": throw new Error("offline");
        default: return undefined;
      }
    });
    mount();
    await waitFor(() => expect(calls("backfill_logos")).toBe(1));
  });

  it("does not backfill without a source", async () => {
    mockBackend({ sources: [] });
    const router = mount();
    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"));
    expect(calls("backfill_logos")).toBe(0);
  });

  it("does not report a backfill failure", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "get_settings": return baseSettings;
        case "get_sources": return [source];
        case "is_container": return false;
        case "backfill_logos": throw new Error("boom");
        default: return undefined;
      }
    });
    mount();
    await waitFor(() => expect(warn).toHaveBeenCalled());
    expect(screen.queryByText(/boom/)).toBeNull();
    warn.mockRestore();
  });
});

describe("logos_updated event", () => {
  it("invalidates home and search queries", async () => {
    let handler: (() => void) | undefined;
    vi.mocked(listen).mockImplementation((async (name: string, cb: () => void) => {
      if (name === "logos_updated") handler = cb;
      return () => {};
    }) as never);
    mockBackend({ sources: [source] });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(client, "invalidateQueries");
    const router = createMemoryRouter(routes, { initialEntries: ["/"] });
    render(
      <QueryClientProvider client={client}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    await waitFor(() => expect(handler).toBeDefined());
    handler!();
    expect(spy).toHaveBeenCalledWith({ queryKey: ["search"] });
    expect(spy).toHaveBeenCalledWith({ queryKey: ["home"] });
  });
});

describe("reportError", () => {
  it("does not throw on undefined", () => {
    expect(() => reportError(undefined)).not.toThrow();
  });
});

describe("refresh on start", () => {
  it("refreshes home and search data once the sources are refreshed", async () => {
    const spy = vi.spyOn(queryClient, "invalidateQueries");
    mockBackend({ sources: [source], settings: { refresh_on_start: true } });
    mount();
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["search"] }));
    expect(spy).toHaveBeenCalledWith({ queryKey: ["home"] });
    spy.mockRestore();
  });
});

describe("loading gate", () => {
  it("shows a splash and runs no query until sources and settings are loaded", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "get_settings": await gate; return baseSettings;
        case "get_sources": await gate; return [source];
        case "is_container": return false;
        case "search": return [];
        default: return undefined;
      }
    });
    mount();
    expect(screen.getByRole("status", { name: "Chargement" })).toBeInTheDocument();
    expect(screen.queryByText("Rien à afficher pour l'instant")).not.toBeInTheDocument();
    expect(calls("search")).toBe(0);
    release();
    expect(await screen.findByText("Rien à afficher pour l'instant")).toBeInTheDocument();
    expect(calls("search")).toBeGreaterThan(0);
  });

  it("does not flash the shell before redirecting to /setup", async () => {
    mockBackend({ sources: [] });
    const router = mount();
    expect(screen.queryByTestId("top-nav")).not.toBeInTheDocument();
    await waitFor(() => expect(router.state.location.pathname).toBe("/setup"));
    expect(screen.queryByTestId("top-nav")).not.toBeInTheDocument();
  });
});

describe("startup failure", () => {
  it.each(["get_settings", "get_sources"])("shows an error screen with retry when %s rejects", async (failing) => {
    let fail = true;
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      if (cmd === failing && fail) throw new Error("db locked");
      switch (cmd) {
        case "get_settings": return baseSettings;
        case "get_sources": return [source];
        case "is_container": return false;
        default: return undefined;
      }
    });
    mount();
    expect(await screen.findByText("Impossible de charger l'application")).toBeInTheDocument();
    expect(screen.getByText("db locked")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Chargement" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("top-nav")).not.toBeInTheDocument();
    fail = false;
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByTestId("top-nav")).toBeInTheDocument();
    expect(screen.queryByText("Impossible de charger l'application")).not.toBeInTheDocument();
  });
});

describe("startup run guard", () => {
  it("shows an error screen when settings resolve to null", async () => {
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "get_settings": return null;
        case "get_sources": return [source];
        case "is_container": return false;
        default: return undefined;
      }
    });
    mount();
    expect(await screen.findByText("Impossible de charger l'application")).toBeInTheDocument();
    expect(screen.getByText("Réglages introuvables")).toBeInTheDocument();
    expect(screen.queryByRole("status", { name: "Chargement" })).not.toBeInTheDocument();
  });

  it("ignores a stale failed run that finishes after a successful one", async () => {
    let rejectFirst!: () => void;
    const firstGate = new Promise<void>((_, rej) => (rejectFirst = () => rej(new Error("late failure"))));
    firstGate.catch(() => {});
    let settingsCalls = 0;
    vi.mocked(invoke).mockImplementation(async (cmd: string) => {
      switch (cmd) {
        case "get_settings":
          if (++settingsCalls === 1) await firstGate;
          return baseSettings;
        case "get_sources": return [source];
        case "is_container": return false;
        default: return undefined;
      }
    });
    const router = createMemoryRouter(routes, { initialEntries: ["/"] });
    render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </StrictMode>,
    );
    expect(await screen.findByTestId("top-nav")).toBeInTheDocument();
    rejectFirst();
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByText("Impossible de charger l'application")).not.toBeInTheDocument();
    expect(screen.getByTestId("top-nav")).toBeInTheDocument();
  });
});
