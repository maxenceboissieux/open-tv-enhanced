import type { Channel, Filters, VersionInfo } from "@/api/types";

/** Grid filters narrowed to the versions a grouped card counted (the grid groups per source and type). */
export function versionFilters(filters: Omit<Filters, "page">, card: Channel): Filters {
  return { ...filters, source_ids: [card.source_id as number], media_types: [card.media_type], page: 1 };
}

/** Labels shown unfolded, in this order, after the versions matching the preferred setting. */
const MAIN_LABELS = ["VF", "VOSTFR", "MULTI-ST", "VO EN"];

/** Known height, `uhd` counting as 2160; 0 when unknown. */
function height(c: Channel, info?: VersionInfo): number {
  return Math.max(c.uhd ? 2160 : 0, info?.height ?? 0);
}

/** Bucket of a version among the unfolded rows, or -1 when it is folded behind "+ N autres versions". */
function bucket(c: Channel): number {
  if (c.has_preferred) return 0;
  const i = MAIN_LABELS.indexOf(c.lang ?? "");
  if (i < 0) return -1;
  // VF, VOSTFR and MULTI-ST share a bucket; VO EN comes after
  return i < 3 ? 1 : 2;
}

export function orderVersions(versions: Channel[], info: Map<number, VersionInfo>) {
  const byQuality = (a: Channel, b: Channel) =>
    height(b, info.get(b.id as number)) - height(a, info.get(a.id as number)) ||
    MAIN_LABELS.indexOf(a.lang ?? "") - MAIN_LABELS.indexOf(b.lang ?? "") ||
    a.name.localeCompare(b.name);
  const main = versions.filter((c) => bucket(c) >= 0).sort((a, b) => bucket(a) - bucket(b) || byQuality(a, b));
  const others = versions.filter((c) => bucket(c) < 0).sort(byQuality);
  return { main, others };
}

export function qualityLabel(c: Channel, info?: VersionInfo): string | null {
  const h = info?.height ?? 0;
  if (h >= 2000 || c.uhd) return "4K";
  if (h >= 1000) return "1080p";
  if (h >= 700) return "720p";
  return info?.height != null ? "SD" : null;
}

const CODECS: Record<string, string> = { hevc: "HEVC", h265: "HEVC", h264: "H.264", avc: "H.264", avc1: "H.264" };

function audioLabel(channels: number): string {
  if (channels === 2) return "stéréo";
  if (channels === 6) return "5.1";
  return `${channels} canaux`;
}

export function techLabel(info?: VersionInfo): string | null {
  const codec = info?.video_codec ? (CODECS[info.video_codec.toLowerCase()] ?? info.video_codec.toUpperCase()) : null;
  const audio = info?.audio_channels ? audioLabel(info.audio_channels) : null;
  const parts = [codec, audio].filter((p): p is string => p != null);
  return parts.length > 0 ? parts.join(" · ") : null;
}
