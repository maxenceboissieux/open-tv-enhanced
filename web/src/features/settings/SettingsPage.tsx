import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { open } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { SortType, type Settings } from "@/api/types";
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
import { DefaultCountrySelect } from "@/components/DefaultCountrySelect";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { invalidateContent } from "@/features/custom/refresh";
import { SourceCard } from "@/features/sources/SourceCard";
import { useRefreshState } from "@/features/sources/refresh-state";
import { resetPageCountries } from "@/lib/countries";
import { DEFAULT_VIEW_OPTIONS } from "@/lib/default-view";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";

const SORT_OPTIONS = [
  { value: SortType.AlphabeticalAsc, label: "Alphabétique A → Z" },
  { value: SortType.AlphabeticalDesc, label: "Alphabétique Z → A" },
  { value: SortType.Provider, label: "Ordre du fournisseur" },
];

const PREFERRED_VERSION_OPTIONS = [
  { value: "none", label: "Aucune" },
  { value: "VF", label: "VF" },
  { value: "VO", label: "VO (VOSTFR, multi-sous-titres ou anglais)" },
];

const BLANK: Settings = {
  recording_path: null, mpv_params: null, use_stream_caching: null, default_view: null, volume: null,
  refresh_on_start: null, restream_port: null, enable_tray_icon: null, zoom: null, default_sort: null, preferred_version: null, default_country: null, tmdb_api_key: null,
  enable_hwdec: null, always_ask_save: null, enable_gpu: null,
};

const isLinux = () => navigator.userAgent.includes("Linux");

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

function Row({ label, htmlFor, children }: { label: string; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6">
      <Label htmlFor={htmlFor}>{label}</Label>
      <div className="flex items-center gap-3">{children}</div>
    </div>
  );
}

