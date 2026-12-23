import type { ReactNode } from "react";
import type { Channel } from "@/api/types";
import type { CurrentProgramme } from "@/lib/epg";
import { cleanDisplayName } from "@/lib/display";
import { formatClock } from "@/lib/time";
import { channelImages } from "@/lib/channel-image";
import { MediaImage } from "./MediaImage";
import { Interactive, ProgressBar } from "./Interactive";

interface LiveTileProps {
  channel: Channel;
  programme?: CurrentProgramme | null;
  onActivate: () => void;
  menu?: ReactNode;
  focused?: boolean;
}

export function LiveTile({ channel, programme, onActivate, menu, focused }: LiveTileProps) {
  const name = cleanDisplayName(channel.name, true);
  const range = programme
    ? programme.end !== undefined
      ? `${formatClock(programme.start)} – ${formatClock(programme.end)}`
      : formatClock(programme.start)
    : null;
  return (
    <Interactive
      onActivate={onActivate}
      menu={menu}
      focused={focused}
      label={name}
      className="w-[240px] shrink-0 rounded-[9px] border border-[#23232c] bg-[#16161d] p-3"
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2.5">
          <div className="size-10 shrink-0 overflow-hidden rounded-[7px]">
            <MediaImage sources={channelImages(channel)} name={channel.name} fit="contain" halo className="text-xs" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold">{name}</div>
            {range && <div className="text-xs text-zinc-500">{range}</div>}
          </div>
        </div>
        {programme && (
          <>
            <div className="truncate text-xs leading-snug text-zinc-300">{programme.title}</div>
            {programme.progress !== undefined && (
              <ProgressBar progress={programme.progress} className="bg-[#2a2a33]" />
            )}
          </>
        )}
      </div>
    </Interactive>
  );
}
