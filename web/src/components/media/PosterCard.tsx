import type { ReactNode } from "react";
import { MediaType, type Channel } from "@/api/types";
import { cleanDisplayName, episodeTitle } from "@/lib/display";
import { useCardImages } from "@/features/versions/use-tmdb-poster";
import { useAppStore } from "@/store/app-store";
import { MediaImage } from "./MediaImage";
import { Interactive } from "./Interactive";

interface PosterCardProps {
  channel: Channel;
  onActivate: () => void;
  menu?: ReactNode;
  focused?: boolean;
}

export function PosterCard({ channel, onActivate, menu, focused }: PosterCardProps) {
  // Grouped rows carry `versions` and a clean title; other lists keep the raw name
  // Episodes are listed within their season: the series name they repeat is dropped
  const episode = channel.media_type === MediaType.Movie && channel.season_id != null;
  const title = episode
    ? episodeTitle(channel.name)
    : channel.versions != null
      ? (channel.title ?? cleanDisplayName(channel.name))
      : cleanDisplayName(channel.name);
  const preferred = useAppStore((s) => s.settings?.preferred_version);
  const versions = channel.versions ?? 0;
  const images = useCardImages(channel);
  return (
    <Interactive onActivate={onActivate} menu={menu} focused={focused} label={episode ? cleanDisplayName(channel.name) : title} className="w-[160px] shrink-0">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-zinc-900">
        <MediaImage sources={images} name={channel.name} className="text-3xl" />
        {versions > 1 && (
          <span className="absolute top-1.5 left-1.5 z-[5] flex items-center gap-1 rounded border border-white/20 bg-black/70 px-1.5 py-0.5 text-[10px] leading-none font-bold">
            {channel.has_preferred && preferred && <i aria-hidden className="size-1.5 rounded-full bg-brand-to" />}
            {`${versions} versions${channel.has_preferred && preferred ? ` · ${preferred}` : ""}`}
          </span>
        )}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent to-55%" />
        {/* Padding on the wrapper: on the clamped element, the cut-off line would show through it */}
        <div className="absolute inset-x-0 bottom-0 p-2">
          <span className="line-clamp-3 text-sm leading-tight font-extrabold">{title}</span>
        </div>
      </div>
    </Interactive>
  );
}
