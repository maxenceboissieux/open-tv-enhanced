// A dash only counts as a separator when surrounded by whitespace ("Sky-Sport" stays intact).
const WRAPPED_RE = /^\s*(?:\|[A-Za-z]{2,4}\||\[[A-Za-z]{2,4}\])\s*/;
// "FR: x" / "FR - x" only for uppercase codes, and only on live channels ("Dune: Part Two" is a real title).
const LIVE_RE = /^\s*(?:\|[A-Za-z]{2,4}\||\[[A-Za-z]{2,4}\]|[A-Z]{2,4}\s*:|[A-Z]{2,4}\s+-(?=\s))\s*/;

export function cleanDisplayName(name: string, live = false): string {
  const cleaned = name.replace(live ? LIVE_RE : WRAPPED_RE, "").replace(/\s+/g, " ").trim();
  return cleaned || name.trim();
}

function djb2(s: string): number {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
  return h;
}

function initialsOf(clean: string): string {
  const words = clean
    .split(/[\s._]+/)
    .map((w) => Array.from(w.replace(/[^\p{L}\p{N}]/gu, "")))
    .filter((chars) => chars.length > 0);
  if (words.length === 0) return "?";
  const chars = words.length === 1 ? words[0].slice(0, 2) : [words[0][0], words[1][0]];
  return chars.join("").toUpperCase();
}

export function placeholderFor(name: string): { initials: string; gradient: string } {
  const h = djb2(name) % 360;
  return {
    // Bare "AZ - " prefixes are dropped too, or every unposted card reads as its category code
    initials: initialsOf(cleanDisplayName(name, true)),
    gradient: `linear-gradient(135deg, hsl(${h} 60% 35%), hsl(${(h + 40) % 360} 70% 20%))`,
  };
}

const EPISODE_RE = /S(\d{1,3})\s*E(\d{1,4})/i;
// "Episode 3", "Épisode 03", "Ep. 3": the provider had no title for it
const GENERIC_EPISODE_RE = /^(?:[ée]pisode|ep\.?)\s*\d+$/i;

/**
 * Episode card title within its season: the series name the provider repeats is dropped,
 * "Bass X Machina (2026) FR - S01E01 - Until Then" -> "Épisode 1 · Until Then"; a generic
 * "Episode 3" gives "Épisode 3". Names without an SxxEyy code are only cleaned.
 */
export function episodeTitle(name: string): string {
  const match = EPISODE_RE.exec(name);
  if (!match) return cleanDisplayName(name);
  // The season is the page's: the episode number is enough
  const code = `Épisode ${Number(match[2])}`;
  const rest = name
    .slice(match.index + match[0].length)
    .replace(/^[\s\-–—:|.·]+/, "")
    .replace(/\s+/g, " ")
    .trim();
  return rest && !GENERIC_EPISODE_RE.test(rest) ? `${code} · ${rest}` : code;
}
