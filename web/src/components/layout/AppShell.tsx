import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useHotkeys } from "react-hotkeys-hook";
import { Outlet } from "react-router";
import { onLogosUpdated } from "@/api/events";
import { invalidateContent } from "@/features/custom/refresh";
import { DialogHost } from "@/features/actions/DialogHost";
import { WhatsNewDialog } from "@/features/startup/WhatsNewDialog";
import { useBackKey } from "@/hooks/use-back-key";
import { useSectionNavigation } from "@/hooks/use-section-navigation";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { useStartup } from "@/features/startup/use-startup";
import { Button } from "@/components/ui/button";
import { errorMessage } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { TopNav } from "./TopNav";

export function AppShell() {
  useShortcuts();
  useBackKey();
  useSectionNavigation();
  const [helpOpen, setHelpOpen] = useState(false);
  useHotkeys("f1", () => setHelpOpen(true), { preventDefault: true, enableOnFormTags: true });
  const { ready, error, retry, showWhatsNew, closeWhatsNew } = useStartup();
  const client = useQueryClient();
  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    onLogosUpdated(() => void invalidateContent(client))
      .then((fn) => {
        if (disposed) fn();
        else unlisten = fn;
      })
      .catch((e) => console.warn("logos_updated listener failed", e));
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [client]);
  const appVersion = useAppStore((s) => s.appVersion);
  if (error != null) {
    return (
      <div
        role="alert"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0b0b0f] px-6 text-center text-foreground"
      >
        <span className="text-2xl font-extrabold tracking-widest">OPENTV ENHANCED</span>
        <p className="text-lg font-semibold">Impossible de charger l'application</p>
        <p className="max-w-xl break-words text-sm text-muted-foreground">{errorMessage(error)}</p>
        <Button onClick={retry}>Réessayer</Button>
      </div>
    );
  }
  if (!ready) {
    return (
      <div
        role="status"
        aria-label="Chargement"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0b0b0f] text-foreground"
      >
        <span className="text-2xl font-extrabold tracking-widest">OPENTV ENHANCED</span>
        <Loader2 className="size-6 animate-spin text-zinc-500" />
      </div>
    );
  }
  return (
    <div className="min-h-screen bg-[#0b0b0f] text-foreground">
      <TopNav />
      <main className="pt-16">
        <Outlet />
      </main>
      <DialogHost />
      <ShortcutsDialog open={helpOpen} onOpenChange={setHelpOpen} />
      <WhatsNewDialog open={showWhatsNew} version={appVersion} onClose={closeWhatsNew} />
    </div>
  );
}
