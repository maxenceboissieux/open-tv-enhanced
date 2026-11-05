import type { ReactNode } from "react";
import type { Channel } from "@/api/types";
import { cleanDisplayName } from "@/lib/display";
import { useCardImages } from "@/features/versions/use-tmdb-poster";
import { MediaImage } from "./MediaImage";
import { Interactive, ProgressBar } from "./Interactive";

interface LandscapeCardProps {
  channel: Channel;
  subtitle?: string;
  /** 0..1 */
  progress?: number;
  onActivate: () => void;
  menu?: ReactNode;
}

export function LandscapeCard({ channel, subtitle, progress, onActivate, menu }: LandscapeCardProps) {
  const title = cleanDisplayName(channel.name);
  const images = useCardImages(channel);
  return (
    <Interactive onActivate={onActivate} menu={menu} label={title} className="w-[260px] shrink-0">
      <div className="relative aspect-video overflow-hidden rounded-lg bg-zinc-900">
        <MediaImage sources={images} name={channel.name} className="text-2xl" />
        {progress !== undefined && <ProgressBar progress={progress} className="absolute inset-x-0 bottom-0 rounded-none" />}
      </div>
      <div className="mt-1.5 truncate text-sm font-semibold">{title}</div>
      {subtitle && <div className="truncate text-xs text-zinc-500">{subtitle}</div>}
    </Interactive>
  );
}
