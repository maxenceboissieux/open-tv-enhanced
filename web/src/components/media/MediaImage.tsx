import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { placeholderFor } from "@/lib/display";

interface MediaImageProps {
  src?: string | null;
  /** Ordered fallback chain; takes precedence over `src`. */
  sources?: string[];
  name: string;
  className?: string;
  fit?: "cover" | "contain";
  /** Light outline following the image's alpha, so dark logos stay readable on dark surfaces. */
  halo?: boolean;
}

// The padding keeps the glow inside a clipping parent.
const HALO =
  "p-[3px] [filter:drop-shadow(0_0_1px_rgba(255,255,255,0.75))_drop-shadow(0_0_2.5px_rgba(255,255,255,0.4))]";

export function MediaImage({ src, sources, name, className, fit = "cover", halo }: MediaImageProps) {
  const list = sources ?? (src ? [src] : []);
  const key = list.join("\n");
  const [state, setState] = useState({ key, index: 0 });
  // Restart the chain when the sources change (reset during render, no extra paint).
  const index = state.key === key ? state.index : 0;
  if (state.key !== key) setState({ key, index: 0 });
  const current = list[index];

  if (!current) {
    const { initials, gradient } = placeholderFor(name);
    return (
      <div
        className={cn("flex h-full w-full items-center justify-center font-extrabold text-white/90 select-none", className)}
        style={{ backgroundImage: gradient }}
      >
        {initials}
      </div>
    );
  }
  return (
    <img
      src={current}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setState({ key, index: index + 1 })}
      className={cn("h-full w-full", fit === "cover" ? "object-cover" : "object-contain", halo && HALO, className)}
    />
  );
}
