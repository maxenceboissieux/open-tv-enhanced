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

// Shade under the transparent top nav, so its links stay readable on bright pictures. It belongs to
// the banner (not the nav): it scrolls away with the picture instead of cross-fading with the nav.
const NAV_SHADE = "linear-gradient(#000000bf 0%, #00000059 45%, #0000 100%)";

function NavShade() {
  return <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-[5] h-28" style={{ background: NAV_SHADE }} />;
}

const TEXT_SHADOW = "0 1px 2px #00000073, 0 2px 10px #00000059";

const FULL_HEIGHT = "h-[85vh] min-h-[420px]";
/** Two half-width panels: shorter, so the pictures keep a poster-like ratio */
const SPLIT_HEIGHT = "h-[66vh] min-h-[440px]";

interface Actions {
  onPlay: (channel: Channel) => void;
  onToggleList: (channel: Channel) => void;
}

type Hold = Pick<React.HTMLAttributes<HTMLElement>, "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur">;

interface BillboardProps extends Actions {
  items: Featured[];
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

/** Holds the billboard's place while its titles load, so the page below does not jump. */
export function BillboardSkeleton({ split = false }: { split?: boolean }) {
  const block = (
    <div className="absolute inset-x-6 bottom-[10vh] flex flex-col gap-4">
      <div className="h-[80px] w-[min(320px,60%)] animate-pulse rounded-lg bg-white/[0.07]" />
      <div className="h-4 w-56 max-w-full animate-pulse rounded bg-white/[0.07]" />
      <div className="h-4 w-[26rem] max-w-full animate-pulse rounded bg-white/[0.07]" />
      <div className="mt-2 flex gap-3">
        <div className="h-11 w-36 animate-pulse rounded-md bg-white/[0.1]" />
        <div className="h-11 w-32 animate-pulse rounded-md bg-white/[0.07]" />
      </div>
    </div>
  );
  return (
    <div
      aria-hidden
      data-testid="billboard-skeleton"
      className={cn("relative -mt-16 w-full overflow-hidden bg-background", split ? SPLIT_HEIGHT : FULL_HEIGHT)}
    >
      <div className="absolute inset-0 animate-pulse bg-gradient-to-b from-white/[0.05] to-transparent" />
      {split ? (
        <div className="absolute inset-0 grid grid-cols-2">
          <div className="relative">{block}</div>
          <div className="relative">{block}</div>
        </div>
      ) : (
        block
      )}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[140px]" style={{ background: SEAM }} />
    </div>
  );
}

/**
 * Auto-advancing slide index, held only while the pointer is on the text and actions or the
 * keyboard focus is inside them: the picture is most of the screen, resting on it must not freeze it.
 */
function useRotation(count: number) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const current = count > 0 ? Math.min(index, count - 1) : 0;

  useEffect(() => {
    if (paused || count < 2) return;
    const timer = setTimeout(() => setIndex((i) => (i + 1) % count), SLIDE_MS);
    return () => clearTimeout(timer);
  }, [current, paused, count]);

  const hold: Hold = {
    onMouseEnter: () => setPaused(true),
    onMouseLeave: () => setPaused(false),
    // A click leaves the focus on its button: only keyboard focus holds the slide
    onFocus: (e) => setPaused(e.target.matches(":focus-visible")),
    onBlur: () => setPaused(false),
  };
  return { current, paused, setIndex, hold };
}

/** Cross-fading pictures and the darkening behind the text. */
function Slides({ items, current }: { items: Featured[]; current: number }) {
  return (
    <>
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
    </>
  );
}

