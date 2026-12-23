import { getVersion } from "@tauri-apps/api/app";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { queryClient } from "@/lib/query-client";
import { reportError } from "@/lib/errors";
import { routeForDefaultView } from "@/lib/default-view";
import { SourceType } from "@/api/types";
import { applyZoom, useAppStore } from "@/store/app-store";
import { LAST_SEEN_VERSION_KEY } from "./WhatsNewDialog";

const REFRESHED_KEY = "refreshedOnStart";

const EPG_CHECKED_KEY = "epgCheckedOnStart";

let startupDone = false;

export function __resetStartupForTests() {
  startupDone = false;
}

export function useStartup() {
  const navigate = useNavigate();
  const location = useLocation();
  const locationRef = useRef(location);
  locationRef.current = location;
  const [showWhatsNew, setShowWhatsNew] = useState(false);
  // True once sources/settings are loaded and the no-source / default-view redirects were decided.
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<unknown | null>(null);

  // Only the latest run may set state or navigate; bumped on every run and on unmount.
  const runId = useRef(0);

  const run = useCallback(() => {
    const id = ++runId.current;
    const isCurrent = () => runId.current === id;
    setError(null);
    (async () => {
      try {
        try {
          const store = useAppStore.getState();
          await store.loadSettings();
          await store.loadSources();
          if (!useAppStore.getState().settings) throw new Error("Réglages introuvables");
        } catch (e) {
          if (isCurrent()) setError(e ?? new Error("Échec du démarrage"));
          return;
        }
        if (!isCurrent()) return;
        const { sources, settings } = useAppStore.getState();
        if (sources.size === 0) {
          navigate("/setup");
          return;
        }
        if (!settings) return;
        if (startupDone) {
          setReady(true);
          return;
        }
        startupDone = true;

        try {
          await applyZoom(settings.zoom);
        } catch (e) {
          reportError(e, "Échec de l'application du zoom");
        }

        const hasXtream = [...sources.values()].some((s) => s.source_type === SourceType.Xtream);
        if (hasXtream && !sessionStorage.getItem(EPG_CHECKED_KEY)) {
          sessionStorage.setItem(EPG_CHECKED_KEY, "1");
          Promise.resolve()
            .then(() => api.onStartCheckEpg())
            .catch((e) => reportError(e, "Échec de la vérification du guide des programmes"));
        }

        const backfill = () =>
          Promise.resolve()
            .then(() => api.backfillLogos())
            .catch((e) => console.warn("Logo backfill failed", e));

        if (settings.refresh_on_start && !sessionStorage.getItem(REFRESHED_KEY)) {
          sessionStorage.setItem(REFRESHED_KEY, "1");
          const id = toast.loading("Actualisation des sources…");
          Promise.resolve()
            .then(() => api.refreshAll())
            .then(() => {
              toast.success("Sources actualisées", { id });
              void queryClient.invalidateQueries({ queryKey: ["home"] });
              void queryClient.invalidateQueries({ queryKey: ["search"] });
            })
            .catch((e) => {
              toast.dismiss(id);
              reportError(e, "Échec de l'actualisation des sources");
            })
            // The refresh rewrites channels: backfill only once it has settled
            .finally(backfill);
        } else {
          void backfill();
        }

        if (!isCurrent()) return;
        if (locationRef.current.pathname === "/") {
          const target = routeForDefaultView(settings.default_view);
          if (target !== "/") navigate(target, { replace: true });
        }
        setReady(true);

        const version = await getVersion();
        useAppStore.setState({ appVersion: version });
        if (isCurrent() && version !== localStorage.getItem(LAST_SEEN_VERSION_KEY)) setShowWhatsNew(true);
      } catch (e) {
        const { loaded, settings } = useAppStore.getState();
        if (isCurrent() && loaded && settings && useAppStore.getState().sources.size > 0) setReady(true);
        reportError(e, "Échec du démarrage");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // run once per shell mount
  useEffect(() => {
    run();
    return () => {
      runId.current++;
    };
  }, [run]);

  return { ready, error, retry: run, showWhatsNew, closeWhatsNew: () => setShowWhatsNew(false) };
}
