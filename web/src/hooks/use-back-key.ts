import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router";
import { SEARCH_INPUT_ID } from "./use-shortcuts";

const OVERLAY =
  '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"], [role="menu"], [data-radix-popper-content-wrapper]';

const BACK_KEYS = ["Escape", "BrowserBack", "Backspace"];

function isBackRoute(pathname: string) {
  return (
    pathname === "/search" ||
    pathname.startsWith("/browse/category/") ||
    pathname.startsWith("/browse/series/") ||
    pathname.startsWith("/browse/season/")
  );
}

function isEditable(el: Element | null) {
  if (!(el instanceof HTMLElement)) return false;
  return el.matches("input, textarea, select") || el.isContentEditable || el.contentEditable === "true";
}

/** Focuses the first nav item visible in the viewport (else the first one), without scrolling, so a restored scroll position survives. */
const focusFirst = () => {
  const items = Array.from(document.querySelectorAll<HTMLElement>("[data-nav-item]"));
  const visible = items.find((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < window.innerHeight;
  });
  (visible ?? items[0])?.focus({ preventScroll: true });
};

/** Back key (Escape / BrowserBack / Backspace outside inputs), parity with the legacy goBackHotkey. */
export function useBackKey() {
  const navigate = useNavigate();
  const { pathname, key } = useLocation();

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!BACK_KEYS.includes(e.key) || e.defaultPrevented) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector(OVERLAY)) return;
      const target = e.target as Element | null;
      if (isEditable(target)) {
        if (e.key === "Escape" && (target as HTMLElement).id === SEARCH_INPUT_ID) {
          e.preventDefault();
          (target as HTMLElement).blur();
          focusFirst();
        }
        return;
      }
      e.preventDefault();
      if (isBackRoute(pathname)) {
        if (key === "default") navigate("/");
        else navigate(-1);
        setTimeout(() => {
          if (!document.activeElement || document.activeElement === document.body) focusFirst();
        }, 150);
      } else {
        focusFirst();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [pathname, key, navigate]);
}
