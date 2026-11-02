import type { ReactNode } from "react";
import type { Channel } from "@/api/types";
import { cleanDisplayName } from "@/lib/display";
import { MediaImage } from "./MediaImage";
import { Interactive } from "./Interactive";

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
  return (
    <Interactive onActivate={onActivate} menu={menu} label={title} className="w-[260px] shrink-0">
      <div className="relative aspect-video overflow-hidden rounded-lg bg-zinc-900">
        <MediaImage src={channel.image} name={channel.name} className="text-2xl" />
        {progress !== undefined && (
          <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/20">
            <div
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(Math.min(1, Math.max(0, progress)) * 100)}
              className="h-full bg-[#e50914]"
              style={{ width: `${Math.round(Math.min(1, Math.max(0, progress)) * 100)}%` }}
            />
          </div>
        )}
      </div>
      <div className="mt-1.5 truncate text-sm font-semibold">{title}</div>
      {subtitle && <div className="truncate text-xs text-zinc-500">{subtitle}</div>}
    </Interactive>
  );
}
