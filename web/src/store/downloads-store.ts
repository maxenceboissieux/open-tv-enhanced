import { save } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { create } from "zustand";
import { api } from "@/api/commands";
import { onDownloadProgress } from "@/api/events";
import type { Channel } from "@/api/types";
import { reportError } from "@/lib/errors";
import { sanitizeFileName, urlExtension } from "@/lib/files";
import { useAppStore } from "@/store/app-store";

export type DownloadStatus = "running" | "done" | "error" | "aborted";

export interface Download {
  id: string;
  channel: Channel;
  progress: number;
  status: DownloadStatus;
}

interface DownloadsState {
  downloads: Map<string, Download>;
  start: (channel: Channel) => Promise<void>;
  abort: (id: string) => Promise<void>;
  isDownloading: (channelId: number) => boolean;
  clearFinished: () => void;
}

export const useDownloadsStore = create<DownloadsState>((set, get) => {
  const patch = (id: string, p: Partial<Download>) =>
    set((s) => {
      const cur = s.downloads.get(id);
      if (!cur) return s;
      return { downloads: new Map(s.downloads).set(id, { ...cur, ...p }) };
    });

  return {
    downloads: new Map(),
    start: async (channel) => {
      const id = crypto.randomUUID();
      const { settings, isContainer } = useAppStore.getState();
      let path: string | undefined;
      if (isContainer || settings?.always_ask_save) {
        try {
          const file = await save({
            canCreateDirectories: true,
            title: "Choisir où enregistrer",
            defaultPath: `${sanitizeFileName(channel.name)}.${urlExtension(channel.url ?? "")}`,
          });
          if (!file) return;
          path = file;
        } catch (e) {
          reportError(e);
          return;
        }
      }
      set((s) => ({
        downloads: new Map(s.downloads).set(id, { id, channel, progress: 0, status: "running" }),
      }));
      let unlisten: (() => void) | undefined;
      try {
        unlisten = await onDownloadProgress(id, (percent) => patch(id, { progress: percent }));
        await api.download(id, channel, path);
        patch(id, { status: "done", progress: 100 });
        toast.success(`Téléchargement terminé : ${channel.name}`);
      } catch (e) {
        if (String(e instanceof Error ? e.message : e).includes("download aborted")) {
          patch(id, { status: "aborted" });
          toast.info("Téléchargement annulé");
        } else {
          patch(id, { status: "error" });
          reportError(e);
        }
      } finally {
        unlisten?.();
      }
    },
    abort: async (id) => {
      const d = get().downloads.get(id);
      if (!d) return;
      try {
        await api.abortDownload(d.channel.source_id as number, id);
      } catch (e) {
        reportError(e);
      }
    },
    isDownloading: (channelId) =>
      [...get().downloads.values()].some((d) => d.status === "running" && d.channel.id === channelId),
    clearFinished: () =>
      set((s) => ({
        downloads: new Map([...s.downloads].filter(([, d]) => d.status === "running")),
      })),
  };
});
