import { useEffect, useState } from "react";
import type { Channel } from "@/api/types";
import { EpgDialog } from "@/features/epg/EpgDialog";
import { RestreamDialog } from "@/features/restream/RestreamDialog";
import { useDownloadsStore } from "@/store/downloads-store";
import { registerDialog, type DialogKind } from "./dialogs";

interface Active {
  kind: DialogKind;
  channel: Channel;
  open: boolean;
}

const KINDS: DialogKind[] = ["epg", "restream"];

/** Renders the dialog requested through openDialog(). Mount once. */
export function DialogHost() {
  const [active, setActive] = useState<Active | null>(null);

  useEffect(() => {
    const unregister = KINDS.map((kind) =>
      registerDialog(kind, (channel) => setActive({ kind, channel, open: true })),
    );
    // Actions, not dialogs: they share the registry but render nothing.
    unregister.push(
      registerDialog("download", (channel) => void useDownloadsStore.getState().start(channel)),
      registerDialog("cancelDownload", (channel) => {
        const { downloads, abort } = useDownloadsStore.getState();
        for (const d of downloads.values()) {
          if (d.status === "running" && d.channel.id === channel.id) void abort(d.id);
        }
      }),
    );
    return () => unregister.forEach((u) => u());
  }, []);

  if (!active) return null;
  const props = {
    channel: active.channel,
    open: active.open,
    onOpenChange: (open: boolean) => setActive((a) => (a ? { ...a, open } : a)),
  };
  switch (active.kind) {
    case "epg":
      return <EpgDialog {...props} />;
    case "restream":
      return <RestreamDialog {...props} />;
    default:
      return null;
  }
}
