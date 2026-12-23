import { useEffect, useState } from "react";
import { ChevronsUpDown } from "lucide-react";
import { api } from "@/api/commands";
import type { IdName } from "@/api/types";
import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { reportError } from "@/lib/errors";

interface Props {
  sourceId: number;
  value: IdName | null;
  onChange: (value: IdName | null) => void;
  /** Group hidden from the suggestions (e.g. the group being deleted). */
  excludeId?: number;
  label?: string;
}

export function GroupCombobox({ sourceId, value, onChange, excludeId, label = "Groupe" }: Props) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [options, setOptions] = useState<IdName[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      api
        .groupAutoComplete(query.trim() || null, sourceId)
        .then((r) => {
          if (!cancelled) setOptions(r.filter((g) => g.id !== excludeId));
        })
        .catch((e) => {
          if (!cancelled) reportError(e);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, query, sourceId, excludeId]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          className="w-full justify-between font-normal"
        >
          {value ? value.name || "Groupe sélectionné" : "Aucun groupe"}
          <ChevronsUpDown className="size-4 opacity-50" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[var(--radix-popover-trigger-width)] p-0" align="start">
        <Command shouldFilter={false}>
          <CommandInput placeholder="Rechercher un groupe…" value={query} onValueChange={setQuery} />
          <CommandList>
            <CommandEmpty>Aucun groupe trouvé</CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="__none__"
                onSelect={() => {
                  onChange(null);
                  setOpen(false);
                }}
              >
                Aucun groupe
              </CommandItem>
              {options.map((g) => (
                <CommandItem
                  key={g.id}
                  value={String(g.id)}
                  onSelect={() => {
                    onChange(g);
                    setOpen(false);
                  }}
                >
                  {g.name}
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
