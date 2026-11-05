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
