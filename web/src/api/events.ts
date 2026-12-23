import { listen, type UnlistenFn } from "@tauri-apps/api/event";

export function onDownloadProgress(
  downloadId: string,
  cb: (percent: number) => void,
): Promise<UnlistenFn> {
  return listen<number>(`progress-${downloadId}`, (e) => cb(e.payload));
}

export function onLogosUpdated(cb: () => void): Promise<UnlistenFn> {
  return listen("logos_updated", () => cb());
}

export function onRestreamStarted(cb: () => void): Promise<UnlistenFn> {
  return listen("restream_started", () => cb());
}
