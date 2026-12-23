import { useEffect, useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "react-router";
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { Eye, EyeOff, Loader2 } from "lucide-react";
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
import { DefaultCountrySelect } from "@/components/DefaultCountrySelect";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { resetPageCountries } from "@/lib/countries";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";

type Mode = "xtream" | "link" | "file" | "custom";

const SUBMIT_LABEL: Record<Mode, string> = {
  xtream: "Se connecter",
  link: "Récupérer",
  file: "Choisir un fichier",
  custom: "Ajouter la source",
};

export function SetupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const hasSources = useAppStore((s) => s.sources.size > 0);
  const [mode, setMode] = useState<Mode>("xtream");
  const [name, setName] = useState("");
  const [nameCheck, setNameCheck] = useState<{ name: string; status: "ok" | "taken" | "error" } | null>(null);
  const [url, setUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [userAgent, setUserAgent] = useState("");
  const [useTvgId, setUseTvgId] = useState(false);
  const [busy, setBusy] = useState(false);
  const savedCountry = useAppStore((s) => s.settings?.default_country ?? null);
  const [country, setCountry] = useState<string | null | undefined>(undefined);
  const chosenCountry = country === undefined ? savedCountry : country;
  const [urlPrompt, setUrlPrompt] = useState<((fix: boolean) => void) | null>(null);

  const trimmedName = name.trim();

  useEffect(() => {
    if (!trimmedName) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .sourceNameExists(trimmedName)
        .then((exists) => {
          if (!cancelled) setNameCheck({ name: trimmedName, status: exists ? "taken" : "ok" });
        })
        .catch((err) => {
          if (cancelled) return;
          setNameCheck({ name: trimmedName, status: "error" });
          reportError(err, "Impossible de vérifier le nom");
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmedName]);

  // "checking" until the check for the current name has come back.
  const nameStatus = !trimmedName ? "empty" : nameCheck?.name === trimmedName ? nameCheck.status : "checking";
  const nameTaken = nameStatus === "taken";

  function buildSource(type: SourceType, extra: Partial<Source> = {}): Source {
    const withAgent = type === SourceType.Xtream || type === SourceType.M3ULink;
    return {
      name: trimmedName,
      url: null,
      username: null,
      password: null,
      source_type: type,
      use_tvg_id: null,
      enabled: true,
      user_agent: withAgent ? userAgent.trim() || null : null,
      max_streams: null,
      stream_user_agent: null,
      ...extra,
    };
  }

  function askUrlFix(): Promise<boolean> {
    return new Promise((resolve) => setUrlPrompt(() => resolve));
  }

  async function addXtream() {
    let target = url.trim();
    if (!/^https?:\/\//.test(target)) {
      target = `http://${target}`;
      toast.info("L'URL n'avait pas de protocole, http a été utilisé");
    }
    const parsed = new URL(target);
    if (parsed.pathname === "/") {
      if (await askUrlFix()) {
        parsed.pathname = "/player_api.php";
        target = parsed.toString();
      }
    }
    await api.addXtream(
      buildSource(SourceType.Xtream, { url: target, username: username.trim(), password: password.trim() }),
    );
  }

  async function addFile() {
    const file = await openFile({
      multiple: false,
      directory: false,
      filters: [{ name: "extension", extensions: ["m3u", "m3u8"] }],
    });
    if (!file) return false;
    setBusy(true);
    await api.addM3uFile(buildSource(SourceType.M3U, { url: file, use_tvg_id: useTvgId }));
    return true;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || nameStatus !== "ok") return;
    try {
      if (mode === "file") {
        if (!(await addFile())) return;
      } else {
        setBusy(true);
        if (mode === "xtream") await addXtream();
        else if (mode === "link")
          await api.addM3uLink(buildSource(SourceType.M3ULink, { url: url.trim(), use_tvg_id: useTvgId }));
        else await api.addCustomSource(trimmedName);
      }
      await finish();
    } catch (err) {
      reportError(err, "Impossible d'ajouter la source");
      setBusy(false);
    }
  }

  async function importPlaylist() {
    if (importDisabled) return;
    try {
      const file = await openFile({
        multiple: false,
        directory: false,
        canCreateDirectories: false,
        title: "Sélectionner un fichier d'export OpenTV Enhanced (.otvp)",
        filters: [{ name: "extension", extensions: ["otvp"] }],
      });
      if (!file) return;
      setBusy(true);
      await api.importFile(file, undefined, trimmedName || undefined);
      await finish();
    } catch (err) {
      reportError(err, "Impossible d'importer la playlist");
      setBusy(false);
    }
  }

  async function saveCountry() {
    const settings = useAppStore.getState().settings;
    if (!settings || chosenCountry === (settings.default_country ?? null)) return;
    try {
      await useAppStore.getState().setSettings({ ...settings, default_country: chosenCountry });
      resetPageCountries();
    } catch (err) {
      reportError(err, "Impossible d'enregistrer le pays par défaut");
    }
  }

  async function finish() {
    await saveCountry();
    try {
      await useAppStore.getState().loadSources();
      toast.success(trimmedName ? `« ${trimmedName} » ajoutée` : "Source ajoutée");
    } catch (err) {
      reportError(err, "Source ajoutée, mais impossible de rafraîchir la liste");
    }
    navigate("/");
  }

  function cancel() {
    if (location.key !== "default") navigate(-1);
    else navigate("/");
  }

  const submitDisabled = busy || nameStatus !== "ok";
  const importDisabled = busy || (nameStatus !== "empty" && nameStatus !== "ok");
  const showUserAgent = mode === "xtream" || mode === "link";
  const showTvgId = mode === "link" || mode === "file";

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4">
      <div className="w-full max-w-lg rounded-xl border border-border bg-card p-6 shadow-xl">
        <div className="mb-6 text-center">
          <div className="bg-gradient-to-r from-brand-from to-brand-to bg-clip-text text-3xl font-extrabold tracking-widest text-transparent">
            OPENTV ENHANCED
          </div>
          <h1 className="mt-3 text-lg font-semibold">
            {hasSources ? "Ajouter une autre source" : "Ajoutez votre première source"}
          </h1>
        </div>

        <Tabs value={mode} onValueChange={(v) => setMode(v as Mode)}>
          <TabsList className="mb-4 grid w-full grid-cols-4">
            <TabsTrigger value="xtream">Xtream</TabsTrigger>
            <TabsTrigger value="link">Lien M3U</TabsTrigger>
            <TabsTrigger value="file">Fichier M3U</TabsTrigger>
            <TabsTrigger value="custom">Custom</TabsTrigger>
          </TabsList>

          <form onSubmit={(e) => void submit(e)} className="space-y-3">
            <div className="space-y-1">
              <Label htmlFor="src-name">Nom de la source</Label>
              <Input
                id="src-name"
                autoComplete="off"
                value={name}
                aria-invalid={nameTaken}
                onChange={(e) => setName(e.target.value)}
              />
              {nameTaken && <p className="text-sm text-destructive">Ce nom est déjà utilisé</p>}
              {nameStatus === "error" && (
                <p className="text-sm text-destructive">Impossible de vérifier le nom</p>
              )}
            </div>

            <TabsContent value="xtream" className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="src-url">URL du serveur</Label>
                <Input id="src-url" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="src-user">Identifiant</Label>
                <Input
                  id="src-user"
                  autoComplete="off"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="src-pass">Mot de passe</Label>
                <div className="relative">
                  <Input
                    id="src-pass"
                    autoComplete="off"
                    type={showPassword ? "text" : "password"}
                    className="pr-10"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="absolute right-0 top-0"
                    aria-label={showPassword ? "Masquer le mot de passe" : "Afficher le mot de passe"}
                    onClick={() => setShowPassword((v) => !v)}
                  >
                    {showPassword ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </div>
            </TabsContent>

            <TabsContent value="link" className="space-y-3">
              <div className="space-y-1">
                <Label htmlFor="src-link">URL de la playlist</Label>
                <Input id="src-link" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} />
              </div>
            </TabsContent>

            {showUserAgent && (
              <div className="space-y-1">
                <Label htmlFor="src-ua">User-Agent (optionnel)</Label>
                <Input
                  id="src-ua"
                  autoComplete="off"
                  value={userAgent}
                  onChange={(e) => setUserAgent(e.target.value)}
                />
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor="src-country">Pays par défaut</Label>
              <DefaultCountrySelect id="src-country" className="w-full" disabled={busy} value={chosenCountry} onChange={setCountry} />
              <p className="text-xs text-muted-foreground">Filtre appliqué à TV, Films et Séries. Modifiable dans les réglages.</p>
            </div>

            {showTvgId && (
              <div className="flex items-center gap-2">
                <Checkbox
                  id="src-tvg"
                  checked={useTvgId}
                  onCheckedChange={(v) => setUseTvgId(v === true)}
                />
                <Label htmlFor="src-tvg">Utiliser le TVG-ID quand le TVG-NAME est absent</Label>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              {mode === "custom" && (
                <Button
                  type="button"
                  variant="outline"
                  className="mr-auto"
                  disabled={importDisabled}
                  onClick={() => void importPlaylist()}
                >
                  Importer une playlist (.otvp)
                </Button>
              )}
              {hasSources && (
                <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>
                  Annuler
                </Button>
              )}
              <Button type="submit" disabled={submitDisabled}>
                {busy ? (
                  <>
                    <Loader2 className="animate-spin" /> Import en cours…
                  </>
                ) : (
                  SUBMIT_LABEL[mode]
                )}
              </Button>
            </div>
          </form>
        </Tabs>
      </div>

      <AlertDialog open={urlPrompt !== null}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Cette URL est-elle correcte ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette URL ne semble pas pointer vers une API Xtream. Vous pouvez continuer tel quel, ou
              laisser l'application la corriger automatiquement (/player_api.php).
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              onClick={() => {
                urlPrompt?.(false);
                setUrlPrompt(null);
              }}
            >
              Continuer quand même
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                urlPrompt?.(true);
                setUrlPrompt(null);
              }}
            >
              Corriger automatiquement
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
