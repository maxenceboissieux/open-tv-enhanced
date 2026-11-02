import type { ReactNode } from "react";
import { Folder } from "lucide-react";
import { MediaType, type Channel } from "@/api/types";
import type { CurrentProgramme } from "@/lib/epg";
import { cleanDisplayName } from "@/lib/display";
import { Interactive } from "./Interactive";
import { LiveTile } from "./LiveTile";
import { PosterCard } from "./PosterCard";

interface MediaCardProps {
  channel: Channel;
  onActivate: () => void;
  menu?: ReactNode;
  focused?: boolean;
  programme?: CurrentProgramme | null;
}

export function MediaCard({ channel, onActivate, menu, focused, programme }: MediaCardProps) {
  switch (channel.media_type) {
    case MediaType.Livestream:
      return <LiveTile channel={channel} programme={programme} onActivate={onActivate} menu={menu} focused={focused} />;
    case MediaType.Group: {
      const name = cleanDisplayName(channel.name);
      return (
        <Interactive
          onActivate={onActivate}
          menu={menu}
          focused={focused}
          label={name}
          className="w-[200px] shrink-0 rounded-[9px] border border-[#23232c] bg-[#16161d] p-4"
        >
          <div className="flex items-center gap-3">
            <Folder className="size-6 shrink-0 text-zinc-400" />
            <span className="truncate text-sm font-bold">{name}</span>
          </div>
        </Interactive>
      );
    }
    default:
      return <PosterCard channel={channel} onActivate={onActivate} menu={menu} focused={focused} />;
  }
}
