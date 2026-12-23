import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { open, save } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { SourceType, type Source } from "@/api/types";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { openAddChannel, openAddGroup, openImport } from "@/features/custom/custom-dialogs";
import { invalidateContent } from "@/features/custom/refresh";
import { reportError } from "@/lib/errors";
import { sanitizeFileName } from "@/lib/files";
import { timeAgo, timeUntil } from "@/lib/time";
import { useAppStore } from "@/store/app-store";
import { EditSourceDialog } from "./EditSourceDialog";
import { useRefreshState } from "./refresh-state";

const TYPE_LABELS: Record<number, string> = {
  [SourceType.M3U]: "Fichier M3U",
  [SourceType.M3ULink]: "Lien M3U",
  [SourceType.Xtream]: "Xtream",
  [SourceType.Custom]: "Personnalisée",
};

export function SourceCard({ source, expiry }: { source: Source; expiry?: number }) {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const anyRefresh = useRefreshState((r) => r.running > 0);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const id = source.id as number;
  const isCustom = source.source_type === SourceType.Custom;

  async function afterAction() {
    await Promise.all([useAppStore.getState().loadSources(), invalidateContent(queryClient)]);
  }

  async function run(action: () => Promise<void>, success?: string) {
    setBusy(true);
    try {
      await action();
      if (success) toast.success(success);
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  }

  async function refresh() {
    setRefreshing(true);
    useRefreshState.getState().start();
    try {
      await api.refreshSource(source);
      await afterAction();
      toast.success(`Source « ${source.name} » rafraîchie`);
    } catch (e) {
      reportError(e);
    } finally {
      useRefreshState.getState().end();
      setRefreshing(false);
    }
  }

  const toggle = (value: boolean) =>
    run(async () => {
      await api.toggleSource(id, value);
      await afterAction();
    });

  const backup = () =>
    run(async () => {
      const path = await save({
        title: "Choisir où sauvegarder les favoris",
        defaultPath: `${sanitizeFileName(source.name)}_favs.json`,
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      await api.backupFavs(id, path);
      toast.success("Favoris sauvegardés");
    });

  const restore = () =>
    run(async () => {
      const path = await open({
        multiple: false,
        directory: false,
        title: "Choisir une sauvegarde de favoris",
        filters: [{ name: "JSON", extensions: ["json"] }],
      });
      if (!path) return;
      await api.restoreFavs(id, path);
      await afterAction();
      toast.success("Favoris restaurés");
    });

  const share = () =>
    run(async () => {
      const path = await save({
        title: "Choisir où exporter la source personnalisée",
        defaultPath: `${sanitizeFileName(source.name)}.otvp`,
        filters: [{ name: "OpenTV Enhanced", extensions: ["otvp"] }],
      });
      if (!path) return;
      await api.shareCustomSource(source, path);
      toast.success(`Source exportée dans ${path}`);
    });

  const remove = () =>
    run(async () => {
      await api.deleteSource(id);
      await useAppStore.getState().loadSources();
      await invalidateContent(queryClient);
      if (useAppStore.getState().sources.size === 0) navigate("/setup");
    });

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate font-semibold">{source.name}</h3>
          <div className="mt-1 flex items-center gap-2">
            <Badge variant="secondary">{TYPE_LABELS[source.source_type]}</Badge>
          </div>
        </div>
        <div className="flex items-center gap-2 text-sm">
          <label htmlFor={`en-${id}`} className="text-muted-foreground">
            {source.enabled ? "Activée" : "Désactivée"}
          </label>
          <Switch
            id={`en-${id}`}
            aria-label={source.enabled ? "Activée" : "Désactivée"}
            checked={source.enabled}
            disabled={busy}
            onCheckedChange={(v) => void toggle(v)}
          />
        </div>
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">
        {source.last_updated ? (
          <>
            <dt className="text-muted-foreground">Dernière mise à jour</dt>
            <dd>{timeAgo(source.last_updated)}</dd>
          </>
        ) : null}
        {source.source_type === SourceType.Xtream && expiry ? (
          <>
            <dt className="text-muted-foreground">Expire</dt>
            <dd>{timeUntil(expiry)}</dd>
          </>
        ) : null}
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" disabled={isCustom || anyRefresh || busy} onClick={() => void refresh()}>
          {refreshing ? "Rafraîchissement…" : "Rafraîchir"}
        </Button>
        {!isCustom && (
          <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEditing(true)}>
            Modifier
          </Button>
        )}
        {isCustom && (
          <>
            <Button size="sm" variant="secondary" onClick={() => openAddChannel(id)}>
              Ajouter une chaîne
            </Button>
            <Button size="sm" variant="secondary" onClick={() => openAddGroup(id)}>
              Ajouter un groupe
            </Button>
            <Button size="sm" variant="secondary" onClick={() => openImport(id)}>
              Importer
            </Button>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => void share()}>
              Partager
            </Button>
          </>
        )}
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void backup()}>
          Sauvegarder les favoris
        </Button>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => void restore()}>
          Restaurer les favoris
        </Button>
        <Button size="sm" variant="destructive" disabled={busy} onClick={() => setConfirmDelete(true)}>
          Supprimer
        </Button>
      </div>
      {editing && (
        <EditSourceDialog source={source} open onOpenChange={setEditing} onSaved={afterAction} />
      )}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer la source « {source.name} » ?</AlertDialogTitle>
            <AlertDialogDescription>
              Ses chaînes, favoris et historique seront supprimés. Cette action est irréversible.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Supprimer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
