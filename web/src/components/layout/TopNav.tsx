import { Search, Settings } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import { SEARCH_INPUT_ID } from "@/hooks/use-shortcuts";
import { DownloadManager } from "@/features/downloads/DownloadManager";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

/** Scroll distance over which the nav background goes from clear to solid */
const FADE_PX = 240;

const LINKS = [
  { to: "/", label: "Accueil", end: true },
  { to: "/live", label: "TV en direct" },
  { to: "/movies", label: "Films" },
  { to: "/series", label: "Séries" },
  { to: "/my-list", label: "Ma liste" },
];

export function TopNav() {
  const navigate = useNavigate();
  const header = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    // Written straight to the element: the background follows the scroll, with no render per frame
    const onScroll = () => header.current?.style.setProperty("--nav-bg", String(Math.min(Math.max(window.scrollY / FADE_PX, 0), 1)));
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    if (q) navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  return (
    <header
      ref={header}
      data-testid="top-nav"
      // Clear over a banner, dark once scrolled (progressively) or on pages without a banner.
      // The background is a taller layer that fades out below the bar instead of ending on a hard edge.
      className="fixed inset-x-0 top-0 z-40 flex h-16 items-center gap-4 px-6 [--nav-alpha:var(--nav-bg,0)] min-[900px]:gap-6 [body[data-nav-solid]_&]:[--nav-alpha:1] before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:-z-10 before:h-32 before:bg-[linear-gradient(rgb(11_11_15_/_var(--nav-alpha))_0,rgb(11_11_15_/_var(--nav-alpha))_64px,rgb(11_11_15_/_calc(var(--nav-alpha)*0.72))_84px,rgb(11_11_15_/_calc(var(--nav-alpha)*0.32))_106px,rgb(11_11_15_/_0)_128px)]"
    >
      <Link to="/" className="shrink-0 font-extrabold tracking-widest whitespace-nowrap">
        OPENTV
        <span className="ml-1.5 hidden text-xs font-semibold tracking-wider text-white/60 min-[1000px]:inline">ENHANCED</span>
      </Link>
      <nav className="flex shrink-0 items-center gap-4 text-sm whitespace-nowrap">
        {LINKS.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) => cn("hover:text-foreground", isActive ? "text-foreground" : "text-zinc-300")}
          >
            {l.label}
          </NavLink>
        ))}
      </nav>
      <form onSubmit={submit} className="ml-auto flex items-center gap-2" role="search">
        {/* Below 900 px the field collapses to an icon-sized box and expands (overlaying) on focus. */}
        <div className="relative size-9 min-[900px]:h-9 min-[900px]:w-56">
          <Search className="pointer-events-none absolute left-2.5 top-2.5 z-20 size-4 text-zinc-300" />
          <Input
            id={SEARCH_INPUT_ID}
            aria-label="Rechercher"
            placeholder="Rechercher"
            className="absolute top-0 right-0 z-10 w-9 cursor-pointer border-white/20 pl-8 dark:bg-black/55 transition-[width] placeholder:text-transparent focus:w-56 focus:cursor-text focus:bg-[#16161d] focus:placeholder:text-muted-foreground min-[900px]:w-56 min-[900px]:cursor-text min-[900px]:placeholder:text-zinc-300"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </form>
      <DownloadManager />
      <Link to="/settings" aria-label="Réglages" className="text-zinc-300 hover:text-foreground">
        <Settings className="size-5" />
      </Link>
    </header>
  );
}
