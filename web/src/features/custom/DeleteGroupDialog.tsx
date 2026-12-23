import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/commands";
import type { Channel, IdName } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { reportError } from "@/lib/errors";
import { GroupCombobox } from "./GroupCombobox";
import { invalidateContent } from "./refresh";

interface Props {
  group: Channel;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DeleteGroupDialog({ group, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<IdName | null>(null);
  const [busy, setBusy] = useState(false);

  async function remove() {
    if (group.id == null) return;
    setBusy(true);
    try {
      await api.deleteCustomGroup(group.id, target?.id ?? null, true);
      await invalidateContent(queryClient);
      toast.success("Catégorie supprimée");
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
          <DialogTitle>Supprimer « {group.name} »</DialogTitle>
          <DialogDescription>
            Cette catégorie contient des chaînes. Choisissez où les déplacer, ou laissez vide pour
            les laisser sans groupe.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-1">
          <Label>Groupe de destination</Label>
          <GroupCombobox
            sourceId={group.source_id ?? 0}
            value={target}
            onChange={setTarget}
            excludeId={group.id ?? undefined}
            label="Groupe de destination"
          />
        </div>
        <DialogFooter>
          <Button variant="destructive" disabled={busy} onClick={() => void remove()}>
            Supprimer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
