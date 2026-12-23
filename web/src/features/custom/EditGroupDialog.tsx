import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api } from "@/api/commands";
import type { Group } from "@/api/types";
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
import { invalidateContent } from "./refresh";

interface Props {
  mode: "add" | "edit";
  group?: Group;
  sourceId: number;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditGroupDialog({ mode, group, sourceId, open, onOpenChange }: Props) {
  const queryClient = useQueryClient();
  const editing = mode === "edit";
  const [name, setName] = useState(group?.name ?? "");
  const [image, setImage] = useState(group?.image ?? "");
  const [exists, setExists] = useState(false);
  const [checking, setChecking] = useState(false);
  const [saving, setSaving] = useState(false);

  const cleanName = name.trim();
  const unchanged = editing && cleanName === group?.name;

  useEffect(() => {
    setExists(false);
    if (!cleanName || unchanged) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    setChecking(true);
    const timer = setTimeout(() => {
      api
        .groupExists(cleanName, sourceId)
        .then((r) => {
          if (cancelled) return;
          setExists(r);
          setChecking(false);
        })
        .catch((e) => {
          if (cancelled) return;
          setChecking(false);
          reportError(e);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanName, unchanged, sourceId]);

  const valid = !!cleanName && !exists && !checking;

  async function save() {
    if (!valid) return;
    setSaving(true);
    const payload: Group = {
      ...group,
      name: cleanName,
      image: image.trim() || null,
      source_id: group?.source_id ?? sourceId,
      hidden: group?.hidden ?? false,
    };
    try {
      if (editing) await api.editCustomGroup(payload);
      else await api.addCustomGroup(payload);
      await invalidateContent(queryClient);
      toast.success(editing ? "Catégorie modifiée" : "Catégorie ajoutée");
      onOpenChange(false);
    } catch (e) {
      reportError(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? "Modifier la catégorie" : "Ajouter une catégorie"}</DialogTitle>
          <DialogDescription>Groupe de chaînes personnalisé.</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="space-y-1">
            <Label htmlFor="grp-name">Nom</Label>
            <Input id="grp-name" value={name} onChange={(e) => setName(e.target.value)} />
            {exists && (
              <p role="alert" className="text-sm text-red-400">
                Cette catégorie existe déjà
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="grp-image">Image (URL)</Label>
            <Input id="grp-image" value={image} onChange={(e) => setImage(e.target.value)} />
          </div>
          <DialogFooter>
            <Button type="submit" disabled={!valid || saving}>
              Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
