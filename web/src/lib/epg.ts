import type { EPG } from "@/api/types";

export interface CurrentProgramme {
  title: string;
  start: number;
  end?: number;
  progress?: number;
}

export function currentProgramme(epgs: EPG[], nowSeconds: number): CurrentProgramme | null {
  const sorted = [...epgs].sort((a, b) => a.start_timestamp - b.start_timestamp);
  let idx = -1;
  for (let i = 0; i < sorted.length; i++) {
    if (sorted[i].start_timestamp <= nowSeconds) idx = i;
  }
  if (idx === -1) idx = sorted.findIndex((e) => e.now_playing);
  if (idx === -1) return null;

  const cur = sorted[idx];
  const start = cur.start_timestamp;
  const result: CurrentProgramme = { title: cur.title, start };
  const next = sorted[idx + 1];
  if (next) {
    const end = next.start_timestamp;
    result.end = end;
    result.progress = end > start ? Math.min(1, Math.max(0, (nowSeconds - start) / (end - start))) : 0;
  }
  return result;
}
