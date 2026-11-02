import { useState, type ComponentType, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { save } from "@tauri-apps/plugin-dialog";
import { writeText } from "@tauri-apps/plugin-clipboard-manager";
import { MoreHorizontal, Square } from "lucide-react";
import { toast } from "sonner";
import { useShallow } from "zustand/react/shallow";
import { api } from "@/api/commands";
import { MediaType, type Channel, type ViewType } from "@/api/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from "@/components/ui/context-menu";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { reportError } from "@/lib/errors";
import { sanitizeFileName } from "@/lib/files";
import { useAppStore } from "@/store/app-store";
import { useDownloadsStore } from "@/store/downloads-store";
import { usePlaybackStore } from "@/store/playback-store";
import { ACTION_LABELS, getAvailableActions, type ActionId } from "./channel-actions";
import { openDialog } from "./dialogs";
import { patchCachedChannel } from "./cache-patch";
import { usePlay } from "./use-play";

interface ChannelActionMenuProps {
  channel: Channel;
  view: ViewType;
  /** The card; receives the "…" menu to place in its `menu` slot. */
  children: ReactNode | ((menu: ReactNode) => ReactNode);
  /** Called after an action succeeded, for lists the cache patch does not reach. */
  onDone?: (id: ActionId) => void;
}

interface ItemProps {
  onSelect: () => void;
  variant?: "default" | "destructive";
  children: ReactNode;
}

function useChannelActions(channel: Channel, requestDeleteGroup: () => void, onDone?: (id: ActionId) => void) {
  const queryClient = useQueryClient();
  const { play } = usePlay();
  const isGroup = channel.media_type === MediaType.Group;

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: ["search"] }),
      queryClient.invalidateQueries({ queryKey: ["home"] }),
    ]);

  const share = async () => {
    const file = await save({
      canCreateDirectories: true,
      title: isGroup ? "Choisir où exporter la catégorie" : "Choisir où exporter la chaîne",
      defaultPath: sanitizeFileName(channel.name) + (isGroup ? ".otvg" : ".otv"),
    });
    if (!file) return;
    if (isGroup) await api.shareCustomGroup(channel, file);
    else await api.shareCustomChannel(channel, file);
    toast.success(`Exporté vers ${file}`);
  };

  const deleteIt = async () => {
    const id = channel.id as number;
    if (isGroup) {
      if (await api.groupNotEmpty(id)) openDialog("deleteGroup", channel);
      else requestDeleteGroup();
      return;
    }
    await api.deleteCustomChannel(id);
    await refresh();
    toast.success("Chaîne supprimée");
  };

  const handlers: Record<ActionId, () => Promise<void> | void> = {
    removeFromHistory: async () => {
      await api.removeFromHistory(channel.id as number);
      patchCachedChannel(queryClient, channel, "removeFromHistory");
      toast.success(`« ${channel.name} » retiré de l'historique`);
    },
    favorite: async () => {
      await api.favorite(channel.id as number);
      patchCachedChannel(queryClient, channel, "favorite");
      toast.success(`« ${channel.name} » ajouté à ma liste`);
    },
    unfavorite: async () => {
      await api.unfavorite(channel.id as number);
      patchCachedChannel(queryClient, channel, "unfavorite");
      toast.success(`« ${channel.name} » retiré de ma liste`);
    },
    hide: async () => {
      const id = channel.id as number;
      if (isGroup) await api.hideGroup(id, true);
      else await api.hideChannel(id, true);
      patchCachedChannel(queryClient, channel, "hide");
      toast.success(`« ${channel.name} » masqué`);
    },
    unhide: async () => {
      const id = channel.id as number;
      if (isGroup) await api.hideGroup(id, false);
      else await api.hideChannel(id, false);
      patchCachedChannel(queryClient, channel, "unhide");
      toast.success(`« ${channel.name} » affiché`);
    },
    record: () => play(channel, { record: true }),
    download: () => openDialog("download", channel),
    cancelDownload: () => openDialog("cancelDownload", channel),
    epg: () => openDialog("epg", channel),
    edit: () => openDialog("edit", channel),
    share,
    restream: () => openDialog("restream", channel),
    copyUrl: async () => {
      await writeText(channel.url ?? "");
      toast.success("URL copiée");
    },
    delete: deleteIt,
  };

  return async (id: ActionId) => {
    try {
      await handlers[id]();
      onDone?.(id);
    } catch (e) {
      reportError(e, `${ACTION_LABELS[id]} : échec`);
    }
  };
}

