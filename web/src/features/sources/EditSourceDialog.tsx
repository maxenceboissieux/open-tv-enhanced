import { useState } from "react";
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { api } from "@/api/commands";
import { SourceType, type Source } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { reportError } from "@/lib/errors";

interface Props {
  source: Source;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void | Promise<void>;
}

const emptyToNull = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

export function EditSourceDialog({ source, open, onOpenChange, onSaved }: Props) {
  const [draft, setDraft] = useState<Source>(() => ({ ...source }));
  const [busy, setBusy] = useState(false);
  const type = source.source_type;
  const [maxText, setMaxText] = useState(source.max_streams != null ? String(source.max_streams) : "");
  const maxValid = maxText === "" || (/^\d+$/.test(maxText) && Number(maxText) >= 1);
  const set = (patch: Partial<Source>) => setDraft((d) => ({ ...d, ...patch }));

  async function browse() {
    try {
      const file = await openFile({
        multiple: false,
        directory: false,
        title: "Sélectionner un nouveau fichier m3u pour la source",
        filters: [{ name: "Playlist", extensions: ["m3u", "m3u8"] }],
      });
      if (file) set({ url: file });
    } catch (e) {
      reportError(e);
    }
  }

  async function save() {
    if (!maxValid) return;
    setBusy(true);
    try {
      await api.updateSource({
        ...draft,
        max_streams: maxText === "" ? null : Number(maxText),
        user_agent: emptyToNull(draft.user_agent),
        stream_user_agent: emptyToNull(draft.stream_user_agent),
      });
      await onSaved();
      onOpenChange(false);
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Modifier la source</DialogTitle>
          <DialogDescription>{source.name}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {type === SourceType.M3U && (
            <div className="grid gap-1.5">
              <Label htmlFor="es-file">Fichier</Label>
              <div className="flex items-center gap-2">
                <span id="es-file" className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                  {draft.url}
                </span>
                <Button type="button" variant="secondary" size="sm" onClick={() => void browse()}>
                  Parcourir
                </Button>
              </div>
            </div>
          )}
          {(type === SourceType.M3ULink || type === SourceType.Xtream) && (
            <div className="grid gap-1.5">
              <Label htmlFor="es-url">URL</Label>
              <Input id="es-url" value={draft.url ?? ""} onChange={(e) => set({ url: e.target.value })} />
            </div>
          )}
          {type === SourceType.Xtream && (
            <>
              <div className="grid gap-1.5">
                <Label htmlFor="es-user">Identifiant</Label>
                <Input id="es-user" value={draft.username ?? ""} onChange={(e) => set({ username: e.target.value })} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="es-pass">Mot de passe</Label>
                <Input id="es-pass" type="password" value={draft.password ?? ""} onChange={(e) => set({ password: e.target.value })} />
              </div>
            </>
          )}
          {type !== SourceType.M3U && (
            <div className="grid gap-1.5">
              <Label htmlFor="es-ua">User-agent (récupération des playlists)</Label>
              <Input id="es-ua" value={draft.user_agent ?? ""} onChange={(e) => set({ user_agent: e.target.value })} />
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="es-sua">User-agent des flux</Label>
            <Input id="es-sua" value={draft.stream_user_agent ?? ""} onChange={(e) => set({ stream_user_agent: e.target.value })} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="es-max">Flux simultanés maximum</Label>
            <Input
              id="es-max"
              inputMode="numeric"
              placeholder="1"
              aria-invalid={!maxValid}
              value={maxText}
              onChange={(e) => setMaxText(e.target.value)}
            />
            {!maxValid && <p className="text-sm text-destructive">Entrez un entier supérieur ou égal à 1.</p>}
          </div>
          {(type === SourceType.M3U || type === SourceType.M3ULink) && (
            <div className="flex items-center gap-2">
              <Switch id="es-tvg" checked={draft.use_tvg_id === true} onCheckedChange={(v) => set({ use_tvg_id: v })} />
              <Label htmlFor="es-tvg">Utiliser le TVG-ID comme nom si TVG-NAME est absent</Label>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            Annuler
          </Button>
          <Button disabled={busy || !maxValid} onClick={() => void save()}>
            Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