export function SettingsPage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const sources = useAppStore((s) => s.sources);
  const stored = useAppStore((s) => s.settings);
  const [draft, setDraft] = useState<Settings>(() => stored ?? BLANK);
  const draftRef = useRef(draft);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const editVersion = useRef(0);
  const [portText, setPortText] = useState(() => String((stored ?? BLANK).restream_port ?? 3000));
  const portValid = /^\d+$/.test(portText) && Number(portText) >= 1 && Number(portText) <= 65535;
  const off = !stored;
  const [refreshingAll, setRefreshingAll] = useState(false);
  const anyRefresh = useRefreshState((r) => r.running > 0);
  const [confirmDb, setConfirmDb] = useState(false);

  const { data: expiries } = useQuery({ queryKey: ["expiries"], queryFn: () => api.getAllExpiries() });

  /** Saves are serialized; each one sends the latest draft at the moment it runs. */
  function flush(): Promise<void> {
    clearTimeout(timer.current);
    timer.current = undefined;
    queue.current = queue.current.then(async () => {
      const version = editVersion.current;
      try {
        await useAppStore.getState().setSettings(draftRef.current);
      } catch (e) {
        reportError(e);
        // A newer edit is already in the draft: keep it, the next save retries.
        if (editVersion.current !== version) return;
        const fallback = useAppStore.getState().settings ?? BLANK;
        draftRef.current = fallback;
        setDraft(fallback);
        setPortText(String(fallback.restream_port ?? 3000));
      }
    });
    return queue.current;
  }

  function update(patch: Partial<Settings>, debounced = false) {
    editVersion.current += 1;
    draftRef.current = { ...draftRef.current, ...patch };
    setDraft(draftRef.current);
    clearTimeout(timer.current);
    if (debounced) timer.current = setTimeout(() => void flush(), 400);
    else void flush();
  }

  // Seed from the store once settings arrive, unless the user already edited.
  useEffect(() => {
    if (!stored || editVersion.current > 0) return;
    draftRef.current = stored;
    setDraft(stored);
    setPortText(String(stored.restream_port ?? 3000));
  }, [stored]);

  // Persist any pending debounced change when leaving the page.
  useEffect(
    () => () => {
      if (timer.current) void flush();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  async function refreshAll() {
    setRefreshingAll(true);
    useRefreshState.getState().start();
    const id = toast.loading("Rafraîchissement des sources…");
    try {
      await api.refreshAll();
      await Promise.all([useAppStore.getState().loadSources(), invalidateContent(queryClient)]);
      toast.success("Sources rafraîchies", { id });
    } catch (e) {
      toast.dismiss(id);
      reportError(e);
    } finally {
      useRefreshState.getState().end();
      setRefreshingAll(false);
    }
  }

  async function chooseRecordingPath() {
    try {
      const dir = await open({ directory: true, multiple: false, title: "Dossier d'enregistrement" });
      if (typeof dir === "string") update({ recording_path: dir });
    } catch (e) {
      reportError(e);
    }
  }

  async function clearHistory() {
    try {
      await api.clearHistory();
      await invalidateContent(queryClient);
      toast.success("Historique vidé");
    } catch (e) {
      reportError(e);
    }
  }

  async function deleteDatabase() {
    try {
      await api.deleteDatabase();
    } catch (e) {
      reportError(e);
    }
  }

  const volume = draft.volume ?? 100;
  const zoom = draft.zoom ?? 100;

  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-10 p-6">
      <h1 className="text-2xl font-bold">Réglages</h1>

      <Section title="Sources">
        <div className="flex gap-2">
          <Button onClick={() => navigate("/setup")}>Ajouter une source</Button>
          <Button variant="secondary" disabled={anyRefresh} onClick={() => void refreshAll()}>
            {refreshingAll ? "Rafraîchissement…" : "Tout rafraîchir"}
          </Button>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          {[...sources.values()].map((s) => (
            <SourceCard key={s.id} source={s} expiry={s.id != null ? expiries?.[s.id] : undefined} />
          ))}
        </div>
      </Section>

      <Section title="Lecture">
        <div className="grid gap-1.5">
          <Label htmlFor="mpv">Paramètres mpv</Label>
          <Input
            disabled={off}
            id="mpv"
            value={draft.mpv_params ?? ""}
            onChange={(e) => update({ mpv_params: e.target.value }, true)}
          />
        </div>
        <Row label="Mise en cache des flux" htmlFor="cache">
          <Switch disabled={off} id="cache" checked={draft.use_stream_caching ?? true} onCheckedChange={(v) => update({ use_stream_caching: v })} />
        </Row>
        <Row label="Décodage matériel" htmlFor="hwdec">
          <Switch disabled={off} id="hwdec" checked={draft.enable_hwdec ?? true} onCheckedChange={(v) => update({ enable_hwdec: v })} />
        </Row>
        <Row label="Accélération GPU" htmlFor="gpu">
          <Switch disabled={off} id="gpu" checked={draft.enable_gpu ?? false} onCheckedChange={(v) => update({ enable_gpu: v })} />
        </Row>
        <Row label={`Volume : ${volume}`}>
          <Slider
            disabled={off}
            aria-label="Volume"
            className="w-56"
            min={0}
            max={100}
            step={1}
            value={[volume]}
            onValueChange={([v]) => update({ volume: v }, true)}
          />
        </Row>
      </Section>

      <Section title="Enregistrement">
        <Row label="Dossier d'enregistrement">
          <span className="max-w-64 truncate text-sm text-muted-foreground">{draft.recording_path ?? "Par défaut"}</span>
          <Button variant="secondary" size="sm" disabled={off} onClick={() => void chooseRecordingPath()}>
            Choisir un dossier
          </Button>
        </Row>
        <Row label="Toujours demander où enregistrer" htmlFor="ask">
          <Switch disabled={off} id="ask" checked={draft.always_ask_save ?? false} onCheckedChange={(v) => update({ always_ask_save: v })} />
        </Row>
      </Section>

      <Section title="Interface">
        <Row label="Vue par défaut">
          <Select value={String(DEFAULT_VIEW_OPTIONS.some((o) => o.value === draft.default_view) ? draft.default_view : 0)} onValueChange={(v) => update({ default_view: Number(v) })}>
            <SelectTrigger disabled={off} aria-label="Vue par défaut" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {DEFAULT_VIEW_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={String(o.value)}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Tri par défaut">
          <Select value={String(draft.default_sort ?? 0)} onValueChange={(v) => update({ default_sort: Number(v) })}>
            <SelectTrigger disabled={off} aria-label="Tri par défaut" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SORT_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={String(o.value)}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <Row label="Pays par défaut (TV, Films, Séries)">
          <DefaultCountrySelect
            disabled={off}
            value={draft.default_country ?? null}
            onChange={(code) => {
              resetPageCountries();
              update({ default_country: code });
            }}
          />
        </Row>
        <Row label="Version préférée">
          <Select value={draft.preferred_version ?? "none"} onValueChange={(v) => update({ preferred_version: v === "none" ? null : v })}>
            <SelectTrigger disabled={off} aria-label="Version préférée" className="w-64">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {PREFERRED_VERSION_OPTIONS.map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
        <div className="grid gap-1.5">
          <Label htmlFor="tmdb">Clé TMDB (affiches manquantes)</Label>
          <Input
            disabled={off}
            id="tmdb"
            type="password"
            autoComplete="off"
            placeholder="Clé API v3 ou jeton de lecture v4 — themoviedb.org › Réglages › API"
            value={draft.tmdb_api_key ?? ""}
            onChange={(e) => update({ tmdb_api_key: e.target.value.trim() || null }, true)}
          />
        </div>
        <Row label={`Zoom : ${zoom} %`}>
          <Slider
            disabled={off}
            aria-label="Zoom"
            className="w-56"
            min={50}
            max={200}
            step={10}
            value={[zoom]}
            onValueChange={([v]) => update({ zoom: v }, true)}
          />
        </Row>
        <Row label="Rafraîchir les sources au démarrage" htmlFor="ros">
          <Switch disabled={off} id="ros" checked={draft.refresh_on_start ?? false} onCheckedChange={(v) => update({ refresh_on_start: v })} />
        </Row>
        {!isLinux() && (
          <Row label="Icône dans la zone de notification" htmlFor="tray">
            <Switch disabled={off} id="tray" checked={draft.enable_tray_icon ?? true} onCheckedChange={(v) => update({ enable_tray_icon: v })} />
          </Row>
        )}
      </Section>

      <Section title="Restream">
        <Row label="Port du restream" htmlFor="port">
          <Input
            id="port"
            inputMode="numeric"
            disabled={off}
            aria-invalid={!portValid}
            className="w-28"
            value={portText}
            onChange={(e) => {
              const t = e.target.value;
              setPortText(t);
              if (/^\d+$/.test(t) && Number(t) >= 1 && Number(t) <= 65535) update({ restream_port: Number(t) }, true);
            }}
          />
        </Row>
        {!portValid && <p className="text-sm text-destructive">Entrez un port entier entre 1 et 65535.</p>}
      </Section>

      <Section title="Zone dangereuse">
        <div className="flex gap-2">
          <Button variant="destructive" onClick={() => void clearHistory()}>
            Vider l'historique
          </Button>
          <Button variant="destructive" onClick={() => setConfirmDb(true)}>
            Supprimer la base de données
          </Button>
        </div>
      </Section>

      <AlertDialog open={confirmDb} onOpenChange={setConfirmDb}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Supprimer la base de données ?</AlertDialogTitle>
            <AlertDialogDescription>
              Toutes les sources, favoris et réglages seront perdus et l'application se fermera.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={() => void deleteDatabase()}>Supprimer définitivement</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
