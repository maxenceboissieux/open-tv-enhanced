import type { Channel, Filters, VersionInfo } from "@/api/types";

/** Grid filters narrowed to the versions a grouped card counted (the grid groups per source and type). */
export function versionFilters(filters: Omit<Filters, "page">, card: Channel): Filters {
  return { ...filters, source_ids: [card.source_id as number], media_types: [card.media_type], page: 1 };
}

/** Labels shown unfolded, in this order, after the versions matching the preferred setting. */
const MAIN_LABELS = ["VF", "VOSTFR", "MULTI-ST", "VO EN"];

const QUALITIES = ["SD", "720p", "1080p", "4K"] as const;

/**
 * Quality class from the known resolution, reading the width too (scope formats such as 3840x1600 or
 * 1920x800 are short); `uhd` counts as 4K. -1 when nothing is known.
 */
function qualityRank(c: Channel, info?: VersionInfo): number {
  const w = info?.width ?? 0;
  const h = info?.height ?? 0;
  if (c.uhd || w >= 3200 || h >= 2000) return 3;
  if (w >= 1800 || h >= 1000) return 2;
  if (w >= 1200 || h >= 700) return 1;
  return info?.width != null || info?.height != null ? 0 : -1;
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
    qualityRank(b, info.get(b.id as number)) - qualityRank(a, info.get(a.id as number)) ||
    MAIN_LABELS.indexOf(a.lang ?? "") - MAIN_LABELS.indexOf(b.lang ?? "") ||
    a.name.localeCompare(b.name);
  const main = versions.filter((c) => bucket(c) >= 0).sort((a, b) => bucket(a) - bucket(b) || byQuality(a, b));
  const others = versions.filter((c) => bucket(c) < 0).sort(byQuality);
  return { main, others };
}

export function qualityLabel(c: Channel, info?: VersionInfo): string | null {
  const rank = qualityRank(c, info);
  return rank >= 0 ? QUALITIES[rank] : null;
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
