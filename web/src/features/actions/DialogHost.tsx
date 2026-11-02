import { useEffect, useRef, useState } from "react";
import type { Channel } from "@/api/types";
import { MediaType } from "@/api/types";
import { DeleteGroupDialog } from "@/features/custom/DeleteGroupDialog";
import { EditChannelDialog } from "@/features/custom/EditChannelDialog";
import { EditGroupDialog } from "@/features/custom/EditGroupDialog";
import { ImportDialog } from "@/features/custom/ImportDialog";
import { onCustomDialog, type CustomOpener } from "@/features/custom/custom-dialogs";
import { EpgDialog } from "@/features/epg/EpgDialog";
import { RestreamDialog } from "@/features/restream/RestreamDialog";
import { useDownloadsStore } from "@/store/downloads-store";
import { registerDialog, type DialogKind } from "./dialogs";

interface Active {
  kind: DialogKind;
  channel: Channel;
  open: boolean;
  seq: number;
}

const KINDS: DialogKind[] = ["epg", "restream", "edit", "deleteGroup"];

interface ActiveCustom {
  kind: CustomOpener;
  sourceId: number;
  open: boolean;
  seq: number;
}

/** Renders the dialog requested through openDialog(). Mount once. */
export function DialogHost() {
  const [active, setActive] = useState<Active | null>(null);
  const [custom, setCustom] = useState<ActiveCustom | null>(null);
  // Changes per opening so form state never leaks from one opening to the next.
  const seqRef = useRef(0);

  useEffect(() => {
    const unregister = KINDS.map((kind) =>
      registerDialog(kind, (channel) => {
        setCustom(null);
        setActive({ kind, channel, open: true, seq: ++seqRef.current });
      }),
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
    unregister.push(
      onCustomDialog((kind, sourceId) => {
        setActive(null);
        setCustom({ kind, sourceId, open: true, seq: ++seqRef.current });
      }),
    );
    return () => unregister.forEach((u) => u());
  }, []);

  if (custom) {
    const onOpenChange = (open: boolean) => setCustom((c) => (c ? { ...c, open } : c));
    const { sourceId, open } = custom;
    if (custom.kind === "addChannel")
      return <EditChannelDialog key={custom.seq} mode="add" sourceId={sourceId} open={open} onOpenChange={onOpenChange} />;
    if (custom.kind === "addGroup")
      return <EditGroupDialog key={custom.seq} mode="add" sourceId={sourceId} open={open} onOpenChange={onOpenChange} />;
    return <ImportDialog key={custom.seq} sourceId={sourceId} open={open} onOpenChange={onOpenChange} />;
  }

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
    case "edit": {
      const c = active.channel;
      const sourceId = c.source_id ?? 0;
      if (c.media_type === MediaType.Group)
        return (
          <EditGroupDialog
            key={active.seq}
            mode="edit"
            group={{ id: c.id, name: c.name, image: c.image, source_id: c.source_id, hidden: c.hidden }}
            sourceId={sourceId}
            open={props.open}
            onOpenChange={props.onOpenChange}
          />
        );
      return <EditChannelDialog key={active.seq} mode="edit" channel={c} sourceId={sourceId} open={props.open} onOpenChange={props.onOpenChange} />;
    }
    case "deleteGroup":
      return <DeleteGroupDialog key={active.seq} group={active.channel} open={props.open} onOpenChange={props.onOpenChange} />;
    default:
      return null;
  }
}
