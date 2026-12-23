import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { open } from "@tauri-apps/plugin-shell";
import { Tv } from "lucide-react";
import { api } from "@/api/commands";
import type { Channel, SportEvent } from "@/api/types";
import { Interactive } from "@/components/media/Interactive";
import { MediaRow } from "@/components/media/MediaRow";
import { Skeleton } from "@/components/ui/skeleton";
import { cleanDisplayName } from "@/lib/display";
import { cn } from "@/lib/utils";
import { kickoffLabel } from "./when";

const SOURCE_URL = "https://sportscore.com/";
const CARD = "flex h-[132px] w-[250px] flex-col gap-2 rounded-[9px] border border-[#23232c] bg-[#16161d] p-3";

function TeamLine({ name, logo, score }: { name: string; logo: string | null; score: number | null }) {
  const [broken, setBroken] = useState(false);
  return (
    <div className="flex items-center gap-2">
      {logo && !broken ? (
        <img
          src={logo}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBroken(true)}
          className="size-5 shrink-0 object-contain"
        />
      ) : (
        <span aria-hidden className="size-5 shrink-0 rounded-full bg-white/10" />
      )}
      <span className="min-w-0 flex-1 truncate text-sm font-semibold">{name}</span>
      {score != null && <span className="text-sm font-bold tabular-nums">{score}</span>}
    </div>
  );
}

/** Days ahead the guide often stops before the match: that is not a channel gone missing */
const noChannel = (upcoming: boolean) => (upcoming ? "Chaîne pas encore connue" : "Chaîne non trouvée");

function EventBody({ event, upcoming }: { event: SportEvent; upcoming: boolean }) {
  const channel = event.channel ? cleanDisplayName(event.channel.name, true) : null;
  return (
    <>
      <div className="flex items-center gap-2 text-[11px]">
        <span className="min-w-0 flex-1 truncate font-medium tracking-wide text-zinc-400 uppercase">{event.competition}</span>
        {event.live ? (
          <span className="flex shrink-0 items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 font-bold text-white">
            <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-white" />
            EN DIRECT
          </span>
        ) : (
          <span className="shrink-0 font-semibold text-zinc-200">{kickoffLabel(event.start)}</span>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <TeamLine name={event.home} logo={event.home_logo} score={event.home_score} />
        <TeamLine name={event.away} logo={event.away_logo} score={event.away_score} />
      </div>
      <div className="mt-auto flex items-center gap-1.5 text-xs text-zinc-400">
        <Tv aria-hidden className="size-3.5 shrink-0" />
        <span className="truncate">{channel ?? noChannel(upcoming)}</span>
      </div>
    </>
  );
}

function EventCard({ event, upcoming, onPlay }: { event: SportEvent; upcoming: boolean; onPlay: (channel: Channel) => void }) {
  const match = `${event.home} – ${event.away}`;
  const channel = event.channel;
  if (!channel) {
    return (
      <div role="group" aria-label={`${match}, ${noChannel(upcoming).toLowerCase()}`} className={cn(CARD, !upcoming && "opacity-55")}>
        <EventBody event={event} upcoming={upcoming} />
      </div>
    );
  }
  return (
    <Interactive
      onActivate={() => onPlay(channel)}
      label={`${match}, ${event.live ? "en direct" : kickoffLabel(event.start)}, sur ${cleanDisplayName(channel.name, true)}`}
      className={CARD}
    >
      <EventBody event={event} upcoming={upcoming} />
    </Interactive>
  );
}

interface SportsRowProps {
  sourceIds: number[];
  /** Category tag the channels are looked for under */
  country: string | null;
  onPlay: (channel: Channel) => void;
}

/**
 * The coming football matches, each sending to the channel that airs it. With none close, the next
 * ones; an empty or unreachable calendar is said rather than hidden.
 */
export function SportsRow({ sourceIds, country, onPlay }: SportsRowProps) {
  const board = useQuery({
    queryKey: ["sports", sourceIds, country],
    queryFn: async () => (await api.sportsEvents(sourceIds, country)) ?? null,
    enabled: sourceIds.length > 0,
    // Channels come in as the provider's guides are read, then scores every couple of minutes
    refetchInterval: (query) => (query.state.data?.pending ? 4_000 : 2 * 60_000),
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: 0,
  });
  const events = board.data?.events ?? [];
  const upcoming = board.data?.upcoming ?? false;
  // Not asked yet (no source)
  if (!board.isLoading && !board.data && !board.isError) return null;

  const credit = (
    <a
      href={SOURCE_URL}
      rel="dofollow"
      title="Calendrier fourni par SportScore"
      onClick={(e) => {
        e.preventDefault();
        void open(SOURCE_URL);
      }}
      className="text-xs text-zinc-500 hover:text-white"
    >
      Données SportScore
    </a>
  );

  return (
    <MediaRow title="Football à la télé" subtitle={upcoming ? "prochains matchs" : "en direct et à venir"} aside={credit}>
      {board.isLoading ? (
        Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[132px] w-[250px] rounded-[9px]" />)
      ) : events.length > 0 ? (
        events.map((event) => <EventCard key={event.id} event={event} upcoming={upcoming} onPlay={onPlay} />)
      ) : (
        <p role="status" className="py-1 text-sm text-zinc-400">
          {board.data ? "Aucun match prévu dans les deux prochaines semaines." : "Calendrier des matchs indisponible pour le moment."}
        </p>
      )}
    </MediaRow>
  );
}
