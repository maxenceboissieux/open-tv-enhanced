import type { Channel } from "@/api/types";

export type DialogKind =
  | "epg"
  | "restream"
  | "edit"
  | "deleteGroup"
  | "download"
  | "cancelDownload";

type Opener = (channel: Channel) => void;

const openers = new Map<DialogKind, Opener>();

/** Registers the opener for a dialog kind; returns an unregister function. */
export function registerDialog(kind: DialogKind, opener: Opener): () => void {
  openers.set(kind, opener);
  return () => {
    if (openers.get(kind) === opener) openers.delete(kind);
  };
}

/** Opens a dialog; unregistered kinds are no-ops. */
export function openDialog(kind: DialogKind, channel: Channel): void {
  openers.get(kind)?.(channel);
}
