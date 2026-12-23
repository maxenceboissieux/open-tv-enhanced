const nowSeconds = () => Date.now() / 1000;

export function timeAgo(epochSeconds: number, now: number = nowSeconds()): string {
  const diff = now - epochSeconds;
  if (diff < 60) return "à l'instant";
  if (diff < 3600) return `il y a ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `il y a ${Math.floor(diff / 3600)} h`;
  return `il y a ${Math.floor(diff / 86400)} j`;
}

export function timeUntil(epochSeconds: number, now: number = nowSeconds()): string {
  const diff = epochSeconds - now;
  if (diff <= 0) return "expiré";
  if (diff < 60) return "dans moins d'1 min";
  if (diff < 3600) return `dans ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `dans ${Math.floor(diff / 3600)} h`;
  return `dans ${Math.floor(diff / 86400)} j`;
}

export function formatClock(epochSeconds: number): string {
  const d = new Date(epochSeconds * 1000);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
