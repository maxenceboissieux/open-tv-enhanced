import { useEffect, useState } from "react";
import { MediaType, SortType, type CountryCount, type Filters } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { countryLabel } from "@/lib/countries";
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
      {showSearch && (
        <Input
          type="search"
          aria-label="Filtrer"
          placeholder="Filtrer…"
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="w-56"
        />
      )}
      <div className="flex items-center gap-2">
        <Switch id="use-keywords" checked={p.useKeywords} onCheckedChange={p.onKeywordsChange} />
        <Label htmlFor="use-keywords">Mots-clés</Label>
      </div>
      <Select value={String(p.sort)} onValueChange={(v) => p.onSortChange(Number(v) as SortType)}>
        <SelectTrigger aria-label="Tri" className="w-48">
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
          <SelectTrigger aria-label="Pays" className="w-44">
            <SelectValue>{p.country ? countryLabel(p.country) : "Tous les pays"}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL_COUNTRIES}>Tous les pays</SelectItem>
            {/* A remembered country missing from the list (source removed) stays selectable */}
            {p.country && !p.countries.some((c) => c.code === p.country) && (
              <SelectItem value={p.country}>{countryLabel(p.country)}</SelectItem>
            )}
            {p.countries.map((c) => (
              <SelectItem key={c.code} value={c.code}>
                {countryLabel(c.code)}
                <span className="ml-auto pl-3 text-xs text-zinc-500">{c.count}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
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
      <div className="ml-auto">
        {p.kind !== "series-seasons" && (
          <BulkActions filters={p.filters} count={p.count} hasNextPage={p.hasNextPage} />
        )}
      </div>
    </div>
  );
}
