import { useCallback, useEffect, useState } from "react";
import { Bell, BellRing, Download, ChevronDown, Play } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { MediaType, type Channel, type EPG } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { openDialog } from "@/features/actions/dialogs";
import { usePlay } from "@/features/actions/use-play";

interface Props {
  channel: Channel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const TRAY_HINT = "Activez l'icône de la barre des tâches pour les rappels";

export function EpgDialog({ channel, open, onOpenChange }: Props) {
  const [epgs, setEpgs] = useState<EPG[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [scheduled, setScheduled] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const trayEnabled = useAppStore((s) => s.settings?.enable_tray_icon ?? true);
  const { play } = usePlay();

  const refreshIds = useCallback(async () => {
    try {
      setScheduled(new Set(await api.getEpgIds()));
    } catch (e) {
      reportError(e);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setEpgs(null);
    setError(null);
    api
      .getEpg(channel)
      .then((list) => !cancelled && setEpgs(list))
      .catch((e) => !cancelled && setError(typeof e === "string" ? e : String(e?.message ?? e)));
    void refreshIds();
    return () => {
      cancelled = true;
    };
  }, [open, channel, refreshIds]);

  async function toggle(epg: EPG) {
    setBusy(epg.epg_id);
    try {
      if (scheduled.has(epg.epg_id)) {
        await api.removeEpg(epg.epg_id);
        toast.success("Rappel supprimé");
      } else {
        await api.addEpg({
          epg_id: epg.epg_id,
          title: epg.title,
          start_timestamp: epg.start_timestamp,
          channel_name: channel.name,
        });
        toast.success("Rappel ajouté");
      }
    } catch (e) {
      reportError(e);
    }
    await refreshIds();
    setBusy(null);
  }

  function replayChannel(epg: EPG): Channel {
    // id -1 (as the legacy app): a replay must not cancel or mark the live channel as playing.
    return { ...channel, id: -1, url: epg.timeshift_url, media_type: MediaType.Movie };
  }

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const nowSeconds = Date.now() / 1000;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Programme : {channel.name}</DialogTitle>
          <DialogDescription>Guide des programmes de la chaîne</DialogDescription>
        </DialogHeader>
        <TooltipProvider>
          {error ? (
            <p role="alert" className="text-sm text-red-400">
              {error}
            </p>
          ) : epgs === null ? (
            <div className="space-y-2" data-testid="epg-loading">
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
              <Skeleton className="h-14 w-full" />
            </div>
          ) : epgs.length === 0 ? (
            <p className="text-sm text-muted-foreground">Aucun programme disponible</p>
          ) : (
            <ul className="space-y-3">
              {epgs.map((epg) => {
                const isOn = scheduled.has(epg.epg_id);
                const future = epg.start_timestamp > nowSeconds;
                const isOpen = expanded.has(epg.epg_id);
                return (
                  <li key={epg.epg_id} className="rounded-lg border border-white/10 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-medium">{epg.title}</span>
                        {epg.now_playing && <Badge>En cours</Badge>}
                        {epg.has_archive && <Badge variant="secondary">Replay</Badge>}
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {epg.timeshift_url && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void play(replayChannel(epg))}
                          >
                            <Play className="size-4" /> Revoir
                          </Button>
                        )}
                        {epg.has_archive && epg.timeshift_url && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              openDialog("download", {
                                ...channel,
                                url: epg.timeshift_url,
                                media_type: MediaType.Movie,
                                name: `${channel.name} - ${epg.title}`,
                              })
                            }
                          >
                            <Download className="size-4" /> Télécharger
                          </Button>
                        )}
                        {(future || isOn) && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span tabIndex={!isOn && !trayEnabled ? 0 : undefined}>
                                <Button
                                  size="icon"
                                  variant="ghost"
                                  aria-label={isOn ? "Supprimer le rappel" : "Ajouter un rappel"}
                                  aria-pressed={isOn}
                                  disabled={(!isOn && !trayEnabled) || busy === epg.epg_id}
                                  onClick={() => void toggle(epg)}
                                >
                                  {isOn ? <BellRing className="size-4" /> : <Bell className="size-4" />}
                                </Button>
                              </span>
                            </TooltipTrigger>
                            {!isOn && !trayEnabled && <TooltipContent>{TRAY_HINT}</TooltipContent>}
                          </Tooltip>
                        )}
                      </div>
                    </div>
                    <p className="text-sm text-muted-foreground">
                      {epg.start_time} - {epg.end_time}
                    </p>
                    {epg.description && (
                      <>
                        <button
                          type="button"
                          className="mt-1 flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
                          aria-expanded={isOpen}
                          onClick={() => toggleExpanded(epg.epg_id)}
                        >
                          <ChevronDown className={`size-3 ${isOpen ? "rotate-180" : ""}`} />
                          Description
                        </button>
                        {isOpen && <p className="mt-1 text-sm">{epg.description}</p>}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </TooltipProvider>
      </DialogContent>
    </Dialog>
  );
}
