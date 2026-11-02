import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { placeholderFor } from "@/lib/display";

interface MediaImageProps {
  src?: string | null;
  name: string;
  className?: string;
  fit?: "cover" | "contain";
}

export function MediaImage({ src, name, className, fit = "cover" }: MediaImageProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (!src || failed) {
    const { initials, gradient } = placeholderFor(name);
    return (
      <div
        className={cn("flex items-center justify-center font-extrabold text-white/90 select-none", className)}
        style={{ backgroundImage: gradient }}
      >
        {initials}
      </div>
    );
  }
  return (
    <img
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("h-full w-full", fit === "cover" ? "object-cover" : "object-contain", className)}
    />
  );
}
