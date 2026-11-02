import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useHotkeys } from "react-hotkeys-hook";
import { Outlet } from "react-router";
import { DialogHost } from "@/features/actions/DialogHost";
import { WhatsNewDialog } from "@/features/startup/WhatsNewDialog";
import { useBackKey } from "@/hooks/use-back-key";
import { useSectionNavigation } from "@/hooks/use-section-navigation";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { useStartup } from "@/features/startup/use-startup";
import { useAppStore } from "@/store/app-store";
import { ShortcutsDialog } from "./ShortcutsDialog";
import { TopNav } from "./TopNav";

export function AppShell() {
  useShortcuts();
  useBackKey();
  useSectionNavigation();
  const [helpOpen, setHelpOpen] = useState(false);
  useHotkeys("f1", () => setHelpOpen(true), { preventDefault: true, enableOnFormTags: true });
  const { ready, showWhatsNew, closeWhatsNew } = useStartup();
  const appVersion = useAppStore((s) => s.appVersion);
  if (!ready) {
    return (
      <div
        role="status"
        aria-label="Chargement"
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#0b0b0f] text-foreground"
      >
        <span className="text-2xl font-extrabold tracking-widest">OPEN TV</span>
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
