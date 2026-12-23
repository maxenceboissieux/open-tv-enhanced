import { useEffect, useState } from "react";
import { ArrowUpDown, Globe, Search, Tags } from "lucide-react";
import { MediaType, SortType, type CountryCount, type Filters } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { countryLabel, countryOptions } from "@/lib/countries";
import { ToggleGroup } from "./ToggleGroup";
import { BulkActions } from "./BulkActions";
import type { BrowseKind } from "./filters";

const SORT_LABELS: Record<SortType, string> = {
  [SortType.Provider]: "Ordre du fournisseur",
  [SortType.AlphabeticalAsc]: "A → Z",
  [SortType.AlphabeticalDesc]: "Z → A",
};

const TYPE_CHIPS: { type: MediaType; label: string }[] = [
  { type: MediaType.Livestream, label: "Live" },
  { type: MediaType.Movie, label: "Films" },
  { type: MediaType.Serie, label: "Séries" },
];

interface BrowseToolbarProps {
  kind: BrowseKind;
  filters: Omit<Filters, "page">;
  count: number;
  hasNextPage: boolean;
  query: string;
  onQueryChange: (q: string) => void;
  sort: SortType;
  onSortChange: (s: SortType) => void;
  useKeywords: boolean;
  onKeywordsChange: (v: boolean) => void;
  view: "all" | "categories";
  onViewChange: (v: "all" | "categories") => void;
  types: MediaType[];
  onTypesChange: (t: MediaType[]) => void;
  /** Countries of the page; undefined hides the picker */
  countries?: CountryCount[];
  country?: string | null;
  onCountryChange?: (c: string | null) => void;
}

const ALL_COUNTRIES = "all";

/** Secondary settings: no frame until hovered, so the search stays the main control */
const QUIET_TRIGGER =
  "border-transparent bg-transparent shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent";

function KeywordsToggle({ checked, onChange, className }: { checked: boolean; onChange: (v: boolean) => void; className?: string }) {
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            role="switch"
            aria-checked={checked}
            aria-label="Mots-clés"
            onClick={() => onChange(!checked)}
            className={cn(
              "flex size-7 items-center justify-center rounded-md transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
              checked ? "bg-foreground text-background" : "text-muted-foreground hover:bg-accent hover:text-foreground",
              className,
            )}
          >
            <Tags className="size-4" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          Mots-clés : chaque mot est cherché séparément, dans n'importe quel ordre
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

export function BrowseToolbar(p: BrowseToolbarProps) {
  const [text, setText] = useState(p.query);
  const { query, onQueryChange } = p;

  useEffect(() => {
    if (text === query) return;
    const t = setTimeout(() => onQueryChange(text), 300);
    return () => clearTimeout(t);
  }, [text, query, onQueryChange]);

  const showSearch = p.kind !== "search";
  const showView = p.kind === "live" || p.kind === "movies" || p.kind === "series";
  const showTypes = p.kind === "myList" || p.kind === "search" || p.kind === "category";

  const toggleType = (type: MediaType) => {
    const next = p.types.includes(type) ? p.types.filter((t) => t !== type) : [...p.types, type];
    if (next.length > 0) p.onTypesChange(next.sort());
  };

  return (
    <div data-nav-section="first" className="flex flex-wrap items-center gap-3">
      {showSearch ? (
        <div className="relative w-72">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Filtrer"
            placeholder="Filtrer…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="pr-10 pl-9"
          />
          <KeywordsToggle
            checked={p.useKeywords}
            onChange={p.onKeywordsChange}
            className="absolute top-1/2 right-1 -translate-y-1/2"
          />
        </div>
      ) : (
        <KeywordsToggle checked={p.useKeywords} onChange={p.onKeywordsChange} />
      )}
      {showView && (
        <ToggleGroup
          label="Affichage"
          value={p.view}
          onChange={p.onViewChange}
          options={[
            { value: "all", label: "Tout" },
            { value: "categories", label: "Catégories" },
          ]}
        />
      )}
      {showTypes && (
        <div className="flex items-center gap-1.5" role="group" aria-label="Types">
          {TYPE_CHIPS.map(({ type, label }) => {
            const on = p.types.includes(type);
            return (
              <button key={type} type="button" aria-pressed={on} onClick={() => toggleType(type)}>
                <Badge variant={on ? "default" : "outline"}>{label}</Badge>
              </button>
            );
          })}
        </div>
      )}
      <div className="ml-auto flex flex-wrap items-center gap-1">
        <Select value={String(p.sort)} onValueChange={(v) => p.onSortChange(Number(v) as SortType)}>
          <SelectTrigger aria-label="Tri" className={QUIET_TRIGGER}>
            <ArrowUpDown />
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(SORT_LABELS).map(([v, label]) => (
              <SelectItem key={v} value={v}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {p.countries && (
          <Select
            value={p.country ?? ALL_COUNTRIES}
            onValueChange={(v) => p.onCountryChange?.(v === ALL_COUNTRIES ? null : v)}
          >
            <SelectTrigger aria-label="Pays" className={QUIET_TRIGGER}>
              <Globe />
              <SelectValue>{p.country ? countryLabel(p.country) : "Tous les pays"}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_COUNTRIES}>Tous les pays</SelectItem>
              {/* A remembered country missing from the list (source removed) stays selectable */}
              {p.country && !p.countries.some((c) => c.code === p.country) && (
                <SelectItem value={p.country}>{countryLabel(p.country)}</SelectItem>
              )}
              {countryOptions(p.countries, p.view).map((o) => (
                <SelectItem key={o.code} value={o.code} trailing={o.n.toLocaleString("fr-FR")}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {p.kind !== "series-seasons" && (
          <div className="ml-2">
            <BulkActions filters={p.filters} count={p.count} hasNextPage={p.hasNextPage} />
          </div>
        )}
      </div>
    </div>
  );
}
