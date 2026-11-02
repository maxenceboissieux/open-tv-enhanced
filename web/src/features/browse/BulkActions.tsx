import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/api/commands";
import { BulkAction, ViewType, type Filters } from "@/api/types";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { reportError } from "@/lib/errors";

const LABELS: Record<BulkAction, string> = {
  [BulkAction.Hide]: "Masquer",
  [BulkAction.Unhide]: "Démasquer",
  [BulkAction.Favorite]: "Ajouter aux favoris",
  [BulkAction.Unfavorite]: "Retirer des favoris",
};

export function availableBulkActions(view: ViewType): BulkAction[] {
  const actions: BulkAction[] = [];
  if (view !== ViewType.Hidden) actions.push(BulkAction.Hide);
  if (view === ViewType.Hidden) actions.push(BulkAction.Unhide);
  if (view !== ViewType.Categories && view !== ViewType.Favorites && view !== ViewType.Hidden)
    actions.push(BulkAction.Favorite);
  if (view !== ViewType.Categories && view !== ViewType.Hidden) actions.push(BulkAction.Unfavorite);
  return actions;
}

interface BulkActionsProps {
  filters: Omit<Filters, "page">;
  count: number;
  hasNextPage: boolean;
}

export function BulkActions({ filters, count, hasNextPage }: BulkActionsProps) {
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<BulkAction | null>(null);
  const actions = availableBulkActions(filters.view_type);
  if (count === 0 || actions.length === 0) return null;

  const confirm = async () => {
    const action = pending;
    setPending(null);
    if (action == null) return;
    try {
      await api.bulkUpdate({ ...filters, page: 1 }, action);
      await queryClient.invalidateQueries({ queryKey: ["search"] });
      await queryClient.invalidateQueries({ queryKey: ["home"] });
      window.scrollTo({ top: 0 });
      toast.success(`${LABELS[action]} : terminé`);
    } catch (e) {
      reportError(e, `${LABELS[action]} : échec`);
    }
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm">
            Actions groupées <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {actions.map((a) => (
            <DropdownMenuItem key={a} onSelect={() => setPending(a)}>
              {LABELS[a]}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <AlertDialog open={pending != null} onOpenChange={(o) => !o && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending != null ? LABELS[pending] : ""} ?</AlertDialogTitle>
            <AlertDialogDescription>
              Cette action s'applique à tous les éléments correspondant au filtre actuel{" "}
              {hasNextPage
                ? `(${count} affichés pour l'instant, d'autres pages peuvent exister).`
                : `(${count} éléments).`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Annuler</AlertDialogCancel>
            <AlertDialogAction onClick={confirm}>Confirmer</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
