import { useEffect, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { onRestreamStarted } from "@/api/events";
import type { Channel, NetworkInfo } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { errorMessage, reportError } from "@/lib/errors";
import { sanitizeFileName } from "@/features/actions/use-play";

interface Props {
  channel: Channel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type Phase = "idle" | "starting" | "running" | "stopping";

export function RestreamDialog({ channel, open, onOpenChange }: Props) {
  const [info, setInfo] = useState<NetworkInfo | null>(null);
  const [netError, setNetError] = useState<string | null>(null);
  const [listenerReady, setListenerReady] = useState(false);
  const [phase, setPhase] = useState<Phase>("idle");
  const [address, setAddress] = useState("");
  const [watching, setWatching] = useState(false);
  const phaseRef = useRef<Phase>("idle");
  const mounted = useRef(true);

  function updatePhase(p: Phase) {
    phaseRef.current = p;
    if (mounted.current) setPhase(p);
  }

  /** Asks the backend to stop; the phase returns to idle when the start promise settles. */
  async function stop() {
    const previous = phaseRef.current;
    if (previous === "idle" || previous === "stopping") return;
    updatePhase("stopping");
    try {
      await api.stopRestream();
    } catch (e) {
      reportError(e);
      if (phaseRef.current === "stopping") updatePhase(previous);
    }
  }
  const stopRef = useRef(stop);
  stopRef.current = stop;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      void stopRef.current();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setInfo(null);
    setNetError(null);
    setListenerReady(false);
    api
      .getNetworkInfo()
      .then((n) => {
        if (cancelled) return;
        setInfo(n);
        setAddress(n.local_ips[0] ?? n.wan_ip ?? "");
      })
      .catch((e) => {
        if (cancelled) return;
        setNetError(errorMessage(e));
        reportError(e);
      });
    let unlisten: (() => void) | undefined;
    onRestreamStarted(() => {
      if (phaseRef.current === "starting") updatePhase("running");
    })
      .then((u) => {
        if (cancelled) {
          u();
          return;
        }
        unlisten = u;
        setListenerReady(true);
      })
      .catch((e) => {
        if (!cancelled) reportError(e);
      });
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, [open]);

  async function start() {
    if (!info || phaseRef.current !== "idle") return;
    updatePhase("starting");
    try {
      await api.startRestream(channel, info.port);
    } catch (e) {
      reportError(e);
    }
    updatePhase("idle");
  }

  async function watch() {
    if (!info) return;
    setWatching(true);
    try {
      await api.watchSelf(info.port);
    } catch (e) {
      reportError(e);
    }
    if (mounted.current) setWatching(false);
  }

  async function share() {
    try {
      const file = await save({
        canCreateDirectories: true,
        title: "Choisir où exporter le re-stream",
        defaultPath: `${sanitizeFileName(channel.name)}_rst.otv`,
      });
      if (!file) return;
      await api.shareRestream(address, channel, file);
      toast.success(`Re-stream exporté vers ${file}`);
    } catch (e) {
      reportError(e);
    }
  }

  function handleOpenChange(next: boolean) {
    if (!next) void stop();
    onOpenChange(next);
  }

  const running = phase === "running";

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Re-stream : {channel.name}</DialogTitle>
          <DialogDescription>
            Partagez ce direct sur votre réseau local ou sur Internet.
          </DialogDescription>
        </DialogHeader>
        {netError && (
          <p role="alert" className="text-sm text-red-400">
            {netError}
          </p>
        )}
        {!running ? (
          <div className="space-y-3 text-sm text-muted-foreground">
            <p>
              Si votre service IPTV n'autorise qu'une seule connexion, le re-stream permet de
              partager un direct avec vos proches via le réseau local ou Internet.
            </p>
            <p>
              Appuyez sur Démarrer pour lancer le service. Les instructions de partage
              apparaîtront ensuite.
            </p>
          </div>
        ) : (
          <div className="space-y-4 text-sm">
            <div className="select-text rounded-lg border border-white/10 p-3">
              <p className="mb-1 font-medium">En cours, accessible via les adresses suivantes</p>
              <p className="text-muted-foreground">IP locales :</p>
              {info?.local_ips.map((ip) => <p key={ip}>{ip}</p>)}
              <p className="mt-2 text-muted-foreground">Adresse WAN :</p>
              <p>{info?.wan_ip ?? "Indisponible"}</p>
            </div>
            <p className="text-muted-foreground">
              Choisissez une adresse puis appuyez sur Partager pour générer un fichier .otv à
              envoyer à vos proches. Une IP locale ne fonctionnera pas en dehors de votre réseau.
            </p>
            <label className="block space-y-1">
              <span>Adresse à partager</span>
              <select
                aria-label="Adresse à partager"
                className="h-9 w-full rounded-md border border-white/10 bg-transparent px-2"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              >
                {info?.local_ips.map((ip) => (
                  <option key={ip} value={ip} className="bg-neutral-900">
                    {ip}
                  </option>
                ))}
                {info?.wan_ip && (
                  <option value={info.wan_ip} className="bg-neutral-900">
                    {info.wan_ip}
                  </option>
                )}
              </select>
            </label>
          </div>
        )}
        <DialogFooter>
          {!running ? (
            <Button
              disabled={phase !== "idle" || !info || !listenerReady}
              onClick={() => void start()}
            >
              {phase === "stopping" ? "Arrêt…" : "Démarrer"}
            </Button>
          ) : (
            <>
              <Button variant="secondary" disabled={watching} onClick={() => void watch()}>
                Se regarder
              </Button>
              <Button disabled={!address} onClick={() => void share()}>
                Partager
              </Button>
              <Button variant="destructive" onClick={() => void stop()}>
                Arrêter
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
