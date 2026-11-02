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

const key = (page: string) => `country:${page}`;

/** Country chosen on a browse page (live, movies, series), kept across launches. */
export function loadPageCountry(page: string): string | null {
  try {
    return localStorage.getItem(key(page));
  } catch {
    return null;
  }
}

export function savePageCountry(page: string, code: string | null) {
  try {
    if (code == null) localStorage.removeItem(key(page));
    else localStorage.setItem(key(page), code);
  } catch {
    // Storage unavailable: the choice just won't be remembered
  }
}