/** Title, rank, facts, synopsis and actions of the current slide. */
function Details({ item, compact = false, hold, onPlay, onToggleList }: Actions & { item: Featured; compact?: boolean; hold: Hold }) {
  const actions = useRef<HTMLDivElement>(null);
  useGridNavigation(actions);
  const c = item.channel;
  const title = c.title ?? c.name;
  const kind = c.media_type === MediaType.Serie ? "séries" : "films";

  return (
    <div key={c.id} {...hold} className={cn("min-w-0 animate-in duration-500 fade-in slide-in-from-bottom-2", compact ? "max-w-[460px]" : "max-w-[560px]")}>
      <div className={cn("relative", compact ? "h-[96px] w-[min(300px,26vw)] min-w-[200px]" : "h-[140px] w-[min(420px,36vw)] min-w-[260px]")}>
        {item.logo ? (
          <img
            src={item.logo}
            alt={title}
            className="absolute bottom-0 left-0 h-full w-full object-contain object-left-bottom drop-shadow-[0_10px_28px_#0009]"
          />
        ) : (
          <h2
            className={cn(
              "absolute bottom-0 left-0 w-full leading-none font-bold tracking-[-0.035em] text-balance [text-shadow:0_8px_24px_#0000008c]",
              compact ? "text-[2.5rem]" : "text-[3.5rem]",
            )}
          >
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
          {`N°${item.rank} des ${kind} cette semaine`}
        </span>
      </div>

      <Facts item={item} />

      {item.overview && (
        <p
          className={cn(
            "mt-4 max-w-[34rem] leading-[1.55] font-medium text-pretty",
            compact ? "line-clamp-2 text-[15px]" : "line-clamp-3 text-base",
          )}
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
  );
}

interface MarkersProps {
  labels: string[];
  current: number;
  paused: boolean;
  onSelect: (i: number) => void;
}

/** One dash per slide; the current one fills over the slide's duration. */
function Markers({ labels, current, paused, onSelect }: MarkersProps) {
  if (labels.length < 2) return null;
  return (
    <div role="tablist" aria-label="Titres à la une" className="absolute right-6 bottom-[22px] z-[6] flex items-center">
      {labels.map((label, i) => (
        <button
          key={i}
          type="button"
          role="tab"
          aria-selected={i === current}
          aria-label={label}
          onClick={() => onSelect(i)}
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
              style={paused ? undefined : { animation: `billboard-progress ${SLIDE_MS}ms linear forwards`, transform: "scaleX(0)" }}
            />
          )}
        </button>
      ))}
    </div>
  );
}

/** Large rotating banner of the week's top trending titles, at the top of Films and Séries. */
export function Billboard({ items, onPlay, onToggleList }: BillboardProps) {
  const { current, paused, setIndex, hold } = useRotation(items.length);
  if (items.length === 0) return null;

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Tendances de la semaine"
      className={cn("relative -mt-16 w-full overflow-hidden bg-background select-none", FULL_HEIGHT)}
    >
      <Slides items={items} current={current} />
      <div className="absolute inset-0 z-[4] flex items-end px-6 pb-[14vh]">
        <Details item={items[current]} hold={hold} onPlay={onPlay} onToggleList={onToggleList} />
      </div>
      <NavShade />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[140px]" style={{ background: SEAM }} />
      <Markers
        labels={items.map((it) => it.channel.title ?? it.channel.name)}
        current={current}
        paused={paused}
        onSelect={setIndex}
      />
    </section>
  );
}

// The two panels overlap by 12% of the banner and are cut along the same slanted line ("/"),
// 3px apart so the page background draws the seam
const CLIP_LEFT = "polygon(0 0, calc(100% - 3px) 0, calc(78.6% - 3px) 100%, 0 100%)";
const CLIP_RIGHT = "polygon(calc(21.4% + 3px) 0, 100% 0, 100% 100%, 3px 100%)";

interface SplitBillboardProps extends Actions {
  movies: Featured[];
  series: Featured[];
}

/**
 * Home banner: the week's top films on the left and top series on the right, at equal weight.
 * Both halves step through their ranks together.
 */
export function SplitBillboard({ movies, series, onPlay, onToggleList }: SplitBillboardProps) {
  const count = Math.max(movies.length, series.length);
  const { current, paused, setIndex, hold } = useRotation(count);
  if (movies.length === 0 || series.length === 0) {
    return <Billboard items={movies.length > 0 ? movies : series} onPlay={onPlay} onToggleList={onToggleList} />;
  }
  const halves = [
    { label: "Films tendance de la semaine", items: movies, frame: "left-0", clip: CLIP_LEFT, pad: "px-6" },
    { label: "Séries tendance de la semaine", items: series, frame: "right-0", clip: CLIP_RIGHT, pad: "pr-6 pl-[16%]" },
  ];

  return (
    <section
      aria-roledescription="carousel"
      aria-label="Tendances de la semaine"
      className={cn("relative -mt-16 w-full overflow-hidden bg-background select-none", SPLIT_HEIGHT)}
    >
      {halves.map(({ label, items, frame, clip, pad }) => {
        // A shorter list loops while the longer one finishes
        const at = current % items.length;
        return (
          <div
            key={label}
            role="group"
            aria-label={label}
            className={cn("absolute inset-y-0 w-[56%] overflow-hidden", frame)}
            style={{ clipPath: clip }}
          >
            <Slides items={items} current={at} />
            <div className={cn("absolute inset-0 z-[4] flex items-end pb-[10vh]", pad)}>
              <Details compact item={items[at]} hold={hold} onPlay={onPlay} onToggleList={onToggleList} />
            </div>
          </div>
        );
      })}
      <NavShade />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 bottom-0 z-[5] h-[140px]" style={{ background: SEAM }} />
      <Markers
        labels={Array.from({ length: count }, (_, i) => `N°${i + 1}`)}
        current={current}
        paused={paused}
        onSelect={setIndex}
      />
    </section>
  );
}
