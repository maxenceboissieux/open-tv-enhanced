import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

export const SHORTCUTS: [string, string][] = [
  ["Ctrl/Cmd+F", "Recherche"],
  ["Ctrl/Cmd+A", "Tout"],
  ["Ctrl/Cmd+S", "Catégories"],
  ["Ctrl/Cmd+D", "Historique"],
  ["Ctrl/Cmd+R", "Favoris"],
  ["Ctrl+Q / W / E", "Live / Films / Séries"],
  ["Flèches", "Navigation"],
  ["Entrée", "Lecture / ouvrir"],
  ["Échap / Retour arrière", "Retour"],
  ["Menu / Shift+F10", "Actions"],
  ["F1", "Aide"],
];

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Raccourcis clavier</DialogTitle>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-sm">
          {SHORTCUTS.map(([keys, label]) => (
            <div key={keys} className="contents">
              <dt className="font-mono text-muted-foreground">{keys}</dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
