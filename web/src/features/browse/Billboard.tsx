import { useEffect, useRef, useState } from "react";
import { Check, Play, Plus, Star } from "lucide-react";
import { MediaType, type Channel, type Featured } from "@/api/types";
import { useGridNavigation } from "@/hooks/use-grid-navigation";
import { cn } from "@/lib/utils";

const SLIDE_MS = 8000;

// Bottom fade of the picture into the page, then the darkening behind the text (left and bottom)
const BACKDROP_MASK =
  "linear-gradient(#000 0% 58%, #000000d6 72%, #0009 82%, #0000005c 90%, #00000029 96%, #0000 100%)";
const VIGNETTE =
  "linear-gradient(#0b0b0f00 50%, #0b0b0f1f 64%, #0b0b0f47 76%, #0b0b0f75 86%, #0b0b0fa3 94%, #0b0b0fc7 100%), linear-gradient(90deg, #0b0b0fc7 0%, #0b0b0f8f 16%, #0b0b0f5c 32%, #0b0b0f33 46%, #0b0b0f17 57%, #0b0b0f08 64%, #0b0b0f00 70%)";
const SEAM = "linear-gradient(180deg, #0b0b0f00 0%, #0b0b0f00 48%, #0b0b0f29 62%, #0b0b0f66 74%, #0b0b0fad 86%, #0b0b0fe6 94%, #0b0b0f 100%)";

const TEXT_SHADOW = "0 1px 2px #00000073, 0 2px 10px #00000059";

interface BillboardProps {
  items: Featured[];
  onPlay: (channel: Channel) => void;
  onToggleList: (channel: Channel) => void;
  /** Movies and series together (home page): the rank is not "of the films" */
  mixed?: boolean;
}

function Facts({ item }: { item: Featured }) {
  const c = item.channel;
  const facts = [
    item.rating != null && (
      <span key="rating" className="inline-flex items-center gap-[5px] font-semibold">
        <Star className="size-3.5 fill-brand-from text-brand-from" />
        <span className="tabular-nums">{item.rating.toFixed(1)}</span>
      </span>
    ),
    item.year && (
      <span key="year" className="tabular-nums">
        {item.year}
      </span>
    ),
    c.media_type === MediaType.Serie ? "Série" : "Film",
    ...item.genres,
    (c.versions ?? 0) > 1 && `${c.versions} versions`,
    c.uhd && (
      <span key="uhd" className="rounded-[3px] border border-white/60 px-1 text-[11px] leading-4 font-bold">
        4K
      </span>
    ),
  ].filter(Boolean);
  return (
    // The first dot is clipped away, so every fact starts with one
    <div
      className="mt-[18px] -ml-[23px] flex flex-wrap items-center gap-y-2 text-[15px] leading-tight font-medium [clip-path:inset(-12px_-12px_-12px_14px)]"
      style={{ textShadow: TEXT_SHADOW }}
    >
      {facts.map((f, i) => (
        <span key={i} className="inline-flex items-center">
          <span aria-hidden className="mx-2.5 inline-block size-[3px] shrink-0 rounded-full bg-white/50 shadow-[0_0_4px_#0006]" />
          {f}
        </span>
      ))}
    </div>
  );
}