function MenuEntries({ actions, run, Item }: { actions: ActionId[]; run: (id: ActionId) => void; Item: ComponentType<ItemProps> }) {
  return (
    <>
      {actions.map((id) => (
        <Item key={id} onSelect={() => run(id)} variant={id === "delete" ? "destructive" : "default"}>
          {ACTION_LABELS[id]}
        </Item>
      ))}
    </>
  );
}

const ContextItem = ({ onSelect, variant, children }: ItemProps) => (
  <ContextMenuItem onSelect={onSelect} variant={variant}>
    {children}
  </ContextMenuItem>
);
const DropdownItem = ({ onSelect, variant, children }: ItemProps) => (
  <DropdownMenuItem onSelect={onSelect} variant={variant}>
    {children}
  </DropdownMenuItem>
);

export function ChannelActionMenu({ channel, view, children, onDone }: ChannelActionMenuProps) {
  const [confirmDeleteGroup, setConfirmDeleteGroup] = useState(false);
  const playing = usePlaybackStore((s) => channel.id != null && s.playing.has(channel.id));
  const isDownloading = useDownloadsStore((s) => channel.id != null && s.isDownloading(channel.id));
  const { isCustom, isXtream } = useAppStore(
    useShallow((s) => ({
      isCustom: channel.source_id != null && s.customSourceIds().has(channel.source_id),
      isXtream: channel.source_id != null && s.xtreamSourceIds().has(channel.source_id),
    })),
  );
  const queryClient = useQueryClient();
  const run = useChannelActions(channel, () => setConfirmDeleteGroup(true), onDone);
  const actions = getAvailableActions(channel, { view, isCustom, isXtream, isDownloading });

  const menu =
    actions.length === 0 ? null : (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={`Actions pour ${channel.name}`}
            className="flex size-7 items-center justify-center rounded-full bg-black/60 text-white hover:bg-black/80"
          >
            <MoreHorizontal className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <MenuEntries actions={actions} run={run} Item={DropdownItem} />
        </DropdownMenuContent>
      </DropdownMenu>
    );

  const card = typeof children === "function" ? children(menu) : children;

  return (
    <>
      <ContextMenu>
        <ContextMenuTrigger asChild disabled={actions.length === 0}>
          <div className="relative" data-playing={playing || undefined}>
            {card}
            {playing && (
              <div
                data-testid="playing-indicator"
                className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-lg ring-2 ring-brand-to animate-pulse"
              >
                <Square className="size-6 fill-white text-white drop-shadow" />
              </div>
            )}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent>
          <MenuEntries actions={actions} run={run} Item={ContextItem} />
        </ContextMenuContent>
      </ContextMenu>
      <AlertDialog open={confirmDeleteGroup} onOpenChange={setConfirmDeleteGroup}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer la catégorie ?</AlertDialogTitle>
            <AlertDialogDescription>« {channel.name} » sera supprimée définitivement.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction
              onClick={async () => {
                try {
                  await api.deleteCustomGroup(channel.id as number, null, false);
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: ["search"] }),
                    queryClient.invalidateQueries({ queryKey: ["home"] }),
                  ]);
                  toast.success("Catégorie supprimée");
                } catch (e) {
                  reportError(e);
                }
              }}
            >
              Supprimer
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
