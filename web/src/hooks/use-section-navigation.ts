import { useEffect } from "react";

const SECTION = "[data-nav-section]";
const FOCUSABLE = 'button:not([disabled]), a[href], input:not([disabled]), [role="switch"], [role="tab"], [tabindex]:not([tabindex="-1"])';
// Widgets that own Up/Down themselves.
const OWNS_VERTICAL = 'textarea, select, [role="combobox"], [role="listbox"], [role="menu"], [role="slider"]';

function candidates(section: HTMLElement): HTMLElement[] {
  // Entering a tablist: land on the active tab, since focusing another one would auto-activate it.
  const active = section.querySelector<HTMLElement>('[role="tablist"] [role="tab"][data-state="active"]');
  if (active) return [active];
  const items = Array.from(section.querySelectorAll<HTMLElement>("[data-nav-item]"));
  if (items.length > 0) return items;
  return Array.from(section.querySelectorAll<HTMLElement>(FOCUSABLE));
}

/**
 * Page-level vertical navigation between `[data-nav-section]` blocks (hero, rows, toolbar, grid).
 * Runs in the bubble phase on window, after the in-section handlers (useGridNavigation), and only
 * for Up/Down they left unhandled. `data-nav-section="first"` always lands on the first control;
 * other sections land on the item closest (left edge) to the current one.
 */
export function useSectionNavigation() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.key !== "ArrowDown" && e.key !== "ArrowUp") || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest) return;
      if (target.closest(OWNS_VERTICAL)) return;
      const current = target.closest<HTMLElement>(SECTION);
      if (!current) return;
      const sections = Array.from(document.querySelectorAll<HTMLElement>(SECTION));
      const step = e.key === "ArrowDown" ? 1 : -1;
      for (let i = sections.indexOf(current) + step; i >= 0 && i < sections.length; i += step) {
        const list = candidates(sections[i]);
        if (list.length === 0) continue;
        let next = list[0];
        if (sections[i].dataset.navSection !== "first") {
          const left = target.getBoundingClientRect().left;
          let best = Infinity;
          for (const el of list) {
            const d = Math.abs(el.getBoundingClientRect().left - left);
            if (d < best) {
              best = d;
              next = el;
            }
          }
        }
        e.preventDefault();
        next.focus();
        return;
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
