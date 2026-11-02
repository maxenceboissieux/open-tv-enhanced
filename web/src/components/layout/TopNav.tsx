import { Search, Settings } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, NavLink, useNavigate } from "react-router";
import { SEARCH_INPUT_ID } from "@/hooks/use-shortcuts";
import { DownloadManager } from "@/features/downloads/DownloadManager";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

const LINKS = [
  { to: "/", label: "Accueil", end: true },
  { to: "/live", label: "TV en direct" },
  { to: "/movies", label: "Films" },
  { to: "/series", label: "Séries" },
  { to: "/my-list", label: "Ma liste" },
];

export function TopNav() {
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 20);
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
      data-testid="top-nav"
      className={cn(
        "fixed inset-x-0 top-0 z-40 flex h-16 items-center gap-6 px-6 transition-colors",
        scrolled ? "bg-[#0b0b0f]" : "bg-transparent [body[data-nav-solid]_&]:bg-[#0b0b0f]",
      )}
    >
      <Link to="/" className="font-extrabold tracking-widest">
        OPEN TV
      </Link>
      <nav className="flex items-center gap-4 text-sm">
        {LINKS.map((l) => (
          <NavLink
            key={l.to}
            to={l.to}
            end={l.end}
            className={({ isActive }) => cn("hover:text-foreground", isActive ? "text-foreground" : "text-muted-foreground")}
          >
            {l.label}
          </NavLink>
        ))}
      </nav>
      <form onSubmit={submit} className="ml-auto flex items-center gap-2" role="search">
        <div className="relative">
          <Search className="absolute left-2 top-2.5 size-4 text-muted-foreground" />
          <Input
            id={SEARCH_INPUT_ID}
            aria-label="Rechercher"
            placeholder="Rechercher"
            className="w-56 pl-8"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </form>
      <DownloadManager />
      <Link to="/settings" aria-label="Réglages" className="text-muted-foreground hover:text-foreground">
        <Settings className="size-5" />
      </Link>
    </header>
  );
}
