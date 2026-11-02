import type { ReactNode } from "react";
import type { Channel } from "@/api/types";
import { cleanDisplayName } from "@/lib/display";
import { channelImages } from "@/lib/channel-image";
import { MediaImage } from "./MediaImage";
import { Interactive } from "./Interactive";

interface PosterCardProps {
  channel: Channel;
  onActivate: () => void;
  menu?: ReactNode;
  focused?: boolean;
}

export function PosterCard({ channel, onActivate, menu, focused }: PosterCardProps) {
  const title = cleanDisplayName(channel.name);
  return (
    <Interactive onActivate={onActivate} menu={menu} focused={focused} label={title} className="w-[160px] shrink-0">
      <div className="relative aspect-[2/3] overflow-hidden rounded-lg bg-zinc-900">
        <MediaImage sources={channelImages(channel)} name={channel.name} className="text-3xl" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/65 via-transparent to-transparent to-55%" />
        <span className="absolute inset-x-0 bottom-0 line-clamp-3 p-2 text-sm leading-tight font-extrabold">{title}</span>
      </div>
    </Interactive>
  );
}
