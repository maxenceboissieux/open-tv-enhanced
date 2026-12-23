import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { MediaType, type Channel, type ChannelHttpHeaders, type IdName } from "@/api/types";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
import { reportError } from "@/lib/errors";
import { GroupCombobox } from "./GroupCombobox";
import { invalidateContent } from "./refresh";

interface Props {
  mode: "add" | "edit";
  channel?: Channel;
  sourceId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const trimmed = (s: string) => s.trim();

export function EditChannelDialog({ mode, channel, sourceId, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const editing = mode === "edit";
  const [name, setName] = useState(channel?.name ?? "");
  const [url, setUrl] = useState(channel?.url ?? "");
  const [image, setImage] = useState(channel?.image ?? "");
  const [mediaType, setMediaType] = useState<number>(channel?.media_type ?? MediaType.Livestream);
  // Keep the id even when the group name is not known yet, so saving never drops it.
  const [group, setGroup] = useState<IdName | null>(
    channel?.group_id != null ? { id: channel.group_id, name: channel.group ?? "" } : null,
  );
  const [loading, setLoading] = useState(editing);
  const [loadFailed, setLoadFailed] = useState(false);
  const [referrer, setReferrer] = useState("");
  const [userAgent, setUserAgent] = useState("");
  const [origin, setOrigin] = useState("");
  const [ignoreSsl, setIgnoreSsl] = useState(false);
  const [showHeaders, setShowHeaders] = useState(false);
  const [loaded, setLoaded] = useState<ChannelHttpHeaders | null>(null);
  const [exists, setExists] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!editing || !channel?.id || !open) return;
    let cancelled = false;
    setLoading(true);
    setLoadFailed(false);
    api
      .getCustomChannelExtraData(channel.id, channel.group_id ?? null)
      .then((d) => {
        if (cancelled) return;
        if (d.headers) {
          setLoaded(d.headers);
          setReferrer(d.headers.referrer ?? "");
          setUserAgent(d.headers.user_agent ?? "");
          setOrigin(d.headers.http_origin ?? "");
          setIgnoreSsl(!!d.headers.ignore_ssl);
          setShowHeaders(true);
        }
        if (d.group?.id != null) setGroup({ id: d.group.id, name: d.group.name });
        setLoading(false);
      })
      .catch((e) => {
        if (cancelled) return;
        setLoadFailed(true);
        setLoading(false);
        reportError(e);
      });
    return () => {
      cancelled = true;
    };
  }, [editing, channel?.id, channel?.group_id, open]);

  const cleanName = trimmed(name);
  const cleanUrl = trimmed(url);
  const unchanged = editing && cleanName === channel?.name && cleanUrl === channel?.url;

  useEffect(() => {
    setExists(false);
    if (!cleanName || !cleanUrl || unchanged) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(() => {
      api
        .channelExists(cleanName, cleanUrl, sourceId)
        .then((r) => {
          if (cancelled) return;
          setExists(r);
          setChecking(false);
        })
        .catch((e) => {
          if (cancelled) return;
          setChecking(false);
          reportError(e);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanName, cleanUrl, unchanged, sourceId]);

  const valid = !!cleanName && !!cleanUrl && !exists && !checking && !loading && !loadFailed;

  async function save() {
    if (!valid) return;
    setSaving(true);
    const ref = trimmed(referrer);
    const ua = trimmed(userAgent);
    const org = trimmed(origin);
    const headers: ChannelHttpHeaders | undefined =
      ref || ua || org || ignoreSsl
        ? {
            ...loaded,
            referrer: ref || null,
            user_agent: ua || null,
            http_origin: org || null,
            ignore_ssl: ignoreSsl,
          }
        : undefined;
    const data: Channel = {
      ...channel,
      name: cleanName,
      url: cleanUrl,
      image: trimmed(image) || null,
      media_type: mediaType,
      group: null,
      group_id: group?.id ?? null,
      source_id: channel?.source_id ?? sourceId,
      favorite: channel?.favorite ?? false,
      hidden: channel?.hidden ?? false,
    };
    try {
      if (editing) await api.editCustomChannel({ data, headers });
      else await api.addCustomChannel({ data, headers });
      await invalidateContent(queryClient);
      toast.success(editing ? "Chaîne modifiée" : "Chaîne ajoutée");
      onOpenChange(false);
    } catch (e) {
      reportError(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier la chaîne" : "Ajouter une chaîne"}</DialogTitle>
          <DialogDescription>Chaîne personnalisée de cette source.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="ch-name">Nom</Label>
            <Input id="ch-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ch-url">URL</Label>
            <Input id="ch-url" value={url} onChange={(e) => setUrl(e.target.value)} />
            {loadFailed && (
              <p role="alert" className="text-sm text-red-400">
                Impossible de charger les détails de la chaîne
              </p>
            )}
            {exists && (
              <p role="alert" className="text-sm text-red-400">
                Cette chaîne existe déjà
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="ch-image">Logo (URL)</Label>
            <Input id="ch-image" value={image} onChange={(e) => setImage(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="ch-type">Type</Label>
            <select
              id="ch-type"
              className="h-9 w-full rounded-md border border-white/10 bg-transparent px-2 text-sm"
              value={mediaType}
              onChange={(e) => setMediaType(Number(e.target.value))}
            >
              <option value={MediaType.Livestream} className="bg-neutral-900">
                Direct
              </option>
              <option value={MediaType.Movie} className="bg-neutral-900">
                Film
              </option>
              {mediaType !== MediaType.Livestream && mediaType !== MediaType.Movie && (
                <option value={mediaType} className="bg-neutral-900">
                  Autre ({mediaType})
                </option>
              )}
            </select>
          </div>
          <div className="space-y-1">
            <Label>Groupe</Label>
            <GroupCombobox sourceId={sourceId} value={group} onChange={setGroup} />
          </div>
          <div>
            <button
              type="button"
              className="text-sm text-muted-foreground underline-offset-2 hover:underline"
              aria-expanded={showHeaders}
              onClick={() => setShowHeaders((s) => !s)}
            >
              En-têtes HTTP
            </button>
            {showHeaders && (
              <div className="mt-2 space-y-3">
                <div className="space-y-1">
                  <Label htmlFor="ch-referrer">Referrer</Label>
                  <Input id="ch-referrer" value={referrer} onChange={(e) => setReferrer(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ch-ua">User-Agent</Label>
                  <Input id="ch-ua" value={userAgent} onChange={(e) => setUserAgent(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ch-origin">Origin</Label>
                  <Input id="ch-origin" value={origin} onChange={(e) => setOrigin(e.target.value)} />
                </div>
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="ch-ssl"
                    checked={ignoreSsl}
                    onCheckedChange={(c) => setIgnoreSsl(c === true)}
                  />
                  <Label htmlFor="ch-ssl">Ignorer les erreurs SSL</Label>
                </div>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!valid || saving}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
