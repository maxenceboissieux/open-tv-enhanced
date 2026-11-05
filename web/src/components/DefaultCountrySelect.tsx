import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { DEFAULT_COUNTRY_CHOICES } from "@/lib/countries";

const ALL = "all";

interface DefaultCountrySelectProps {
  value: string | null;
  onChange: (code: string | null) => void;
  id?: string;
  disabled?: boolean;
  className?: string;
}

/** Country the TV, Films and Séries pages filter on until a page picks another. */
export function DefaultCountrySelect({ value, onChange, id, disabled, className }: DefaultCountrySelectProps) {
  // A code kept from the catalogue (LAT, EX…) has no named entry: list it anyway
  const choices =
    value && !DEFAULT_COUNTRY_CHOICES.some((c) => c.code === value)
      ? [{ code: value, label: value }, ...DEFAULT_COUNTRY_CHOICES]
      : DEFAULT_COUNTRY_CHOICES;
  return (
    <Select value={value ?? ALL} onValueChange={(v) => onChange(v === ALL ? null : v)}>
      <SelectTrigger id={id} disabled={disabled} aria-label="Pays par défaut" className={cn("w-64", className)}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className="max-h-80">
        <SelectItem value={ALL}>Tous les pays</SelectItem>
        {choices.map((c) => (
          <SelectItem key={c.code} value={c.code}>
            {c.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
