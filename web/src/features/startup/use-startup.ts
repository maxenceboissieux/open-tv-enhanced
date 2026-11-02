import { getVersion } from "@tauri-apps/api/app";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { reportError } from "@/lib/errors";
import { routeForDefaultView } from "@/lib/default-view";
import { applyZoom, useAppStore } from "@/store/app-store";
import { LAST_SEEN_VERSION_KEY } from "./WhatsNewDialog";

const REFRESHED_KEY = "refreshedOnStart";

export function useStartup() {
  const navigate = useNavigate();
  const location = useLocation();
  const [showWhatsNew, setShowWhatsNew] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const store = useAppStore.getState();
        await store.loadSettings();
        await store.loadSources();
        if (cancelled) return;
        const { sources, settings } = useAppStore.getState();
        if (sources.size === 0) {
          navigate("/setup");
          return;
        }
        if (!settings) return;
        await applyZoom(settings.zoom);
        await api.onStartCheckEpg();
        if (settings.refresh_on_start && !sessionStorage.getItem(REFRESHED_KEY)) {
          sessionStorage.setItem(REFRESHED_KEY, "1");
          const id = toast.loading("Actualisation des sources…");
          api
            .refreshAll()
            .then(() => toast.success("Sources actualisées", { id }))
            .catch((e) => {
              toast.dismiss(id);
              reportError(e, "Échec de l'actualisation des sources");
            });
        }
        if (cancelled) return;
        if (location.pathname === "/") {
          const target = routeForDefaultView(settings.default_view);
          if (target !== "/") navigate(target, { replace: true });
        }
        const version = await getVersion();
        if (cancelled) return;
        useAppStore.setState({ appVersion: version });
        if (version !== localStorage.getItem(LAST_SEEN_VERSION_KEY)) setShowWhatsNew(true);
      } catch (e) {
        reportError(e, "Échec du démarrage");
      }
    })();
    return () => {
      cancelled = true;
    };
    // run once per shell mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { showWhatsNew, closeWhatsNew: () => setShowWhatsNew(false) };
}
