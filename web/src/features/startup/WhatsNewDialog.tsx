import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const LAST_SEEN_VERSION_KEY = "lastSeenVersion";

const CHANGES = ["Nouvelle interface", "Corrections de stabilité du backend"];

export function WhatsNewDialog({
  open,
  version,
  onClose,
}: {
  open: boolean;
  version: string | null;
  onClose: () => void;
}) {
  const dismissForever = () => {
    if (version) localStorage.setItem(LAST_SEEN_VERSION_KEY, version);
    onClose();
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Nouveautés{version ? ` — v${version}` : ""}</DialogTitle>
        </DialogHeader>
        <ul className="list-disc space-y-1 pl-5 text-sm">
          {CHANGES.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <DialogFooter>
          <Button variant="ghost" onClick={dismissForever}>
            Ne plus afficher
          </Button>
          <Button onClick={onClose}>Fermer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
