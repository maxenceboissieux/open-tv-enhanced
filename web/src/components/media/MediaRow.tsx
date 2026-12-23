import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { ArrowLeft, ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useGridNavigation } from "@/hooks/use-grid-navigation";
import { cn } from "@/lib/utils";

interface MediaRowProps {
  title: ReactNode;
  subtitle?: string;
  seeAllHref?: string;
  /** Shown at the end of the heading line */
  aside?: ReactNode;
  children: ReactNode;
}

// Under a pixel of slack counts as the end (fractional widths at some zoom levels)
const EDGE = 1;

const arrowClass =
  "absolute top-1/2 z-10 size-8 -translate-y-1/2 rounded-full opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 disabled:invisible";

/**
 * Horizontal row on the browser's own scrolling: trackpads, wheels and kinetic scrolling stay
 * native and smooth. The arrows move by a screen of cards.
 */
export function MediaRow({ title, subtitle, seeAllHref, aside, children }: MediaRowProps) {
  const items = Array.isArray(children) ? children : [children];
  const ref = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ prev: false, next: false });

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    const prev = el.scrollLeft > EDGE;
    const next = el.scrollLeft + el.clientWidth < el.scrollWidth - EDGE;
    setEdges((e) => (e.prev === prev && e.next === next ? e : { prev, next }));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    if (el.firstElementChild) observer?.observe(el.firstElementChild);
    return () => observer?.disconnect();
  }, [measure, items.length]);

  const page = (dir: 1 | -1) => {
    const el = scroller.current;
    if (!el) return;
    // A screen minus a card's worth, so the last card seen stays in sight
    el.scrollBy({ left: dir * Math.max(el.clientWidth - 160, el.clientWidth / 2), behavior: "smooth" });
  };

  const scrollToItem = useCallback((el: HTMLElement) => {
    el.scrollIntoView?.({ block: "nearest", inline: "nearest", behavior: "smooth" });
  }, []);
  useGridNavigation(ref, scrollToItem);

  return (
    <section ref={ref} data-nav-section="" className="group/row px-6 pt-4">
      <div className="mb-2 flex items-baseline gap-2">
        <h3 className="text-base font-bold">{title}</h3>
        {subtitle && <span className="text-xs text-zinc-500">{subtitle}</span>}
        {seeAllHref && (
          <Link to={seeAllHref} className="ml-auto text-xs text-zinc-500 hover:text-white">
            Tout voir ›
          </Link>
        )}
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      <div className="relative">
        <div
          ref={scroller}
          data-testid="row-scroller"
          onScroll={measure}
          className="-mx-1 -my-2 overflow-x-auto px-1 overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          <div className="flex w-max gap-3 py-2">
            {items.map((child, i) => (
              <div key={i} className="shrink-0">
                {child}
              </div>
            ))}
          </div>
        </div>
        <Button
          variant="outline"
          size="icon"
          aria-label="Précédent"
          className={cn(arrowClass, "left-1")}
          disabled={!edges.prev}
          onClick={() => page(-1)}
        >
          <ArrowLeft />
        </Button>
        <Button
          variant="outline"
          size="icon"
          aria-label="Suivant"
          className={cn(arrowClass, "right-1")}
          disabled={!edges.next}
          onClick={() => page(1)}
        >
          <ArrowRight />
        </Button>
      </div>
    </section>
  );
}
