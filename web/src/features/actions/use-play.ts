import { useCallback } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { api } from "@/api/commands";
import type { Channel } from "@/api/types";
import { queryClient } from "@/lib/query-client";
import { reportError } from "@/lib/errors";
import { formatTimestamp, sanitizeFileName } from "@/lib/files";
import { useAppStore } from "@/store/app-store";
import { usePlaybackStore } from "@/store/playback-store";

export function usePlay() {
  const play = useCallback(async (channel: Channel, opts: { record?: boolean } = {}) => {
    const id = channel.id as number;
    const playback = usePlaybackStore.getState();
    if (playback.isPlaying(id)) {
      try {
        await api.cancelPlay(channel.source_id as number, id);
      } catch (e) {
        reportError(e);
      }
      return;
    }
    const record = !!opts.record;
    const { settings, isContainer } = useAppStore.getState();
    let path: string | undefined;
    if (record && (isContainer || settings?.always_ask_save)) {
      const file = await save({
        canCreateDirectories: true,
        title: "Choisir où enregistrer",
        defaultPath: `${sanitizeFileName(channel.name)}_${formatTimestamp()}.mp4`,
      });
      if (!file) return;
      path = file;
    }
    playback.start(id);
    try {
      await api.play(channel, record, path);
    } catch (e) {
      reportError(e);
    } finally {
      usePlaybackStore.getState().stop(id);
    }
    if (id >= 0) {
      api
        .addLastWatched(id)
        .then(() => {
          // "Reprendre" and the history views changed; history views are only marked stale.
          void queryClient.invalidateQueries({ queryKey: ["home"] });
          void queryClient.invalidateQueries({ queryKey: ["search"], refetchType: "none" });
        })
        .catch((e) => reportError(e));
    }
  }, []);
  return { play };
}
