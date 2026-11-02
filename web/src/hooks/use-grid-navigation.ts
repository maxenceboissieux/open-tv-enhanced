import { useEffect, type RefObject } from "react";
import { nextFocusIndex, type NavDirection } from "@/lib/grid-nav";

const DIRECTIONS: Record<string, NavDirection> = {
  ArrowUp: "up",
  ArrowDown: "down",
  ArrowLeft: "left",
  ArrowRight: "right",
};

const FORM_TAGS = ["INPUT", "TEXTAREA", "SELECT"];

function openContextMenu(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  el.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2,
    }),
  );
}

/**
 * Arrow-key / remote navigation over the `[data-nav-item]` elements of a container (real DOM focus).
 * Enter activation is handled by the items themselves (Interactive).
 */
export function useGridNavigation(containerRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      if (active && FORM_TAGS.includes(active.tagName)) return;
      const item = (e.target as HTMLElement | null)?.closest<HTMLElement>("[data-nav-item]");
      if (!item || !container.contains(item)) return;

      if (e.key === "ContextMenu" || (e.key === "F10" && e.shiftKey)) {
        e.preventDefault();
        openContextMenu(item);
        return;
      }
      const dir = DIRECTIONS[e.key];
      if (!dir) return;
      const items = Array.from(container.querySelectorAll<HTMLElement>("[data-nav-item]"));
      const current = items.indexOf(item);
      const next = nextFocusIndex(
        items.map((el) => el.getBoundingClientRect()),
        current,
        dir,
      );
      if (next === current) {
        // Nothing to move to: let up/down scroll the page natively.
        if (dir === "left" || dir === "right") e.preventDefault();
        return;
      }
      e.preventDefault();
      items[next].focus();
      items[next].scrollIntoView?.({ block: "nearest" });
    };
    container.addEventListener("keydown", onKeyDown);
    return () => container.removeEventListener("keydown", onKeyDown);
  }, [containerRef]);
}
