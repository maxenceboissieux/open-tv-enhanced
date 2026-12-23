import { useRef } from "react";
import { Check, Info, Play, Plus } from "lucide-react";
import { MediaType, type Channel } from "@/api/types";
import { useGridNavigation } from "@/hooks/use-grid-navigation";
import { cleanDisplayName } from "@/lib/display";
import { useCardImages } from "@/features/versions/use-tmdb-poster";
import { MediaImage } from "./MediaImage";

interface HeroProps {
  channel: Channel;
  onPlay: () => void;
  onInfo?: () => void;
  onToggleList: () => void;
}

export function Hero({ channel, onPlay, onInfo, onToggleList }: HeroProps) {
  const actions = useRef<HTMLDivElement>(null);
  const images = useCardImages(channel);
  useGridNavigation(actions);
  return (
    <section className="relative h-[420px] w-full overflow-hidden bg-[#12141c]">
      <MediaImage sources={images} name={channel.name} className="absolute inset-0 text-9xl opacity-60" />
      <div className="absolute inset-0 bg-[linear-gradient(90deg,#0b0b0f_0,rgba(11,11,15,.6)_45%,transparent_75%),linear-gradient(0deg,#0b0b0f_0,transparent_40%),linear-gradient(180deg,#000000bf_0,#00000059_50px,transparent_112px)]" />
      <div className="relative z-10 flex h-full max-w-xl flex-col justify-end gap-3 px-6 pb-12">
        <h2 className="text-5xl leading-none font-extrabold tracking-tight">{cleanDisplayName(channel.name, channel.media_type === MediaType.Livestream)}</h2>
        <div ref={actions} data-nav-section="" className="mt-2 flex gap-2">
          <button
            type="button"
            data-nav-item=""
            onClick={onPlay}
            className="flex items-center gap-1.5 rounded-md bg-white px-5 py-2 text-sm font-bold text-black hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            <Play className="size-4 fill-current" /> Lecture
          </button>
          {onInfo && (
            <button
              type="button"
              data-nav-item=""
              onClick={onInfo}
              className="flex items-center gap-1.5 rounded-md bg-white/15 px-4 py-2 text-sm font-semibold backdrop-blur-md hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Info className="size-4" /> Plus d'infos
            </button>
          )}
          <button
            type="button"
            data-nav-item=""
            onClick={onToggleList}
            aria-pressed={channel.favorite}
            className="flex items-center gap-1.5 rounded-md bg-white/15 px-4 py-2 text-sm font-semibold backdrop-blur-md hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            {channel.favorite ? <Check className="size-4" /> : <Plus className="size-4" />} Ma liste
          </button>
        </div>
      </div>
    </section>
  );
}
