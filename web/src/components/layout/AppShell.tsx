import { Outlet } from "react-router";
import { DialogHost } from "@/features/actions/DialogHost";
import { WhatsNewDialog } from "@/features/startup/WhatsNewDialog";
import { useShortcuts } from "@/hooks/use-shortcuts";
import { useStartup } from "@/features/startup/use-startup";
import { useAppStore } from "@/store/app-store";
import { TopNav } from "./TopNav";

export function AppShell() {
  useShortcuts();
  const { showWhatsNew, closeWhatsNew } = useStartup();
  const appVersion = useAppStore((s) => s.appVersion);
  return (
    <div className="min-h-screen bg-[#0b0b0f] text-foreground">
      <TopNav />
      <main className="pt-16">
        <Outlet />
      </main>
      <DialogHost />
      <WhatsNewDialog open={showWhatsNew} version={appVersion} onClose={closeWhatsNew} />
    </div>
  );
}
