import type { CountryCount } from "@/api/types";

// Providers tag categories with a country-ish prefix (|FR|, FR:, [UK]); the backend reads it.
// Only unambiguous codes get a name: AR, EN, EX, LAT… stay as the provider wrote them.
const NAMES: Record<string, string> = {
  AL: "Albanie",
  AT: "Autriche",
  AU: "Australie",
  AUS: "Australie",
  BE: "Belgique",
  BG: "Bulgarie",
  CA: "Canada",
  CH: "Suisse",
  CZ: "Tchéquie",
  DE: "Allemagne",
  DK: "Danemark",
  ES: "Espagne",
  FI: "Finlande",
  FR: "France",
  GR: "Grèce",
  HU: "Hongrie",
  IN: "Inde",
  IR: "Iran",
  IT: "Italie",
  JP: "Japon",
  MA: "Maroc",
  NL: "Pays-Bas",
  NO: "Norvège",
  NZ: "Nouvelle-Zélande",
  PH: "Philippines",
  PL: "Pologne",
  PT: "Portugal",
  QC: "Québec",
  RO: "Roumanie",
  RU: "Russie",
  SE: "Suède",
  TH: "Thaïlande",
  TR: "Turquie",
  TW: "Taïwan",
  UA: "Ukraine",
  UK: "Royaume-Uni",
  US: "États-Unis",
};

export function countryLabel(code: string): string {
  const name = NAMES[code];
  return name ? `${code} · ${name}` : code;
}

/** Menu entries: channels counted in the "all" view, categories in the "categories" view. */
export function countryOptions(countries: CountryCount[], view: "all" | "categories") {
  return countries
    .map((c) => ({ code: c.code, label: countryLabel(c.code), n: view === "categories" ? c.count : c.channels }))
    .sort((a, b) => b.n - a.n || a.code.localeCompare(b.code));
}

const PAGES = ["live", "movies", "series"] as const;
const key = (page: string) => `country:${page}`;
// Stored for an explicit "Tous", so the page does not fall back to the default country
const ALL = "*";

/** Countries offered as the default before any catalogue is loaded, by name */
export const DEFAULT_COUNTRY_CHOICES = Object.entries(NAMES)
  .filter(([code]) => code !== "AUS")
  .map(([code, name]) => ({ code, label: countryLabel(code), name }))
  .sort((a, b) => a.name.localeCompare(b.name, "fr"));

/**
 * Country chosen on a browse page (live, movies, series), kept across launches: `null` for an explicit
 * "Tous", `undefined` when the page was never set and follows the default country.
 */
export function loadPageCountry(page: string): string | null | undefined {
  try {
    const stored = localStorage.getItem(key(page));
    return stored === ALL ? null : (stored ?? undefined);
  } catch {
    return undefined;
  }
}

export function savePageCountry(page: string, code: string | null) {
  try {
    localStorage.setItem(key(page), code ?? ALL);
  } catch {
    // Storage unavailable: the choice just won't be remembered
  }
}

/** A new default country applies to every page again: per-page choices are forgotten. */
export function resetPageCountries() {
  try {
    for (const page of PAGES) localStorage.removeItem(key(page));
  } catch {
    // Nothing stored
  }
}
