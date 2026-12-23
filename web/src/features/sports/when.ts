import { formatClock } from "@/lib/time";

const WEEKDAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short" });

const FULL_DAY = new Intl.DateTimeFormat("fr-FR", { weekday: "short", day: "numeric", month: "short" });

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "20:45" today, "Demain 20:45", then "sam. 20:45", and "sam. 26 déc. 20:45" from three days on */
export function kickoffLabel(epochSeconds: number, now: Date = new Date()): string {
  const at = new Date(epochSeconds * 1000);
  const days = Math.round((dayStart(at) - dayStart(now)) / 86_400_000);
  const clock = formatClock(epochSeconds);
  if (days === 0) return clock;
  if (days === 1) return `Demain ${clock}`;
  if (days > 2) return `${FULL_DAY.format(at)} ${clock}`;
  return `${WEEKDAY.format(at)} ${clock}`;
}
