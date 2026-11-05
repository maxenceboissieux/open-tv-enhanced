import { useCallback, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { Carousel, type CarouselApi, CarouselContent, CarouselItem, CarouselNext, CarouselPrevious } from "@/components/ui/carousel";
import { useGridNavigation } from "@/hooks/use-grid-navigation";

interface MediaRowProps {
  title: ReactNode;
  subtitle?: string;
  seeAllHref?: string;
  children: ReactNode;
}

export function MediaRow({ title, subtitle, seeAllHref, children }: MediaRowProps) {
  const items = Array.isArray(children) ? children : [children];
  const ref = useRef<HTMLElement>(null);
  const [api, setApi] = useState<CarouselApi>();
  // Embla owns horizontal scrolling: bring the focused slide into view through its API.
  const scrollToItem = useCallback(
    (el: HTMLElement) => {
      const slide = el.closest('[data-slot="carousel-item"]');
      const slides = Array.from(ref.current?.querySelectorAll('[data-slot="carousel-item"]') ?? []);
      const index = slide ? slides.indexOf(slide) : -1;
      if (api && index >= 0 && !api.slidesInView().includes(index)) api.scrollTo(index);
    },
    [api],
  );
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
      </div>
      {/* onKeyDownCapture={undefined} drops the shadcn arrow handler: useGridNavigation is the single owner. */}
      <Carousel opts={{ dragFree: true, align: "start", slidesToScroll: "auto" }} setApi={setApi} onKeyDownCapture={undefined} className="-my-2">
        <CarouselContent className="-ml-3 py-2">
          {items.map((child, i) => (
            <CarouselItem key={i} className="basis-auto pl-3">
              {child}
            </CarouselItem>
          ))}
        </CarouselContent>
        <CarouselPrevious className="left-1 opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 disabled:invisible" />
        <CarouselNext className="right-1 opacity-0 transition-opacity group-hover/row:opacity-100 focus-visible:opacity-100 disabled:invisible" />
      </Carousel>
    </section>
  );
}
