import { MediaType, type Channel } from "@/api/types";

// Providers sometimes send the TMDB size prefix without a file name: a guaranteed 404
const BARE_TMDB = /image\.tmdb\.org\/t\/p\/[^/]+\/?$/;

// Providers often link TMDB thumbnails (w92…w342): blown up on a card they look pixelated
const SMALL_TMDB = /(image\.tmdb\.org\/t\/p\/)w(?:92|154|185|300|342)\//;

/** Same TMDB image at a card-worthy size, or null when the url is not a small TMDB one */
export function largerTmdb(url: string): string | null {
  return SMALL_TMDB.test(url) ? url.replace(SMALL_TMDB, "$1w780/") : null;
}

/** Candidate images in priority order: clean logo first for live channels, then the playlist image. */
export function channelImages(channel: Channel): string[] {
  const candidates =
    channel.media_type === MediaType.Livestream ? [channel.logo, channel.image] : [channel.image];
  // The larger size first, the provider's own url kept as the fallback
  const usable = candidates.filter((u): u is string => !!u && !BARE_TMDB.test(u));
  const chain = usable.flatMap((u) => {
    const large = largerTmdb(u);
    return large ? [large, u] : [u];
  });
  return chain.filter((u, i) => chain.indexOf(u) === i);
}