/** Large rotating banner of the week's top trending titles, at the top of Films and Séries. */
export function Billboard({ items, onPlay, onToggleList, mixed = false }: BillboardProps) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const actions = useRef<HTMLDivElement>(null);
  useGridNavigation(actions);
  const current = Math.min(index, items.length - 1);

  useEffect(() => {
    if (paused || items.length < 2) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % items.length), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [current, paused, items.length]);

  if (items.length === 0) return null;
  const item = items[current];
  const c = item.channel;
  const title = c.title ?? c.name;
  const kind = c.media_type === MediaType.Serie ? "séries" : "films";

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Tendances de la semaine"
      className="relative -mt-16 h-[85vh] min-h-[420px] w-full overflow-hidden bg-background select-none"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      {items.map((it, i) => (
        <div
          key={it.channel.id}
          aria-hidden={i !== current}
          className={cn("absolute inset-0 transition-opacity duration-700", i === current ? "z-[2] opacity-100" : "z-[1] opacity-0")}
          style={{ maskImage: BACKDROP_MASK, WebkitMaskImage: BACKDROP_MASK }}
        >
          {(it.backdrop ?? it.channel.image) && (
            <img
              src={it.backdrop ?? it.channel.image ?? undefined}
              alt=""
              loading={i === 0 ? "eager" : "lazy"}
              className="h-full w-full object-cover object-[center_28%]"
            />
          )}
        </div>
      ))}
      <div aria-hidden className="pointer-events-none absolute inset-0 z-[3]" style={{ background: VIGNETTE }} />

      <div className="absolute inset-0 z-[4] flex items-end px-6 pb-[14vh]">
        <div key={c.id} className="max-w-[560px] min-w-0 animate-in duration-500 fade-in slide-in-from-bottom-2">
          <div className="relative h-[140px] w-[min(420px,36vw)] min-w-[260px]">
            {item.logo ? (
              <img
                src={item.logo}
                alt={title}
                className="absolute bottom-0 left-0 h-full w-full object-contain object-left-bottom drop-shadow-[0_10px_28px_#0009]"
              />
            ) : (
              <h2 className="absolute bottom-0 left-0 w-full text-[3.5rem] leading-none font-bold tracking-[-0.035em] text-balance [text-shadow:0_8px_24px_#0000008c]">
                {title}
              </h2>
            )}
          </div>

          <div className="mt-[18px] flex min-h-[26px] items-center">
            <span className="inline-flex items-center gap-2.5 text-[17px] leading-none font-semibold whitespace-nowrap [text-shadow:0_1px_3px_#0009]">
              <span
                aria-hidden
                className="inline-flex size-[26px] shrink-0 flex-col items-center justify-center rounded-[3px] bg-brand-from leading-[.92] font-extrabold [text-shadow:none]"
              >
                <span className="text-[7px] tracking-[.06em]">TOP</span>
                <span className="text-[13px] tracking-[-.02em]">10</span>
              </span>
              {mixed ? `N°${item.rank} cette semaine` : `N°${item.rank} des ${kind} cette semaine`}
            </span>
          </div>

          <Facts item={item} />

          {item.overview && (
            <p
              className="mt-4 line-clamp-3 max-w-[34rem] text-base leading-[1.55] font-medium text-pretty"
              style={{ textShadow: "0 1px 2px #0006, 0 2px 14px #00000073" }}
            >
              {item.overview}
            </p>
          )}

          <div ref={actions} data-nav-section="" className="mt-6 flex items-center gap-3">
            <button
              type="button"
              data-nav-item=""
              onClick={() => onPlay(c)}
              className="flex h-11 items-center gap-2 rounded-md bg-white px-6 text-[15px] font-bold text-black hover:bg-white/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              <Play className="size-5 fill-current" /> {c.media_type === MediaType.Serie ? "Voir la série" : "Lecture"}
            </button>
            <button
              type="button"
              data-nav-item=""
              onClick={() => onToggleList(c)}
              aria-pressed={c.favorite}
              className="flex h-11 items-center gap-2 rounded-md bg-white/15 px-5 text-[15px] font-semibold backdrop-blur-md hover:bg-white/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {c.favorite ? <Check className="size-5" /> : <Plus className="size-5" />} Ma liste
            </button>
          </div>
        </div>
      </div>

      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[140px]" style={{ background: SEAM }} />

      {items.length > 1 && (
        <div role="tablist" aria-label="Titres à la une" className="absolute right-6 bottom-[22px] z-[6] flex items-center">
          {items.map((it, i) => (
            <button
              key={it.channel.id}
              type="button"
              role="tab"
              aria-selected={i === current}
              aria-label={it.channel.title ?? it.channel.name}
              onClick={() => setIndex(i)}
              className={cn(
                "group relative h-6 rounded transition-[width] duration-300 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white",
                i === current ? "w-[46px]" : "w-6",
              )}
            >
              <span className="absolute inset-x-[5px] top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/30 transition-colors group-hover:bg-white/60" />
              {i === current && (
                <span
                  key={`${current}-${paused}`}
                  className="absolute inset-x-[5px] top-1/2 h-[3px] -translate-y-1/2 origin-left rounded-full bg-white"
                  style={
                    paused
                      ? undefined
                      : { animation: `billboard-progress ${SLIDE_MS}ms linear forwards`, transform: "scaleX(0)" }
                  }
                />
              )}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
