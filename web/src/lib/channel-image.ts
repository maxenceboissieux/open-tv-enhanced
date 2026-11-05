import { MediaType, type Channel } from "@/api/types";

// Providers sometimes send the TMDB size prefix without a file name: a guaranteed 404
const BARE_TMDB = /image\.tmdb\.org\/t\/p\/[^/]+\/?$/;

/** Candidate images in priority order: clean logo first for live channels, then the playlist image. */
export function channelImages(channel: Channel): string[] {
  const candidates =
    channel.media_type === MediaType.Livestream ? [channel.logo, channel.image] : [channel.image];
  return candidates.filter((u, i, all): u is string => !!u && !BARE_TMDB.test(u) && all.indexOf(u) === i);
}
