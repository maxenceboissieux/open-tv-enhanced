import { MediaType, type Channel } from "@/api/types";

/** Candidate images in priority order: clean logo first for live channels, then the playlist image. */
export function channelImages(channel: Channel): string[] {
  const candidates =
    channel.media_type === MediaType.Livestream ? [channel.logo, channel.image] : [channel.image];
  return candidates.filter((u, i, all): u is string => !!u && all.indexOf(u) === i);
}
