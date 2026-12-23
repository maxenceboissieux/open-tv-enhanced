import { getCurrentWebview } from "@tauri-apps/api/webview";
import { create } from "zustand";
import { api } from "@/api/commands";
import type { Settings, Source } from "@/api/types";

export async function applyZoom(zoom: number | null | undefined): Promise<void> {
  if (zoom == null) return;
  await getCurrentWebview().setZoom(Math.trunc(zoom * 100) / 10000);
}

interface AppState {
  sources: Map<number, Source>;
  settings: Settings | null;
  isContainer: boolean;
  appVersion: string | null;
  loaded: boolean;
  loadSources: () => Promise<void>;
  loadSettings: () => Promise<void>;
  setSettings: (s: Settings) => Promise<void>;
  enabledSourceIds: () => number[];
  customSourceIds: () => Set<number>;
  xtreamSourceIds: () => Set<number>;
}

const SOURCE_CUSTOM = 3;
const SOURCE_XTREAM = 2;

export const useAppStore = create<AppState>((set, get) => ({
  sources: new Map(),
  settings: null,
  isContainer: false,
  appVersion: null,
  loaded: false,
  loadSources: async () => {
    const list = await api.getSources();
    const sources = new Map<number, Source>();
    for (const s of list) if (s.id != null) sources.set(s.id, s);
    set({ sources, loaded: true });
  },
  loadSettings: async () => {
    const [settings, isContainer] = await Promise.all([api.getSettings(), api.isContainer()]);
    set({ settings, isContainer: !!isContainer });
  },
  setSettings: async (settings) => {
    await api.updateSettings(settings);
    set({ settings });
    await applyZoom(settings.zoom);
  },
  enabledSourceIds: () =>
    [...get().sources.values()].filter((s) => s.enabled === true).map((s) => s.id as number),
  customSourceIds: () =>
    new Set([...get().sources.values()].filter((s) => s.source_type === SOURCE_CUSTOM).map((s) => s.id as number)),
  xtreamSourceIds: () =>
    new Set([...get().sources.values()].filter((s) => s.source_type === SOURCE_XTREAM).map((s) => s.id as number)),
}));
