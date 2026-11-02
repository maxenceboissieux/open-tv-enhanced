import { MediaType, type Channel } from "@/api/types";

const isVod = (c: Channel) => c.media_type === MediaType.Movie || c.media_type === MediaType.Serie;
const hasImage = (c: Channel) => !!c.image;

export function pickFeatured(candidates: { favorites: Channel[]; history: Channel[] }): Channel | null {
  const { favorites, history } = candidates;
  return (
    favorites.find((c) => isVod(c) && hasImage(c)) ??
    history.find((c) => isVod(c) && hasImage(c)) ??
    favorites.find((c) => c.media_type === MediaType.Livestream && hasImage(c)) ??
    null
  );
}
