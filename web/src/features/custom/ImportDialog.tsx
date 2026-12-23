import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { open as openFile } from "@tauri-apps/plugin-dialog";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { reportError } from "@/lib/errors";
import { useAppStore } from "@/store/app-store";
import { invalidateContent } from "./refresh";

interface Props {
  sourceId?: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ImportDialog({ sourceId, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [nameOverride, setNameOverride] = useState("");
  const [busy, setBusy] = useState(false);

  async function selectFile() {
    setBusy(true);
    try {
      const file = await openFile({
        multiple: false,
        directory: false,
        title: "Sélectionner un fichier d'export OpenTV Enhanced",
        filters: [{ name: "OpenTV Enhanced", extensions: ["otv", "otvg", "otvp"] }],
      });
      if (!file) return;
      await api.importFile(file, sourceId, nameOverride.trim() || undefined);
      await Promise.all([invalidateContent(queryClient), useAppStore.getState().loadSources()]);
      toast.success("Fichier importé");
      onOpenChange(false);
    } catch (e) {
      reportError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Importer</DialogTitle>
          <DialogDescription>
            Importez un fichier .otv, .otvg ou .otvp exporté depuis OpenTV Enhanced.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label htmlFor="imp-name">Renommer en (optionnel)</Label>
          <Input id="imp-name" value={nameOverride} onChange={(e) => setNameOverride(e.target.value)} />
        </div>
        <DialogFooter>
          <Button disabled={busy} onClick={() => void selectFile()}>
            Choisir un fichier
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
