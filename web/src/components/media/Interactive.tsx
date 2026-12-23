import type { KeyboardEvent, ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { cn } from "@/lib/utils";

interface InteractiveProps {
  onActivate: () => void;
  menu?: ReactNode;
  focused?: boolean;
  label?: string;
  className?: string;
  children: ReactNode;
}

/** Shared focusable/hoverable wrapper: role=button, Enter activation, hover lift, "…" menu slot. */
export function Interactive({ onActivate, menu, focused, label, className, children }: InteractiveProps) {
  const reduced = useReducedMotion();
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.target === e.currentTarget && e.key === "Enter") {
      e.preventDefault();
      onActivate();
    }
  };
  return (
    <motion.div
      role="button"
      tabIndex={0}
      aria-label={label}
      data-nav-item=""
      onClick={onActivate}
      onKeyDown={onKeyDown}
      whileHover={reduced ? undefined : { scale: 1.06, boxShadow: "0 10px 30px rgba(0,0,0,.6)" }}
      className={cn(
        "group/card relative cursor-pointer rounded-lg outline-none transition-[outline-color] hover:outline-2 hover:outline-white hover:outline-offset-1 focus-visible:outline-2 focus-visible:outline-white focus-visible:outline-offset-1",
        focused && "outline-2 outline-white outline-offset-1",
        className,
      )}
    >
      {children}
      {menu && (
        <div
          className="absolute top-1.5 right-1.5 z-10 opacity-0 transition-opacity group-hover/card:opacity-100 group-focus-within/card:opacity-100"
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.stopPropagation()}
        >
          {menu}
        </div>
      )}
    </motion.div>
  );
}

export function ProgressBar({ progress, className }: { progress: number; className?: string }) {
  if (!Number.isFinite(progress)) return null;
  const pct = Math.round(Math.min(1, Math.max(0, progress)) * 100);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className={cn("h-[3px] overflow-hidden rounded-sm bg-white/20", className)}
    >
      <i className="block h-full bg-gradient-to-r from-brand-from to-brand-to" style={{ width: `${pct}%` }} />
    </div>
  );
}
