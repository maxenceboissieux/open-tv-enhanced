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
  const { showWhatsNew, closeWhatsNew } = useStartup();
  const appVersion = useAppStore((s) => s.appVersion);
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
